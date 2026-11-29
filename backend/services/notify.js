// =====================================================
// NOTIFICATIONS HELPER (shared insert into the existing notifications table)
// Always pass the caller's transaction client: the notification commits or rolls back together
// with the state change that caused it, so a retry never produces a duplicate or a lost notice.
// Existing writers (live, session, offer reminders, free-session funnel) keep their own inserts.
// =====================================================

import { notBlockedSql, participationSql } from "./social/eligibility.js";
import { socialFlags, socialSchemaReady } from "./social/flags.js";
import { avatarView } from "./social/profiles.js";
import { ensembleNotificationsVisible } from "./practice-ensemble-config.js";

// Columns that exist only after earlier migrations; included when present so the response keeps
// its previous shape (it used to be SELECT *). social_actor_id is NEVER passed through raw.
const OPTIONAL_COLUMNS = ["popup_session_id", "popup_scheduled_at", "popup_acknowledged_at", "offer_access_grant_id"];
let optionalColumns = null;
function presentOptionalColumns(db) {
  optionalColumns ??= db.query(
    `SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema()
     AND table_name = 'notifications' AND column_name = ANY($1::text[])`, [OPTIONAL_COLUMNS]
  ).then(result => {
    const present = new Set(result.rows.map(row => row.column_name));
    const columns = OPTIONAL_COLUMNS.filter(column => present.has(column));
    if (columns.length < OPTIONAL_COLUMNS.length) optionalColumns = null; // re-probe after a later migration
    return columns;
  }).catch(error => { optionalColumns = null; throw error; });
  return optionalColumns;
}
export function resetNotificationColumnCache() {
  optionalColumns = null;
}

const REDACTED = Object.freeze({ title: "Camarades", message: "Cette notification n’est plus disponible.", link: null });

/**
 * GET /api/user/notifications projection (explicit columns, newest 50).
 * Social notifications caused by another student (social_actor_id) are shown only while that student is
 * still visible to the recipient under the CURRENT rules: the feature is enabled, both participate
 * (active, verified, eligible year, profile not hidden / not opted out) and no block exists either way.
 * Otherwise the row keeps its id/read state/date but its text, link and actor are redacted.
 */
export async function listUserNotifications(db, userId) {
  const optional = await presentOptionalColumns(db);
  const extra = optional.map(column => `, n.${column}`).join("");
  let socialReady = false;
  try {
    socialReady = await socialSchemaReady(db);
  } catch {
    socialReady = false;
  }
  if (!socialReady) {
    const result = await db.query(
      `SELECT n.id, n.user_id, n.title, n.message, n.type, n.is_read, n.link, n.created_at${extra}
       FROM notifications n WHERE n.user_id = $1 ORDER BY n.created_at DESC LIMIT 50`, [userId]);
    return result.rows;
  }
  const result = await db.query(
    `SELECT n.id, n.user_id, n.title, n.message, n.type, n.is_read, n.link, n.created_at${extra},
            n.social_actor_id,
            (n.social_actor_id IS NOT NULL AND ${participationSql("au", "ap")} AND ${participationSql("ru", "rp")}
              AND ${notBlockedSql("n.user_id", "n.social_actor_id")}) AS actor_visible,
            ap.display_name AS actor_display_name, aav.id AS av_id, aav.is_active AS av_active,
            aav.storage_key IS NOT NULL AS av_has_image, aav.image_sha256 AS av_sha
     FROM notifications n
     JOIN users ru ON ru.id = n.user_id
     LEFT JOIN student_profiles rp ON rp.user_id = ru.id
     LEFT JOIN users au ON au.id = n.social_actor_id
     LEFT JOIN student_profiles ap ON ap.user_id = au.id
     LEFT JOIN avatar_catalog aav ON aav.id = ap.avatar_id
     WHERE n.user_id = $1 ORDER BY n.created_at DESC LIMIT 50`, [userId]);
  const enabled = socialFlags().social;
  return result.rows.map(({
    actor_visible: visible, social_actor_id: actorId, actor_display_name: actorName,
    av_id, av_active, av_has_image, av_sha, ...row
  }) => {
    if (!actorId) return { ...row, social_actor_id: null };
    if (enabled && visible && (row.type !== "social_practice_invite" || ensembleNotificationsVisible())) {
      // Only the public projection of the actor (same allow-list as publicProfile: name + avatar).
      const avatar = avatarView({ user_id: actorId, display_name: actorName, av_id, av_active, av_has_image, av_sha });
      return { ...row, social_actor_id: actorId, social_actor: { displayName: actorName, avatar } };
    }
    return { ...row, ...REDACTED, social_actor_id: null };
  });
}

/**
 * @param client  pg client inside the caller's transaction
 * @param n       { userId, title, message, type, link, socialActorId? }
 */
export async function insertNotification(client, { userId, title, message, type = "info", link = null, socialActorId = null }) {
  if (link !== null && !(typeof link === "string" && link.startsWith("/") && !link.startsWith("//"))) {
    throw new Error("Notification links must be same-origin paths");
  }
  const result = await client.query(
    `INSERT INTO notifications (user_id, title, message, type, link${socialActorId ? ", social_actor_id" : ""})
     VALUES ($1, $2, $3, $4, $5${socialActorId ? ", $6" : ""}) RETURNING id`,
    socialActorId ? [userId, title, message, type, link, socialActorId] : [userId, title, message, type, link]
  );
  return result.rows[0].id;
}

/** Removes social notifications caused by actorId for recipient (or for everyone when recipientId is null). */
export function deleteSocialNotifications(client, { actorId, recipientId = null, types = null }) {
  return client.query(
    `DELETE FROM notifications WHERE social_actor_id = $1 AND ($2::uuid IS NULL OR user_id = $2)
       AND type LIKE 'social_%' AND ($3::text[] IS NULL OR type = ANY($3))`,
    [actorId, recipientId, types]
  );
}
