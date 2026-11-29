// =====================================================
// STUDENT SOCIAL PROFILES — opt-in activation, settings, and the ONLY public projection.
// Other students are always rendered through publicProfile(); it selects an explicit allow-list
// and never touches email, phone, full name, balance, role, payments or learning data.
// =====================================================
import { createHash } from "node:crypto";
import { SOCIAL_POLICY } from "./policy.js";
import { SocialError, withTransaction } from "./db.js";
import { consumeDurable } from "./rate-limits.js";
import { deleteSocialNotifications } from "../notify.js";
import {
  normalizeDisplayName, normalizeUsername, searchForm, suggestDisplayName, suggestUsernames,
  usernameSkeleton, usernameSkeletonSql, validateDisplayName, validateUsername,
} from "./name-policy.js";

const CLASS_LABELS = { "1ere": "1ère année", "2eme": "2ème année", "3eme": "3ème année", bac: "Bac" };
const BRANCH_LABELS = {
  lettres: "Lettres", mathematiques: "Mathématiques", informatique: "Informatique", sciences: "Sciences expérimentales",
  technique: "Technique", economie: "Économie et gestion",
};
const ERROR_MESSAGES = {
  USERNAME_FORMAT: "Le pseudo doit contenir 3 à 20 caractères : lettres minuscules, chiffres, « . » ou « _ ».",
  USERNAME_RESERVED: "Ce pseudo n’est pas disponible.",
  USERNAME_TAKEN: "Ce pseudo est déjà pris.",
  USERNAME_SIMILAR: "Ce pseudo ressemble trop à un pseudo existant.",
  DISPLAY_NAME_LENGTH: "Le nom affiché doit contenir 2 à 30 caractères.",
  DISPLAY_NAME_CHARACTERS: "Le nom affiché contient des caractères non autorisés.",
  DISPLAY_NAME_RESERVED: "Ce nom affiché n’est pas autorisé.",
};
const ACTIVATION_MESSAGES = {
  ACCOUNT_INACTIVE: "Ce compte est désactivé.",
  NOT_A_STUDENT: "Camarades est réservé aux élèves.",
  EMAIL_NOT_VERIFIED: "Confirme d’abord ton adresse e-mail depuis ton profil.",
  CLASS_NOT_ELIGIBLE: "Camarades n’est pas encore disponible pour ton niveau scolaire.",
};

function fail(code, status = 400) {
  throw new SocialError(status, code, ERROR_MESSAGES[code] || "Requête invalide.");
}

// ── Projection helpers ───────────────────────────────────────────────────────

export function initialsOf(displayName) {
  const words = normalizeDisplayName(displayName).split(" ").filter(word => /\p{L}/u.test(word));
  const letters = words.slice(0, 2).map(word => [...word.replace(/[^\p{L}]/gu, "")][0] || "");
  return (letters.join("") || "?").toUpperCase();
}

export function avatarTone(userId) {
  return createHash("sha256").update(String(userId)).digest()[0] % 8;
}

/**
 * Row needs: user_id, display_name, av_id, av_active, av_has_image, av_sha.
 * base: image route prefix — Camarades (/api/social/avatars) or the private personal avatar API (/api/avatars).
 */
export function avatarView(row, base = "/api/social/avatars") {
  const usable = row.av_id && row.av_has_image && (row.av_active || SOCIAL_POLICY.deactivatedAvatarDisplay === "keep");
  const initials = initialsOf(row.display_name);
  const tone = avatarTone(row.user_id);
  if (usable) {
    // initials/tone travel with image avatars so the client can recover from a missing image.
    // Same version key as listSelectableAvatars(): one browser cache entry per image, replaced on re-upload.
    return { kind: "image", id: row.av_id, url: `${base}/${row.av_id}/image?v=${String(row.av_sha || "0").slice(0, 12)}`, initials, tone };
  }
  return { kind: "initials", initials, tone };
}

export function presenceState(lastSeenAt, now = new Date()) {
  if (!lastSeenAt) return null;
  const age = (now - new Date(lastSeenAt)) / 1000;
  if (age <= SOCIAL_POLICY.presenceOnlineSeconds) return "online";
  if (age <= SOCIAL_POLICY.presenceRecentSeconds) return "recent";
  return null;
}

