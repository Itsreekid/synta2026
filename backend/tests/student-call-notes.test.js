// « Notes d'appel » (admin-only notes per student) and the students list « Avec offre / Sans offre » columns,
// on disposable PostgreSQL. Migration 202612110001 is held back first, then applied through the real migration runner.
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { once } from "node:events";
import pg from "pg";
import { runMigrations } from "./migration-runner-fixture.js";

const NOTES = "202612110001_student_call_notes.sql";

test("call notes: hidden before the migration, admin-only CRUD after it, latest note in the students list", {
  skip: !process.env.BUGI_QA_POSTGRES_PORT, timeout: 120000,
}, async t => {
  const connection = { host: "127.0.0.1", port: Number(process.env.BUGI_QA_POSTGRES_PORT), user: "bugi_qa", password: "bugi-synthetic-local-only", ssl: false };
  const maintenance = new pg.Pool({ ...connection, database: "postgres" });
  const name = "call_notes_" + randomUUID().replaceAll("-", "");
  const root = new URL("../../database/", import.meta.url);
  const previous = Object.fromEntries(["DATABASE_URL", "DB_SSL", "JWT_SECRET", "CLOUDFLARE_ACCOUNT_ID", "R2_ACCESS_KEY", "R2_SECRET_KEY", "R2_BUCKET"]
    .map(key => [key, process.env[key]]));
  await maintenance.query(`CREATE DATABASE "${name}"`);
  let db; let server; let routePool;
  try {
    db = new pg.Pool({ ...connection, database: name });
    await db.query(await readFile(new URL("schema_postgres.sql", root), "utf8"));
    const files = new Map();
    for (const file of (await readdir(new URL("migrations/", root))).sort()) if (file.endsWith(".sql")) files.set(file, await readFile(new URL("migrations/" + file, root), "utf8"));
    assert.ok(files.has(NOTES), "migration promoted");
    const notesSql = files.get(NOTES);
    files.delete(NOTES);
    files.delete("202612280002_staff_members.sql"); // extends the notes table, so it can only follow it (staff-space.test.js)
    assert.equal((await runMigrations(db, files)).code, 0);

    Object.assign(process.env, {
      DATABASE_URL: `postgresql://${connection.user}:${connection.password}@127.0.0.1:${connection.port}/${name}`, DB_SSL: "false",
      JWT_SECRET: "call-notes-" + randomUUID(), CLOUDFLARE_ACCOUNT_ID: "0".repeat(32),
      R2_ACCESS_KEY: "synthetic", R2_SECRET_KEY: "synthetic", R2_BUCKET: "synthetic-call-notes-test",
    });
    const express = (await import("express")).default;
    const cookieParser = (await import("cookie-parser")).default;
    const jwt = (await import("jsonwebtoken")).default;
    const { configureAccountChecks } = await import("../middleware/requireAuth.js");
    routePool = (await import("../config/db.js")).default;

    const user = async (label, role = "user") => (await db.query(
      "INSERT INTO users(email,password_hash,name,phone,class,branch,role,email_verified) VALUES($1,'x',$2,'22000000','bac','informatique',$3,true) RETURNING id",
      [`${label}@example.invalid`, label, role])).rows[0].id;
    const adminId = await user("Admin Synta", "admin");
    const amira = await user("amira");
    const omar = await user("omar");

    const app = express();
    app.use(cookieParser(), express.json());
    configureAccountChecks(db);
    app.use((await import("../routes/admin-student-notes.js")).createAdminStudentNotesRouter(db));
    app.use((await import("../routes/admin-api.js")).default);
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = `http://127.0.0.1:${server.address().port}`;
    const token = (id, role = "user") => jwt.sign({ id, role, email: "x@example.invalid" }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "1h" });
    const api = async (who, method, path, body, role = "admin") => {
      const response = await fetch(origin + path, { method,
        headers: { ...(who ? { cookie: "synta_access=" + token(who, role) } : {}), ...(body ? { "content-type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined });
      const text = await response.text();
      let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
      return { status: response.status, body: data };
    };
    const notesUrl = id => `/api/admin/students/${id}/call-notes`;

    await t.test("before the migration: 503, students list keeps working without note columns", async () => {
      assert.equal((await api(adminId, "GET", notesUrl(amira))).status, 503);
      assert.equal((await api(adminId, "POST", notesUrl(amira), { note: "Bonjour" })).status, 503);
      const list = await api(adminId, "GET", "/api/admin/students?pageSize=50");
      assert.equal(list.status, 200);
      assert.equal(list.body.callNotes, false);
      assert.ok(list.body.data.every(row => !("last_call_note" in row)));
    });

    await t.test("migration 202612110001 applies through the real runner and is recorded", async () => {
      const sql = notesSql;
      const result = await runMigrations(db, new Map([...files, [NOTES, sql]]));
      assert.equal(result.code, 0, result.logs.join("\n"));
      assert.equal((await db.query("SELECT to_regclass('student_call_notes') IS NOT NULL AS ok")).rows[0].ok, true);
      assert.equal((await runMigrations(db, new Map([...files, [NOTES, sql]]))).code, 0, "re-run is a no-op");
    });

    await t.test("authorization and validation", async () => {
      assert.equal((await api(null, "GET", notesUrl(amira))).status, 401);
      assert.equal((await api(amira, "GET", notesUrl(amira), null, "user")).status, 403, "students never see notes");
      assert.equal((await api(amira, "POST", notesUrl(omar), { note: "x" }, "user")).status, 403);
      assert.equal((await api(adminId, "GET", notesUrl("not-a-uuid"))).status, 400);
      assert.equal((await api(adminId, "GET", notesUrl(randomUUID()))).status, 404);
      assert.equal((await api(adminId, "GET", notesUrl(adminId))).status, 404, "admins are not students");
      assert.equal((await api(adminId, "POST", notesUrl(amira), { note: "   " })).status, 400);
      assert.equal((await api(adminId, "POST", notesUrl(amira), { note: "x".repeat(2001) })).status, 400);
      assert.equal((await api(adminId, "POST", notesUrl(randomUUID()), { note: "ok" })).status, 404);
    });

    await t.test("add, list newest first, latest note in the list, delete", async () => {
      const first = await api(adminId, "POST", notesUrl(amira), { note: "Pas de réponse." });
      assert.equal(first.status, 201);
      await db.query("UPDATE student_call_notes SET created_at = NOW() - interval '2 days' WHERE id = $1", [first.body.note.id]);
      const second = await api(adminId, "POST", notesUrl(amira), { note: "  Intéressée par le Pack Bac, rappeler lundi.  " });
      assert.equal(second.status, 201);
      assert.equal(second.body.note.note, "Intéressée par le Pack Bac, rappeler lundi.");
      assert.equal(second.body.note.author, "Admin Synta");

      const list = await api(adminId, "GET", notesUrl(amira));
      assert.deepEqual(list.body.notes.map(n => [n.note, n.author]),
        [["Intéressée par le Pack Bac, rappeler lundi.", "Admin Synta"], ["Pas de réponse.", "Admin Synta"]]);
      assert.deepEqual((await api(adminId, "GET", notesUrl(omar))).body.notes, []);

      const students = await api(adminId, "GET", "/api/admin/students?pageSize=50&offerFilter=without");
      assert.equal(students.body.callNotes, true);
      const row = students.body.data.find(r => r.id === amira);
      assert.equal(row.call_notes_count, 2);
      assert.equal(row.last_call_note.note, "Intéressée par le Pack Bac, rappeler lundi.");
      const other = students.body.data.find(r => r.id === omar);
      assert.deepEqual([other.call_notes_count, other.last_call_note], [0, null]);

      assert.equal((await api(adminId, "DELETE", `${notesUrl(omar)}/${first.body.note.id}`)).status, 404, "note belongs to another student");
      assert.equal((await api(amira, "DELETE", `${notesUrl(amira)}/${first.body.note.id}`, null, "user")).status, 403);
      assert.equal((await api(adminId, "DELETE", `${notesUrl(amira)}/${first.body.note.id}`)).status, 200);
      assert.equal((await api(adminId, "GET", notesUrl(amira))).body.notes.length, 1);
    });

    await t.test("deleting a student removes their notes; deleting the author keeps them", async () => {
      const writer = await user("writer", "admin");
      await api(writer, "POST", notesUrl(omar), { note: "Note d'un autre admin" });
      await db.query("DELETE FROM users WHERE id = $1", [writer]);
      const kept = (await api(adminId, "GET", notesUrl(omar))).body.notes;
      assert.deepEqual(kept.map(n => [n.note, n.author]), [["Note d'un autre admin", null]]);
      await db.query("DELETE FROM users WHERE id = $1", [omar]);
      assert.equal((await db.query("SELECT count(*)::int AS n FROM student_call_notes WHERE student_id = $1", [omar])).rows[0].n, 0);
    });
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    await routePool?.end().catch(() => {});
    await db?.end();
    await maintenance.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await maintenance.end();
    for (const [key, value] of Object.entries(previous)) value === undefined ? delete process.env[key] : process.env[key] = value;
  }
});
