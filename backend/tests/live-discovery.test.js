// Premium live sessions visible but locked (services/live-discovery.js), with a scripted database double.
// Covers: who gets discovery, that the access rule decides what is "locked" (paid students and their included
// sessions are never offered for sale), offer targeting, private sessions, multi-class courses, free campaign
// sessions, and that nothing returned can open a meeting (no Zoom link, join path, replay or resource).
// The real SQL against Postgres is exercised in live-multi-audience.test.js (skipped without BUGI_QA_POSTGRES_PORT).
import assert from "node:assert/strict";
import test from "node:test";
import { discoverLiveSessions, hasAccessibleUpcoming, publicDescription } from "../services/live-discovery.js";
import { resetCourseCatalogCache } from "../services/course-catalog.js";
import {
  liveSessionAccess, setExtendedLiveAccess, setFreeSessionAccess, setMultiLiveAccess,
} from "../utils/offerAccess.js";

const OFFER_BAC = "00000000-0000-4000-8000-0000000000b1";
const OFFER_3EME = "00000000-0000-4000-8000-0000000000c3";
const OFFER_INFO = "00000000-0000-4000-8000-0000000000a1";

const row = (overrides = {}) => ({
  id: "s1", title: "Révision Python", description: "On révise les boucles.", scheduled_at: "2026-12-10T17:00:00Z",
  duration_minutes: 90, status: "scheduled", course_id: "c1", course_title: "Info Bac", course_thumbnail: "/t.png", offer_ids: [OFFER_BAC],
  // Columns a careless query could leak: discovery must never copy them into its answer.
  zoom_join_url: "https://zoom.us/j/123?pwd=secret", zoom_start_url: "https://zoom.us/s/123", replay_url: "https://r2/x.mp4",
  ...overrides,
});
const facultyId = "00000000-0000-4000-8000-0000000000f1";
const OFFERS = [
  { id: facultyId, title: "Faculté", target_classes: ["faculty"], target_branches: ["licence:ig"] },
  { id: OFFER_BAC, title: "Pack Bac", target_classes: ["bac"], target_branches: [] },
  { id: OFFER_3EME, title: "Pack 3ème", target_classes: ["3eme"], target_branches: [] },
  { id: OFFER_INFO, title: "Pack Info", target_classes: [], target_branches: ["informatique"] },
];

function fakeDb({ profile = { class: "bac", branch: "informatique", role: "user" }, locked = [], campaigns = [],
  policy = { ready: true, published_occurrence_id: "o1" }, occurrence = null, any = false, booked = false } = {}) {
  const calls = [];
  return {
    calls,
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes("SELECT class, branch, role, faculty_program_code FROM users")) return { rows: profile ? [profile] : [] };
      if (sql.includes("to_regclass('course_categories')")) return { rows: [{ ready: true }] };
      // Order matters: the access rule embedded in the first two queries mentions free_session_participants too.
      if (sql.includes("AS any")) return { rows: [{ any }] };
      if (sql.includes("AS yes")) return { rows: [{ yes: booked }] };
      if (sql.includes("WITH viewer_courses")) return { rows: locked };
      if (sql.includes("FROM offers WHERE id = ANY")) return { rows: OFFERS.filter(offer => params[0].includes(offer.id)) };
      if (sql.includes("FROM free_sessions f")) return { rows: campaigns };
      if (sql.includes("published_occurrence_id")) return { rows: [policy] };
      if (sql.includes("FROM live_sessions")) return { rows: occurrence ? [occurrence] : [] };
      throw new Error("unexpected query: " + sql.slice(0, 80));
    },
  };
}

function flags({ multi = true, extended = true, free = true } = {}) {
  resetCourseCatalogCache();
  setMultiLiveAccess(multi);
  setExtendedLiveAccess(extended);
  setFreeSessionAccess(free);
}

const LEAKS = /zoom|join|start_url|replay|resource|password|passcode|pwd=/i;

test("public description: links and meeting secrets are removed, the teaching text stays", () => {
  const text = "On révise les boucles for.\nLien : https://us02web.zoom.us/j/8123?pwd=abc\nMeeting ID: 812 3456\n"
    + "Mot de passe : 4321\nPasscode: 999\nApporte ton cahier. www.example.com/x";
  const clean = publicDescription(text);
  assert.match(clean, /On révise les boucles for\./);
  assert.match(clean, /Apporte ton cahier\./);
  assert.doesNotMatch(clean, /zoom|https?:|www\.|8123|812 3456|4321|999|pwd/i);
  assert.equal(publicDescription(null), "");
  assert.equal(publicDescription("x".repeat(900)).length, 400);
});