/** SQL columns for publicProfile(); aliases: users ou, student_profiles op, avatar_catalog av. */
export const PROFILE_COLUMNS = `op.user_id, op.username, op.display_name, op.display_name_search, op.show_academic_info,
  ou.class AS u_class, ou.branch AS u_branch,
  av.id AS av_id, av.is_active AS av_active, av.storage_key IS NOT NULL AS av_has_image, av.image_sha256 AS av_sha`;

/**
 * The single student-facing representation of ANOTHER student.
 * options.relationship: viewer-relative state; options.lastSeenAt only when the viewer may see presence.
 */
export function publicProfile(row, { relationship = "none", lastSeenAt = null, canSeePresence = false, now = new Date() } = {}) {
  const profile = {
    id: row.user_id,
    username: row.username,
    displayName: row.display_name,
    avatar: avatarView(row),
    relationship: { state: relationship },
  };
  if (CLASS_LABELS[row.u_class]) {
    profile.academic = { classLabel: CLASS_LABELS[row.u_class] };
    if (row.show_academic_info && BRANCH_LABELS[row.u_branch]) profile.academic.branchLabel = BRANCH_LABELS[row.u_branch];
  }
  if (canSeePresence) {
    const state = presenceState(lastSeenAt, now);
    if (state) profile.presence = { state, approximate: true };
  }
  return profile;
}

// ── Own profile ──────────────────────────────────────────────────────────────

async function loadSelf(db, userId) {
  const result = await db.query(
    `SELECT u.id, u.name, u.role, u.class, u.branch, u.email_verified, u.deactivated_at,
            p.user_id AS p_user_id, p.username, p.display_name, p.avatar_id, p.discoverability, p.request_permission,
            p.invitation_permission, p.presence_visibility, p.show_academic_info, p.social_status, p.social_restricted_until,
            p.rules_version, p.username_changed_at, p.created_at AS p_created_at,
            av.id AS av_id, av.is_active AS av_active, av.storage_key IS NOT NULL AS av_has_image, av.image_sha256 AS av_sha
     FROM users u
     LEFT JOIN student_profiles p ON p.user_id = u.id
     LEFT JOIN avatar_catalog av ON av.id = p.avatar_id
     WHERE u.id = $1`,
    [userId]
  );
  return result.rows[0] || null;
}

/** Activation gates (policy.activationGates). Returns the failing reason codes for the student's OWN account. */
export function activationBlockers(self) {
  const reasons = [];
  for (const gate of SOCIAL_POLICY.activationGates) {
    if (gate === "account_active" && self.deactivated_at) reasons.push("ACCOUNT_INACTIVE");
    if (gate === "student_role" && self.role !== SOCIAL_POLICY.allowedRole) reasons.push("NOT_A_STUDENT");
    if (gate === "email_verified" && SOCIAL_POLICY.requireVerifiedEmail && !self.email_verified) reasons.push("EMAIL_NOT_VERIFIED");
    if (gate === "eligible_class" && !SOCIAL_POLICY.allowedClasses.includes(self.class)) reasons.push("CLASS_NOT_ELIGIBLE");
  }
  return reasons;
}

function restrictedNow(self, now = new Date()) {
  return self.social_status === "restricted" && (!self.social_restricted_until || new Date(self.social_restricted_until) > now);
}

function ownView(self) {
  const blockers = activationBlockers(self);
  const base = {
    activated: Boolean(self.p_user_id),
    eligible: blockers.length === 0,
    blockers: blockers.map(code => ({ code, message: ACTIVATION_MESSAGES[code] })),
    rulesVersion: SOCIAL_POLICY.rulesVersion,
  };
  if (!self.p_user_id) {
    return { ...base, suggestions: { usernames: suggestUsernames(self.name, 3), displayName: suggestDisplayName(self.name) } };
  }
  return {
    ...base,
    profile: {
      id: self.id,
      username: self.username,
      displayName: self.display_name,
      avatar: avatarView({ ...self, user_id: self.id }),
      avatarId: self.avatar_id,
      status: self.social_status === "hidden" ? "hidden" : restrictedNow(self) ? "restricted" : "active",
      restrictedUntil: restrictedNow(self) ? self.social_restricted_until : null,
      usernameChangeAvailableAt: self.username_changed_at
        ? new Date(new Date(self.username_changed_at).getTime() + SOCIAL_POLICY.usernameChangeCooldownDays * 86400000)
        : null,
      rulesAcceptedVersion: self.rules_version,
    },
    settings: {
      discoverability: self.discoverability,
      requestPermission: self.request_permission,
      invitationPermission: self.invitation_permission,
      presenceVisibility: self.presence_visibility,
      showAcademicInfo: self.show_academic_info,
    },
  };
}

