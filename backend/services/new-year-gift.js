// =====================================================
// CADEAU DU NOUVEL AN — yearly pop-up on /dashboard (owner request 2026-12-26)
// Every student opens one gift per season: XP (ledger kind 'gift', outside the daily and discovery caps) and a permanent
// badge (user_achievements key new_year_<year>). Amounts and messages per class and per status are edited in the admin.
// A season is named after the new year it celebrates: December 2026 → 2027. Nothing here changes a price or an access.
// Visible only with the XP feature on for the student, inside the admin's dates (Africa/Tunis), and once migration
// 202612260001_new_year_gift.sql is applied. The dashboard never fails because of it.
// =====================================================
import { recordAdminAction } from "./audit-log.js";
import { badRequest, conflict, inTransaction } from "./learning/common.js";
import { progressionEnabledFor, seasonalAchievement } from "./learning/achievements.js";
import { learningFlags, xpReadySafe } from "./learning/flags.js";
import { grantGift } from "./learning/xp.js";
import { displayFirstName } from "./student-welcome.js";
import { enrollmentAccess } from "../utils/offerAccess.js";

export const GIFT_CLASSES = Object.freeze([
  ["1ere", "1ère année"], ["2eme", "2ème année"], ["3eme", "3ème année"], ["bac", "Bac"], ["other", "Autres élèves"],
]);
const CLASS_KEYS = GIFT_CLASSES.map(([key]) => key);
const MESSAGE_MAX = 160;
const MAX_DAYS = 62;
export const GIFT_DEFAULTS = Object.freeze({
  free: Object.freeze({ xp: 100, message: "إن شاء الله عامك الجديد يكون مليان نجاحات!" }),
  paid: Object.freeze({ xp: 100, message: "شكرا على ثقتك في Synta. إن شاء الله عامك الجديد يكون مليان نجاحات!" }),
});

let ready = null;
/** The migration is applied. Cached once true; a negative answer is asked again. */
export async function newYearGiftReady(db) {
  if (ready) return true;
  const { rows: [row] } = await db.query("SELECT to_regclass('new_year_gift_openings') IS NOT NULL AS ok");
  ready = row.ok || null;
  return row.ok;
}
export function resetNewYearGiftCache() { ready = null; }

/** The new year celebrated by a « YYYY-MM-DD » date. */
export const seasonOf = day => Number(day.slice(0, 4)) + (Number(day.slice(5, 7)) >= 7 ? 1 : 0);
const classKey = value => {
  const key = String(value ?? "").trim().toLowerCase();
  return CLASS_KEYS.includes(key) ? key : "other";
};

/** Saved values over the defaults, for every class and status. */
export function fullContents(saved = {}) {
  return Object.fromEntries(CLASS_KEYS.map(key => [key, Object.fromEntries(Object.entries(GIFT_DEFAULTS)
    .map(([status, base]) => [status, { ...base, ...saved?.[key]?.[status] }]))]));
}

const SETTINGS = `s.enabled, s.starts_on::text AS starts_on, s.ends_on::text AS ends_on, s.contents, s.updated_at,
  (NOW() AT TIME ZONE 'Africa/Tunis')::date BETWEEN s.starts_on AND s.ends_on AS in_dates,
  (NOW() AT TIME ZONE 'Africa/Tunis')::date > s.ends_on AS over`;
// Paying = a paid access that is open today: an offer (grant) or a course bought with money.
const PAYING = `(EXISTS (SELECT 1 FROM offer_access_grants g WHERE g.user_id = u.id AND g.revoked_at IS NULL AND g.expires_at > NOW())
  OR EXISTS (SELECT 1 FROM enrollments e WHERE e.user_id = u.id AND (e.amount_paid > 0 OR e.offer_id IS NOT NULL) AND ${enrollmentAccess("e")}))`;

async function loadFor(db, userId) {
  const { rows: [row] } = await db.query(
    `SELECT ${SETTINGS}, u.name, u.class, ${PAYING} AS paying
     FROM new_year_gift_settings s JOIN users u ON u.id = $1 AND u.role = 'user' WHERE s.singleton`, [userId]);
  if (!row?.enabled || !row.in_dates) return null;
  return { season: seasonOf(row.starts_on), firstName: displayFirstName(String(row.name ?? "").trim().split(/\s+/)[0]),
    class: classKey(row.class), paying: row.paying, contents: row.contents };
}

