// =====================================================
// LEARNING ENGINE — achievements (« Mes succès ») and the learning streak (Phase 3D)
// Reads only evidence that already exists: server-graded practice attempts and « activity.solved » events, passed
// mini-défis, verified video lessons, the XP total (level and rank) and Quiz du jour computed by the hub. It writes three
// small tables (migration 202612090001): learning_days, user_achievements, learning_progress_state.
// No XP, currency or reward is attached to anything here, and nothing is shown to other students.
//
// Verification: « First Code » is a personal milestone checked in the browser (code_challenge attempts, verification
// 'browser'); it is stored as such and is never used by a verified achievement or the streak. Every other achievement
// and every streak day comes from server-side evidence.
// Same rules for free and premium students; nothing depends on the class, the subscription or a subject, so a change of
// class or offer keeps every achievement and day.
// Visible with the XP feature (LEARNING_XP_ENABLED + pilot list) once the tables exist; never breaks a learning action
// (every write runs inside a savepoint of the caller's transaction).
// =====================================================
import { inTransaction } from "./common.js";
import { learningFeatureFor } from "./flags.js";
import { QUIZ_TIMEZONE, tunisDay } from "./practice-modes.js";
import { loadXpConfig, progressFor } from "./xp.js";

/** Raise when an achievement or a qualifying source is added: history is then reconciled again, quietly. */
// 2 (launch XP economy, migration 202612100001): the new level curve and the credited discovery bonuses may reach
// « Apprentissage rapide » or « Élite Synta » without any new action — stored as already seen, never celebrated.
// Version 2 applies only once that migration is in (its discovery setting exists), so code deployed first cannot use
// up the reconciliation before the curve changes.
export const RECONCILE_VERSION = 2;
async function reconcileTarget(db) {
  return (await loadXpConfig(db)).discovery ? RECONCILE_VERSION : 1;
}
const LEGEND_RANK = "legend";

// Order = display order. `metric` names the evidence; `goal` the value to reach (rank: the level where Légende starts).
// « Complete Course », « Course Master » and « Helper » are not listed: no trustworthy evidence exists for them yet.
export const ACHIEVEMENTS = Object.freeze([
  { key: "first_code", art: "first-code", metric: "firstCode", goal: 1, verification: "browser",
    title: "Premier code", condition: "Réussis ton premier défi de code dans Code Pratique.",
    message: "Ton programme a passé tous ses tests. C’est le début d’une belle aventure !" },
  { key: "goal_achiever", art: "goal-achiever", metric: "solved", goal: 10, verification: "server",
    title: "Objectif atteint", condition: "Réussis 10 exercices différents dans Entraînement.",
    message: "10 exercices réussis : ta régularité paie." },
  { key: "study_pro", art: "study-pro", metric: "solved", goal: 25, verification: "server",
    title: "Pro de l’entraînement", condition: "Réussis 25 exercices différents dans Entraînement.",
    message: "25 exercices réussis. Tu travailles comme un pro !" },
  { key: "fast_learner", art: "fast-learner", metric: "level", goal: 5, verification: "server",
    title: "Apprentissage rapide", condition: "Atteins le niveau 5.",
    message: "Niveau 5 atteint. Continue sur ta lancée !" },
  { key: "top_performer", art: "top-performer", metric: "dailyPerfect", goal: 1, verification: "server",
    title: "Sans faute", condition: "Réponds juste du premier coup à toutes les questions d’un Quiz du jour.",
    message: "Un Quiz du jour sans aucune erreur. Bravo !" },
  { key: "seven_day_streak", art: "seven-day-streak", metric: "streak", goal: 7, verification: "server",
    title: "Série de 7 jours", condition: "Apprends 7 jours d’affilée.",
    message: "7 jours d’apprentissage d’affilée. Quelle constance !" },
  { key: "synta_elite", art: "synta-elite", metric: "rank", goal: null, verification: "server",
    title: "Élite Synta", condition: "Atteins le rang Légende.",
    message: "Tu as atteint le rang Légende. Respect !" },
]);
const BY_KEY = new Map(ACHIEVEMENTS.map(item => [item.key, item]));
export const achievementArt = (item, size) => `/source/gamification/achievement-${item.art}-${size}.webp`;

