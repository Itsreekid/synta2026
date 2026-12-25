// =====================================================
// « Envoyer un rappel » — reminder e-mail for one upcoming or current live session. ADMIN ONLY.
// GET  /api/admin/sessions/:id/reminder → who would receive it, last sending, e-mail preview (sends nothing)
// POST /api/admin/sessions/:id/reminder → sends it after the admin confirms
// Recipients: active students who can open this session (liveSessionAccess) with a confirmed e-mail.
// The e-mail links to the platform only, never to Zoom. Sendings are recorded in admin_audit_log.
// =====================================================
import express from "express";
import crypto from "node:crypto";
import pool from "../config/db.js";
import { requireAdmin } from "../middleware/requireAdmin.js";
import { hasMultiLiveAccess, liveSessionAccess } from "../utils/offerAccess.js";
import { recordAdminAction } from "../services/audit-log.js";
import { buildSessionReminderEmail, sendEmailBatch } from "../services/email.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTION = "live.reminder_sent";
const NOTE_MAX = 500;
const BATCH = 100; // Resend limit per call

class Refusal extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function loadReminder(db, sessionId) {
  // Sessions shared by several courses keep them in live_session_courses (course_id is then NULL).
  const sharedCourses = hasMultiLiveAccess()
    ? `(SELECT string_agg(sc_course.title, ', ' ORDER BY sc_course.title) FROM live_session_courses sc
        JOIN courses sc_course ON sc_course.id = sc.course_id WHERE sc.session_id = ls.id)` : "NULL";
  const { rows: [session] } = await db.query(
    `SELECT ls.id, ls.title, ls.scheduled_at, ls.duration_minutes, COALESCE(c.title, ${sharedCourses}) AS course_title,
            ls.status IN ('scheduled','live') AND ls.scheduled_at + ls.duration_minutes * INTERVAL '1 minute' > NOW() AS open
     FROM live_sessions ls LEFT JOIN courses c ON c.id = ls.course_id WHERE ls.id = $1`, [sessionId]);
  if (!session) throw new Refusal(404, "Séance introuvable.");
  if (!session.open) throw new Refusal(409, "Cette séance est terminée ou annulée.");
  const { rows: students } = await db.query(
    `SELECT u.id, u.name, u.email, u.email_verified FROM users u
     WHERE u.role = 'user' AND to_jsonb(u)->>'deactivated_at' IS NULL
       AND EXISTS (SELECT 1 FROM live_sessions ls WHERE ls.id = $1 AND ${liveSessionAccess("u.id")})
     ORDER BY u.id`, [sessionId]);
  const { rows: history } = await db.query(
    `SELECT id, metadata, created_at FROM admin_audit_log
     WHERE subject_type = 'live_session' AND subject_id = $1 AND action = $2 ORDER BY id DESC`, [sessionId, ACTION]);
  const last = history[0] || null;
  // A sending stopped halfway (quota, outage) resumes after the last student reached, so nobody gets it twice.
  const resumeAfter = last && last.metadata.complete === false
    && last.metadata.scheduledAt === session.scheduled_at.toISOString() ? last.metadata.after : null;
  const confirmed = students.filter(student => student.email_verified);
  return {
    session, last, resumeAfter,
    attempt: history.filter(row => row.metadata.complete !== false).length,
    recipients: confirmed.filter(student => !resumeAfter || student.id > resumeAfter),
    unconfirmed: students.length - confirmed.length,
  };
}

function refuse(res, error) {
  if (error instanceof Refusal) return res.status(error.status).json({ error: error.message });
  console.error("[reminder] Failed:", error.code || error.name);
  return res.status(500).json({ error: "Impossible de préparer le rappel. Réessayez." });
}

