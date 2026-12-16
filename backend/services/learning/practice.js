// =====================================================
// LEARNING ENGINE — student practice (« Entraînement »)
// Programmes: academic ones are followed automatically by matching students; independent ones after « Rejoindre ».
// Attempts: the server validates the context (programme followed + activity linked + audience + premium access) at
// start AND at submit, pins the published version, grades on the server and stores every submission (academic
// history). The first correct server-verified submission of an activity — whatever the programme — records one
// « activity.solved » learning event (reward eligibility, deduplicated per student and activity).
// Phase 2: the event carries a snapshot of the activity difficulty, and XP is awarded in the same transaction when
// LEARNING_XP_ENABLED is on for the student (services/learning/xp.js).
// Phase 3D: a correct server-graded submission (revision included) marks a learning day and may unlock achievements;
// a passed browser-checked code challenge may only unlock the personal « Premier code » (services/learning/achievements.js).
// =====================================================
import { consumeDurable } from "../social/rate-limits.js";
import { levelLabel } from "../course-catalog.js";
import { CODE_PRATIQUE_TYPES, ResponseShapeError, activityType, evaluationModeOf, gradeResponse, publicActivity, revealCorrection } from "./types/index.js";
import { LearningError, UUID, activityAudienceMatch, conflict, inTransaction, notFound, premiumUnlocked, programmeFollowed, viewerLevel } from "./common.js";
import { awardDiscoveryIfEnabled, awardIfEnabled, mergeAwards } from "./xp.js";
import { learningFeatureFor } from "./flags.js";
import { dailyQuiz, practicePlan, tunisDay } from "./practice-modes.js";
import { progressionEnabledFor, recordProgress, recordProgressNow } from "./achievements.js";

const SUBMIT_LIMIT = { limit: 60, windowSeconds: 300 };
const START_LIMIT = { limit: 120, windowSeconds: 300 };
const MAX_RESPONSE_BYTES = 16384;

let rateLimitTable = null;
async function rateLimit(client, bucket, limits) {
  rateLimitTable ??= client.query("SELECT to_regclass('rate_limit_counters') IS NOT NULL AS ok").then(r => r.rows[0].ok).catch(() => false);
  if (!(await rateLimitTable)) return;
  try {
    await consumeDurable(client, bucket, limits);
  } catch (error) {
    if (error.status === 429) throw new LearningError(429, "Tu vas trop vite : fais une pause d'une minute puis réessaie.");
    throw error;
  }
}

export async function loadViewer(db, userId) {
  const { rows: [row] } = await db.query("SELECT id, role, class, branch FROM users WHERE id = $1", [userId]);
  if (!row) throw notFound("Compte introuvable.");
  return { id: row.id, role: row.role, ...viewerLevel(row) };
}

// ── Programmes ────────────────────────────────────────────────────────────────────────────────────────────────

// Fixed SQL aliases/parameters only. Recheck the optional migration, never swallow query failures.
export async function releasesReady(db) {
  return (await db.query("SELECT to_regclass('public.learning_releases') IS NOT NULL AS ready")).rows[0].ready;
}
async function released(db, klass, branch) {
  if (!await releasesReady(db)) return 'TRUE';
  return `(NOT EXISTS (SELECT 1 FROM learning_releases r WHERE r.activity_id=ap.activity_id)
    OR EXISTS (SELECT 1 FROM learning_releases r WHERE r.activity_id=ap.activity_id
      AND r.programme_id=ap.programme_id AND r.class=${klass} AND (r.branch='' OR r.branch=${branch})
      AND r.state='scheduled' AND r.release_at <= statement_timestamp()))`;
}
const PROGRAMME_COLUMNS = gate => `p.id, p.slug, p.title, p.description, p.kind, p.content_locale, cc.label AS subject,
  p.subject_category_id AS subject_id, cc.kind AS subject_kind, cc.sort_order AS subject_sort,
  (SELECT COUNT(*)::int FROM learning_activity_programmes ap JOIN learning_activities a ON a.id = ap.activity_id
     WHERE ap.programme_id = p.id AND a.status = 'published' AND a.type <> ALL ('{${CODE_PRATIQUE_TYPES.join(",")}}'::text[])
       AND ${gate} AND ${activityAudienceMatch("a", "$2", "$3")}) AS activity_count,
  (SELECT COUNT(DISTINCT e.source_id)::int FROM learning_events e JOIN learning_activity_programmes ap ON ap.activity_id::text = e.source_id
     WHERE e.user_id = $1 AND e.event_type = 'activity.solved' AND ap.programme_id = p.id AND ${gate}) AS solved_count,
  m.status AS membership_status, ml.label AS membership_level`;