test("discovery: only students, never admins or unknown users", async () => {
  flags();
  assert.deepEqual(await discoverLiveSessions(fakeDb({ profile: { class: "bac", branch: "", role: "admin" } }), 7), []);
  assert.deepEqual(await discoverLiveSessions(fakeDb({ profile: null }), 7), []);
});

test("discovery: locked = upcoming, public, relevant, and NOT opened by the existing access rule", async () => {
  flags();
  const db = fakeDb({ locked: [row()] });
  await discoverLiveSessions(db, 7);
  const call = db.calls.find(item => item.sql.includes("WITH viewer_courses"));
  const sql = call.sql.replace(/\s+/g, " ");
  assert.deepEqual(call.params, [7], "the student id comes from the session, never from the request");
  assert.ok(sql.includes(`NOT (${liveSessionAccess("$1")})`.replace(/\s+/g, " ")),
    "a paid student's included sessions (and expired ones they still keep) are excluded by the same rule as /join");
  assert.match(sql, /ls\.audience_student_ids IS NULL/, "per-student private sessions are never shown");
  assert.match(sql, /access_policy = 'any_selected'/, "OR sessions opened only to invited students stay hidden");
  assert.match(sql, /ls\.free_session_id IS NULL/, "free campaign occurrences are listed by their campaign, not as premium");
  assert.match(sql, /status NOT IN \('cancelled', 'completed'\)/);
  assert.match(sql, /o\.is_active = true/, "only offers on sale");
  assert.match(sql, /valid_until IS NULL OR o\.valid_until > NOW\(\)/, "expired timed offers are never suggested");
  assert.match(sql, /live_session_courses/, "multi-course sessions match on any of their courses");
  assert.match(sql, /catalogVisibility|course_audiences/i, "relevance uses the class catalogue (multi-class courses)");
  assert.doesNotMatch(sql, /zoom_join_url|zoom_start_url|replay|resource/i, "the query never reads meeting or replay data");
});

test("discovery: legacy schema (no multi/extended columns) still builds a valid query without those tables", async () => {
  flags({ multi: false, extended: false, free: false });
  const db = fakeDb({ locked: [row()] });
  const sessions = await discoverLiveSessions(db, 7);
  const sql = db.calls.find(item => item.sql.includes("WITH viewer_courses")).sql;
  assert.doesNotMatch(sql, /live_session_courses|live_session_offers|additional_offer_ids|free_session_id/);
  assert.equal(sessions.length, 1);
  assert.ok(!db.calls.some(item => item.sql.includes("free_sessions")), "no campaign query when campaigns are not installed");
});

test("discovery: a locked card carries title, course, time, public description and buyable offers only", async () => {
  flags();
  const [session] = await discoverLiveSessions(fakeDb({ locked: [row({
    description: "Boucles et listes.\nhttps://zoom.us/j/123 code secret 77",
    offer_ids: [OFFER_BAC, OFFER_3EME, OFFER_INFO],
  })] }), 7);
  assert.deepEqual(Object.keys(session).sort(),
    ["access", "course", "description", "duration_minutes", "id", "offers", "scheduled_at", "status", "title"]);
  assert.equal(session.access, "locked");
  assert.equal(session.description, "Boucles et listes.");
  assert.deepEqual(session.course, { id: "c1", title: "Info Bac", thumbnail_url: "/t.png" });
  assert.deepEqual(session.offers.map(offer => offer.title), ["Pack Bac", "Pack Info"],
    "an offer targeted at another class is never suggested; several matching offers are all listed");
  assert.equal(session.offers[0].href, `/app/offers?offer=${OFFER_BAC}`, "the CTA only opens the existing offers page");
  assert.doesNotMatch(JSON.stringify(session), LEAKS);
});

test("discovery: faculty offers require an exact stored programme", async () => {
  flags();
  for (const code of ["ig", "sg", null]) {
    const profile = { class: "other", branch: "other", role: "user", faculty_program_code: code };
    const sessions = await discoverLiveSessions(fakeDb({ profile, locked: [row({offer_ids:[facultyId]})] }), 7);
    assert.equal(sessions.length, code === "ig" ? 1 : 0);
  }
});