export function createAdminSessionReminderRouter({ db = pool, sendBatch = sendEmailBatch } = {}) {
  const router = express.Router();

  router.get("/api/admin/sessions/:id/reminder", requireAdmin, async (req, res) => {
    if (!UUID.test(req.params.id)) return res.status(400).json({ error: "Séance invalide." });
    try {
      const { session, last, resumeAfter, recipients, unconfirmed } = await loadReminder(db, req.params.id);
      const { subject, html } = buildSessionReminderEmail({ name: recipients[0]?.name, session });
      res.set("Cache-Control", "private, no-store");
      return res.json({
        scheduledAt: session.scheduled_at, recipients: recipients.map(student => student.name), unconfirmed,
        resuming: Boolean(resumeAfter), subject, html,
        last: last && { id: String(last.id), at: last.created_at, sent: last.metadata.sent },
      });
    } catch (error) {
      return refuse(res, error);
    }
  });

  router.post("/api/admin/sessions/:id/reminder", requireAdmin, async (req, res) => {
    const { scheduledAt, lastId = null, note = "" } = req.body || {};
    if (!UUID.test(req.params.id)) return res.status(400).json({ error: "Séance invalide." });
    if (typeof note !== "string" || note.length > NOTE_MAX) {
      return res.status(400).json({ error: `Le message ne doit pas dépasser ${NOTE_MAX} caractères.` });
    }
    let client;
    try {
      client = await db.connect();
      await client.query("BEGIN");
      // One sending at a time per session; the lock ends with the transaction.
      const { rows: [lock] } = await client.query(
        "SELECT pg_try_advisory_xact_lock(hashtext('session-reminder'), hashtext($1)) AS ok", [req.params.id]);
      if (!lock.ok) throw new Refusal(409, "Un rappel est déjà en cours d’envoi pour cette séance.");
      const { session, last, recipients, attempt } = await loadReminder(client, req.params.id);
      if (new Date(scheduledAt).getTime() !== session.scheduled_at.getTime()) {
        throw new Refusal(409, "La date de la séance a changé. Rouvrez le rappel pour vérifier.");
      }
      if ((last ? String(last.id) : null) !== lastId) {
        throw new Refusal(409, "Un rappel vient déjà d’être envoyé. Rouvrez le rappel pour vérifier.");
      }
      if (!recipients.length) throw new Refusal(409, "Aucun élève à prévenir pour cette séance.");

      let sent = 0, refused = 0, after = null, failure = null;
      for (let index = 0; index < recipients.length; index += BATCH) {
        const group = recipients.slice(index, index + BATCH);
        const messages = group.map(student => ({ to: student.email, ...buildSessionReminderEmail({ name: student.name, session, note }) }));
        // The same content retried after a lost answer keeps the same key: Resend does not send it again.
        const key = crypto.createHash("sha256").update(JSON.stringify([session.id, attempt, messages])).digest("hex");
        try {
          const result = await sendBatch(messages, key);
          sent += group.length - result.refused;
          refused += result.refused;
          after = group.at(-1).id;
        } catch (error) {
          failure = error;
          console.error("[reminder] Sending stopped:", error.code || error.name);
          break;
        }
      }
      if (after) {
        await recordAdminAction(client, {
          adminId: req.user.id, action: ACTION, subjectType: "live_session", subjectId: session.id,
          metadata: { sent, refused, total: recipients.length, complete: !failure, after, scheduledAt: session.scheduled_at.toISOString() },
        });
      }
      await client.query("COMMIT");
      if (failure && !after) {
        const quota = failure.status === 429;
        return res.status(quota ? 429 : 502).json({ error: quota
          ? "La limite d’envoi d’e-mails est atteinte. Aucun rappel envoyé. Réessayez plus tard."
          : "Le service d’e-mail n’a pas confirmé l’envoi. Réessayez." });
      }
      return res.json({ success: true, sent, refused, remaining: failure ? recipients.length - sent - refused : 0 });
    } catch (error) {
      await client?.query("ROLLBACK").catch(() => {});
      return refuse(res, error);
    } finally {
      client?.release();
    }
  });

  return router;
}

export default createAdminSessionReminderRouter();