/** What /dashboard needs: null (nothing to show) or { season, firstName, seen, art }. Never throws. */
export async function newYearGiftFor(db, user) {
  try {
    if (user?.role !== "user" || !(await newYearGiftReady(db))) return null;
    const gift = await loadFor(db, user.id);
    if (!gift || !(await xpReadySafe(db)) || !(await progressionEnabledFor(db, user))) return null;
    const { rows: [row] } = await db.query("SELECT opened_at FROM new_year_gift_openings WHERE user_id = $1 AND season = $2", [user.id, gift.season]);
    if (row?.opened_at) return null;
    return { season: gift.season, firstName: gift.firstName, seen: Boolean(row), art: seasonalAchievement(`new_year_${gift.season}`).artSmall };
  } catch (error) {
    console.warn("[new-year-gift] Not available:", error.code || error.name);
    return null;
  }
}

async function requireGift(db, user) {
  const gift = await newYearGiftReady(db) && await xpReadySafe(db) && await progressionEnabledFor(db, user) ? await loadFor(db, user.id) : null;
  if (!gift) throw conflict("Le cadeau n’est plus disponible.");
  return gift;
}

/** The pop-up was displayed: it will not open by itself again (the dashboard button stays until the gift is opened). */
export async function markGiftSeen(db, user) {
  const gift = await requireGift(db, user);
  await db.query("INSERT INTO new_year_gift_openings (user_id, season, class, paying) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING",
    [user.id, gift.season, gift.class, gift.paying]);
  return {};
}

const publicBadge = season => { const badge = seasonalAchievement(`new_year_${season}`); return { title: badge.title, art: badge.artLarge }; };

/**
 * Opens the gift, once per student and season, whatever the number of clicks, tabs or devices. A repeated call returns
 * the same content with `xp: null` (nothing is credited twice).
 */
export async function openGift(db, user) {
  const gift = await requireGift(db, user);
  const status = gift.paying ? "paid" : "free";
  const content = fullContents(gift.contents)[gift.class][status];
  return inTransaction(db, async client => {
    const { rowCount } = await client.query(
      `INSERT INTO new_year_gift_openings (user_id, season, class, paying, opened_at, xp) VALUES ($1, $2, $3, $4, NOW(), $5)
       ON CONFLICT (user_id, season) DO UPDATE SET opened_at = NOW(), class = EXCLUDED.class, paying = EXCLUDED.paying, xp = EXCLUDED.xp
       WHERE new_year_gift_openings.opened_at IS NULL`, [user.id, gift.season, gift.class, gift.paying, content.xp]);
    let award = null, amount = content.xp;
    if (rowCount) {
      award = content.xp ? await grantGift(client, user.id, { key: `new_year_${gift.season}`, amount: content.xp }) : null;
      // seen_at is set: the pop-up itself is the celebration.
      await client.query(`INSERT INTO user_achievements (user_id, achievement_key, verification, seen_at) VALUES ($1, $2, 'server', NOW())
        ON CONFLICT DO NOTHING`, [user.id, `new_year_${gift.season}`]);
    } else {
      ({ rows: [{ xp: amount }] } = await client.query("SELECT xp FROM new_year_gift_openings WHERE user_id = $1 AND season = $2", [user.id, gift.season]));
    }
    return { gift: { season: gift.season, amount, message: content.message, badge: publicBadge(gift.season), offers: !gift.paying }, xp: award };
  });
}

// ── Admin (callers enforce requireAdmin) ──────────────────────────────────────────────────────────────────────
// « Bought after »: a new paid access within 30 days of the opening. Later instalments of an older offer do not count.
const BOUGHT = `(EXISTS (SELECT 1 FROM offer_access_grants g WHERE g.user_id = o.user_id AND g.revoked_at IS NULL
    AND g.granted_at > o.opened_at AND g.granted_at < o.opened_at + INTERVAL '30 days')
  OR EXISTS (SELECT 1 FROM enrollments e WHERE e.user_id = o.user_id AND e.amount_paid > 0
    AND e.enrolled_at > o.opened_at AND e.enrolled_at < o.opened_at + INTERVAL '30 days'))`;