// Souvenir badges of a season (services/new-year-gift.js): kept for life, one per year. They can no longer be earned once
// the season is over, so only the students who have them see them, and they count in both numbers of « x sur y ».
const SEASONAL = /^new_year_(20\d\d)$/;
// Years with their own artwork (achievement-new-year-<year>-96/192/320.webp); any other year uses achievement-new-year.
const YEAR_ART = new Set(["2027"]);
function seasonalItem(key) {
  const year = SEASONAL.exec(key)?.[1];
  return year ? { key, art: YEAR_ART.has(year) ? "new-year-" + year : "new-year", verification: "server", title: `Nouvel An ${year}`,
    condition: `Ouvre ton cadeau du Nouvel An ${year}.`, message: `Tu as fêté l’arrivée de ${year} avec Synta. Ce badge reste à toi.` } : null;
}
export const seasonalAchievement = key => ({ ...publicAchievement(seasonalItem(key)), artSmall: achievementArt(seasonalItem(key), 96) });
const earnedSeasonal = rows => rows.filter(row => SEASONAL.test(row.achievement_key));

// ── Readiness (same caching as flags.js: a negative answer is re-probed on the next call) ──────────────────────
const TABLES = ["learning_days", "user_achievements", "learning_progress_state"];
let readiness = null;
export function achievementsReady(db) {
  readiness ??= db.query(`SELECT bool_and(to_regclass(name) IS NOT NULL) AS ready FROM unnest($1::text[]) AS t(name)`, [TABLES])
    .then(result => {
      const ready = result.rows[0]?.ready === true;
      if (!ready) readiness = null;
      return ready;
    }).catch(error => { readiness = null; throw error; });
  return readiness;
}
export async function achievementsReadySafe(db) {
  try { return await achievementsReady(db); } catch { return false; }
}
export function resetAchievementsCache() { readiness = null; }

/** Achievements and streak are on for this account: XP feature (flag, role, pilot list) and the tables exist. */
export async function progressionEnabledFor(db, user) {
  return learningFeatureFor(user, "xp") && achievementsReadySafe(db);
}

// ── Streak (pure) ──────────────────────────────────────────────────────────────────────────────────────────────
const DAY_MS = 86400000;
const dayNumber = key => Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10)) / DAY_MS;
const dayKey = number => new Date(number * DAY_MS).toISOString().slice(0, 10);

/**
 * Streak from the qualifying days ('YYYY-MM-DD', any order) and today's Tunis day. The streak stays alive all day when
 * yesterday qualified: it only drops to 0 once a whole day has passed without learning. `recent` = the last 7 days.
 */
export function streakFrom(days, today) {
  const set = new Set(days.map(dayNumber));
  const todayNumber = dayNumber(today);
  const learnedToday = set.has(todayNumber);
  let current = 0;
  for (let day = learnedToday ? todayNumber : todayNumber - 1; set.has(day); day -= 1) current += 1;
  let longest = 0, run = 0, previous = null;
  for (const day of [...set].sort((a, b) => a - b)) {
    run = previous !== null && day === previous + 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = day;
  }
  const recent = [];
  for (let offset = 6; offset >= 0; offset -= 1) recent.push({ day: dayKey(todayNumber - offset), done: set.has(todayNumber - offset) });
  return { current, longest, learnedToday, recent };
}

async function loadDays(db, userId) {
  const { rows } = await db.query("SELECT day::text AS day FROM learning_days WHERE user_id = $1 ORDER BY day", [userId]);
  return rows.map(row => row.day);
}

/** Today (Africa/Tunis) counts as a learning day. Idempotent: one row per student and date. */
async function recordLearningDay(client, userId, now) {
  await client.query("INSERT INTO learning_days (user_id, day) VALUES ($1, $2::date) ON CONFLICT DO NOTHING", [userId, tunisDay(now).key]);
}