/**
 * The student's OWN avatar for server-rendered pages (header, profile), or null before activation.
 * One indexed lookup; called only while the social feature is enabled for this student.
 */
export async function ownAvatarSummary(db, userId) {
  const result = await db.query(
    `SELECT p.user_id, p.display_name, p.username, p.social_status, p.social_restricted_until, av.id AS av_id, av.is_active AS av_active,
            av.storage_key IS NOT NULL AS av_has_image, av.image_sha256 AS av_sha
     FROM student_profiles p LEFT JOIN avatar_catalog av ON av.id = p.avatar_id WHERE p.user_id = $1`,
    [userId]
  );
  const row = result.rows[0];
  if (!row) return null;
  const status = row.social_status === "hidden" ? "hidden" : restrictedNow(row) ? "restricted" : "active";
  return { displayName: row.display_name, username: row.username, status, avatar: avatarView(row) };
}

export async function getOwnProfile(db, userId) {
  const self = await loadSelf(db, userId);
  if (!self) throw new SocialError(404, "NOT_FOUND", "Compte introuvable.");
  return ownView(self);
}

export async function assertSelectableAvatar(db, avatarId) {
  if (avatarId === null) return null;
  if (typeof avatarId !== "string" || !/^[0-9a-f-]{36}$/i.test(avatarId)) throw new SocialError(400, "AVATAR_INVALID", "Avatar invalide.");
  const result = await db.query(
    // FOR SHARE: a concurrent deactivation or deletion waits until this selection commits.
    "SELECT id FROM avatar_catalog WHERE id = $1 AND is_active AND availability = 'free' AND storage_key IS NOT NULL FOR SHARE",
    [avatarId]
  );
  if (!result.rowCount) throw new SocialError(400, "AVATAR_UNAVAILABLE", "Cet avatar n’est pas disponible.");
  return result.rows[0].id;
}

function isUniqueViolation(error, constraint) {
  return error?.code === "23505" && (!constraint || error.constraint === constraint);
}

const SKELETON_INDEX = "student_profiles_username_skeleton_key"; // held migration 202611290001

/**
 * Inside the caller's transaction: serializes claims of look-alike usernames (advisory lock on the skeleton, so it
 * is race-safe even before the unique index exists) and refuses a username whose skeleton belongs to someone else.
 */
async function assertUsernameDistinct(client, username, userId) {
  const skeleton = usernameSkeleton(username);
  await client.query("SELECT pg_advisory_xact_lock(hashtext('synta-username'), hashtext($1))", [skeleton]);
  const clash = await client.query(
    `SELECT username FROM student_profiles WHERE ${usernameSkeletonSql("username")} = $1 AND user_id <> $2 LIMIT 1`,
    [skeleton, userId]);
  if (clash.rowCount) fail(clash.rows[0].username === username ? "USERNAME_TAKEN" : "USERNAME_SIMILAR", 409);
}

function usernameConflict(error) {
  if (isUniqueViolation(error, "student_profiles_username_key")) fail("USERNAME_TAKEN", 409);
  if (isUniqueViolation(error, SKELETON_INDEX)) fail("USERNAME_SIMILAR", 409);
}

const SETTING_FIELDS = {
  discoverability: ["discoverability", ["classmates", "nobody"]],
  requestPermission: ["request_permission", ["classmates", "nobody"]],
  invitationPermission: ["invitation_permission", ["connections", "nobody"]],
  presenceVisibility: ["presence_visibility", ["connections", "nobody"]],
  showAcademicInfo: ["show_academic_info", [true, false]],
};