test("discovery: a premium session with no offer the student can buy is hidden", async () => {
  flags();
  const sessions = await discoverLiveSessions(fakeDb({ locked: [row({ offer_ids: [OFFER_3EME] }), row({ id: "s2", offer_ids: [] })] }), 7);
  assert.deepEqual(sessions, []);
});

test("discovery: free campaign sessions for the student's class, with the public booking page", async () => {
  flags();
  const campaigns = [
    { id: "c1", slug: "bac-info", title: "Séance découverte", description: "Viens tester.\nhttps://zoom.us/j/1",
      is_default: false, target_class: "bac", target_branch: null, target_branches: ["informatique", "sciences"] },
    { id: "c2", slug: "troisieme", title: "Séance 3ème", description: "", is_default: false, target_class: "3eme",
      target_branch: null, target_branches: null },
  ];
  const occurrence = { id: "o1", title: "Occurrence", scheduled_at: "2026-12-08T16:00:00Z", duration_minutes: 60, status: "scheduled" };
  const sessions = await discoverLiveSessions(fakeDb({ campaigns, occurrence, locked: [row()] }), 7);
  assert.deepEqual(sessions.map(item => [item.access, item.id]), [["free", "o1"], ["locked", "s1"]], "soonest first");
  const [free] = sessions;
  assert.equal(free.title, "Séance découverte");
  assert.equal(free.reserve_url, "/session/bac-info");
  assert.equal(free.reserve_slug, "bac-info", "the calendar popup books in one click with this slug");
  assert.equal(free.description, "Viens tester.");
  assert.doesNotMatch(JSON.stringify(free), LEAKS);

  for (const allowed of [["mathematiques","sciences","technique"],["mathematiques"]]) {
    const campaign = {...campaigns[0], target_branch: allowed.length===1 ? allowed[0] : null,
      target_branches: allowed.length>1 ? allowed : null};
    for (const branch of ["mathematiques","sciences","technique","informatique","economie","lettres"]) {
      const db = fakeDb({profile:{class:"bac",branch,role:"user"}, campaigns:[campaign], occurrence});
      assert.equal((await discoverLiveSessions(db,7)).some(s=>s.id==="o1"),allowed.includes(branch),branch);
    }
  }
  const campaignQuery = fakeDb({ campaigns: [] });
  await discoverLiveSessions(campaignQuery, 7);
  const sql = campaignQuery.calls.find(item => item.sql.includes("FROM free_sessions f")).sql;
  assert.doesNotMatch(sql, /free_session_participants/, "a past participant is offered the next date again");
  assert.deepEqual(await discoverLiveSessions(fakeDb({ campaigns, occurrence, booked: true }), 7), [],
    "an occurrence the student can already open (reserved) is not offered again");
  const booked = fakeDb({ campaigns, occurrence });
  await discoverLiveSessions(booked, 7);
  const check = booked.calls.find(item => item.sql.includes("AS yes"));
  assert.deepEqual(check.params, [7, "o1"]);
  assert.ok(check.sql.replace(/\s+/g, " ").includes(liveSessionAccess("$1").replace(/\s+/g, " ")), "same access rule as /join");
  assert.match(sql, /f\.is_active = true/);
});

test("discovery: the default campaign books on /session; a campaign with no published date is skipped", async () => {
  flags();
  const campaign = { id: "c1", slug: "gratuit", title: "Séance gratuite", description: "", is_default: true,
    target_class: null, target_branch: null, target_branches: null };
  const occurrence = { id: "o1", title: "x", scheduled_at: "2026-12-08T16:00:00Z", duration_minutes: 60, status: "scheduled" };
  const [free] = await discoverLiveSessions(fakeDb({ campaigns: [campaign], occurrence }), 7);
  assert.equal(free.reserve_url, "/session");
  assert.deepEqual(await discoverLiveSessions(fakeDb({ campaigns: [campaign], occurrence: null }), 7), []);
});

test("joinable sessions: same access rule as /api/live/upcoming, cancelled and finished ones excluded", async () => {
  flags();
  const db = fakeDb({ any: true });
  assert.equal(await hasAccessibleUpcoming(db, 7), true);
  const sql = db.calls[0].sql.replace(/\s+/g, " ");
  assert.ok(sql.includes(liveSessionAccess("$1").replace(/\s+/g, " ")));
  assert.match(sql, /status NOT IN \('cancelled', 'completed'\)/);
  assert.deepEqual(db.calls[0].params, [7]);
  assert.equal(await hasAccessibleUpcoming(fakeDb({ any: false }), 7), false);
});
