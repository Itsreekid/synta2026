// =====================================================
// ADMIN MODERATION (reports queue + profile actions). Every write is audited in the same transaction.
// =====================================================
import { randomInt } from "node:crypto";
import { SocialError, withTransaction } from "./db.js";
import { recordAdminAction } from "../audit-log.js";
import { deleteSocialNotifications, insertNotification } from "../notify.js";
import { searchForm } from "./name-policy.js";
import { SOCIAL_POLICY } from "./policy.js";

const REPORT_STATUSES = ["open", "reviewing", "actioned", "dismissed"];

export async function listReports(db, { status = "open", reason = null, before = null, limit = 30 } = {}) {
  if (!REPORT_STATUSES.includes(status)) throw new SocialError(400, "INVALID_STATUS", "Statut invalide.");
  if (reason !== null && !SOCIAL_POLICY.reportReasons.includes(reason)) throw new SocialError(400, "INVALID_REASON", "Motif invalide.");
  const size = Math.min(Math.max(Number(limit) || 30, 1), 100);
  // Opaque keyset cursor { t: exact created_at text (microseconds), id } so pages never repeat or skip a report.
  let cursor = null;
  if (before) {
    try {
      const value = JSON.parse(Buffer.from(String(before), "base64url").toString("utf8"));
      if (typeof value.t !== "string" || Number.isNaN(Date.parse(value.t)) || !/^[0-9a-f-]{36}$/i.test(value.id)) throw new Error();
      cursor = value;
    } catch {
      throw new SocialError(400, "INVALID_CURSOR", "Pagination invalide.");
    }
  }
  const result = await db.query(
    `SELECT r.id, r.reason, r.details, r.context_type, r.context_id, r.status, r.resolution_note, r.created_at, r.updated_at,
            r.reviewed_at, r.target_snapshot, r.target_user_id, r.reporter_id, r.created_at::text AS created_at_cursor,
            rp.username AS reporter_username, tp.username AS target_username, tp.display_name AS target_display_name,
            tp.social_status AS target_social_status,
            (SELECT COUNT(*)::int FROM student_reports o WHERE o.target_user_id = r.target_user_id) AS target_report_count
     FROM student_reports r
     LEFT JOIN student_profiles rp ON rp.user_id = r.reporter_id
     LEFT JOIN student_profiles tp ON tp.user_id = r.target_user_id
     WHERE r.status = $1 AND ($2::timestamptz IS NULL OR (r.created_at, r.id) > ($2::timestamptz, $5::uuid))
       AND ($4::text IS NULL OR r.reason = $4)
     ORDER BY r.created_at, r.id LIMIT $3`,
    [status, cursor?.t ?? null, size + 1, reason, cursor?.id ?? null]
  );
  const rows = result.rows.slice(0, size).map(({ created_at_cursor: _, ...row }) => row);
  const last = result.rows[size - 1];
  return {
    reports: rows,
    nextAfter: result.rows.length > size ? Buffer.from(JSON.stringify({ t: last.created_at_cursor, id: last.id })).toString("base64url") : null,
  };
}

export function updateReport(pool, adminId, reportId, { status, resolutionNote = null }) {
  if (!REPORT_STATUSES.includes(status)) throw new SocialError(400, "INVALID_STATUS", "Statut invalide.");
  if (resolutionNote !== null && (typeof resolutionNote !== "string" || resolutionNote.length > 1000)) {
    throw new SocialError(400, "INVALID_NOTE", "Note invalide (1000 caractères maximum).");
  }
  return withTransaction(pool, async client => {
    const current = (await client.query("SELECT id, status, reporter_id, target_user_id FROM student_reports WHERE id = $1 FOR UPDATE", [reportId])).rows[0];
    if (!current) throw new SocialError(404, "NOT_FOUND", "Signalement introuvable.");
    if (current.status === status && resolutionNote === null) return { id: reportId, status, changed: false };
    await client.query(
      `UPDATE student_reports SET status = $2, resolution_note = COALESCE($3, resolution_note), reviewed_by = $4,
         reviewed_at = CASE WHEN $2 IN ('actioned', 'dismissed') THEN NOW() ELSE reviewed_at END, updated_at = NOW()
       WHERE id = $1`,
      [reportId, status, resolutionNote, adminId]
    );
    await recordAdminAction(client, {
      adminId, action: "social.report.status", targetUserId: current.target_user_id, subjectType: "student_report",
      subjectId: reportId, metadata: { from: current.status, to: status, noteChanged: resolutionNote !== null },
    });
    const closing = ["actioned", "dismissed"].includes(status) && !["actioned", "dismissed"].includes(current.status);
    if (closing && current.reporter_id) {
      await insertNotification(client, {
        userId: current.reporter_id, title: "Signalement traité",
        message: "Merci. L’équipe Synta a examiné ton signalement.", type: "social_report", link: null,
      });
    }
    return { id: reportId, status, changed: true };
  });
}

