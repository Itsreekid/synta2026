// « Bienvenue » sheet decision (services/student-welcome.js) with a scripted database double: who sees it, which
// lesson it points to, that only lessons the student can really open are eligible, the display name and class line,
// and that a database error never breaks the dashboard.
import assert from "node:assert/strict";
import test from "node:test";
import { displayFirstName, studentWelcome, welcomeTrack } from "../services/student-welcome.js";
import { resetCourseCatalogCache } from "../services/course-catalog.js";

// Live discovery (services/live-discovery.js) is scripted too: `profile` is the student row it reads (none = nothing to
// discover), `locked` the premium rows, `offers` the offers rows, `joinable` whether an accessible session exists.
function fakeDb({ state, first, fail = false, profile = null, locked = [], offers = [], joinable = false }) {
  const calls = [];
  return {
    calls,
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (fail) throw Object.assign(new Error("boom"), { code: "XX000" });
      if (sql.includes("SELECT class, branch, role, faculty_program_code FROM users")) return { rows: profile ? [profile] : [] };
      if (sql.includes("WITH viewer_courses")) return { rows: locked };
      if (sql.includes("FROM offers WHERE id = ANY")) return { rows: offers };
      if (sql.includes("AS any")) return { rows: [{ any: joinable }] };
      if (sql.includes("to_regclass('course_categories')")) return { rows: [{ ready: true }] };
      if (sql.includes("lesson_progress")) return { rows: state ? [state] : [] };
      if (sql.includes("course_modules")) return { rows: first ? [first] : [] };
      throw new Error("unexpected query: " + sql.slice(0, 60));
    },
  };
}

test("welcome sheet: shown with one first lesson to a new student who has not started", async () => {
  resetCourseCatalogCache();
  const db = fakeDb({
    state: { recent: true, started: false },
    first: { course_id: 12, course_title: "Info Progress", lesson_id: 345, lesson_title: "Introduction", free: true },
  });
  const welcome = await studentWelcome(db, 7);
  assert.deepEqual(welcome, { lesson: {
    courseId: 12, courseTitle: "Info Progress", lessonId: 345, lessonTitle: "Introduction", free: true,
    href: "/app/course-details?id=12&lesson=345",
  }, freeSession: null, hasLives: false });
  assert.deepEqual(db.calls[0].params, [7, 14]);
  const pick = db.calls.find(call => call.sql.includes("course_modules"));
  assert.deepEqual(pick.params, [7], "the student id is the only parameter of the lesson pick");
  assert.match(pick.sql, /IS DISTINCT FROM 'quiz'/, "quizzes are never the first lesson");
});

test("welcome sheet: only lessons the access check opens (free preview or enrollment), catalogue visibility, catalogue order", async () => {
  resetCourseCatalogCache();
  const db = fakeDb({ state: { recent: true, started: false }, first: null });
  await studentWelcome(db, 7);
  const sql = db.calls.find(call => call.sql.includes("course_modules")).sql.replace(/\s+/g, " ");
  assert.match(sql, /\(c\.owned OR l\.is_preview\)/, "same rule as routes/content.js: is_preview or an active enrollment");
  assert.doesNotMatch(sql, /c\.owned OR c\.is_free/, "a free course still needs enrollment before its lessons open");
  assert.match(sql, /course_audiences/, "class and branch matching comes from course_audiences (multi-class courses)");
  assert.doesNotMatch(sql, /c\.title (I?LIKE|=|~)/, "course names never decide eligibility");
  assert.match(sql, /c\.is_published = true/);
  assert.match(sql, /ORDER BY COALESCE\(c\.catalog_section = 'school', false\) DESC, c\.owned DESC, c\.created_at DESC, cm\.order_index, l\.order_index, l\.id/);
});

test("welcome sheet: still shown, without a lesson, when nothing is open for the student", async () => {
  resetCourseCatalogCache();
  assert.deepEqual(await studentWelcome(fakeDb({ state: { recent: true, started: false }, first: null }), 7),
    { lesson: null, freeSession: null, hasLives: false });
});

test("welcome sheet: « Voir les prochains lives » when a premium session is visible (locked) or a joinable one exists", async () => {
  resetCourseCatalogCache();
  const offerId = "00000000-0000-4000-8000-000000000001";
  const locked = await studentWelcome(fakeDb({
    state: { recent: true, started: false }, first: null,
    profile: { class: "bac", branch: "informatique", role: "user" },
    locked: [{ id: "s1", title: "Révision", description: "", scheduled_at: "2026-12-10T17:00:00Z", duration_minutes: 60,
      status: "scheduled", course_title: "Info Bac", course_thumbnail: null, offer_ids: [offerId] }],
    offers: [{ id: offerId, title: "Pack Bac", target_classes: ["bac"], target_branches: [] }],
  }), 7);
  assert.deepEqual(locked, { lesson: null, freeSession: null, hasLives: true }, "a locked premium session is never the main action");

  const joinable = await studentWelcome(fakeDb({ state: { recent: true, started: false }, first: null, joinable: true }), 7);
  assert.equal(joinable.hasLives, true);
});

test("welcome sheet: discovery failing keeps the sheet (no lives link) instead of hiding it", async () => {
  resetCourseCatalogCache();
  const db = fakeDb({ state: { recent: true, started: false }, first: null });
  const query = db.query;
  db.query = async (sql, params) => {
    if (sql.includes("SELECT class, branch, role, faculty_program_code FROM users") || sql.includes("AS any")) throw new Error("lives down");
    return query(sql, params);
  };
  assert.deepEqual(await studentWelcome(db, 7), { lesson: null, freeSession: null, hasLives: false });
});

test("welcome sheet: hidden for old accounts, students who already opened a lesson, and non-students", async () => {
  resetCourseCatalogCache();
  assert.equal(await studentWelcome(fakeDb({ state: { recent: false, started: false } }), 7), null);
  assert.equal(await studentWelcome(fakeDb({ state: { recent: true, started: true } }), 7), null);
  assert.equal(await studentWelcome(fakeDb({ state: null }), 7), null, "admin or unknown user: no row");
});

test("welcome sheet: a database error hides the sheet instead of failing the dashboard", async () => {
  resetCourseCatalogCache();
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.equal(await studentWelcome(fakeDb({ fail: true }), 7), null);
  } finally {
    console.warn = warn;
  }
});

test("welcome sheet: first name is shown capitalised without touching the stored name", () => {
  assert.equal(displayFirstName("MELKI"), "Melki");
  assert.equal(displayFirstName("melki"), "Melki");
  assert.equal(displayFirstName("  jean-paul "), "Jean-Paul");
  assert.equal(displayFirstName("élodie"), "Élodie");
  assert.equal(displayFirstName(""), "");
  assert.equal(displayFirstName(null), "");
});

test("welcome sheet: subject line and Code Pratique / Bugi links follow the class and branch", () => {
  assert.deepEqual(welcomeTrack("2eme", "informatique"), { subject: "en informatique", coding: true });
  assert.deepEqual(welcomeTrack("bac", "Informatique "), { subject: "en informatique", coding: true });
  assert.deepEqual(welcomeTrack("3eme", "sciences"), { subject: "en sciences", coding: false });
  assert.deepEqual(welcomeTrack("1ere", "informatique"), { subject: null, coding: false }, "1ère has no branch yet");
  assert.deepEqual(welcomeTrack("", "other"), { subject: null, coding: false });
});
