// =====================================================
// ATTACH USER PROFILE MIDDLEWARE
// Runs after requireAuth. Fetches the full user profile
// from the users table and attaches it to req.userProfile
// so EJS templates can pre-populate all user-specific
// DOM elements server-side.
// =====================================================
import pool from "../config/db.js";
import { incompleteLearner } from "../utils/learnerProfile.js";
import { safeReturnPath } from "../utils/returnPath.js";
import { avatarChoicesReady, socialFlags, socialSchemaReady } from "../services/social/flags.js";
import { ownAvatarSummary } from "../services/social/profiles.js";
import { ownPersonalAvatar } from "../services/social/personal-avatars.js";
import { learningFeatureFor, learningReady, practiceEnabledFor, xpReadySafe } from "../services/learning/flags.js";
import { achievementsReadySafe } from "../services/learning/achievements.js";

/**
 * Camarades state for server-rendered pages: null unless the feature is enabled for THIS student
 * (flag, pilot list, student role, schema ready). { enabled: true, me: { displayName, avatar } | null }.
 * Never throws: a social failure must not affect page access.
 */
async function socialSummary(user) {
  const flags = socialFlags();
  if (!flags.social || user.role !== "user") return null;
  if (flags.pilotUserIds && !flags.pilotUserIds.has(String(user.id).toLowerCase())) return null;
  try {
    if (!(await socialSchemaReady(pool))) return null;
    return { enabled: true, me: await ownAvatarSummary(pool, user.id) };
  } catch (error) {
    console.warn("[attachUserProfile] Social summary unavailable:", error.code || error.name);
    return null;
  }
}

/**
 * Private personal avatar (SOCIAL_AVATARS_ENABLED, independent of Camarades): null unless the flag is on, the account
 * is a student and migration 202611300001 is applied. { enabled: true, avatar, avatarId }. Never throws.
 */
async function avatarSummary(user) {
  if (!socialFlags().avatars || user.role !== "user") return null;
  try {
    if (!(await avatarChoicesReady(pool))) return null;
    const own = await ownPersonalAvatar(pool, user.id);
    return own ? { enabled: true, ...own } : null;
  } catch (error) {
    console.warn("[attachUserProfile] Avatar summary unavailable:", error.code || error.name);
    return null;
  }
}

function buildProfile(authUser, dbRow) {
  const full_name = dbRow?.name || authUser?.name || "";
  const firstName = full_name ? full_name.split(" ")[0] : "";
  const initial = full_name
    ? full_name.charAt(0).toUpperCase()
    : (authUser?.email ?? "U").charAt(0).toUpperCase();

  return {
    id: authUser.id,
    email: authUser.email ?? "",
    full_name,
    firstName,
    initial,
    phone: dbRow?.phone || "",
    user_class: dbRow?.class || "",
    user_branch: dbRow?.branch || "",
    faculty: Boolean(dbRow?.faculty_program_code), // « À la faculté »: a saved licence
    balance: parseFloat(dbRow?.balance ?? 0).toFixed(2),
    // Only a confirmed « false » shows the « Confirme ton e-mail » banner (unknown = no banner).
    emailVerified: dbRow?.email_verified !== false,
    _raw: dbRow ?? null,
  };
}

export async function attachUserProfile(req, res, next) {
  // Personalized HTML (name, balance, avatar, feature flags): never stored by the browser's HTTP/back-forward cache,
  // Cloudflare or any other shared cache, so a deploy or a flag change is visible on the next page load.
  res.set("Cache-Control", "private, no-store");
  if (!req.user) {
    req.userProfile = buildProfile({ id: "", email: "" }, null);
    return next();
  }

  try {
    const result = await pool.query(
      `SELECT name, role, phone, class, branch, balance, email_verified, to_jsonb(users)->>'deactivated_at' AS deactivated_at,
              to_jsonb(users)->>'faculty_program_code' AS faculty_program_code
       FROM users WHERE id = $1`,
      [req.user.id]
    );

    // A deactivated account loses page access at once, without waiting for its access token to expire.
    if (result.rows[0]?.deactivated_at) {
      res.clearCookie("synta_access", { path: "/" });
      res.clearCookie("synta_refresh", { path: "/" });
      return res.redirect("/login");
    }

    if (!result.rows[0]) return res.sendStatus(401);
    if (incompleteLearner(result.rows[0])) {
      const target = safeReturnPath(req.originalUrl);
      return res.redirect('/auth/complete-profile' + (target ? '?next=' + encodeURIComponent(target) : ''));
    }
    req.userProfile = buildProfile(req.user, result.rows[0]);
    [req.userProfile.social, req.userProfile.avatars] = await Promise.all([socialSummary(req.user), avatarSummary(req.user)]);
    // « Entraînement » sidebar entry: practice flag on for this student AND the learning tables exist (no query when off).
    req.userProfile.learning = practiceEnabledFor(req.user) ? await learningReady(pool).catch(() => false) : false;
    // XP UI (Phase 2): XP flag on for this student (pilot list applies) AND the Phase 2 tables exist. Private to the student.
    req.userProfile.xp = learningFeatureFor(req.user, "xp") ? await xpReadySafe(pool) : false;
    // Header XP + streak indicators and « Mes succès » (Phase 3D): XP on AND migration 202612090001 applied.
    req.userProfile.progression = req.userProfile.xp ? await achievementsReadySafe(pool) : false;
  } catch (err) {
    console.warn("[attachUserProfile] Failed to fetch profile:", err.message);
    return res.status(503).send("Profil temporairement indisponible. Réessaie dans un instant.");
  }

  return next();
}
