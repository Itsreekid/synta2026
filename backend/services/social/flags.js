// =====================================================
// STUDENT SOCIAL FEATURE FLAGS + SCHEMA READINESS
// Everything is OFF by default. Disabled routes answer exactly like an unknown route (404),
// so the feature is invisible until it is deliberately switched on.
//
//   SOCIAL_ENABLED=true                 student /api/social/* routes
//   SOCIAL_PRODUCTION_ACK=legal-review-complete
//                                       additionally required when NODE_ENV=production (D-5)
//   SOCIAL_PILOT_USER_IDS=uuid,uuid     optional: only these students may use /api/social/*
//   SOCIAL_AVATAR_ADMIN_ENABLED=true    admin avatar catalog management (independent of SOCIAL_ENABLED)
//   SOCIAL_MODERATION_ENABLED=true      admin moderation endpoints (defaults to SOCIAL_ENABLED)
//   SOCIAL_AVATARS_ENABLED=true         private personal avatar choice for students (/api/avatars/*). Independent of
//                                       SOCIAL_ENABLED and of the Camarades legal acknowledgment: no username, no
//                                       profile, nothing visible to other students.
// =====================================================

const PRODUCTION_ACK = "legal-review-complete";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let warnedProductionGate = false;

const truthy = value => /^(1|true|yes|on)$/i.test(String(value || "").trim());

/**
 * Restricted hosted test tier (synthetic accounts only). It never stands in for the legal acknowledgment: it applies only
 * to an instance that declares SYNTA_DEPLOYMENT=staging, whose DATABASE_URL database name contains "staging", and
 * whose SOCIAL_PILOT_USER_IDS list is non-empty (only those accounts can use the features). The production instance
 * meets none of these conditions, so its gate (SOCIAL_PRODUCTION_ACK) is unchanged.
 */
export function stagingTierAllowed(env = process.env) {
  if (env.SYNTA_DEPLOYMENT !== "staging") return false;
  let database = "";
  try { database = decodeURIComponent(new URL(env.DATABASE_URL).pathname.slice(1)); } catch { return false; }
  const pilot = String(env.SOCIAL_PILOT_USER_IDS || "").split(",").map(id => id.trim()).filter(id => UUID.test(id));
  return /staging/i.test(database) && pilot.length > 0;
}

export function socialFlags(env = process.env) {
  const requested = truthy(env.SOCIAL_ENABLED);
  const productionBlocked = requested && env.NODE_ENV === "production" && env.SOCIAL_PRODUCTION_ACK !== PRODUCTION_ACK
    && !stagingTierAllowed(env);
  if (productionBlocked && !warnedProductionGate) {
    warnedProductionGate = true;
    console.warn("[social] SOCIAL_ENABLED ignored in production: SOCIAL_PRODUCTION_ACK is not set (legal review pending).");
  }
  const social = requested && !productionBlocked;
  const pilot = String(env.SOCIAL_PILOT_USER_IDS || "").split(",").map(id => id.trim().toLowerCase()).filter(id => UUID.test(id));
  const moderationSetting = env.SOCIAL_MODERATION_ENABLED;
  return {
    social,
    pilotUserIds: pilot.length ? new Set(pilot) : null,
    avatarAdmin: truthy(env.SOCIAL_AVATAR_ADMIN_ENABLED),
    avatars: truthy(env.SOCIAL_AVATARS_ENABLED),
    moderation: moderationSetting === undefined || moderationSetting === "" ? social : truthy(moderationSetting),
  };
}

const REQUIRED_TABLES = ["admin_audit_log", "avatar_catalog", "student_profiles", "student_connections",
  "student_blocks", "student_presence", "student_reports", "rate_limit_counters"];
let readiness = null;

/** True when both held social migrations are applied. Cached; a failure is retried on the next call. */
export function socialSchemaReady(db) {
  readiness ??= db.query(
    `SELECT (SELECT COUNT(*)::int FROM unnest($1::text[]) AS t(name) WHERE to_regclass(t.name) IS NOT NULL) AS tables,
            EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema()
                    AND table_name = 'notifications' AND column_name = 'social_actor_id') AS actor_column`,
    [REQUIRED_TABLES]
  ).then(result => {
    const ready = result.rows[0]?.tables === REQUIRED_TABLES.length && result.rows[0]?.actor_column === true;
    if (!ready) readiness = null; // re-probe later: the migration may be applied without a restart
    return ready;
  }).catch(error => { readiness = null; throw error; });
  return readiness;
}

let choicesReadiness = null;

/** True when the personal avatar migration (202611300001: avatar_catalog + student_avatar_choices) is applied. */
export function avatarChoicesReady(db) {
  choicesReadiness ??= db.query(
    "SELECT to_regclass('avatar_catalog') IS NOT NULL AND to_regclass('student_avatar_choices') IS NOT NULL AS ready"
  ).then(result => {
    const ready = result.rows[0]?.ready === true;
    if (!ready) choicesReadiness = null;
    return ready;
  }).catch(error => { choicesReadiness = null; throw error; });
  return choicesReadiness;
}

export function resetSocialSchemaCache() {
  readiness = null;
  choicesReadiness = null;
}

/** Guard for /api/avatars/* (mounted BEFORE auth): 404 while SOCIAL_AVATARS_ENABLED is off, 503 before the migration. */
export function avatarGate(db) {
  return async (req, res, next) => {
    if (!socialFlags().avatars) return notFound(res);
    try {
      if (!(await avatarChoicesReady(db))) {
        return res.status(503).json({ error: "Fonction indisponible pour le moment.", code: "AVATARS_NOT_READY" });
      }
    } catch (error) {
      console.error("[avatars] Schema check failed:", error.code || error.name);
      return res.status(503).json({ error: "Service momentanément indisponible. Réessaie.", code: "AVATARS_UNAVAILABLE" });
    }
    res.set("Cache-Control", "private, no-store");
    return next();
  };
}

function notFound(res) {
  return res.status(404).json({ error: "Route not found" });
}

/**
 * Pilot allowlist (runs AFTER auth). Students outside the list see the feature as absent.
 */
export function socialPilotGate(req, res, next) {
  const { pilotUserIds } = socialFlags();
  if (pilotUserIds && !pilotUserIds.has(String(req.user?.id || "").toLowerCase())) return notFound(res);
  return next();
}

/**
 * Express guard, mounted BEFORE auth so a disabled feature is a plain 404 even for anonymous callers.
 * feature: "social" | "avatarAdmin" | "moderation".
 */
export function socialGate(db, feature) {
  return async (req, res, next) => {
    if (!socialFlags()[feature]) return notFound(res);
    try {
      if (!(await socialSchemaReady(db))) {
        return res.status(503).json({ error: "Fonction indisponible pour le moment.", code: "SOCIAL_NOT_READY" });
      }
    } catch (error) {
      console.error("[social] Schema check failed:", error.code || error.name);
      return res.status(503).json({ error: "Service momentanément indisponible. Réessaie.", code: "SOCIAL_UNAVAILABLE" });
    }
    res.set("Cache-Control", "private, no-store");
    return next();
  };
}