export async function adminGift(db) {
  const { rows: [row] } = await db.query(`SELECT ${SETTINGS} FROM new_year_gift_settings s WHERE s.singleton`);
  const season = seasonOf(row.starts_on);
  const { rows: stats } = await db.query(
    `SELECT o.class, o.paying, COUNT(*)::int AS seen, COUNT(o.opened_at)::int AS opened, COUNT(*) FILTER (WHERE ${BOUGHT})::int AS bought
     FROM new_year_gift_openings o WHERE o.season = $1 GROUP BY o.class, o.paying`, [season]);
  const { rows: students } = await db.query(
    `SELECT u.name, o.class, o.paying, o.opened_at, o.xp, ${BOUGHT} AS bought FROM new_year_gift_openings o JOIN users u ON u.id = o.user_id
     WHERE o.season = $1 AND o.opened_at IS NOT NULL ORDER BY o.opened_at DESC LIMIT 500`, [season]);
  const flags = learningFlags();
  return {
    settings: { enabled: row.enabled, startsOn: row.starts_on, endsOn: row.ends_on, contents: fullContents(row.contents) },
    season, classes: GIFT_CLASSES.map(([key, label]) => ({ key, label })), badge: publicBadge(season), stats, students,
    state: !row.enabled ? "off" : row.over ? "over" : row.in_dates ? "live" : "waiting",
    // The gift is made of XP and a badge, so it follows the XP feature.
    audience: !flags.xp || (!flags.pilotUserIds && !flags.xpAllStudents) ? "none" : flags.pilotUserIds ? "pilot" : "all",
  };
}

const validDay = value => typeof value === "string" && /^20\d\d-\d\d-\d\d$/.test(value)
  && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

export async function saveGift(db, adminId, body = {}) {
  const { enabled, startsOn, endsOn, contents } = body ?? {};
  if (typeof enabled !== "boolean") throw badRequest("Choisis si le cadeau est activé.");
  if (!validDay(startsOn) || !validDay(endsOn)) throw badRequest("Dates invalides.");
  if (endsOn < startsOn) throw badRequest("La date de fin doit être après la date de début.");
  if (seasonOf(startsOn) !== seasonOf(endsOn) || (Date.parse(endsOn) - Date.parse(startsOn)) / 86400000 >= MAX_DAYS) {
    throw badRequest(`La période ne peut pas dépasser ${MAX_DAYS} jours, autour d’un seul Nouvel An.`);
  }
  if (seasonOf(startsOn) < 2027) throw badRequest("Dates invalides.");
  const clean = {};
  for (const [key, label] of GIFT_CLASSES) {
    clean[key] = {};
    for (const status of Object.keys(GIFT_DEFAULTS)) {
      const { xp, message } = contents?.[key]?.[status] ?? {};
      if (!Number.isInteger(xp) || xp < 0 || xp > 1000) throw badRequest(`${label} : les XP doivent être un entier entre 0 et 1000.`);
      if (typeof message !== "string" || !message.trim() || message.trim().length > MESSAGE_MAX) throw badRequest(`${label} : message de 1 à ${MESSAGE_MAX} caractères.`);
      clean[key][status] = { xp, message: message.trim() };
    }
  }
  await inTransaction(db, async client => {
    await client.query("UPDATE new_year_gift_settings SET enabled = $1, starts_on = $2, ends_on = $3, contents = $4, updated_by = $5, updated_at = NOW() WHERE singleton",
      [enabled, startsOn, endsOn, JSON.stringify(clean), adminId]);
    await recordAdminAction(client, { adminId, action: "new_year_gift.update", subjectType: "new_year_gift", subjectId: String(seasonOf(startsOn)),
      metadata: { enabled, startsOn, endsOn } });
  });
  return adminGift(db);
}