/** « Mes programmes » (followed) and « Découvrir » (independent programmes not joined). */
export async function listStudentProgrammes(db, viewer) {
  const { rows } = await db.query(
    `SELECT ${PROGRAMME_COLUMNS(await released(db, "$2", "$3"))}, ${programmeFollowed("p", "$1", "$2", "$3")} AS followed
     FROM learning_programmes p
     LEFT JOIN course_categories cc ON cc.id = p.subject_category_id
     LEFT JOIN learning_programme_memberships m ON m.programme_id = p.id AND m.user_id = $1
     LEFT JOIN learning_programme_levels ml ON ml.id = m.level_id
     WHERE p.status = 'published'
       AND (${programmeFollowed("p", "$1", "$2", "$3")} OR p.kind = 'independent')
     ORDER BY p.kind, p.sort_order, p.title`,
    [viewer.id, viewer.class, viewer.branch]);
  const shape = ({ followed, membership_status: status, membership_level: level, ...row }) => ({ ...row, level, left: status === "left" });
  return {
    level: viewer.class ? levelLabel({ class: viewer.class, branch: viewer.class === "1ere" ? null : viewer.branch }) : null,
    following: rows.filter(row => row.followed).map(shape),
    discover: rows.filter(row => !row.followed).map(shape),
  };
}

async function programmeForViewer(db, viewer, programmeId) {
  if (!UUID.test(String(programmeId ?? ""))) throw notFound("Programme introuvable.");
  const { rows: [row] } = await db.query(
    `SELECT p.id, p.slug, p.title, p.kind, p.description, ${programmeFollowed("p", "$2", "$3", "$4")} AS followed
     FROM learning_programmes p WHERE p.id = $1 AND p.status = 'published'`,
    [programmeId, viewer.id, viewer.class, viewer.branch]);
  if (!row) throw notFound("Programme introuvable.");
  return row;
}

export async function joinProgramme(db, viewer, programmeId, levelCode = null) {
  const programme = await programmeForViewer(db, viewer, programmeId);
  if (programme.kind !== "independent") throw conflict("Ce programme suit ta classe : il est déjà dans tes programmes.");
  let levelId = null;
  if (levelCode) {
    const { rows: [level] } = await db.query("SELECT id FROM learning_programme_levels WHERE programme_id = $1 AND code = $2", [programme.id, String(levelCode)]);
    if (!level) throw notFound("Niveau introuvable.");
    levelId = level.id;
  }
  // Re-joining reactivates the same row: history and attempts are kept. No enrollment, offer or profile is touched.
  await db.query(
    `INSERT INTO learning_programme_memberships (user_id, programme_id, status, level_id) VALUES ($1, $2, 'active', $3)
     ON CONFLICT (user_id, programme_id) DO UPDATE SET status = 'active', left_at = NULL,
       level_id = COALESCE(EXCLUDED.level_id, learning_programme_memberships.level_id), updated_at = NOW()`,
    [viewer.id, programme.id, levelId]);
  return { joined: true };
}

export async function leaveProgramme(db, viewer, programmeId) {
  const programme = await programmeForViewer(db, viewer, programmeId);
  if (programme.kind !== "independent") throw conflict("Un programme scolaire suit ta classe et ne peut pas être quitté.");
  await db.query(
    `UPDATE learning_programme_memberships SET status = 'left', left_at = NOW(), updated_at = NOW()
     WHERE user_id = $1 AND programme_id = $2 AND status = 'active'`, [viewer.id, programme.id]);
  return { left: true };
}

