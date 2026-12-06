// =====================================================
// LIVE SESSION DISCOVERY (owner request 2026-12-06) — premium live sessions become VISIBLE but stay LOCKED.
// A registered student also sees the upcoming sessions of courses meant for their class/branch that they cannot
// join yet, each with the existing offers that would open it, plus the free campaign sessions they can still book.
// Visibility never grants access: join, session details, replays and resources keep using liveSessionAccess, and
// nothing here returns a Zoom link, a join path, a replay or a resource. Private sessions stay hidden: a per-session
// student list (audience_student_ids) or an OR session opened only to invited students.
// Read-only, no new table.
// =====================================================
import { catalogVisibility, courseCatalogReady } from "./course-catalog.js";
import { campaignPublicPolicy, publishedCampaignOccurrence } from "./free-campaigns.js";
import {
  hasExtendedLiveAccess, hasFreeSessionAccess, hasMultiLiveAccess, liveSessionAccess, matchesOfferTarget,
} from "../utils/offerAccess.js";

const HORIZON_DAYS = 45;
const MAX_SESSIONS = 20;

// A locked card shows the description an enrolled student would read, minus anything that could open the meeting.
const LINK = /(?:https?:\/\/|www\.)\S+|\b[\w.-]*zoom\.us\/\S*/gi;
const SECRET_LINE = /pass\s*code|password|mot de passe|code secret|code d['’]acc[eè]s|meeting id|id de (la )?r[ée]union|identifiant de r[ée]union/i;
export function publicDescription(text) {
  return String(text || "").split(/\r?\n/).filter(line => !SECRET_LINE.test(line)).join("\n")
    .replace(LINK, "").replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, 400);
}

const norm = value => String(value ?? "").trim().toLowerCase();
const offerHref = id => "/app/offers?" + new URLSearchParams({ offer: id });
const campaignHref = campaign => campaign.is_default ? "/session" : "/session/" + encodeURIComponent(campaign.slug);

/** Upcoming premium sessions relevant to the student that they cannot join, with the offers that would open them. */
async function lockedSessions(db, userId, profile) {
  const ready = await courseCatalogReady(db);
  const multi = hasMultiLiveAccess();
  const extended = hasExtendedLiveAccess();
  const sessionCourses = multi
    ? "SELECT ls.course_id WHERE ls.course_id IS NOT NULL UNION SELECT sc.course_id FROM live_session_courses sc WHERE sc.session_id = ls.id"
    : "SELECT ls.course_id WHERE ls.course_id IS NOT NULL";
  const sessionOffers = `SELECT ls.offer_id WHERE ls.offer_id IS NOT NULL
    ${extended ? "UNION SELECT extra FROM unnest(COALESCE(ls.additional_offer_ids, '{}'::uuid[])) AS extra" : ""}
    ${multi ? "UNION SELECT so.offer_id FROM live_session_offers so WHERE so.session_id = ls.id" : ""}`;
  // Public = open to every buyer: no per-session student list; an OR session must name at least one course or offer.
  const isPublic = multi
    ? `CASE WHEN ls.access_policy = 'any_selected'
         THEN EXISTS (SELECT 1 FROM live_session_courses sc WHERE sc.session_id = ls.id)
           OR EXISTS (SELECT 1 FROM live_session_offers so WHERE so.session_id = ls.id)
         ELSE ls.audience_student_ids IS NULL END`
    : "ls.audience_student_ids IS NULL";
  const { rows } = await db.query(
    `WITH viewer_courses AS (
       SELECT c.id, c.title, c.thumbnail_url FROM courses c LEFT JOIN users viewer ON viewer.id = $1
       WHERE c.is_published = true AND ${catalogVisibility(ready, "c", "$1")}
     ), candidates AS (
       SELECT ls.id, ls.title, ls.description, ls.scheduled_at, ls.duration_minutes, ls.status,
              ARRAY(${sessionCourses}) AS course_ids, ARRAY(${sessionOffers}) AS direct_offer_ids
       FROM live_sessions ls
       WHERE ${hasFreeSessionAccess() ? "ls.free_session_id IS NULL AND" : ""}
             ls.status NOT IN ('cancelled', 'completed')
         AND ls.scheduled_at + make_interval(mins => COALESCE(ls.duration_minutes, 60)) > NOW()
         AND ls.scheduled_at < NOW() + make_interval(days => $2)
         AND ${isPublic}
         AND NOT (${liveSessionAccess("$1")})
     )
     SELECT s.id, s.title, s.description, s.scheduled_at, s.duration_minutes, s.status,
            course.title AS course_title, course.thumbnail_url AS course_thumbnail,
            ARRAY(SELECT DISTINCT o.id FROM offers o
                  WHERE o.is_active = true
                    AND (o.valid_from IS NULL OR o.valid_from <= NOW()) AND (o.valid_until IS NULL OR o.valid_until > NOW())
                    AND (o.id = ANY(s.direct_offer_ids)
                      OR EXISTS (SELECT 1 FROM offer_courses oc WHERE oc.offer_id = o.id AND oc.course_id = ANY(s.course_ids)))
            ) AS offer_ids
     FROM candidates s
     LEFT JOIN LATERAL (SELECT vc.title, vc.thumbnail_url FROM viewer_courses vc WHERE vc.id = ANY(s.course_ids)
                        ORDER BY vc.title LIMIT 1) course ON true
     WHERE course.title IS NOT NULL
        OR (cardinality(s.course_ids) = 0 AND EXISTS (
              SELECT 1 FROM offer_courses oc JOIN viewer_courses vc ON vc.id = oc.course_id WHERE oc.offer_id = ANY(s.direct_offer_ids)))
     ORDER BY s.scheduled_at, s.id
     LIMIT ${MAX_SESSIONS}`, [userId, HORIZON_DAYS]);
  if (!rows.length) return [];

  // Only offers this student is shown on the offers page (same targeting rule as GET /api/offers).
  const offerIds = [...new Set(rows.flatMap(row => row.offer_ids || []))];
  const { rows: offers } = await db.query(
    "SELECT id, title, target_classes, target_branches FROM offers WHERE id = ANY($1::uuid[]) ORDER BY fixed_price, title", [offerIds]);
  const visible = offers.filter(offer => matchesOfferTarget(offer, profile));
  return rows.flatMap(row => {
    const options = visible.filter(offer => row.offer_ids.includes(offer.id))
      .map(offer => ({ id: offer.id, title: offer.title, href: offerHref(offer.id) }));
    if (!options.length) return []; // nothing the student could buy: showing it would only frustrate
    return [{
      id: row.id, title: row.title, description: publicDescription(row.description),
      scheduled_at: row.scheduled_at, duration_minutes: row.duration_minutes, status: row.status,
      course: { title: row.course_title || null, thumbnail_url: row.course_thumbnail || null },
      access: "locked", offers: options,
    }];
  });
}

