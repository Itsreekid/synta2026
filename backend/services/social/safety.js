// =====================================================
// BLOCKING AND REPORTING (safety actions: never gated by eligibility, restriction or privacy)
// =====================================================
import { SOCIAL_POLICY } from "./policy.js";
import { SocialError, lockPair, withTransaction } from "./db.js";
import { consumeDurable } from "./rate-limits.js";
import { deleteSocialNotifications } from "../notify.js";
import { PROFILE_COLUMNS, avatarView } from "./profiles.js";

// Future activity modules register cleanup here (e.g. revoke pending invitations between the pair).
const blockHooks = [];
export function onBlock(hook) {
  blockHooks.push(hook);
}

async function requireOwnProfile(client, userId) {
  const result = await client.query("SELECT user_id FROM student_profiles WHERE user_id = $1 FOR SHARE", [userId]);
  if (!result.rowCount) throw new SocialError(403, "PROFILE_NOT_ACTIVATED", "Active d’abord Camarades.");
}

/** Inside an open transaction. Returns false when the target is not a student account (silent no-op). */
export async function blockInTransaction(client, blockerId, blockedId) {
  if (blockerId === blockedId) throw new SocialError(400, "SELF_ACTION", "Action impossible sur ton propre profil.");
  await lockPair(client, blockerId, blockedId);
  const target = await client.query("SELECT id FROM users WHERE id = $1 AND role = 'user'", [blockedId]);
  if (!target.rowCount) return false;
  await client.query(
    "INSERT INTO student_blocks (blocker_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [blockerId, blockedId]);
  await client.query(
    "DELETE FROM student_connections WHERE user_low = LEAST($1::uuid, $2::uuid) AND user_high = GREATEST($1::uuid, $2::uuid)",
    [blockerId, blockedId]);
  await deleteSocialNotifications(client, { actorId: blockedId, recipientId: blockerId });
  await deleteSocialNotifications(client, { actorId: blockerId, recipientId: blockedId });
  for (const hook of blockHooks) await hook(client, blockerId, blockedId);
  return true;
}

/** Always 204 for the caller, whether or not the target exists (no account oracle). */
export function blockStudent(pool, blockerId, blockedId) {
  // Lock order everywhere: pair advisory lock first, then profile row locks.
  return withTransaction(pool, async client => {
    await lockPair(client, blockerId, blockedId);
    await requireOwnProfile(client, blockerId);
    await blockInTransaction(client, blockerId, blockedId);
  });
}

export function unblockStudent(pool, blockerId, blockedId) {
  return withTransaction(pool, async client => {
    await lockPair(client, blockerId, blockedId);
    await requireOwnProfile(client, blockerId);
    await client.query("DELETE FROM student_blocks WHERE blocker_id = $1 AND blocked_id = $2", [blockerId, blockedId]);
  });
}

/** Students the caller blocked (shown even if they left Camarades, so they can still be unblocked). */
export async function listBlocks(db, blockerId, { before = null, limit = 50 } = {}) {
  const size = Math.min(Math.max(Number(limit) || 50, 1), 100);
  const cursor = before && !Number.isNaN(Date.parse(before)) ? new Date(before) : null;
  const result = await db.query(
    `SELECT b.blocked_id, b.created_at, ${PROFILE_COLUMNS}
     FROM student_blocks b
     JOIN users ou ON ou.id = b.blocked_id
     LEFT JOIN student_profiles op ON op.user_id = b.blocked_id
     LEFT JOIN avatar_catalog av ON av.id = op.avatar_id
     WHERE b.blocker_id = $1 AND ($2::timestamptz IS NULL OR b.created_at < $2)
     ORDER BY b.created_at DESC LIMIT $3`,
    [blockerId, cursor, size + 1]
  );
  const rows = result.rows.slice(0, size);
  return {
    items: rows.map(row => ({
      id: row.blocked_id,
      username: row.user_id ? row.username : null,
      displayName: row.user_id ? row.display_name : "Élève",
      avatar: row.user_id ? avatarView(row) : { kind: "initials", initials: "?", tone: 0 },
      blockedAt: row.created_at,
    })),
    nextBefore: result.rows.length > size ? rows.at(-1).created_at : null,
  };
}

/**
 * Report a student. Duplicate open reports from the same reporter are merged.
 * Always answers the same way when the target cannot be reported (no oracle).
 */
export function reportStudent(pool, reporterId, body) {
  const { targetId, reason, details = null, contextType = null, contextId = null, block = false } = body || {};
  if (!SOCIAL_POLICY.reportReasons.includes(reason)) throw new SocialError(400, "INVALID_REASON", "Motif invalide.");
  if (details !== null && (typeof details !== "string" || details.trim().length > SOCIAL_POLICY.reportDetailsMaxLength)) {
    throw new SocialError(400, "INVALID_DETAILS", `Le détail doit contenir au plus ${SOCIAL_POLICY.reportDetailsMaxLength} caractères.`);
  }
  if (contextType !== null && !/^[a-z][a-z0-9_]{2,40}$/.test(String(contextType))) throw new SocialError(400, "INVALID_CONTEXT", "Contexte invalide.");
  if (contextId !== null && !/^[0-9a-f-]{36}$/i.test(String(contextId))) throw new SocialError(400, "INVALID_CONTEXT", "Contexte invalide.");
  if (typeof block !== "boolean") throw new SocialError(400, "INVALID_FIELDS", "Requête invalide.");
  if (reporterId === targetId) throw new SocialError(400, "SELF_ACTION", "Action impossible sur ton propre profil.");

  return withTransaction(pool, async client => {
    if (block) await lockPair(client, reporterId, targetId);
    await requireOwnProfile(client, reporterId);
    const target = (await client.query(
      `SELECT op.user_id, op.username, op.display_name, op.avatar_id FROM student_profiles op
       JOIN users ou ON ou.id = op.user_id AND ou.role = 'user' WHERE op.user_id = $1`, [targetId])).rows[0];
    if (!target) return { accepted: true };
    await consumeDurable(client, `social.report:${reporterId}`, SOCIAL_POLICY.durableLimits.report);
    const snapshot = { username: target.username, displayName: target.display_name, avatarId: target.avatar_id };
    await client.query(
      `INSERT INTO student_reports (reporter_id, target_user_id, target_snapshot, reason, details, context_type, context_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (reporter_id, target_user_id) WHERE status IN ('open', 'reviewing')
       DO UPDATE SET details = COALESCE(EXCLUDED.details, student_reports.details), reason = EXCLUDED.reason,
                     target_snapshot = EXCLUDED.target_snapshot, updated_at = NOW()`,
      [reporterId, targetId, JSON.stringify(snapshot), reason, details?.trim() || null, contextType, contextId]
    );
    if (block) await blockInTransaction(client, reporterId, targetId);
    return { accepted: true };
  });
}