// ── Activities ────────────────────────────────────────────────────────────────────────────────────────────────

/** Card data only (no content). Locked premium items show metadata and the courses that include them. */
export async function listProgrammeActivities(db, viewer, programmeId) {
  const programme = await programmeForViewer(db, viewer, programmeId);
  if (!programme.followed) throw new LearningError(403, programme.kind === "independent" ? "Rejoins ce programme pour t'entraîner." : "Ce programme n'est pas pour ta classe.");
  const { rows } = await db.query(
    `SELECT a.id, a.type, a.title, a.difficulty, a.estimated_seconds, a.access_level, a.content_locale, a.programming_language,
            l.label AS level, ap.sort_order,
            ${premiumUnlocked("a", "$2")} AS unlocked,
            EXISTS (SELECT 1 FROM learning_events e WHERE e.user_id = $2 AND e.dedupe_key = 'activity.solved:' || a.id::text) AS solved,
            EXISTS (SELECT 1 FROM learning_attempts t WHERE t.user_id = $2 AND t.activity_id = a.id AND t.status = 'submitted') AS attempted,
            COALESCE((SELECT json_agg(c.label ORDER BY c.label) FROM learning_activity_competencies ac
                      JOIN learning_competencies c ON c.id = ac.competency_id WHERE ac.activity_id = a.id AND c.status = 'active'), '[]') AS competencies
     FROM learning_activity_programmes ap
     JOIN learning_activities a ON a.id = ap.activity_id
     LEFT JOIN learning_programme_levels l ON l.id = ap.level_id
     WHERE ap.programme_id = $1 AND a.status = 'published' AND a.type <> ALL ($5::text[]) AND ${activityAudienceMatch("a", "$3", "$4")}
       AND ${await released(db, "$3", "$4")}
     ORDER BY ap.sort_order, a.difficulty, a.title, a.id
     LIMIT 500`,
    [programme.id, viewer.id, viewer.class, viewer.branch, CODE_PRATIQUE_TYPES]);
  return {
    programme: { id: programme.id, slug: programme.slug, title: programme.title, kind: programme.kind, description: programme.description },
    activities: rows.map(({ unlocked, sort_order: _order, ...row }) => ({ ...row, typeLabel: activityType(row.type)?.label ?? row.type, locked: !unlocked })),
  };
}

/**
 * « Entraînement » hub (Phase 3A): the student's programmes plus practice modes built from the activities they can
 * actually see (published programme they follow + published activity + audience). Locked premium activities are
 * counted but never planned (practice-modes.js). One query; no content, no answers.
 */
