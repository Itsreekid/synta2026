// =====================================================
// LEARNING ENGINE — XP core (Phase 2)
// XP is earned only from verified learning events (learning_events), inside the transaction that inserted the event.
// It knows nothing about subjects, classes, courses, subscriptions or Bugi: it reads the event type, the event's own
// metadata (difficulty snapshot) and the admin-edited rules. Rules, caps, levels and ranks are data (xp_* tables).
// Ledger = append-only truth; user_xp_totals and xp_period_counters are caches rebuildable from it.
// Lock order in every path: the source row (attempt, coverage…) first, then user_xp_totals, then the counters.
// =====================================================
import { randomUUID } from "node:crypto";
import { recordAdminAction } from "../audit-log.js";
import { LearningError, UUID, badRequest, conflict, inTransaction, notFound } from "./common.js";
import { learningFeatureFor, learningFlags, xpReadySafe } from "./flags.js";

const CONFIG_TTL_MS = 30_000;
const LEDGER_PAGE = 20;
export const CAP_MESSAGE = "Objectif XP atteint ! Bravo, tu peux continuer à apprendre à ton rythme.";

let cache = null;
export function invalidateXpConfig() { cache = null; }

/** Settings, rules, levels and ranks (cached 30 s; every admin edit invalidates the cache of this process). */
export async function loadXpConfig(db) {
  if (cache && Date.now() - cache.at < CONFIG_TTL_MS) return cache.value;
  const settings = Object.fromEntries((await db.query("SELECT key, value FROM xp_settings")).rows.map(row => [row.key, row.value]));
  const rules = new Map((await db.query(
    "SELECT event_type, label_fr, amount, amount_by_difficulty, daily_cap, active, revision, updated_at FROM xp_rules ORDER BY event_type"
  )).rows.map(row => [row.event_type, row]));
  const levels = (await db.query("SELECT level, threshold FROM xp_levels ORDER BY level")).rows;
  const ranks = (await db.query("SELECT position, key, first_level, labels FROM xp_ranks ORDER BY position")).rows;
  const pass = settings.lesson_quiz_pass ?? {};
  const value = {
    dailyCap: Number.isInteger(settings.global_daily_cap) ? settings.global_daily_cap : 150,
    timezone: typeof settings.timezone === "string" ? settings.timezone : "Africa/Tunis",
    quizPass: { numerator: Number.isInteger(pass.numerator) ? pass.numerator : 2, denominator: Number.isInteger(pass.denominator) ? pass.denominator : 3 },
    rules, levels: levels.length ? levels : [{ level: 1, threshold: 0 }], ranks,
    discovery: discoveryConfig(settings.discovery_bonuses),
  };
  cache = { at: Date.now(), value };
  return value;
}

// ── Discovery bonuses (launch economy, migration 202612100001) ───────────────────────────────────────────────
// One-time, lifetime, per student: the first time each kind of verified learning happens while XP is on. Stored as
// ledger rows of kind 'bonus' (no learning event, no mastery, no streak day) with dedupe_key 'discovery:<key>', so the
// UNIQUE (user_id, dedupe_key) makes them idempotent under retries and concurrency. They are outside the daily caps:
// never reduced by a cap and never counted in it, so an eligible bonus is never lost. Off while the setting is absent.
export const DISCOVERY_KEYS = Object.freeze(["first_practice", "first_video", "first_quiz", "daily_quiz"]);
const DISCOVERY_BY_EVENT = Object.freeze({ "activity.solved": "first_practice", "lesson.completed": "first_video", "quiz.passed": "first_quiz" });
const DISCOVERY_LABELS = Object.freeze({
  first_practice: "Bonus découverte : premier exercice réussi",
  first_video: "Bonus découverte : première leçon vidéo suivie",
  first_quiz: "Bonus découverte : premier mini-défi réussi",
  daily_quiz: "Bonus découverte : premier Quiz du jour terminé",
});

function discoveryConfig(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const amounts = {};
  for (const key of DISCOVERY_KEYS) amounts[key] = Number.isInteger(value[key]) && value[key] > 0 && value[key] <= 1000 ? value[key] : 0;
  const lifetimeMax = Number.isInteger(value.lifetime_max) && value.lifetime_max >= 0 ? value.lifetime_max : 0;
  return { amounts, lifetimeMax };
}

/**
 * Grants one discovery bonus (0 when off, already granted, or the lifetime maximum is reached). The caller holds the
 * student's user_xp_totals row lock (FOR UPDATE), so the lifetime sum below cannot race. Returns the amount added.
 */
