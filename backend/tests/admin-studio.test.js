// Synta Studio read model (services/admin-studio.js): no schema change, optional tables detected at runtime.
import { test } from "node:test";
import assert from "node:assert/strict";
import { studioChapter, deleteStudioChapter } from "../services/admin-studio.js";

function fakeClient(chapter) {
  const calls = [];
  return {
    calls,
    async query(sql, params) {
      calls.push(sql.trim().split(/\s+/).slice(0, 3).join(" "));
      if (sql.includes("FOR UPDATE")) return { rows: chapter ? [chapter] : [] };
      return { rows: [], rowCount: 1 };
    }
  };
}

test("deleting a chapter removes it and writes an audit entry in one transaction", async () => {
  const client = fakeClient({ title: "Les tableaux", lesson_count: 2, course_count: 1 });
  const deleted = await deleteStudioChapter(client, "admin-1", "m1");
  assert.equal(deleted.title, "Les tableaux");
  assert.deepEqual(client.calls.map(call => call.split(" ")[0]), ["BEGIN", "SELECT", "DELETE", "INSERT", "COMMIT"]);
  assert.match(client.calls[3], /INSERT INTO admin_audit_log/);
});

test("deleting a missing chapter rolls back and returns null", async () => {
  const client = fakeClient(null);
  assert.equal(await deleteStudioChapter(client, "admin-1", "m1"), null);
  assert.deepEqual(client.calls.map(call => call.split(" ")[0]), ["BEGIN", "SELECT", "ROLLBACK"]);
});

function fakeDb({ chapter, tables = [], activities = [], sessions = [] }) {
  const calls = [];
  return {
    calls,
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.includes("FROM modules m WHERE m.id")) return { rows: chapter ? [chapter] : [] };
      if (sql.includes("to_regclass")) return { rows: tables.map(name => ({ name })) };
      if (sql.includes("FROM learning_activities")) return { rows: activities };
      if (sql.includes("FROM live_sessions")) return { rows: sessions };
      throw new Error("unexpected query: " + sql);
    }
  };
}

const base = { id: "m1", title: "La boucle Pour", description: null, lessons: [],
  courses: [{ id: "c1", title: "2ème Info" }, { id: "c2", title: "Bac" }] };

test("missing chapter returns null", async () => {
  assert.equal(await studioChapter(fakeDb({ chapter: null }), "m1"), null);
});

test("activities are null while the Banque d'activités tables are absent; sessions use the linked courses", async () => {
  const db = fakeDb({ chapter: { ...base }, sessions: [{ id: "s1", has_replay: true }] });
  const chapter = await studioChapter(db, "m1");
  assert.equal(chapter.activities, null);
  assert.deepEqual(chapter.sessions, [{ id: "s1", has_replay: true }]);
  const live = db.calls.find(call => call.sql.includes("FROM live_sessions"));
  assert.deepEqual(live.params, [["c1", "c2"]]);
  assert.doesNotMatch(live.sql, /live_session_courses/);
  assert.doesNotMatch(live.sql, /zoom_start_url/);
  assert.ok(db.calls.every(call => /^\s*(SELECT|WITH)/i.test(call.sql)), "read-only");
});

test("activities and multi-course sessions are read when their tables exist", async () => {
  const db = fakeDb({ chapter: { ...base }, tables: ["learning_activities", "learning_activity_courses", "live_session_courses"],
    activities: [{ id: "a1", type: "code_challenge" }] });
  const chapter = await studioChapter(db, "m1");
  assert.deepEqual(chapter.activities, [{ id: "a1", type: "code_challenge" }]);
  assert.match(db.calls.find(call => call.sql.includes("FROM live_sessions")).sql, /live_session_courses/);
});

test("a chapter linked to no course skips the course-level queries", async () => {
  const db = fakeDb({ chapter: { ...base, courses: [] }, tables: ["learning_activities", "learning_activity_courses"] });
  const chapter = await studioChapter(db, "m1");
  assert.deepEqual(chapter.activities, []);
  assert.deepEqual(chapter.sessions, []);
  assert.ok(!db.calls.some(call => call.sql.includes("FROM live_sessions")));
});