// The student's eligible activities with their history. Quiz du jour (Phase 3B) reads the existing attempt and event
// records split at the Tunis day boundary ($4, $5): the state before today picks the quiz (stable all day); today's
// practice submissions give its status. Shared by the hub and the completion check after each answer (Phase 3D).
const hubActivitiesSql = gate =>
    `SELECT a.id, a.type, a.title, a.difficulty, a.estimated_seconds, ap.programme_id, ap.sort_order,
            ${premiumUnlocked("a", "$1")} AS unlocked,
            EXISTS (SELECT 1 FROM learning_events e WHERE e.user_id = $1 AND e.dedupe_key = 'activity.solved:' || a.id::text) AS solved,
            EXISTS (SELECT 1 FROM learning_attempts t WHERE t.user_id = $1 AND t.activity_id = a.id AND t.status = 'submitted') AS attempted,
            EXISTS (SELECT 1 FROM learning_events e WHERE e.user_id = $1 AND e.dedupe_key = 'activity.solved:' || a.id::text
                      AND e.occurred_at < $4) AS solved_before,
            (SELECT MAX(t.submitted_at) FROM learning_attempts t WHERE t.user_id = $1 AND t.activity_id = a.id
               AND t.status = 'submitted' AND t.submitted_at < $4) AS last_before,
            (SELECT BOOL_OR(t.is_correct) FROM learning_attempts t WHERE t.user_id = $1 AND t.activity_id = a.id
               AND t.status = 'submitted' AND t.context_type = 'practice' AND t.submitted_at >= $4 AND t.submitted_at < $5) AS correct_today,
            (SELECT t.is_correct FROM learning_attempts t WHERE t.user_id = $1 AND t.activity_id = a.id AND t.status = 'submitted'
               AND t.context_type = 'practice' AND t.submitted_at >= $4 AND t.submitted_at < $5
               ORDER BY t.submitted_at LIMIT 1) AS first_correct_today,
            COALESCE((SELECT json_agg(json_build_object('slug', c.slug, 'label', c.label) ORDER BY c.label) FROM learning_activity_competencies ac
                      JOIN learning_competencies c ON c.id = ac.competency_id WHERE ac.activity_id = a.id AND c.status = 'active'), '[]') AS competencies
     FROM learning_activity_programmes ap
     JOIN learning_programmes p ON p.id = ap.programme_id
     JOIN learning_activities a ON a.id = ap.activity_id
     WHERE p.status = 'published' AND ${programmeFollowed("p", "$1", "$2", "$3")}
       AND a.status = 'published' AND ${gate} AND ${activityAudienceMatch("a", "$2", "$3")}
     ORDER BY p.kind, p.sort_order, p.title, ap.sort_order, a.difficulty, a.title, a.id
     LIMIT 2000`;
const hubRows = async (db, viewer, day) => db.query(hubActivitiesSql(await released(db, "$2", "$3")), [viewer.id, viewer.class, viewer.branch, day.start, day.end]).then(r => r.rows);
const hubCard = (row, programmeOrder) => ({
  id: row.id, programmeId: row.programme_id, programmeOrder, sortOrder: row.sort_order,
  type: row.type, typeLabel: activityType(row.type)?.label ?? row.type, title: row.title, difficulty: row.difficulty,
  estimatedSeconds: row.estimated_seconds, solved: row.solved, attempted: row.attempted, locked: !row.unlocked, competencies: row.competencies,
  solvedBefore: row.solved_before, attemptedBefore: Boolean(row.last_before), lastBefore: row.last_before ? row.last_before.getTime() : null,
  doneToday: row.correct_today !== null, correctToday: row.correct_today === true, firstCorrectToday: row.first_correct_today === true,
});

/**
 * Phase 3D: a completed Quiz du jour is a learning day (and « Sans faute » when every first answer was right), recorded
 * as soon as its last answer is graded, whether or not the student comes back to the hub. Same quiz and rules as the
 * hub (idempotent there too). Pilot students with progression only; never throws.
 */
export async function recordDailyQuizProgress(db, viewer, { now = new Date() } = {}) {
  try {
    // Launch economy: the first completed Quiz du jour also earns its one-time discovery bonus (XP students only).
    if (!learningFeatureFor(viewer, "xp")) return null;
    const progression = await progressionEnabledFor(db, viewer);
    const day = tunisDay(now);
    const cards = new Map();
    for (const row of await hubRows(db, viewer, day)) {
      if (!CODE_PRATIQUE_TYPES.includes(row.type) && !cards.has(row.id)) cards.set(row.id, hubCard(row));
    }
    const quiz = dailyQuiz([...cards.values()], { userId: viewer.id, day: day.key });
    if (quiz?.status !== "completed") return null;
    const xp = await awardDiscoveryIfEnabled(db, viewer, "daily_quiz");
    const unlocked = progression ? await recordProgressNow(db, viewer, { dailyPerfect: quiz.perfect, now }) : null;
    return { unlocked, xp };
  } catch (error) {
    console.error("[learning] daily quiz progress skipped:", error.code ?? error.name);
    return null;
  }
}