async function grantDiscovery(client, config, userId, key) {
  const amount = config.discovery?.amounts[key] ?? 0;
  if (!amount) return 0;
  const { rows: [{ granted }] } = await client.query(
    "SELECT COALESCE(SUM(amount), 0)::int AS granted FROM xp_ledger WHERE user_id = $1 AND kind = 'bonus'", [userId]);
  const allowed = Math.min(amount, Math.max(0, config.discovery.lifetimeMax - granted));
  if (!allowed) return 0;
  const { rowCount } = await client.query(
    `INSERT INTO xp_ledger (user_id, kind, amount, rule_event_type, computation, dedupe_key)
     VALUES ($1, 'bonus', $2, $3, $4, $5) ON CONFLICT (user_id, dedupe_key) DO NOTHING`,
    [userId, allowed, `discovery.${key}`, JSON.stringify({ bonus: key, ...(allowed < amount ? { cappedFrom: amount } : {}) }), `discovery:${key}`]);
  if (!rowCount) return 0;
  await client.query("UPDATE user_xp_totals SET total = total + $2, updated_at = NOW() WHERE user_id = $1", [userId, allowed]);
  return allowed;
}

/** Integer pass rule: correct / total ≥ numerator / denominator, without floating point (2/3 passes at 2 of 3). */
export function quizPassed(correct, total, { numerator, denominator }) {
  return total > 0 && correct * denominator >= numerator * total;
}

function rankFor(level, ranks) {
  let found = ranks[0] ?? null;
  for (const rank of ranks) if (rank.first_level <= level) found = rank;
  return found;
}
export function publicRank(rank) {
  if (!rank) return null;
  return { position: rank.position, key: rank.key, label: rank.labels?.fr ?? rank.key, labels: rank.labels, firstLevel: rank.first_level };
}

/** Level, rank and progress for a total (levels are sorted; level 1 has threshold 0). */
export function progressFor(total, config) {
  const levels = config.levels;
  let low = 0, high = levels.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (levels[middle].threshold <= total) low = middle; else high = middle - 1;
  }
  const current = levels[low], next = levels[low + 1] ?? null;
  const rank = rankFor(current.level, config.ranks);
  const nextRank = config.ranks.find(item => item.position === (rank?.position ?? 0) + 1) ?? null;
  return {
    total, level: current.level, maxLevel: levels.at(-1).level,
    levelStart: current.threshold, nextLevelAt: next?.threshold ?? null,
    intoLevel: total - current.threshold, levelSpan: next ? next.threshold - current.threshold : null,
    rank: publicRank(rank), nextRank: publicRank(nextRank),
  };
}

async function todayKey(db, timezone) {
  const { rows: [row] } = await db.query("SELECT (NOW() AT TIME ZONE $1)::date::text AS today", [timezone]);
  return row.today;
}

/** XP for this verified event, or a « nothing » status. Must run inside the event's transaction, after its insert. */
export async function awardForEvent(client, { userId, eventId, eventType, metadata = {} }) {
  const config = await loadXpConfig(client);
  const rule = config.rules.get(eventType);
  if (!rule || !rule.active || (eventType === "activity.practiced" && !learningFlags().practiceXp)) return { status: "inactive", awarded: 0 };
  const difficulty = Number.isInteger(metadata?.difficulty) ? metadata.difficulty : null;
  const byDifficulty = difficulty !== null ? rule.amount_by_difficulty?.[String(difficulty)] : undefined;
  const base = Number.isInteger(byDifficulty) ? byDifficulty : rule.amount;

  await client.query("INSERT INTO user_xp_totals (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING", [userId]);
  const { rows: [totals] } = await client.query("SELECT total FROM user_xp_totals WHERE user_id = $1 FOR UPDATE", [userId]);
  const today = await todayKey(client, config.timezone);
  const ruleScope = `rule:${eventType}`;
  const { rows: counters } = await client.query(
    "SELECT scope, amount FROM xp_period_counters WHERE user_id = $1 AND period_key = $2::date AND scope = ANY($3::text[])",
    [userId, today, ["global", ruleScope]]);
  const used = scope => counters.find(row => row.scope === scope)?.amount ?? 0;
  const globalUsed = used("global");
  const ruleRemaining = rule.daily_cap === null ? Infinity : Math.max(0, rule.daily_cap - used(ruleScope));
  const globalRemaining = Math.max(0, config.dailyCap - globalUsed);
  const amount = Math.max(0, Math.min(base, ruleRemaining, globalRemaining));
  const before = Number(totals.total);
  // `bonus` (discovery) is part of `awarded` (one « +N XP » for the student) but never of today's capped amount.
  const result = (status, awarded, bonus = 0) => {
    const earned = globalUsed + awarded - bonus;
    const after = progressFor(before + awarded, config), previous = progressFor(before, config);
    return {
      status, awarded, base, label: rule.label_fr, ...(bonus ? { bonus } : {}),
      progress: after,
      levelUp: after.level > previous.level ? { from: previous.level, to: after.level } : null,
      rankUp: (after.rank?.position ?? 0) > (previous.rank?.position ?? 0) ? after.rank : null,
      today: { earned, cap: config.dailyCap, reached: earned >= config.dailyCap },
      message: status === "capped" || status === "partial" ? CAP_MESSAGE : null,
    };
  };

  if (amount > 0) {
    const computation = { base, difficulty, ruleCap: rule.daily_cap, globalCap: config.dailyCap, ...(amount < base ? { cappedFrom: base } : {}) };
    const { rowCount } = await client.query(
      `INSERT INTO xp_ledger (user_id, kind, amount, event_id, rule_event_type, rule_revision, computation, dedupe_key)
       VALUES ($1, 'award', $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING`,
      [userId, amount, eventId, eventType, rule.revision, JSON.stringify(computation), `xp:${eventId}`]);
    if (rowCount === 0) return { status: "duplicate", awarded: 0 };
    await client.query(
      `INSERT INTO xp_period_counters (user_id, scope, period_key, amount) VALUES ($1, 'global', $3::date, $4), ($1, $2, $3::date, $4)
       ON CONFLICT (user_id, scope, period_key) DO UPDATE SET amount = xp_period_counters.amount + EXCLUDED.amount`,
      [userId, ruleScope, today, amount]);
    await client.query("UPDATE user_xp_totals SET total = total + $2, updated_at = NOW() WHERE user_id = $1", [userId, amount]);
  }
  // First time this kind of verified learning earns XP: the discovery bonus, even when today's caps took the award.
  const bonus = DISCOVERY_BY_EVENT[eventType] ? await grantDiscovery(client, config, userId, DISCOVERY_BY_EVENT[eventType]) : 0;
  if (amount === 0 && bonus === 0) return result(base === 0 ? "zero" : "capped", 0);
  return result(amount < base ? "partial" : "awarded", amount + bonus, bonus);
}

