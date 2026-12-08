// =====================================================
// LEARNING ENGINE — practice modes for « Entraînement » (Phase 3A)
// Pure and deterministic: no database, no randomness, no AI. Input is the student's eligible activity cards (already
// filtered by programme, audience and publication); output is session plans that only reference UNLOCKED activities, so
// a premium activity is never recommended. Each plan item names the programme used as attempt context, so attempts,
// grading and XP keep going through the existing /api/learning/attempts endpoints. No mode creates XP of its own.
// =====================================================

export const QUICK_TARGET_SECONDS = 600; // « 5–10 minutes »
export const QUICK_MAX_ITEMS = 8;
export const QUICK_MIN_ITEMS = 2;
export const THEME_MIN_ITEMS = 2; // a mode is shown only when it has at least this many unlocked activities
export const THEME_MAX_ITEMS = 8;

// Reasoning and code interpretation: the types where the student reads or orders code rather than recalls a fact.
export const LOGIC_TYPES = new Set(["predict_output", "reorder_instructions", "ordering", "fill_code"]);
export const DEBUG_TYPES = new Set(["find_error"]);

const byOrder = (a, b) => (a.programmeOrder - b.programmeOrder) || (a.sortOrder - b.sortOrder)
  || (a.difficulty - b.difficulty) || a.title.localeCompare(b.title, "fr") || a.id.localeCompare(b.id);
const byDifficulty = (a, b) => (a.difficulty - b.difficulty) || byOrder(a, b);
const item = activity => ({ activityId: activity.id, programmeId: activity.programmeId });
const seconds = list => list.reduce((sum, activity) => sum + (activity.estimatedSeconds || 60), 0);

/** Interleaves activity types (round robin, keeping each type's order) so a session mixes formats. */
export function interleaveByType(list) {
  const queues = new Map();
  for (const activity of list) {
    if (!queues.has(activity.type)) queues.set(activity.type, []);
    queues.get(activity.type).push(activity);
  }
  const out = [];
  while (out.length < list.length) {
    for (const queue of queues.values()) if (queue.length) out.push(queue.shift());
  }
  return out;
}

/** Not yet solved first (in authored order), then solved ones as revision. */
function prioritised(list) {
  return [...list.filter(a => !a.solved).sort(byOrder), ...list.filter(a => a.solved).sort(byOrder)];
}

/** Quick session: mixed formats, unsolved first, about 5–10 minutes, easiest first. */
export function quickSession(activities) {
  const open = activities.filter(a => !a.locked);
  const unsolved = interleaveByType(open.filter(a => !a.solved).sort(byOrder));
  const solved = interleaveByType(open.filter(a => a.solved).sort(byOrder));
  const picked = [];
  for (const activity of [...unsolved, ...solved]) {
    if (picked.length >= QUICK_MAX_ITEMS) break;
    if (picked.length >= QUICK_MIN_ITEMS && seconds(picked) + (activity.estimatedSeconds || 60) > QUICK_TARGET_SECONDS) break;
    picked.push(activity);
  }
  if (picked.length < QUICK_MIN_ITEMS) return null;
  const ordered = [...picked].sort(byDifficulty);
  return {
    items: ordered.map(item), count: ordered.length, seconds: seconds(ordered),
    unsolved: ordered.filter(a => !a.solved).length, revision: ordered.every(a => a.solved),
  };
}

function themedSession(list) {
  const open = list.filter(a => !a.locked);
  if (open.length < THEME_MIN_ITEMS) return null;
  const picked = prioritised(open).slice(0, THEME_MAX_ITEMS).sort(byDifficulty);
  return { items: picked.map(item), count: picked.length, seconds: seconds(picked), unsolved: picked.filter(a => !a.solved).length,
    revision: picked.every(a => a.solved) };
}

/** Competencies with factual counts (activities available / solved), never a mastery percentage. */
export function competencySummaries(activities) {
  const map = new Map();
  for (const activity of activities) {
    for (const competency of activity.competencies || []) {
      if (!map.has(competency.slug)) map.set(competency.slug, { slug: competency.slug, label: competency.label, activities: [] });
      map.get(competency.slug).activities.push(activity);
    }
  }
  return [...map.values()]
    .map(({ activities: list, ...competency }) => {
      const open = list.filter(a => !a.locked);
      return { ...competency, total: open.length, solved: open.filter(a => a.solved).length, session: themedSession(list) };
    })
    .filter(competency => competency.total > 0)
    .sort((a, b) => a.label.localeCompare(b.label, "fr"));
}

// ── Quiz du jour (Phase 3B) ───────────────────────────────────────────────────────────────────────────────────
// No table and no teacher scheduling: the quiz is recomputed from the activity bank on every request, and it stays
// the same all day because its inputs are (student, Tunis day, the student's state BEFORE today). What the student
// does today never reshuffles today's quiz; today's attempts only drive its status (done / in progress).
export const QUIZ_TIMEZONE = "Africa/Tunis";
export const QUIZ_MAX_ITEMS = 5;
export const QUIZ_MIN_ITEMS = 2; // below this the card is hidden: a one-question « quiz » is not worth a daily slot
export const QUIZ_TARGET_SECONDS = 300; // « 3–5 minutes »
const DAY_MS = 86400000;

