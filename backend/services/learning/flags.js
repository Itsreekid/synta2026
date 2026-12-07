// =====================================================
// LEARNING ENGINE — feature flags and schema readiness
//   LEARNING_STUDIO_ENABLED=true     admin Learning Studio API + pages (/api/admin/learning/*)
//   LEARNING_PRACTICE_ENABLED=true   student practice API + /app/entrainement
//   LEARNING_PILOT_USER_IDS=uuid,…   optional: only these students see practice
// Both flags off (default) = no engine route, page, sidebar entry or query runs. Disabled routes answer 404 like an
// unknown URL; enabled routes answer 503 until migration 202612060003_learning_core.sql is applied.
// Phase 2 (each off by default, independent, the pilot list applies; tables of 202612070001_learning_xp.sql required):
//   LEARNING_XP_ENABLED=true            XP awards, levels/ranks, the student XP UI and history
//   LEARNING_QUIZ_SERVER_GRADING=true   lesson mini-défis graded by the server, answers removed from lesson payloads
//   LEARNING_LESSON_EVIDENCE=true       played-segment evidence on video lessons → « lesson.completed » events
//   LEARNING_PRACTICE_XP_ENABLED=true   browser-reported coding XP (no source yet; keep off)
//   LEARNING_XP_ALL_STUDENTS=true       general availability. Phase 2 features need a non-empty LEARNING_PILOT_USER_IDS
//                                       or this explicit flag: an empty pilot list alone never turns them on for everyone.
// =====================================================
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const truthy = value => ["1", "true", "yes", "on"].includes(String(value ?? "").trim().toLowerCase());

export function learningFlags(env = process.env) {
  const pilot = String(env.LEARNING_PILOT_USER_IDS || "").split(",").map(id => id.trim().toLowerCase()).filter(id => UUID.test(id));
  return {
    studio: truthy(env.LEARNING_STUDIO_ENABLED), practice: truthy(env.LEARNING_PRACTICE_ENABLED),
    xp: truthy(env.LEARNING_XP_ENABLED), quizServerGrading: truthy(env.LEARNING_QUIZ_SERVER_GRADING),
    lessonEvidence: truthy(env.LEARNING_LESSON_EVIDENCE), practiceXp: truthy(env.LEARNING_PRACTICE_XP_ENABLED),
    xpAllStudents: truthy(env.LEARNING_XP_ALL_STUDENTS),
    pilotUserIds: pilot.length ? new Set(pilot) : null,
  };
}

const PHASE2_FEATURES = new Set(["xp", "quizServerGrading", "lessonEvidence", "practiceXp"]);

/**
 * A student-facing learning feature is on for this account: flag on, student role, and in the pilot list when one is set.
 * Phase 2 features with no pilot list also need LEARNING_XP_ALL_STUDENTS (an empty list is never an implicit « everyone »).
 */
export function learningFeatureFor(user, flag, env = process.env) {
  const flags = learningFlags(env);
  if (!flags[flag] || !user || user.role !== "user") return false;
  if (flags.pilotUserIds) return flags.pilotUserIds.has(String(user.id).toLowerCase());
  return !PHASE2_FEATURES.has(flag) || flags.xpAllStudents;
}

/** Practice is visible to this account: flag on, student role, and in the pilot list when one is set. */
export function practiceEnabledFor(user, env = process.env) {
  return learningFeatureFor(user, "practice", env);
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
const XP_TABLES = ["xp_settings", "xp_rules", "xp_levels", "xp_ranks", "xp_ledger", "user_xp_totals", "xp_period_counters",
  "lesson_quiz_attempts", "lesson_watch_coverage"];
let xpReadiness = null;
/** True once the Phase 2 migration (202612070001_learning_xp.sql) is applied, on top of the core. Same caching as learningReady. */
export function xpReady(db) {
  xpReadiness ??= db.query(
    `SELECT bool_and(to_regclass(name) IS NOT NULL) AS ready FROM unnest($1::text[]) AS t(name)`, [[...TABLES, ...XP_TABLES]]
  ).then(result => {
    const ready = result.rows[0]?.ready === true;
    if (!ready) xpReadiness = null;
    return ready;
  }).catch(error => { xpReadiness = null; throw error; });
  return xpReadiness;
}
/** Never throws: a failed probe counts as « not ready » (callers fall back to the legacy behaviour). */
export async function xpReadySafe(db) {
  try { return await xpReady(db); } catch { return false; }
}

export function resetLearningCache() { readiness = null; xpReadiness = null; }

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
