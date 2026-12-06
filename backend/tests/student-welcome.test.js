// « Bienvenue » sheet decision (services/student-welcome.js) with a scripted database double: who sees it, which
// lesson it points to, and that a database error never breaks the dashboard. SQL ranking itself is exercised on the
// real catalogue queries; here we check the decision flow and the link shape.
import assert from "node:assert/strict";
import test from "node:test";
import { studentWelcome } from "../services/student-welcome.js";
import { resetCourseCatalogCache } from "../services/course-catalog.js";

function fakeDb({ state, first, fail = false }) {
  const calls = [];
  return {
    calls,
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (fail) throw Object.assign(new Error("boom"), { code: "XX000" });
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
    first: { course_id: 12, course_title: "Physique 3ème Sciences", lesson_id: 345, lesson_title: "Introduction" },
  });
  const welcome = await studentWelcome(db, 7);
  assert.deepEqual(welcome, { lesson: {
    courseId: 12, courseTitle: "Physique 3ème Sciences", lessonId: 345, lessonTitle: "Introduction",
    href: "/app/course-details?id=12&lesson=345",
  } });
  assert.deepEqual(db.calls[0].params, [7, 14]);
  const pick = db.calls.find(call => call.sql.includes("course_modules"));
  assert.deepEqual(pick.params, [7], "the student id is the only parameter of the lesson pick");
  assert.match(pick.sql, /IS DISTINCT FROM 'quiz'/, "quizzes are never the first lesson");
});

test("welcome sheet: still shown, without a lesson, when nothing is open for the student", async () => {
  resetCourseCatalogCache();
  assert.deepEqual(await studentWelcome(fakeDb({ state: { recent: true, started: false }, first: null }), 7), { lesson: null });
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