/** The Africa/Tunis calendar day containing `now`: { key: 'YYYY-MM-DD', start, end } (start inclusive, end exclusive). */
export function tunisDay(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: QUIZ_TIMEZONE, year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(now).map(p => [p.type, p.value]));
  const wall = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  const offset = wall - Math.floor(now.getTime() / 1000) * 1000; // Tunis is UTC+1 today; computed, not hard-coded
  const start = new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day) - offset);
  return { key: `${parts.year}-${parts.month}-${parts.day}`, start, end: new Date(start.getTime() + DAY_MS) };
}

/** FNV-1a 32-bit: a stable per-student, per-day order (no Math.random, identical on every server). */
function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

/**
 * Today's quiz from the eligible cards. Extra card fields (computed for the Tunis day by the caller):
 *   solvedBefore, attemptedBefore, lastBefore (ms or null) — state before today; doneToday, correctToday — today.
 * Order of preference: previous mistakes and never-tried activities (alternating, so both appear), then revision of
 * solved ones, least recently practised first. Within each group formats are mixed. Locked premium never appears.
 */
export function dailyQuiz(activities, { userId, day }) {
  const seed = id => hash(`${userId}:${day}:${id}`);
  const open = activities.filter(a => !a.locked);
  const byHash = (a, b) => seed(a.id) - seed(b.id) || a.id.localeCompare(b.id);
  const mistakes = open.filter(a => a.attemptedBefore && !a.solvedBefore).sort(byHash);
  const fresh = open.filter(a => !a.attemptedBefore && !a.solvedBefore).sort(byHash);
  const revision = open.filter(a => a.solvedBefore).sort((a, b) => (a.lastBefore ?? 0) - (b.lastBefore ?? 0) || byHash(a, b));
  const learning = [];
  for (let i = 0; i < Math.max(mistakes.length, fresh.length); i += 1) {
    if (mistakes[i]) learning.push(mistakes[i]);
    if (fresh[i]) learning.push(fresh[i]);
  }
  const picked = [];
  const fits = a => picked.length < QUIZ_MAX_ITEMS && !picked.includes(a)
    && (picked.length < QUIZ_MIN_ITEMS || seconds(picked) + (a.estimatedSeconds || 60) <= QUIZ_TARGET_SECONDS);
  for (const group of [learning, revision]) {
    for (const a of group) if (fits(a) && !picked.some(p => p.type === a.type)) picked.push(a); // one of each format first
    for (const a of group) if (fits(a)) picked.push(a);
  }
  if (picked.length < QUIZ_MIN_ITEMS) return null;
  const ordered = [...picked].sort((a, b) => (a.difficulty - b.difficulty) || byHash(a, b));
  const done = ordered.filter(a => a.doneToday).length;
  return {
    day,
    items: ordered.map(a => ({ ...item(a), doneToday: Boolean(a.doneToday), correctToday: Boolean(a.correctToday) })),
    count: ordered.length, seconds: seconds(ordered),
    done, correct: ordered.filter(a => a.correctToday).length,
    status: done === 0 ? "available" : done >= ordered.length ? "completed" : "in_progress",
    // Every question answered right on its first submission of the day (« Sans faute », Phase 3D).
    perfect: done >= ordered.length && ordered.every(a => a.firstCorrectToday),
    revision: ordered.every(a => a.solvedBefore),
  };
}

/**
 * Everything the hub needs from the student's eligible activity cards.
 * activities: [{ id, programmeId, programmeOrder, sortOrder, type, title, difficulty, estimatedSeconds, solved, attempted,
 *               locked, competencies: [{ slug, label }] }] — one card per activity (deduplicated by the caller).
 */
export function practicePlan(activities) {
  const open = activities.filter(a => !a.locked);
  const quick = quickSession(activities);
  const competencies = competencySummaries(activities);
  const logic = themedSession(activities.filter(a => LOGIC_TYPES.has(a.type)));
  const debug = themedSession(activities.filter(a => DEBUG_TYPES.has(a.type)));
  const modes = [];
  if (quick) modes.push({ key: "rapide", ...quick });
  if (competencies.some(c => c.session)) modes.push({ key: "competences", count: competencies.filter(c => c.session).length });
  if (logic) modes.push({ key: "logique", ...logic });
  if (debug) modes.push({ key: "erreur", ...debug });
  const solvedCount = open.filter(a => a.solved).length;
  const unsolvedCount = open.length - solvedCount;
  // One obvious next action. « continue » once the student has solved something, « review » when everything is solved.
  const recommendation = !quick ? null
    : { mode: "rapide", kind: solvedCount === 0 ? "start" : unsolvedCount > 0 ? "continue" : "review" };
  return { stats: { available: open.length, solved: solvedCount, locked: activities.length - open.length }, recommendation, modes, competencies };
}