/**
 * Discovery bonus outside an event (the first completed Quiz du jour), in its own transaction. Same gates as
 * awardIfEnabled. Returns the public award, or null when nothing was added.
 */
export async function awardDiscoveryIfEnabled(db, user, key) {
  if (!DISCOVERY_KEYS.includes(key) || !learningFeatureFor(user, "xp") || !(await xpReadySafe(db))) return null;
  // Already granted: one indexed lookup, no transaction (the quiz stays « completed » for the rest of the day).
  const { rowCount: known } = await db.query("SELECT 1 FROM xp_ledger WHERE user_id = $1 AND dedupe_key = $2", [user.id, `discovery:${key}`]);
  if (known) return null;
  return inTransaction(db, async client => {
    const config = await loadXpConfig(client);
    if (!config.discovery?.amounts[key]) return null;
    await client.query("INSERT INTO user_xp_totals (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING", [user.id]);
    const { rows: [totals] } = await client.query("SELECT total FROM user_xp_totals WHERE user_id = $1 FOR UPDATE", [user.id]);
    const bonus = await grantDiscovery(client, config, user.id, key);
    if (!bonus) return null;
    const before = Number(totals.total), after = progressFor(before + bonus, config), previous = progressFor(before, config);
    const { rows: [counter] } = await client.query(
      "SELECT amount FROM xp_period_counters WHERE user_id = $1 AND scope = 'global' AND period_key = $2::date", [user.id, await todayKey(client, config.timezone)]);
    const earned = counter?.amount ?? 0;
    return publicAward({
      status: "awarded", awarded: bonus, bonus, label: DISCOVERY_LABELS[key], progress: after,
      levelUp: after.level > previous.level ? { from: previous.level, to: after.level } : null,
      rankUp: (after.rank?.position ?? 0) > (previous.rank?.position ?? 0) ? after.rank : null,
      today: { earned, cap: config.dailyCap, reached: earned >= config.dailyCap }, message: null,
    });
  });
}

/**
 * A seasonal gift (services/new-year-gift.js), once per student and key: ledger kind 'gift', outside the daily caps and
 * the discovery lifetime cap. Runs inside the caller's transaction. Returns the public award, or null when already given.
 */
export async function grantGift(client, userId, { key, amount }) {
  const config = await loadXpConfig(client);
  await client.query("INSERT INTO user_xp_totals (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING", [userId]);
  const { rows: [totals] } = await client.query("SELECT total FROM user_xp_totals WHERE user_id = $1 FOR UPDATE", [userId]);
  const { rowCount } = await client.query(
    `INSERT INTO xp_ledger (user_id, kind, amount, rule_event_type, computation, dedupe_key)
     VALUES ($1, 'gift', $2, $3, $4, $3) ON CONFLICT (user_id, dedupe_key) DO NOTHING`,
    [userId, amount, `gift.${key}`, JSON.stringify({ gift: key })]);
  if (!rowCount) return null;
  await client.query("UPDATE user_xp_totals SET total = total + $2, updated_at = NOW() WHERE user_id = $1", [userId, amount]);
  const before = Number(totals.total), after = progressFor(before + amount, config), previous = progressFor(before, config);
  const { rows: [counter] } = await client.query(
    "SELECT amount FROM xp_period_counters WHERE user_id = $1 AND scope = 'global' AND period_key = $2::date", [userId, await todayKey(client, config.timezone)]);
  const earned = counter?.amount ?? 0;
  return publicAward({
    status: "awarded", awarded: amount, label: giftLabel(`gift.${key}`), progress: after,
    levelUp: after.level > previous.level ? { from: previous.level, to: after.level } : null,
    rankUp: (after.rank?.position ?? 0) > (previous.rank?.position ?? 0) ? after.rank : null,
    today: { earned, cap: config.dailyCap, reached: earned >= config.dailyCap }, message: null,
  });
}
const giftLabel = type => `Cadeau du Nouvel An ${String(type ?? "").slice(-4)}`;

