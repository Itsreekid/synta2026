// =====================================================
// LEARNING ENGINE — feature flags and schema readiness
//   LEARNING_STUDIO_ENABLED=true     admin Learning Studio API + pages (/api/admin/learning/*)
//   LEARNING_PRACTICE_ENABLED=true   student practice API + /app/entrainement
//   LEARNING_PILOT_USER_IDS=uuid,…   optional: only these students see practice
// Both flags off (default) = no engine route, page, sidebar entry or query runs. Disabled routes answer 404 like an
// unknown URL; enabled routes answer 503 until migration 202612060003_learning_core.sql is applied.
// =====================================================
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const truthy = value => ["1", "true", "yes", "on"].includes(String(value ?? "").trim().toLowerCase());

export function learningFlags(env = process.env) {
  const pilot = String(env.LEARNING_PILOT_USER_IDS || "").split(",").map(id => id.trim().toLowerCase()).filter(id => UUID.test(id));
  return { studio: truthy(env.LEARNING_STUDIO_ENABLED), practice: truthy(env.LEARNING_PRACTICE_ENABLED), pilotUserIds: pilot.length ? new Set(pilot) : null };
}

/** Practice is visible to this account: flag on, student role, and in the pilot list when one is set. */
export function practiceEnabledFor(user, env = process.env) {
  const flags = learningFlags(env);
  if (!flags.practice || !user || user.role !== "user") return false;
  return !flags.pilotUserIds || flags.pilotUserIds.has(String(user.id).toLowerCase());
}

const TABLES = ["learning_programmes", "learning_programme_levels", "learning_programme_audiences", "learning_programme_memberships",
  "learning_competencies", "learning_programme_competencies", "learning_activities", "learning_activity_versions",
  "learning_activity_audiences", "learning_activity_competencies", "learning_activity_programmes", "learning_activity_courses",
  "learning_attempts", "learning_events"];

let readiness = null;
/** True once the learning core migration is applied. Cached; a negative answer is re-probed on the next call. */
export function learningReady(db) {
  readiness ??= db.query(
    `SELECT bool_and(to_regclass(name) IS NOT NULL) AS ready FROM unnest($1::text[]) AS t(name)`, [TABLES]
  ).then(result => {
    const ready = result.rows[0]?.ready === true;
    if (!ready) readiness = null;
    return ready;
  }).catch(error => { readiness = null; throw error; });
  return readiness;
}
export function resetLearningCache() { readiness = null; }

const NOT_FOUND = { success: false, error: "Route not found" };
const NOT_READY = { success: false, error: "Le moteur d'apprentissage sera disponible après sa migration." };

/** Route guard: 404 while the flag is off, 503 until the tables exist. */
export function learningGuard(db, flag) {
  return async (req, res, next) => {
    if (!learningFlags()[flag]) return res.status(404).json(NOT_FOUND);
    try {
      if (!(await learningReady(db))) return res.status(503).json(NOT_READY);
    } catch (error) {
      console.error("[learning] readiness check failed:", error.code ?? error.name);
      return res.status(503).json(NOT_READY);
    }
    return next();
  };
}