/** Privacy settings object → [[column, value]] (whitelisted columns only). Throws on unknown keys or values. */
function validateSettings(settings) {
  if (settings === null || typeof settings !== "object" || Array.isArray(settings)) throw new SocialError(400, "INVALID_SETTING", "Réglage invalide.");
  return Object.entries(settings).map(([field, value]) => {
    const definition = SETTING_FIELDS[field];
    if (!definition || !definition[1].includes(value)) throw new SocialError(400, "INVALID_SETTING", "Réglage invalide.");
    return [definition[0], value];
  });
}

export async function activateProfile(pool, userId, body) {
  const { username, displayName, avatarId = null, acceptRules, rulesVersion, settings = {} } = body || {};
  // Optional privacy choices made during onboarding are saved in the same transaction (all or nothing).
  const settingColumns = validateSettings(settings);
  if (acceptRules !== true || rulesVersion !== SOCIAL_POLICY.rulesVersion) {
    throw new SocialError(400, "RULES_NOT_ACCEPTED", "Accepte les règles de Camarades pour continuer.");
  }
  const usernameError = validateUsername(username);
  if (usernameError) fail(usernameError);
  const nameError = validateDisplayName(displayName);
  if (nameError) fail(nameError);
  const normalizedName = normalizeDisplayName(displayName);

  return withTransaction(pool, async client => {
    // Lock the account row: activation cannot race with deactivation or a class change.
    // NO KEY UPDATE: serializes with deactivation/class edits but never blocks FK inserts (payments, notifications).
    const locked = await client.query("SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE", [userId]);
    if (!locked.rowCount) throw new SocialError(404, "NOT_FOUND", "Compte introuvable.");
    const self = await loadSelf(client, userId);
    if (self.p_user_id) return { created: false, ...ownView(self) }; // idempotent
    const blockers = activationBlockers(self);
    if (blockers.length) throw new SocialError(403, blockers[0], ACTIVATION_MESSAGES[blockers[0]], { blockers });
    const avatar = await assertSelectableAvatar(client, avatarId);
    await assertUsernameDistinct(client, normalizeUsername(username), userId);
    try {
      await client.query("SAVEPOINT activate_profile");
      const columns = ["user_id", "username", "display_name", "display_name_search", "avatar_id", "rules_version", ...settingColumns.map(([column]) => column)];
      const values = [userId, normalizeUsername(username), normalizedName, searchForm(normalizedName).slice(0, 60), avatar,
        SOCIAL_POLICY.rulesVersion, ...settingColumns.map(([, value]) => value)];
      await client.query(
        `INSERT INTO student_profiles (${columns.join(", ")})
         VALUES (${values.map((_, index) => "$" + (index + 1)).join(", ")}) ON CONFLICT (user_id) DO NOTHING`,
        values
      );
    } catch (error) {
      usernameConflict(error);
      throw error;
    }
    return { created: true, ...ownView(await loadSelf(client, userId)) };
  });
}


/** Updates display name, avatar and privacy settings. Privacy changes are always allowed (safety). */
export async function updateOwnProfile(pool, userId, body) {
  const patch = body && typeof body === "object" ? body : {};
  const allowed = new Set(["displayName", "avatarId", ...Object.keys(SETTING_FIELDS)]);
  const unknown = Object.keys(patch).filter(key => !allowed.has(key));
  if (unknown.length || !Object.keys(patch).length) throw new SocialError(400, "INVALID_FIELDS", "Modification invalide.");

  const sets = [];
  const values = [userId];
  const add = (column, value) => { values.push(value); sets.push(`${column} = $${values.length}`); };
  for (const [field, [column, options]] of Object.entries(SETTING_FIELDS)) {
    if (field in patch) {
      if (!options.includes(patch[field])) throw new SocialError(400, "INVALID_SETTING", "Réglage invalide.");
      add(column, patch[field]);
    }
  }
  const identityChange = "displayName" in patch || "avatarId" in patch;
  if ("displayName" in patch) {
    const error = validateDisplayName(patch.displayName);
    if (error) fail(error);
    const name = normalizeDisplayName(patch.displayName);
    add("display_name", name);
    add("display_name_search", searchForm(name).slice(0, 60));
  }

  return withTransaction(pool, async client => {
    const current = await client.query("SELECT social_status, social_restricted_until FROM student_profiles WHERE user_id = $1 FOR UPDATE", [userId]);
    if (!current.rowCount) throw new SocialError(403, "PROFILE_NOT_ACTIVATED", "Active d’abord Camarades.");
    if (identityChange && current.rows[0].social_status !== "active") {
      throw new SocialError(403, "SOCIAL_RESTRICTED", "Ton profil ne peut pas être modifié pour le moment.");
    }
    if ("avatarId" in patch) add("avatar_id", await assertSelectableAvatar(client, patch.avatarId));
    await client.query(`UPDATE student_profiles SET ${sets.join(", ")}, updated_at = NOW() WHERE user_id = $1`, values);
    return ownView(await loadSelf(client, userId));
  });
}

