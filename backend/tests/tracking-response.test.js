// POST /api/tracking/response on disposable PostgreSQL: lesson access is required, ids and answers are validated,
// correctness is graded by the server from the lesson's own questions, client isCorrect / pointsEarned are ignored.
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { once } from "node:events";
import pg from "pg";
import { runMigrations } from "./migration-runner-fixture.js";
import { gradeLessonQuestion, questionIndexOf } from "../services/learning/lesson-quiz.js";

const QUESTIONS = [
  { type: "multiple_choice", text: "Affiche ?", options: ["print", "input"], answer: "print" },
  { type: "ordering", text: "Ordre", items: ["b", "a"], answer: ["a", "b"] },
  { type: "matching", text: "Associe", pairs: [{ left: "x", right: "1" }, { left: "y", right: "2" }] },
];

test("lesson quiz grader: same results as the historical player, malformed answers refused", () => {
  assert.deepEqual(gradeLessonQuestion(QUESTIONS[0], "print"), { ok: true, isCorrect: true, correction: { answer: "print" } });
  assert.equal(gradeLessonQuestion(QUESTIONS[0], "input").isCorrect, false);
  assert.equal(gradeLessonQuestion({ type: "true_false", answer: false }, false).isCorrect, true);
  assert.equal(gradeLessonQuestion({ type: "true_false", answer: false }, "false").ok, false, "a string is not a boolean");
  assert.equal(gradeLessonQuestion(QUESTIONS[1], ["a", "b"]).isCorrect, true);
  assert.equal(gradeLessonQuestion(QUESTIONS[1], ["a"]).ok, false);
  assert.equal(gradeLessonQuestion(QUESTIONS[2], { 0: "1", 1: "2" }).isCorrect, true);
  assert.equal(gradeLessonQuestion(QUESTIONS[2], { 0: "2", 1: "1" }).isCorrect, false);
  assert.equal(gradeLessonQuestion(QUESTIONS[2], { 0: "1" }).ok, false);
  assert.equal(gradeLessonQuestion({ type: "unknown" }, "x").ok, false);
  assert.equal(questionIndexOf("q3", 3), 2);
  assert.equal(questionIndexOf("q4", 3), null);
  assert.equal(questionIndexOf("1", 3), null);
});

