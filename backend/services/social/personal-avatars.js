// =====================================================
// PERSONAL STUDENT AVATAR (SOCIAL_AVATARS_ENABLED) — independent of Camarades.
// A student picks an avatar from the admin-managed catalog for their own header and profile. The choice lives in
// student_avatar_choices (migration 202611300001), is visible only to the student (and as a usage count to admins),
// and never creates a Camarades profile, a username or anything another student can see.
// Selection rules are the catalog's: active + free (« À débloquer » / Légendes stay locked) + image present.
// =====================================================
import { SocialError, withTransaction } from "./db.js";
import { assertSelectableAvatar, avatarView } from "./profiles.js";
import { avatarImage, listSelectableAvatars } from "./avatars.js";

export const PERSONAL_AVATAR_BASE = "/api/avatars";

async function loadOwn(db, userId, lock = false) {
  const result = await db.query(
    `SELECT u.id, u.name, u.role, to_jsonb(u)->>'deactivated_at' AS deactivated_at, c.avatar_id,
            av.id AS av_id, av.is_active AS av_active, av.storage_key IS NOT NULL AS av_has_image, av.image_sha256 AS av_sha
     FROM users u
     LEFT JOIN student_avatar_choices c ON c.user_id = u.id
     LEFT JOIN avatar_catalog av ON av.id = c.avatar_id
     WHERE u.id = $1${lock ? " FOR UPDATE OF u" : ""}`,
    [userId]
  );
  return result.rows[0] || null;
}

function currentOf(row) {
  return {
    avatarId: row.avatar_id || null,
    avatar: avatarView({ ...row, user_id: row.id, display_name: row.name || "" }, PERSONAL_AVATAR_BASE),
  };
}

function assertStudent(row) {
  if (!row) throw new SocialError(404, "NOT_FOUND", "Compte introuvable.");
  if (row.deactivated_at) throw new SocialError(403, "ACCOUNT_INACTIVE", "Ce compte est désactivé.");
  if (row.role !== "user") throw new SocialError(403, "NOT_A_STUDENT", "Les avatars sont réservés aux élèves.");
}

/** Header/profile render: { avatarId, avatar } for the student's own account, or null. */
export async function ownPersonalAvatar(db, userId) {
  const row = await loadOwn(db, userId);
  return row ? currentOf(row) : null;
}

/** GET /api/avatars — the student's current avatar and the selectable catalog. */
export async function getPersonalAvatars(db, userId) {
  const row = await loadOwn(db, userId);
  assertStudent(row);
  return { current: currentOf(row), avatars: await listSelectableAvatars(db, PERSONAL_AVATAR_BASE) };
}

/** PUT /api/avatars/me { avatarId: uuid | null } — null returns to initials. Keeping the current avatar is always allowed. */
export async function setPersonalAvatar(pool, userId, avatarId) {
  if (avatarId === undefined) throw new SocialError(400, "AVATAR_INVALID", "Avatar invalide.");
  return withTransaction(pool, async client => {
    const row = await loadOwn(client, userId, true);
    assertStudent(row);
    if (avatarId === null) {
      await client.query("DELETE FROM student_avatar_choices WHERE user_id = $1", [userId]);
    } else if (avatarId !== row.avatar_id) {
      const id = await assertSelectableAvatar(client, avatarId);
      await client.query(
        `INSERT INTO student_avatar_choices (user_id, avatar_id) VALUES ($1, $2)
         ON CONFLICT (user_id) DO UPDATE SET avatar_id = EXCLUDED.avatar_id, updated_at = now()`,
        [userId, id]
      );
    }
    return currentOf(await loadOwn(client, userId));
  });
}

/**
 * Image for the personal API: only catalog avatars a student may pick, or the one they already chose
 * (locked / inactive avatars are never served to students by id).
 */
export async function personalAvatarImage(db, userId, avatarId) {
  const allowed = await db.query(
    `SELECT 1 FROM avatar_catalog a WHERE a.id = $1 AND a.storage_key IS NOT NULL
       AND ((a.is_active AND a.availability = 'free')
            OR EXISTS (SELECT 1 FROM student_avatar_choices c WHERE c.user_id = $2 AND c.avatar_id = a.id))`,
    [avatarId, userId]
  );
  return allowed.rowCount ? avatarImage(db, avatarId) : null;
}