/** One answer's award plus a bonus earned by the same answer (later), as the single award the student sees. */
export function mergeAwards(first, second) {
  if (!second?.awarded) return first ?? null;
  if (!first) return second;
  const levelUp = first.levelUp || second.levelUp
    ? { from: first.levelUp?.from ?? second.levelUp.from, to: second.levelUp?.to ?? first.levelUp.to } : null;
  return {
    ...first,
    status: first.awarded > 0 ? first.status : (first.status === "capped" ? "partial" : "awarded"),
    awarded: first.awarded + second.awarded, bonus: (first.bonus ?? 0) + (second.bonus ?? 0),
    progress: second.progress, levelUp, rankUp: second.rankUp ?? first.rankUp ?? null,
  };
}

/** Awards only when XP is on for this student (flag, role, pilot list) and the Phase 2 tables exist; else null. */
export async function awardIfEnabled(client, user, event) {
  if (!learningFeatureFor(user, "xp") || !(await xpReadySafe(client))) return null;
  return publicAward(await awardForEvent(client, { userId: user.id, ...event }));
}

/** What the student sees after an answer (no rule internals). */
export function publicAward(award) {
  if (!award) return null;
  const { status, awarded, bonus, label, progress, levelUp, rankUp, today, message } = award;
  return { status, awarded, ...(bonus ? { bonus } : {}), label, progress, levelUp, rankUp, today, message };
}

// ── Student reads ─────────────────────────────────────────────────────────────────────────────────────────────

export async function xpSummary(db, userId) {
  const config = await loadXpConfig(db);
  const { rows: [totals] } = await db.query("SELECT total, celebrated_level FROM user_xp_totals WHERE user_id = $1", [userId]);
  const total = Number(totals?.total ?? 0);
  const today = await todayKey(db, config.timezone);
  const { rows: [counter] } = await db.query(
    "SELECT amount FROM xp_period_counters WHERE user_id = $1 AND scope = 'global' AND period_key = $2::date", [userId, today]);
  const progress = progressFor(total, config);
  const celebrated = Number(totals?.celebrated_level ?? 1);
  const earned = counter?.amount ?? 0;
  return {
    progress,
    today: { earned, cap: config.dailyCap, reached: earned >= config.dailyCap },
    celebrate: progress.level > celebrated
      ? { level: progress.level, rankUp: (rankFor(celebrated, config.ranks)?.position ?? 1) < (progress.rank?.position ?? 1), rank: progress.rank }
      : null,
    ranks: config.ranks.map(publicRank),
  };
}

/** Marks level-ups up to `level` as seen (never beyond the student's real level). */
export async function acknowledgeCelebration(db, userId, level) {
  const config = await loadXpConfig(db);
  const { rows: [totals] } = await db.query("SELECT total FROM user_xp_totals WHERE user_id = $1", [userId]);
  if (!totals) return { celebratedLevel: 1 };
  const capped = Math.min(Number.isInteger(level) ? level : 1, progressFor(Number(totals.total), config).level);
  const { rows: [row] } = await db.query(
    "UPDATE user_xp_totals SET celebrated_level = GREATEST(celebrated_level, $2) WHERE user_id = $1 RETURNING celebrated_level", [userId, capped]);
  return { celebratedLevel: row.celebrated_level };
}

const SOURCE_TITLE = `CASE
    WHEN e.source_type = 'lesson' THEN (SELECT title FROM lessons WHERE id::text = e.source_id)
    WHEN e.source_type = 'learning_activity' THEN (SELECT title FROM learning_activities WHERE id::text = e.source_id)
  END`;

function ledgerLabel(row, config) {
  if (row.kind === "adjustment") return row.amount > 0 ? "Bonus de l'équipe Synta" : "Ajustement de l'équipe Synta";
  if (row.kind === "reversal") return "Correction de l'équipe Synta";
  if (row.kind === "bonus") return DISCOVERY_LABELS[String(row.rule_event_type ?? "").slice("discovery.".length)] ?? "Bonus découverte";
  if (row.kind === "gift") return giftLabel(row.rule_event_type);
  return config.rules.get(row.rule_event_type)?.label_fr ?? "XP";
}