function campaignTargets(campaign, profile) {
  const klass = norm(profile.class), branch = norm(profile.branch);
  if (campaign.target_class && norm(campaign.target_class) !== klass) return false;
  const branches = Array.isArray(campaign.target_branches) ? campaign.target_branches.map(norm).filter(Boolean) : [];
  if (branches.length) return branches.includes(branch);
  return !campaign.target_branch || norm(campaign.target_branch) === branch;
}

/** Free campaign sessions the student can still book: active campaign for their class, not joined yet, next date. */
async function freeCampaignSessions(db, userId, profile) {
  if (!hasFreeSessionAccess()) return [];
  const { rows: campaigns } = await db.query(
    `SELECT f.id, f.slug, f.title, f.description, f.is_default, f.target_class, f.target_branch,
            to_jsonb(f)->'target_branches' AS target_branches
     FROM free_sessions f
     WHERE f.is_active = true
       AND NOT EXISTS (SELECT 1 FROM free_session_participants fp WHERE fp.free_session_id = f.id AND fp.user_id = $1)
     ORDER BY f.is_default DESC, f.title`, [userId]);
  const found = [];
  for (const campaign of campaigns.filter(item => campaignTargets(item, profile))) {
    const policy = await campaignPublicPolicy(db, campaign.id);
    const occurrence = policy.ready
      ? await publishedCampaignOccurrence(db, campaign.id)
      : (await db.query(
        `SELECT id, title, scheduled_at, duration_minutes, status FROM live_sessions
         WHERE free_session_id = $1 AND status = 'scheduled' AND scheduled_at > NOW()
           AND scheduled_at < NOW() + make_interval(days => $2)
         ORDER BY scheduled_at LIMIT 1`, [campaign.id, HORIZON_DAYS])).rows[0];
    if (!occurrence) continue;
    found.push({
      id: occurrence.id, title: campaign.title || occurrence.title, description: publicDescription(campaign.description),
      scheduled_at: occurrence.scheduled_at, duration_minutes: occurrence.duration_minutes, status: occurrence.status,
      course: { title: "Séance gratuite", thumbnail_url: null },
      access: "free", reserve_url: campaignHref(campaign),
    });
  }
  return found;
}

/** Sessions a student can discover but not join yet (locked premium + free to book), soonest first. Students only. */
export async function discoverLiveSessions(db, userId) {
  const { rows: [profile] } = await db.query("SELECT class, branch, role FROM users WHERE id = $1", [userId]);
  if (!profile || profile.role !== "user") return [];
  const [locked, free] = await Promise.all([lockedSessions(db, userId, profile), freeCampaignSessions(db, userId, profile)]);
  return [...free, ...locked].sort((a, b) => new Date(a.scheduled_at) - new Date(b.scheduled_at));
}

/** True when the student already has an upcoming session they can join (welcome sheet: « Voir les prochains lives »). */
export async function hasAccessibleUpcoming(db, userId) {
  const { rows: [row] } = await db.query(
    `SELECT EXISTS (SELECT 1 FROM live_sessions ls WHERE ${liveSessionAccess("$1")}
       AND ls.status NOT IN ('cancelled', 'completed') AND ls.scheduled_at + make_interval(mins => COALESCE(ls.duration_minutes, 60)) > NOW()) AS any`,
    [userId]);
  return row?.any === true;
}