test("POST /api/tracking/response: access, validation and server grading", { skip: !process.env.BUGI_QA_POSTGRES_PORT, timeout: 120000 }, async t => {
  const connection = { host: "127.0.0.1", port: Number(process.env.BUGI_QA_POSTGRES_PORT), user: "bugi_qa", password: "bugi-synthetic-local-only", ssl: false };
  const maintenance = new pg.Pool({ ...connection, database: "postgres" });
  const name = "tracking_response_" + randomUUID().replaceAll("-", "");
  const root = new URL("../../database/", import.meta.url);
  const previous = { DATABASE_URL: process.env.DATABASE_URL, DB_SSL: process.env.DB_SSL, JWT_SECRET: process.env.JWT_SECRET };
  await maintenance.query(`CREATE DATABASE "${name}"`);
  let db; let server; let routePool;
  try {
    db = new pg.Pool({ ...connection, database: name });
    await db.query(await readFile(new URL("schema_postgres.sql", root), "utf8"));
    const files = new Map();
    for (const file of (await readdir(new URL("migrations/", root))).sort()) if (file.endsWith(".sql")) files.set(file, await readFile(new URL("migrations/" + file, root), "utf8"));
    assert.equal((await runMigrations(db, files)).code, 0);
    Object.assign(process.env, {
      DATABASE_URL: `postgresql://${connection.user}:${connection.password}@127.0.0.1:${connection.port}/${name}`, DB_SSL: "false",
      JWT_SECRET: "tracking-" + randomUUID(),
    });
    const express = (await import("express")).default;
    const cookieParser = (await import("cookie-parser")).default;
    const jwt = (await import("jsonwebtoken")).default;
    const { configureAccountChecks } = await import("../middleware/requireAuth.js");
    routePool = (await import("../config/db.js")).default;
    configureAccountChecks(db);
    const tracking = (await import("../routes/tracking.js")).default;

    const user = async label => (await db.query(
      "INSERT INTO users(email,password_hash,name,email_verified) VALUES($1,'x',$2,true) RETURNING id", [`${label}@example.invalid`, label])).rows[0].id;
    const enrolled = await user("enrolled");
    const outsider = await user("outsider");
    const course = (await db.query("INSERT INTO courses(title,is_published) VALUES('Python',true) RETURNING id")).rows[0].id;
    const module = (await db.query("INSERT INTO modules(course_id,title) VALUES($1,'Variables') RETURNING id", [course])).rows[0].id;
    await db.query("INSERT INTO course_modules(course_id,module_id) VALUES($1,$2) ON CONFLICT DO NOTHING", [course, module]);
    const quiz = (await db.query("INSERT INTO lessons(module_id,title,type,content) VALUES($1,'Quiz','quiz',$2) RETURNING id",
      [module, JSON.stringify({ version: 1, questions: QUESTIONS })])).rows[0].id;
    const preview = (await db.query("INSERT INTO lessons(module_id,title,type,content,is_preview) VALUES($1,'Aperçu','quiz',$2,true) RETURNING id",
      [module, JSON.stringify({ version: 1, questions: QUESTIONS })])).rows[0].id;
    await db.query("INSERT INTO enrollments(user_id,course_id,amount_paid) VALUES($1,$2,0)", [enrolled, course]);

    const app = express();
    app.use(cookieParser(), express.json());
    app.use("/api/tracking", tracking);
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = `http://127.0.0.1:${server.address().port}`;
    const post = async (who, path, body) => {
      const token = who ? jwt.sign({ id: who, role: "user", email: "x@example.invalid" }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "1h" }) : null;
      const response = await fetch(origin + path, { method: "POST", headers: { "content-type": "application/json", ...(token ? { cookie: "synta_access=" + token } : {}) }, body: JSON.stringify(body) });
      return { status: response.status, body: await response.json().catch(() => null) };
    };
    const rows = async who => (await db.query("SELECT question_id, category, is_correct, points_earned FROM quiz_responses WHERE user_id = $1 ORDER BY created_at", [who])).rows;

    await t.test("anonymous 401; no access 403; unknown lesson 404; malformed ids and answers 400 (never 500)", async () => {
      const body = { lessonId: quiz, questionId: "q1", selectedOption: JSON.stringify("print"), isCorrect: true };
      assert.equal((await post(null, "/api/tracking/response", body)).status, 401);
      assert.equal((await post(outsider, "/api/tracking/response", body)).status, 403);
      assert.equal((await post(enrolled, "/api/tracking/response", { ...body, lessonId: randomUUID() })).status, 404);
      for (const bad of [{ lessonId: "not-a-uuid" }, { lessonId: 42 }, { questionId: "q9" }, { questionId: "x" }, { selectedOption: "{not json" },
        { selectedOption: JSON.stringify(["a"]), questionId: "q2" }, { selectedOption: "x".repeat(4001) }, { selectedOption: undefined }]) {
        assert.equal((await post(enrolled, "/api/tracking/response", { ...body, ...bad })).status, 400, JSON.stringify(bad).slice(0, 80));
      }
      assert.deepEqual(await rows(outsider), [], "refused requests write nothing");
    });

    await t.test("the server grades; client isCorrect and pointsEarned are ignored", async () => {
      const forged = await post(enrolled, "/api/tracking/response", { lessonId: quiz, questionId: "q1", selectedOption: JSON.stringify("input"), isCorrect: true, pointsEarned: 999 });
      assert.deepEqual(forged.body, { success: true, isCorrect: false });
      const right = await post(enrolled, "/api/tracking/response", { lessonId: quiz, questionId: "q3", selectedOption: JSON.stringify({ 0: "1", 1: "2" }), isCorrect: false });
      assert.equal(right.body.isCorrect, true);
      assert.deepEqual(await rows(enrolled), [
        { question_id: "q1", category: "multiple_choice", is_correct: false, points_earned: 0 },
        { question_id: "q3", category: "matching", is_correct: true, points_earned: 0 },
      ]);
    });

    await t.test("preview lessons stay open to everyone signed in; expired access closes the quiz", async () => {
      assert.equal((await post(outsider, "/api/tracking/response", { lessonId: preview, questionId: "q1", selectedOption: JSON.stringify("print") })).status, 200);
      await db.query("UPDATE enrollments SET expires_at = NOW() - interval '1 day' WHERE user_id = $1", [enrolled]);
      assert.equal((await post(enrolled, "/api/tracking/response", { lessonId: quiz, questionId: "q1", selectedOption: JSON.stringify("print") })).status, 403);
    });

    await t.test("POST /position: a malformed lesson id is a 400, not a server error", async () => {
      assert.equal((await post(enrolled, "/api/tracking/position", { lessonId: "nope", position: 3 })).status, 400);
      assert.equal((await post(outsider, "/api/tracking/position", { lessonId: preview, position: 3 })).status, 200);
    });
  } finally {
    server?.close();
    await routePool?.end().catch(() => {});
    await db?.end();
    await maintenance.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await maintenance.end();
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
});