/** The student's own private history (keyset pagination on the ledger id). */
export async function xpHistory(db, userId, { before = null } = {}) {
  const config = await loadXpConfig(db);
  const cursor = before === null || before === undefined || before === "" ? null : Number(before);
  if (cursor !== null && (!Number.isSafeInteger(cursor) || cursor < 1)) throw badRequest("Curseur invalide.");
  const { rows } = await db.query(
    `SELECT l.id, l.kind, l.amount, l.rule_event_type, l.created_at, ${SOURCE_TITLE} AS source_title
     FROM xp_ledger l LEFT JOIN learning_events e ON e.id = l.event_id
     WHERE l.user_id = $1 AND ($2::bigint IS NULL OR l.id < $2) ORDER BY l.id DESC LIMIT $3`,
    [userId, cursor, LEDGER_PAGE + 1]);
  const page = rows.slice(0, LEDGER_PAGE);
  return {
    entries: page.map(row => ({ id: String(row.id), amount: row.amount, label: ledgerLabel(row, config), title: row.source_title ?? null, at: row.created_at })),
    nextCursor: rows.length > LEDGER_PAGE ? String(page.at(-1).id) : null,
  };
}

// ── Admin (« XP et niveaux »). Callers enforce requireAdmin; every change is audited in the same transaction ──

const ACTIVE_EVENT_TYPES = new Set(["activity.solved", "lesson.completed", "quiz.passed", "activity.practiced", "challenge.completed", "weekly.completed"]);

export async function adminXpOverview(db) {
  invalidateXpConfig();
  const config = await loadXpConfig(db);
  const today = await todayKey(db, config.timezone);
  const { rows: [stats] } = await db.query(
    `SELECT
       (SELECT COUNT(*)::int FROM learning_events WHERE (occurred_at AT TIME ZONE $1)::date = $2::date) AS events_today,
       (SELECT COALESCE(SUM(amount), 0)::int FROM xp_period_counters WHERE scope = 'global' AND period_key = $2::date) AS xp_today,
       (SELECT COUNT(*)::int FROM xp_period_counters WHERE scope = 'global' AND period_key = $2::date AND amount >= $3) AS students_at_cap_today,
       (SELECT COUNT(*)::int FROM user_xp_totals WHERE total > 0) AS students_with_xp,
       (SELECT COUNT(*)::int FROM (
          SELECT t.user_id FROM user_xp_totals t LEFT JOIN (SELECT user_id, SUM(amount) AS sum FROM xp_ledger GROUP BY user_id) s ON s.user_id = t.user_id
          WHERE t.total <> GREATEST(COALESCE(s.sum, 0), 0)
          UNION SELECT s.user_id FROM (SELECT user_id FROM xp_ledger GROUP BY user_id) s
          WHERE NOT EXISTS (SELECT 1 FROM user_xp_totals t WHERE t.user_id = s.user_id)) drift) AS inconsistent_totals`,
    [config.timezone, today, config.dailyCap]);
  const flags = learningFlags();
  return {
    settings: { globalDailyCap: config.dailyCap, timezone: config.timezone, quizPass: config.quizPass },
    rules: [...config.rules.values()],
    levels: config.levels,
    ranks: config.ranks.map(publicRank),
    status: { today, ...stats, flags: { xp: flags.xp, quizServerGrading: flags.quizServerGrading, lessonEvidence: flags.lessonEvidence, practiceXp: flags.practiceXp, pilot: flags.pilotUserIds ? flags.pilotUserIds.size : 0, allStudents: flags.xpAllStudents } },
  };
}

function intIn(value, min, max) { return Number.isInteger(value) && value >= min && value <= max; }

export async function updateXpRule(db, adminId, eventType, body = {}) {
  if (!ACTIVE_EVENT_TYPES.has(eventType)) throw notFound("Règle introuvable.");
  const errors = [];
  const patch = {};
  if (body.amount !== undefined) { if (intIn(body.amount, 0, 1000)) patch.amount = body.amount; else errors.push({ path: "amount", message: "doit être un entier entre 0 et 1000." }); }
  if (body.dailyCap !== undefined) {
    if (body.dailyCap === null || intIn(body.dailyCap, 0, 10000)) patch.daily_cap = body.dailyCap; else errors.push({ path: "dailyCap", message: "vide ou entier entre 0 et 10000." });
  }
  if (body.active !== undefined) { if (typeof body.active === "boolean") patch.active = body.active; else errors.push({ path: "active", message: "oui ou non." }); }
  if (body.labelFr !== undefined) {
    const label = typeof body.labelFr === "string" ? body.labelFr.trim() : "";
    if (label.length >= 2 && label.length <= 60) patch.label_fr = label; else errors.push({ path: "labelFr", message: "2 à 60 caractères." });
  }
  if (body.amountByDifficulty !== undefined) {
    const value = body.amountByDifficulty;
    if (value === null) patch.amount_by_difficulty = null;
    else if (value && typeof value === "object" && !Array.isArray(value) && Object.entries(value).every(([key, amount]) => /^[1-5]$/.test(key) && intIn(amount, 0, 1000))) {
      patch.amount_by_difficulty = JSON.stringify(value);
    } else errors.push({ path: "amountByDifficulty", message: "montants entiers (0–1000) pour les difficultés 1 à 5." });
  }
  if (errors.length) throw badRequest("Règle invalide.", errors);
  const fields = Object.keys(patch);
  if (!fields.length) throw badRequest("Aucune modification.");
  return inTransaction(db, async client => {
    const sets = fields.map((field, index) => `${field} = $${index + 3}`);
    const { rows: [rule] } = await client.query(
      `UPDATE xp_rules SET ${sets.join(", ")}, revision = revision + 1, updated_by = $2, updated_at = NOW() WHERE event_type = $1
       RETURNING event_type, label_fr, amount, amount_by_difficulty, daily_cap, active, revision`,
      [eventType, adminId, ...fields.map(field => patch[field])]);
    if (!rule) throw notFound("Règle introuvable.");
    await recordAdminAction(client, { adminId, action: "learning.xp.rule_update", subjectType: "xp_rule", subjectId: eventType,
      metadata: { fields, amount: rule.amount, dailyCap: rule.daily_cap, active: rule.active, revision: rule.revision } });
    invalidateXpConfig();
    return { rule };
  });
}