// ── Achievements ───────────────────────────────────────────────────────────────────────────────────────────────
/** The evidence values the pending achievements need (only those, each one indexed query on the student's rows). */
async function metricsFor(db, userId, needed, { now, dailyPerfect }) {
  const values = { dailyPerfect: dailyPerfect ? 1 : 0 };
  if (needed.has("solved")) {
    const { rows: [row] } = await db.query(
      "SELECT COUNT(*)::int AS count FROM learning_events WHERE user_id = $1 AND event_type = 'activity.solved' AND verification = 'server'", [userId]);
    values.solved = row.count;
  }
  if (needed.has("firstCode")) {
    const { rows: [row] } = await db.query(
      `SELECT EXISTS (SELECT 1 FROM learning_attempts t JOIN learning_activities a ON a.id = t.activity_id
         WHERE t.user_id = $1 AND t.status = 'submitted' AND t.is_correct AND t.verification = 'browser' AND a.type = 'code_challenge') AS ok`, [userId]);
    values.firstCode = row.ok ? 1 : 0;
  }
  if (needed.has("level") || needed.has("rank")) {
    const config = await loadXpConfig(db);
    const { rows: [totals] } = await db.query("SELECT total FROM user_xp_totals WHERE user_id = $1", [userId]);
    const progress = progressFor(Number(totals?.total ?? 0), config);
    values.level = progress.level;
    values.legendLevel = config.ranks.find(rank => rank.key === LEGEND_RANK)?.first_level ?? null;
    values.rank = progress.rank?.key === LEGEND_RANK || (values.legendLevel !== null && progress.level >= values.legendLevel) ? 1 : 0;
  }
  if (needed.has("streak")) values.streak = streakFrom(await loadDays(db, userId), tunisDay(now).key).longest;
  return values;
}
const reached = (item, values) => (item.metric === "rank" || item.metric === "firstCode" || item.metric === "dailyPerfect"
  ? values[item.metric] === 1 : (values[item.metric] ?? 0) >= item.goal);

/** Unlocks every achievement whose evidence is met; returns the keys added now. `seen` stores them as already celebrated. */
async function evaluateAchievements(client, userId, { now, dailyPerfect = false, seen = false }) {
  const { rows } = await client.query("SELECT achievement_key FROM user_achievements WHERE user_id = $1", [userId]);
  const earned = new Set(rows.map(row => row.achievement_key));
  const pending = ACHIEVEMENTS.filter(item => !earned.has(item.key));
  if (!pending.length) return [];
  const values = await metricsFor(client, userId, new Set(pending.map(item => item.metric)), { now, dailyPerfect });
  const unlocked = [];
  for (const item of pending) {
    if (!reached(item, values)) continue;
    const { rows: [row] } = await client.query(
      `INSERT INTO user_achievements (user_id, achievement_key, verification, seen_at) VALUES ($1, $2, $3, CASE WHEN $4 THEN NOW() END)
       ON CONFLICT (user_id, achievement_key) DO NOTHING RETURNING achievement_key`,
      [userId, item.key, item.verification, seen]);
    if (row) unlocked.push(item.key);
  }
  return unlocked;
}

/**
 * One-time (per RECONCILE_VERSION) credit of earlier history: qualifying days from the existing records, then every
 * achievement already deserved, stored as seen so no old celebration pops up. Concurrent runs are harmless (upserts).
 */
async function ensureReconciled(client, userId, now) {
  const target = await reconcileTarget(client);
  const { rows: [state] } = await client.query("SELECT reconciled_version FROM learning_progress_state WHERE user_id = $1", [userId]);
  if (state && state.reconciled_version >= target) return false;
  await client.query(
    `INSERT INTO learning_days (user_id, day)
     SELECT $1, day FROM (
       SELECT (occurred_at AT TIME ZONE $2)::date AS day FROM learning_events
         WHERE user_id = $1 AND event_type IN ('activity.solved', 'quiz.passed', 'lesson.completed')
       UNION SELECT (submitted_at AT TIME ZONE $2)::date FROM learning_attempts
         WHERE user_id = $1 AND status = 'submitted' AND verification = 'server' AND is_correct
       UNION SELECT (finished_at AT TIME ZONE $2)::date FROM lesson_quiz_attempts WHERE user_id = $1 AND passed
     ) history ON CONFLICT DO NOTHING`,
    [userId, QUIZ_TIMEZONE]);
  await evaluateAchievements(client, userId, { now, seen: true });
  await client.query(
    `INSERT INTO learning_progress_state (user_id, reconciled_version) VALUES ($1, $2)
     ON CONFLICT (user_id) DO UPDATE SET reconciled_version = GREATEST(learning_progress_state.reconciled_version, EXCLUDED.reconciled_version), updated_at = NOW()`,
    [userId, target]);
  return true;
}

/**
 * Call inside the transaction of a learning action, after its event/XP: records today as a learning day when the action
 * qualifies (server-graded success, passed mini-défi, verified lesson, completed Quiz du jour) and unlocks what is now
 * deserved. Browser-checked code passes `qualifies: false`. Never throws: a failure only skips the progression.
 */