export async function practiceHub(db, viewer, { now = new Date() } = {}) {
  const programmes = await listStudentProgrammes(db, viewer);
  const day = tunisDay(now);
  const rows = await hubRows(db, viewer, day);
  // Rows arrive in programme order (same keys as the listing): the first appearance gives each programme its rank.
  const programmeById = new Map(programmes.following.map(programme => [programme.id, programme]));
  const programmeOrder = new Map();
  for (const row of rows) if (!programmeOrder.has(row.programme_id)) programmeOrder.set(row.programme_id, programmeOrder.size);
  const perProgramme = new Map();
  const cards = new Map();
  const challenges = new Map(); // Code Pratique challenges (Phase 3C): counted for the hub entry, never planned here
  for (const row of rows) {
    if (CODE_PRATIQUE_TYPES.includes(row.type)) {
      const owner = programmeById.get(row.programme_id);
      if (!challenges.has(row.id)) challenges.set(row.id, { open: Boolean(row.unlocked), subjectIds: new Set() });
      if (owner?.kind === "academic" && owner.subject_id && owner.subject_kind === "subject") challenges.get(row.id).subjectIds.add(owner.subject_id);
      continue;
    }
    const card = hubCard(row, programmeOrder.get(row.programme_id));
    if (!perProgramme.has(row.programme_id)) perProgramme.set(row.programme_id, { competencies: new Map(), next: null, locked: 0 });
    const summary = perProgramme.get(row.programme_id);
    for (const competency of card.competencies) summary.competencies.set(competency.slug, competency.label);
    if (card.locked) summary.locked += 1;
    else if (!card.solved && !summary.next) summary.next = card.id;
    if (!cards.has(card.id)) cards.set(card.id, { ...card, subjectIds: new Set() }); // an activity in several programmes counts once
    // Matière grouping rule: an activity belongs to the matière of each followed SCHOOL programme that contains it. The
    // activity's own matière field is not used here (it stays an authoring/filter field in the Studio).
    const owner = programmeById.get(row.programme_id);
    if (owner?.kind === "academic" && owner.subject_id && owner.subject_kind === "subject") cards.get(card.id).subjectIds.add(owner.subject_id);
  }
  const decorate = programme => {
    const summary = perProgramme.get(programme.id);
    return { ...programme, competencies: summary ? [...summary.competencies.values()].slice(0, 4) : [], locked_count: summary?.locked ?? 0,
      next_activity_id: summary?.next ?? null };
  };
  const activities = [...cards.values()];
  // Matières (« Matières & formations », kind 'subject') of the followed school programmes that hold at least one
  // activity this student can open. Organisation only: access is still decided per activity (premiumUnlocked).
  const subjects = new Map();
  for (const programme of programmes.following) {
    if (programme.kind !== "academic" || !programme.subject_id || programme.subject_kind !== "subject") continue;
    if (!subjects.has(programme.subject_id)) {
      subjects.set(programme.subject_id, { id: programme.subject_id, label: programme.subject, sort: programme.subject_sort ?? 0, programmeIds: [] });
    }
    subjects.get(programme.subject_id).programmeIds.push(programme.id);
  }
  const codeChallenges = challengeCounts(challenges);
  const quiz = dailyQuiz(activities, { userId: viewer.id, day: day.key });
  // Phase 3D: a completed Quiz du jour is a learning day; all first answers right unlocks « Sans faute ». Idempotent.
  if (quiz?.status === "completed") await recordProgressNow(db, viewer, { dailyPerfect: quiz.perfect, now }).catch(() => null);
  const subjectPlans = [...subjects.values()]
    .map(({ sort, ...subject }) => ({ sort, ...subject, ...practicePlan(activities.filter(card => card.subjectIds.has(subject.id))) }))
    // A matière stays selectable when it only holds code challenges (its entry then leads to Code Pratique).
    .filter(subject => subject.stats.available > 0 || codeChallenges.bySubject[subject.id] > 0)
    .sort((a, b) => (a.sort - b.sort) || a.label.localeCompare(b.label, "fr"))
    .map(({ sort: _sort, ...subject }) => subject);
  return {
    level: programmes.level,
    following: programmes.following.map(decorate),
    discover: programmes.discover,
    subjects: subjectPlans,
    ...practicePlan(activities),
    dailyQuiz: quiz,
    // « Défis de code » entry: how many challenges this student can open, in total and per matière (same grouping rule).
    codeChallenges,
    // Titles and formats for the session player; locked premium activities are listed without content, as on cards.
    activities: activities.map(({ programmeOrder: _o, sortOrder: _s, solvedBefore: _sb, attemptedBefore: _ab, lastBefore: _lb,
      doneToday: _dt, correctToday: _ct, firstCorrectToday: _fc, subjectIds, ...card }) => ({ ...card, subjectIds: [...subjectIds] })),
  };
}