export async function updateXpSettings(db, adminId, body = {}) {
  const errors = [], updates = {};
  if (body.globalDailyCap !== undefined) {
    if (intIn(body.globalDailyCap, 0, 10000)) updates.global_daily_cap = body.globalDailyCap; else errors.push({ path: "globalDailyCap", message: "entier entre 0 et 10000." });
  }
  if (body.quizPass !== undefined) {
    const { numerator, denominator } = body.quizPass ?? {};
    if (intIn(denominator, 1, 10) && intIn(numerator, 1, denominator)) updates.lesson_quiz_pass = { numerator, denominator };
    else errors.push({ path: "quizPass", message: "fraction entière, par exemple 2 / 3." });
  }
  if (body.timezone !== undefined) {
    const zone = typeof body.timezone === "string" ? body.timezone.trim() : "";
    const { rows: [known] } = await db.query("SELECT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = $1) AS ok", [zone]);
    if (known.ok) updates.timezone = zone; else errors.push({ path: "timezone", message: "fuseau horaire inconnu." });
  }
  if (errors.length) throw badRequest("Réglages invalides.", errors);
  const keys = Object.keys(updates);
  if (!keys.length) throw badRequest("Aucune modification.");
  return inTransaction(db, async client => {
    for (const key of keys) {
      await client.query(
        `INSERT INTO xp_settings (key, value, updated_by, updated_at) VALUES ($1, $2, $3, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
        [key, JSON.stringify(updates[key]), adminId]);
    }
    await recordAdminAction(client, { adminId, action: "learning.xp.settings_update", subjectType: "xp_settings", subjectId: keys.join(","),
      metadata: { keys, globalDailyCap: updates.global_daily_cap ?? null } });
    invalidateXpConfig();
    return { updated: keys };
  });
}

/**
 * Replaces the level table. Levels must be 1…N, level 1 = 0 XP, strictly increasing, every rank must start on an existing level.
 * `preview: true` only counts the students whose level would go up or down. Lowering anyone's level needs `confirmLower: true`.
 */
export async function updateXpLevels(db, adminId, { levels, preview = false, confirmLower = false } = {}) {
  if (!Array.isArray(levels) || levels.length < 1 || levels.length > 1000) throw badRequest("Entre 1 et 1000 niveaux.");
  const errors = [];
  levels.forEach((row, index) => {
    if (row?.level !== index + 1) errors.push({ path: `levels[${index}].level`, message: `doit valoir ${index + 1}.` });
    if (!intIn(row?.threshold, 0, 100_000_000)) errors.push({ path: `levels[${index}].threshold`, message: "entier positif." });
    else if (index === 0 && row.threshold !== 0) errors.push({ path: "levels[0].threshold", message: "le niveau 1 commence à 0 XP." });
    else if (index > 0 && !(row.threshold > levels[index - 1]?.threshold)) errors.push({ path: `levels[${index}].threshold`, message: "doit être supérieur au niveau précédent." });
  });
  if (errors.length) throw badRequest("Niveaux invalides.", errors.slice(0, 20));
  const config = await loadXpConfig(db);
  const tooHigh = config.ranks.filter(rank => rank.first_level > levels.length);
  if (tooHigh.length) throw badRequest(`Le rang « ${tooHigh[0].labels?.fr ?? tooHigh[0].key} » commence au niveau ${tooHigh[0].first_level}, qui n'existerait plus.`);
  const next = { ...config, levels: levels.map(row => ({ level: row.level, threshold: row.threshold })) };
  const { rows: totals } = await db.query("SELECT total FROM user_xp_totals WHERE total > 0");
  let raised = 0, lowered = 0;
  for (const row of totals) {
    const was = progressFor(Number(row.total), config).level, will = progressFor(Number(row.total), next).level;
    if (will > was) raised++; else if (will < was) lowered++;
  }
  if (preview) return { preview: true, raised, lowered };
  if (lowered > 0 && confirmLower !== true) throw new LearningError(409, `${lowered} élève(s) descendraient de niveau. Confirme pour appliquer.`);
  return inTransaction(db, async client => {
    await client.query("LOCK TABLE xp_levels IN EXCLUSIVE MODE");
    await client.query("DELETE FROM xp_levels");
    await client.query("INSERT INTO xp_levels (level, threshold) SELECT * FROM unnest($1::int[], $2::int[])",
      [next.levels.map(row => row.level), next.levels.map(row => row.threshold)]);
    await recordAdminAction(client, { adminId, action: "learning.xp.levels_update", subjectType: "xp_levels", subjectId: String(levels.length),
      metadata: { count: levels.length, maxThreshold: levels.at(-1).threshold, raised, lowered } });
    invalidateXpConfig();
    return { count: levels.length, raised, lowered };
  });
}

export async function updateXpRank(db, adminId, position, { labels } = {}) {
  if (!intIn(position, 1, 100)) throw notFound("Rang introuvable.");
  const clean = {};
  for (const locale of ["fr", "en", "ar"]) {
    const value = labels?.[locale];
    if (value === undefined || value === null || value === "") continue;
    if (typeof value !== "string" || value.trim().length < 2 || value.trim().length > 30) throw badRequest(`Nom « ${locale} » : 2 à 30 caractères.`);
    clean[locale] = value.trim();
  }
  if (!clean.fr) throw badRequest("Le nom français est obligatoire.");
  return inTransaction(db, async client => {
    const { rows: [rank] } = await client.query("UPDATE xp_ranks SET labels = $2 WHERE position = $1 RETURNING position, key, first_level, labels",
      [position, JSON.stringify(clean)]);
    if (!rank) throw notFound("Rang introuvable.");
    await recordAdminAction(client, { adminId, action: "learning.xp.rank_update", subjectType: "xp_rank", subjectId: rank.key, metadata: { locales: Object.keys(clean) } });
    invalidateXpConfig();
    return { rank: publicRank(rank) };
  });
}

export async function searchXpStudents(db, query) {
  const text = String(query ?? "").trim();
  if (text.length < 2 || text.length > 100) return { students: [] };
  const { rows } = await db.query(
    `SELECT u.id, u.name, u.email, COALESCE(t.total, 0)::bigint AS total FROM users u LEFT JOIN user_xp_totals t ON t.user_id = u.id
     WHERE u.role = 'user' AND (u.name ILIKE $1 OR u.email ILIKE $1) ORDER BY u.name LIMIT 20`,
    [`%${text.replace(/[\\%_]/g, character => "\\" + character)}%`]);
  return { students: rows.map(row => ({ ...row, total: Number(row.total) })) };
}

export async function adminStudentXp(db, userId, { before = null } = {}) {
  if (!UUID.test(String(userId ?? ""))) throw notFound("Élève introuvable.");
  const { rows: [student] } = await db.query("SELECT id, name, email FROM users WHERE id = $1 AND role = 'user'", [userId]);
  if (!student) throw notFound("Élève introuvable.");
  const config = await loadXpConfig(db);
  const summary = await xpSummary(db, userId);
  const cursor = before === null || before === undefined || before === "" ? null : Number(before);
  if (cursor !== null && (!Number.isSafeInteger(cursor) || cursor < 1)) throw badRequest("Curseur invalide.");
  const { rows } = await db.query(
    `SELECT l.id, l.kind, l.amount, l.rule_event_type, l.rule_revision, l.computation, l.reason, l.created_at, l.reversal_of,
            a.name AS created_by_name, e.event_type, e.source_id, ${SOURCE_TITLE} AS source_title,
            EXISTS (SELECT 1 FROM xp_ledger r WHERE r.reversal_of = l.id) AS reversed
     FROM xp_ledger l LEFT JOIN learning_events e ON e.id = l.event_id LEFT JOIN users a ON a.id = l.created_by
     WHERE l.user_id = $1 AND ($2::bigint IS NULL OR l.id < $2) ORDER BY l.id DESC LIMIT $3`,
    [userId, cursor, LEDGER_PAGE + 1]);
  const page = rows.slice(0, LEDGER_PAGE);
  return {
    student, summary,
    entries: page.map(row => ({ ...row, id: String(row.id), reversal_of: row.reversal_of === null ? null : String(row.reversal_of), label: ledgerLabel(row, config) })),
    nextCursor: rows.length > LEDGER_PAGE ? String(page.at(-1).id) : null,
  };
}

function readReason(reason) {
  const text = typeof reason === "string" ? reason.trim() : "";
  if (text.length < 10 || text.length > 300) throw badRequest("Motif obligatoire (10 à 300 caractères).");
  return text;
}

/** Manual bonus or correction (e.g. the pilot reward of Decision 5). Never makes the total negative. */
export async function adjustXp(db, adminId, userId, { amount, reason } = {}) {
  if (!UUID.test(String(userId ?? ""))) throw notFound("Élève introuvable.");
  if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > 10000) throw badRequest("Montant : entier non nul entre -10000 et 10000.");
  const text = readReason(reason);
  return inTransaction(db, async client => {
    const { rows: [student] } = await client.query("SELECT id FROM users WHERE id = $1 AND role = 'user'", [userId]);
    if (!student) throw notFound("Élève introuvable.");
    await client.query("INSERT INTO user_xp_totals (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING", [userId]);
    const { rows: [totals] } = await client.query("SELECT total FROM user_xp_totals WHERE user_id = $1 FOR UPDATE", [userId]);
    if (Number(totals.total) + amount < 0) throw conflict("Le total XP ne peut pas devenir négatif.");
    const { rows: [entry] } = await client.query(
      `INSERT INTO xp_ledger (user_id, kind, amount, reason, created_by, dedupe_key) VALUES ($1, 'adjustment', $2, $3, $4, $5) RETURNING id`,
      [userId, amount, text, adminId, `adjustment:${randomUUID()}`]);
    await client.query("UPDATE user_xp_totals SET total = total + $2, updated_at = NOW() WHERE user_id = $1", [userId, amount]);
    await recordAdminAction(client, { adminId, action: "learning.xp.adjust", targetUserId: userId, subjectType: "xp_ledger", subjectId: entry.id,
      metadata: { amount, reason: text } });
    return { ledgerId: String(entry.id), total: Number(totals.total) + amount };
  });
}

/** Cancels one positive entry (award or bonus), at most once, linked to the original row. */
export async function reverseXp(db, adminId, ledgerId, { reason } = {}) {
  if (!/^[1-9][0-9]{0,17}$/.test(String(ledgerId ?? ""))) throw notFound("Entrée introuvable.");
  const text = readReason(reason);
  return inTransaction(db, async client => {
    const { rows: [entry] } = await client.query("SELECT id, user_id, kind, amount FROM xp_ledger WHERE id = $1", [ledgerId]);
    if (!entry) throw notFound("Entrée introuvable.");
    if (entry.kind === "reversal" || entry.amount <= 0) throw conflict("Seule une attribution positive peut être annulée.");
    const { rows: [totals] } = await client.query("SELECT total FROM user_xp_totals WHERE user_id = $1 FOR UPDATE", [entry.user_id]);
    const { rows: [already] } = await client.query("SELECT 1 FROM xp_ledger WHERE reversal_of = $1", [entry.id]);
    if (already) throw conflict("Cette attribution est déjà annulée.");
    if (!totals || Number(totals.total) - entry.amount < 0) throw conflict("Le total XP ne peut pas devenir négatif.");
    const { rows: [reversal] } = await client.query(
      `INSERT INTO xp_ledger (user_id, kind, amount, reversal_of, reason, created_by, dedupe_key)
       VALUES ($1, 'reversal', $2, $3, $4, $5, $6) RETURNING id`,
      [entry.user_id, -entry.amount, entry.id, text, adminId, `reversal:${entry.id}`]);
    await client.query("UPDATE user_xp_totals SET total = total - $2, updated_at = NOW() WHERE user_id = $1", [entry.user_id, entry.amount]);
    await recordAdminAction(client, { adminId, action: "learning.xp.reverse", targetUserId: entry.user_id, subjectType: "xp_ledger", subjectId: reversal.id,
      metadata: { reversalOf: String(entry.id), amount: -entry.amount, reason: text } });
    return { ledgerId: String(reversal.id), total: Number(totals.total) - entry.amount };
  });
}

/** Rebuilds user_xp_totals from the ledger (the ledger is the truth). Returns how many totals changed. */
export async function recomputeXpTotals(db, adminId) {
  return inTransaction(db, async client => {
    await client.query("LOCK TABLE user_xp_totals IN SHARE ROW EXCLUSIVE MODE");
    const { rowCount: fixed } = await client.query(
      `WITH sums AS (SELECT u.id AS user_id, GREATEST(COALESCE((SELECT SUM(amount) FROM xp_ledger l WHERE l.user_id = u.id), 0), 0) AS total
                     FROM users u WHERE EXISTS (SELECT 1 FROM xp_ledger l WHERE l.user_id = u.id)
                        OR EXISTS (SELECT 1 FROM user_xp_totals t WHERE t.user_id = u.id))
       INSERT INTO user_xp_totals (user_id, total) SELECT user_id, total FROM sums
       ON CONFLICT (user_id) DO UPDATE SET total = EXCLUDED.total, updated_at = NOW() WHERE user_xp_totals.total <> EXCLUDED.total`);
    await recordAdminAction(client, { adminId, action: "learning.xp.recompute", subjectType: "user_xp_totals", subjectId: "all", metadata: { fixed } });
    return { fixed };
  });
}