export async function recordProgress(client, user, { qualifies = true, dailyPerfect = false, now = new Date() } = {}) {
  if (!(await progressionEnabledFor(client, user))) return null;
  await client.query("SAVEPOINT learning_progress");
  try {
    await ensureReconciled(client, user.id, now);
    if (qualifies) await recordLearningDay(client, user.id, now);
    const unlocked = await evaluateAchievements(client, user.id, { now, dailyPerfect });
    await client.query("RELEASE SAVEPOINT learning_progress");
    return unlocked;
  } catch (error) {
    await client.query("ROLLBACK TO SAVEPOINT learning_progress").catch(() => {});
    console.error("[learning] progression skipped:", error.code ?? error.name);
    return null;
  }
}

/** Same, for callers without a transaction (the hub's Quiz du jour check). */
export async function recordProgressNow(db, user, options) {
  if (!(await progressionEnabledFor(db, user))) return null;
  return inTransaction(db, client => recordProgress(client, user, options));
}

// ── Student reads ──────────────────────────────────────────────────────────────────────────────────────────────
/** Reads open a transaction only for the one-time reconciliation; afterwards it is a single primary-key lookup. */
async function reconcileIfNeeded(db, userId, now) {
  const { rows: [state] } = await db.query("SELECT reconciled_version FROM learning_progress_state WHERE user_id = $1", [userId]);
  if (!state || state.reconciled_version < await reconcileTarget(db)) await inTransaction(db, client => ensureReconciled(client, userId, now));
}

function publicAchievement(item, row = null) {
  return { key: item.key, title: item.title, condition: item.condition, message: item.message, personal: item.verification === "browser",
    art: achievementArt(item, 192), artLarge: achievementArt(item, 320), earnedAt: row?.earned_at ?? null };
}

/** For /api/learning/xp/summary: streak and the achievements still to celebrate (oldest first). Reconciles once. */
export async function progressionSummary(db, user, { now = new Date() } = {}) {
  if (!(await progressionEnabledFor(db, user))) return {};
  await reconcileIfNeeded(db, user.id, now);
  const [days, { rows }] = await Promise.all([
    loadDays(db, user.id),
    db.query("SELECT achievement_key, earned_at, seen_at FROM user_achievements WHERE user_id = $1 ORDER BY earned_at, achievement_key", [user.id]),
  ]);
  const known = rows.filter(row => BY_KEY.has(row.achievement_key)), souvenirs = earnedSeasonal(rows).length;
  return {
    streak: streakFrom(days, tunisDay(now).key),
    achievements: {
      earned: known.length + souvenirs, total: ACHIEVEMENTS.length + souvenirs,
      celebrate: known.filter(row => !row.seen_at).map(row => publicAchievement(BY_KEY.get(row.achievement_key), row)),
    },
  };
}

/** Celebrations seen: only the student's own rows, only once. */
export async function markAchievementsSeen(db, userId, keys) {
  const list = Array.isArray(keys) ? keys.filter(key => typeof key === "string" && BY_KEY.has(key)).slice(0, ACHIEVEMENTS.length) : [];
  if (!list.length) return { seen: 0 };
  const { rowCount } = await db.query(
    "UPDATE user_achievements SET seen_at = NOW() WHERE user_id = $1 AND achievement_key = ANY ($2::text[]) AND seen_at IS NULL", [userId, list]);
  return { seen: rowCount };
}

/** « Mes succès »: every active achievement, earned or not, with its condition and progress where it means something. */
export async function achievementCollection(db, user, { now = new Date() } = {}) {
  await reconcileIfNeeded(db, user.id, now);
  const { rows } = await db.query("SELECT achievement_key, earned_at FROM user_achievements WHERE user_id = $1", [user.id]);
  const earned = new Map(rows.map(row => [row.achievement_key, row]));
  const values = await metricsFor(db, user.id, new Set(ACHIEVEMENTS.filter(item => !earned.has(item.key)).map(item => item.metric)), { now, dailyPerfect: false });
  const items = ACHIEVEMENTS.map(item => {
    const row = earned.get(item.key);
    const goal = item.metric === "rank" ? values.legendLevel : item.goal;
    const value = item.metric === "rank" ? values.level : values[item.metric];
    // Progress only for counted goals (exercises, level, days); a one-time event has none.
    const progress = !row && goal > 1 && Number.isInteger(value) ? { value: Math.min(value, goal), goal } : null;
    return { ...publicAchievement(item, row), earned: Boolean(row), progress };
  });
  const souvenirs = earnedSeasonal(rows).map(row => ({ ...publicAchievement(seasonalItem(row.achievement_key), row), earned: true, progress: null }));
  return { items: [...items, ...souvenirs], earned: rows.filter(row => BY_KEY.has(row.achievement_key)).length + souvenirs.length,
    total: ACHIEVEMENTS.length + souvenirs.length };
}