function challengeCounts(challenges) {
  const bySubject = {};
  let total = 0;
  for (const challenge of challenges.values()) {
    if (!challenge.open) continue;
    total += 1;
    for (const id of challenge.subjectIds) bySubject[id] = (bySubject[id] ?? 0) + 1;
  }
  return { total, bySubject };
}

/**
 * « Défis de code » catalogue (Phase 3C): published code challenges in the programmes this student follows, filtered
 * by audience like every activity. Locked premium challenges are listed without content. The status comes from the
 * student's own attempts: browser-checked, never a learning event or a reward.
 */
export async function listCodeChallenges(db, viewer) {
  const programmes = await listStudentProgrammes(db, viewer);
  const programmeById = new Map(programmes.following.map(programme => [programme.id, programme]));
  const { rows } = await db.query(
    `SELECT a.id, a.title, a.difficulty, a.estimated_seconds, a.access_level, ap.programme_id,
            ${premiumUnlocked("a", "$1")} AS unlocked,
            EXISTS (SELECT 1 FROM learning_attempts t WHERE t.user_id = $1 AND t.activity_id = a.id AND t.status = 'submitted' AND t.is_correct) AS passed,
            EXISTS (SELECT 1 FROM learning_attempts t WHERE t.user_id = $1 AND t.activity_id = a.id AND t.status = 'submitted') AS attempted
     FROM learning_activity_programmes ap
     JOIN learning_programmes p ON p.id = ap.programme_id
     JOIN learning_activities a ON a.id = ap.activity_id
     WHERE p.status = 'published' AND ${programmeFollowed("p", "$1", "$2", "$3")}
       AND a.status = 'published' AND ${await released(db, "$2", "$3")} AND a.type = ANY ($4::text[]) AND ${activityAudienceMatch("a", "$2", "$3")}
     ORDER BY p.kind, p.sort_order, p.title, ap.sort_order, a.difficulty, a.title, a.id
     LIMIT 500`,
    [viewer.id, viewer.class, viewer.branch, CODE_PRATIQUE_TYPES]);
  const list = new Map();
  const subjects = new Map();
  for (const row of rows) {
    if (!list.has(row.id)) {
      list.set(row.id, { id: row.id, programmeId: row.programme_id, title: row.title, difficulty: row.difficulty,
        estimatedSeconds: row.estimated_seconds, access: row.access_level, locked: !row.unlocked,
        status: row.passed ? "passed" : row.attempted ? "attempted" : "new", subjectIds: new Set() });
    }
    const owner = programmeById.get(row.programme_id);
    if (owner?.kind === "academic" && owner.subject_id && owner.subject_kind === "subject") {
      list.get(row.id).subjectIds.add(owner.subject_id);
      if (!subjects.has(owner.subject_id)) subjects.set(owner.subject_id, { id: owner.subject_id, label: owner.subject, sort: owner.subject_sort ?? 0 });
    }
  }
  return {
    subjects: [...subjects.values()].sort((a, b) => (a.sort - b.sort) || a.label.localeCompare(b.label, "fr")).map(({ id, label }) => ({ id, label })),
    challenges: [...list.values()].map(({ subjectIds, ...challenge }) => ({ ...challenge, subjectIds: [...subjectIds] })),
  };
}