const ACTIONS = ["reset_name", "restrict", "hide", "restore"];

/** action: reset_name | restrict (until optional) | hide | restore. */
export function moderateStudent(pool, adminId, studentId, { action, until = null, reportId = null }) {
  if (!ACTIONS.includes(action)) throw new SocialError(400, "INVALID_ACTION", "Action invalide.");
  let untilDate = null;
  if (action === "restrict" && until !== null) {
    untilDate = new Date(until);
    if (Number.isNaN(untilDate.getTime()) || untilDate <= new Date()) throw new SocialError(400, "INVALID_UNTIL", "Date de fin invalide.");
  }
  return withTransaction(pool, async client => {
    const before = (await client.query(
      "SELECT user_id, username, display_name, social_status, social_restricted_until FROM student_profiles WHERE user_id = $1 FOR UPDATE",
      [studentId])).rows[0];
    if (!before) throw new SocialError(404, "NOT_FOUND", "Profil Camarades introuvable.");
    const changed = [];
    if (action === "reset_name") {
      let username = null;
      for (let attempt = 0; attempt < 8 && !username; attempt++) {
        const candidate = `eleve${randomInt(100000, 1000000)}`;
        const taken = await client.query("SELECT 1 FROM student_profiles WHERE username = $1", [candidate]);
        if (!taken.rowCount) username = candidate;
      }
      if (!username) throw new SocialError(503, "RETRY", "Réessaie.");
      await client.query(
        `UPDATE student_profiles SET username = $2, display_name = 'Élève', display_name_search = $3, avatar_id = NULL,
           username_changed_at = NULL, updated_at = NOW() WHERE user_id = $1`,
        [studentId, username, searchForm("Élève")]);
      changed.push("username", "display_name", "avatar_id");
    } else if (action === "restrict") {
      await client.query("UPDATE student_profiles SET social_status = 'restricted', social_restricted_until = $2, updated_at = NOW() WHERE user_id = $1",
        [studentId, untilDate]);
      changed.push("social_status", "social_restricted_until");
    } else if (action === "hide") {
      await client.query("UPDATE student_profiles SET social_status = 'hidden', social_restricted_until = NULL, updated_at = NOW() WHERE user_id = $1", [studentId]);
      await client.query("DELETE FROM student_presence WHERE user_id = $1", [studentId]);
      changed.push("social_status");
    } else {
      await client.query("UPDATE student_profiles SET social_status = 'active', social_restricted_until = NULL, updated_at = NOW() WHERE user_id = $1", [studentId]);
      changed.push("social_status");
    }
    if (action === "reset_name" || action === "hide") {
      // Notifications showing the old name (or a hidden profile) disappear for every recipient.
      await deleteSocialNotifications(client, { actorId: studentId });
    }
    if (action !== "restore") {
      await insertNotification(client, {
        userId: studentId, title: "Profil Camarades modifié",
        message: "L’équipe Synta a modifié ton profil Camarades. Contacte-nous si tu as une question.", type: "social_moderation", link: null,
      });
    }
    await recordAdminAction(client, {
      adminId, action: `social.profile.${action}`, targetUserId: studentId, subjectType: reportId ? "student_report" : "student_profile",
      subjectId: reportId || studentId,
      metadata: { fields: changed, fromStatus: before.social_status, until: untilDate ? untilDate.toISOString() : null },
    });
    return { userId: studentId, action, changed: true };
  });
}

/** Admin view of one student's social profile (never sent to students). */
export async function adminStudentSocial(db, studentId) {
  const profile = (await db.query(
    `SELECT p.user_id, p.username, p.display_name, p.avatar_id, p.social_status, p.social_restricted_until, p.discoverability,
            p.request_permission, p.presence_visibility, p.created_at, p.rules_version,
            (SELECT COUNT(*)::int FROM student_connections c WHERE (c.user_low = p.user_id OR c.user_high = p.user_id) AND c.status = 'accepted') AS connections,
            (SELECT COUNT(*)::int FROM student_reports r WHERE r.target_user_id = p.user_id) AS reports_received,
            (SELECT COUNT(*)::int FROM student_blocks b WHERE b.blocked_id = p.user_id) AS blocked_by
     FROM student_profiles p WHERE p.user_id = $1`, [studentId])).rows[0];
  if (!profile) throw new SocialError(404, "NOT_FOUND", "Profil Camarades introuvable.");
  return profile;
}