export async function changeUsername(pool, userId, value) {
  const error = validateUsername(value);
  if (error) fail(error);
  const username = normalizeUsername(value);
  return withTransaction(pool, async client => {
    const current = await client.query(
      "SELECT username, username_changed_at, social_status FROM student_profiles WHERE user_id = $1 FOR UPDATE", [userId]);
    const row = current.rows[0];
    if (!row) throw new SocialError(403, "PROFILE_NOT_ACTIVATED", "Active d’abord Camarades.");
    if (row.username === username) return ownView(await loadSelf(client, userId)); // idempotent
    if (row.social_status !== "active") throw new SocialError(403, "SOCIAL_RESTRICTED", "Ton profil ne peut pas être modifié pour le moment.");
    const nextChange = row.username_changed_at && new Date(row.username_changed_at).getTime() + SOCIAL_POLICY.usernameChangeCooldownDays * 86400000;
    if (nextChange && nextChange > Date.now()) {
      throw new SocialError(429, "USERNAME_COOLDOWN", "Tu pourras changer de pseudo plus tard.", { availableAt: new Date(nextChange) });
    }
    await assertUsernameDistinct(client, username, userId);
    await consumeDurable(client, `social.username:${userId}`, SOCIAL_POLICY.durableLimits.usernameChange);
    try {
      await client.query("SAVEPOINT change_username");
      await client.query("UPDATE student_profiles SET username = $2, username_changed_at = NOW(), updated_at = NOW() WHERE user_id = $1", [userId, username]);
    } catch (err) {
      usernameConflict(err);
      throw err;
    }
    return ownView(await loadSelf(client, userId));
  });
}

/** Availability for the caller's own activation/change only; returns no information about who owns it. */
export async function usernameAvailable(db, value) {
  const error = validateUsername(value);
  if (error) return { available: false, code: error };
  const username = normalizeUsername(value);
  const result = await db.query(
    `SELECT username = $1 AS exact FROM student_profiles WHERE username = $1 OR ${usernameSkeletonSql("username")} = $2
     ORDER BY (username = $1) DESC LIMIT 1`, [username, usernameSkeleton(username)]);
  if (!result.rowCount) return { available: true };
  return result.rows[0].exact ? { available: false } : { available: false, code: "USERNAME_SIMILAR" };
}

/**
 * Social opt-out: deletes the profile, accepted and pending relationships, presence and social notifications.
 * Keeps blocks (protection) and declined rows (cooldowns must not reset by leaving and coming back).
 */
export async function deactivateOwnProfile(pool, userId) {
  return withTransaction(pool, async client => {
    const profile = await client.query("SELECT user_id FROM student_profiles WHERE user_id = $1 FOR UPDATE", [userId]);
    if (!profile.rowCount) return { deleted: false };
    await client.query(
      "DELETE FROM student_connections WHERE (user_low = $1 OR user_high = $1) AND status IN ('pending', 'accepted')", [userId]);
    await client.query("DELETE FROM student_presence WHERE user_id = $1", [userId]);
    await deleteSocialNotifications(client, { actorId: userId });
    await client.query("DELETE FROM notifications WHERE user_id = $1 AND type LIKE 'social_%'", [userId]);
    await client.query("DELETE FROM student_profiles WHERE user_id = $1", [userId]);
    return { deleted: true };
  });
}