/** The validated practice context for one activity, or an error. Used at start AND at submit. */
async function practiceContext(db, viewer, activityId, programmeId) {
  if (!UUID.test(String(activityId ?? ""))) throw notFound("Activité introuvable.");
  const programme = await programmeForViewer(db, viewer, programmeId);
  if (!programme.followed) throw new LearningError(403, "Ce programme n'est pas dans tes programmes.");
  const { rows: [row] } = await db.query(
    `SELECT a.id, a.status, a.current_version_id, a.access_level, a.difficulty, ${premiumUnlocked("a", "$3")} AS unlocked,
            COALESCE((SELECT json_agg(json_build_object('id', c.id, 'title', c.title)) FROM learning_activity_courses lac
                      JOIN courses c ON c.id = lac.course_id AND c.is_published WHERE lac.activity_id = a.id), '[]') AS courses
     FROM learning_activities a
     JOIN learning_activity_programmes ap ON ap.activity_id = a.id AND ap.programme_id = $2
     WHERE a.id = $1 AND a.status = 'published' AND ${await released(db, "$4", "$5")} AND ${activityAudienceMatch("a", "$4", "$5")}`,
    [activityId, programme.id, viewer.id, viewer.class, viewer.branch]);
  if (!row) throw notFound("Activité introuvable.");
  return { programme, activity: row };
}

function lockedResponse(activity) {
  const error = new LearningError(403, "Cette activité est incluse dans une offre Premium.");
  error.locked = { courses: activity.courses };
  return error;
}

async function loadVersion(db, versionId) {
  const { rows: [version] } = await db.query(
    "SELECT id, activity_id, version, type, title, content, solution, evaluation FROM learning_activity_versions WHERE id = $1", [versionId]);
  return version;
}

/** Starts (or resumes) a practice attempt and returns the public activity. */
export async function startAttempt(db, viewer, { activityId, programmeId }) {
  const { programme, activity } = await practiceContext(db, viewer, activityId, programmeId);
  if (!activity.unlocked) throw lockedResponse(activity);
  return inTransaction(db, async client => {
    await rateLimit(client, `learning:start:${viewer.id}`, START_LIMIT);
    const { rows: [history] } = await client.query(
      `SELECT COUNT(*) FILTER (WHERE status = 'submitted')::int AS submitted, BOOL_OR(status = 'submitted' AND is_correct) AS solved
       FROM learning_attempts WHERE user_id = $1 AND activity_id = $2`, [viewer.id, activity.id]);
    const attemptKind = history.solved ? "revision" : history.submitted ? "retry" : "first";
    await client.query(
      `INSERT INTO learning_attempts (user_id, activity_id, activity_version_id, context_type, context_id, attempt_kind, revealed_before)
       VALUES ($1, $2, $3, 'practice', $4, $5, $6)
       ON CONFLICT (user_id, activity_id, context_type, COALESCE(context_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE status = 'started'
       DO NOTHING`,
      [viewer.id, activity.id, activity.current_version_id, programme.id, attemptKind, history.submitted > 0]);
    const { rows: [attempt] } = await client.query(
      `SELECT id, activity_version_id, attempt_kind, started_at FROM learning_attempts
       WHERE user_id = $1 AND activity_id = $2 AND context_type = 'practice' AND context_id = $3 AND status = 'started'`,
      [viewer.id, activity.id, programme.id]);
    const version = await loadVersion(client, attempt.activity_version_id);
    return { attemptId: attempt.id, attemptKind: attempt.attempt_kind, startedAt: attempt.started_at, activity: publicActivity(version, attempt.id) };
  });
}

/** Grades a submission on the server. A closed attempt returns its stored result (idempotent retry). */
export async function submitAttempt(db, viewer, attemptId, response) {
  if (!UUID.test(String(attemptId ?? ""))) throw notFound("Tentative introuvable.");
  if (Buffer.byteLength(JSON.stringify(response ?? null)) > MAX_RESPONSE_BYTES) throw new LearningError(413, "Réponse trop longue.");
  const result = await inTransaction(db, async client => {
    const { rows: [attempt] } = await client.query(
      `SELECT id, activity_id, activity_version_id, context_type, context_id, attempt_kind, status, score, max_score, is_correct
       FROM learning_attempts WHERE id = $1 AND user_id = $2 FOR UPDATE`, [attemptId, viewer.id]);
    if (!attempt) throw notFound("Tentative introuvable.");
    const version = await loadVersion(client, attempt.activity_version_id);
    if (attempt.status === "submitted") {
      return { alreadySubmitted: true, isCorrect: attempt.is_correct, score: Number(attempt.score), maxScore: Number(attempt.max_score), correction: revealCorrection(version) };
    }
    if (attempt.status !== "started" || attempt.context_type !== "practice") throw conflict("Cette tentative est fermée.");
    // Access is checked again: the programme, the audience or the premium entitlement may have changed since the start.
    const { activity } = await practiceContext(client, viewer, attempt.activity_id, attempt.context_id);
    if (!activity.unlocked) throw lockedResponse(activity);
    await rateLimit(client, `learning:submit:${viewer.id}`, SUBMIT_LIMIT);
    let graded;
    try {
      graded = gradeResponse(version, response);
    } catch (error) {
      if (error instanceof ResponseShapeError) throw new LearningError(422, error.message);
      throw error;
    }
    // Browser-checked types (code_challenge) store the student's reported result for history only: no learning event,
    // no XP, no achievement, no verified mastery. Only server-graded answers can become « activity.solved ».
    const verification = evaluationModeOf(version.type) === "browser" ? "browser" : "server";
    await client.query(
      `UPDATE learning_attempts SET status = 'submitted', response = $2, score = $3, max_score = $4, is_correct = $5,
         verification = $6, submitted_at = NOW() WHERE id = $1`,
      [attempt.id, JSON.stringify(response), graded.score, graded.maxScore, graded.isCorrect, verification]);
    let firstSolve = false;
    let xp = null;
    if (graded.isCorrect && verification === "server") {
      // Reward eligibility: one event per student and activity, across every programme and context. The difficulty is
      // snapshotted here, so a later edit of the activity never changes the XP of this event.
      const metadata = { version: version.version, attemptKind: attempt.attempt_kind, context: attempt.context_type, programmeId: attempt.context_id,
        difficulty: activity.difficulty };
      const { rows: [event] } = await client.query(
        `INSERT INTO learning_events (user_id, event_type, source_type, source_id, dedupe_key, verification, attempt_id, metadata)
         VALUES ($1, 'activity.solved', 'learning_activity', $2, $3, 'server', $4, $5)
         ON CONFLICT (user_id, dedupe_key) DO NOTHING RETURNING id`,
        [viewer.id, attempt.activity_id, `activity.solved:${attempt.activity_id}`, attempt.id, JSON.stringify(metadata)]);
      firstSolve = Boolean(event);
      if (event) xp = await awardIfEnabled(client, viewer, { eventId: event.id, eventType: "activity.solved", metadata });
    }
    // After the XP (the level may have changed). Browser-checked code never qualifies a day nor a verified achievement.
    if (graded.isCorrect) await recordProgress(client, viewer, { qualifies: verification === "server" });
    return { alreadySubmitted: false, isCorrect: graded.isCorrect, score: graded.score, maxScore: graded.maxScore,
      details: graded.details ?? null, attemptKind: attempt.attempt_kind, firstSolve, verification, correction: revealCorrection(version),
      ...(xp ? { xp } : {}) };
  });
  // After the commit, so the quiz sees this answer: the last answer (right or wrong) of the Quiz du jour records the day.
  if (!result.alreadySubmitted && result.verification === "server") {
    const daily = await recordDailyQuizProgress(db, viewer);
    // The answer that completes the quiz shows its bonus with its own XP (one « +N XP », even after a wrong answer).
    if (daily?.xp) return { ...result, xp: mergeAwards(result.xp ?? null, daily.xp) };
  }
  return result;
}
