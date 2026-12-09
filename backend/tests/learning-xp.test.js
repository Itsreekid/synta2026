// Learning engine Phase 2 on disposable PostgreSQL, through the real routes: flags and readiness, the XP migration (promoted 2026-12-08)
// (additive, idempotent, seeds), the XP core (amounts by difficulty, caps, partial awards, idempotency, concurrency,
// snapshot of the difficulty, append-only ledger, account deletion), levels and ranks, server-graded mini-défis
// (payload without answers, per-question grading, deadline, snapshot, 2/3 integer pass, one quiz.passed), lesson video
// evidence (plausibility budget, seeks, speed, replays, PDF never) and the admin « XP et niveaux » API (audited).
import assert from "node:assert/strict";
import test from "node:test";
import { createHash, randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { once } from "node:events";
import pg from "pg";
import { runMigrations } from "./migration-runner-fixture.js";
import { progressFor, quizPassed } from "../services/learning/xp.js";
import { clipToBudget, markBuckets, readSegments } from "../services/learning/lesson-evidence.js";

const XP_MIGRATION = "202612070001_learning_xp.sql";
const threshold = level => 25 * (level - 1) + 2 * (level - 1) * (level - 2);

test("XP pure helpers: integer pass rule, levels, ranks, segments", () => {
  const pass = { numerator: 2, denominator: 3 };
  assert.equal(quizPassed(2, 3, pass), true, "2/3 passes although 2/3 < 0.67");
  assert.equal(quizPassed(1, 3, pass), false);
  assert.equal(quizPassed(3, 3, pass), true);
  assert.equal(quizPassed(0, 0, pass), false);
  assert.equal(quizPassed(7, 10, { numerator: 7, denominator: 10 }), true, "configurable thresholds");
  const levels = Array.from({ length: 100 }, (_, index) => ({ level: index + 1, threshold: threshold(index + 1) }));
  const ranks = ["novice", "learner", "explorer"].map((key, index) => ({ position: index + 1, key, first_level: index * 10 + 1, labels: { fr: key } }));
  const config = { levels, ranks };
  assert.equal(progressFor(24, config).level, 1);
  assert.equal(progressFor(25, config).level, 2);
  assert.equal(progressFor(26, config).intoLevel, 1);
  assert.equal(progressFor(429, config).rank.key, "novice");
  assert.equal(progressFor(430, config).level, 11);
  assert.equal(progressFor(430, config).rank.key, "learner");
  assert.equal(progressFor(10_000_000, config).level, 100);
  assert.equal(progressFor(10_000_000, config).nextLevelAt, null, "beyond the last level: no next threshold");
  assert.deepEqual([threshold(1), threshold(2), threshold(11), threshold(91), threshold(100)], [0, 25, 430, 18270, 21879]);
  assert.deepEqual(readSegments([[0, 10], [50, 60]], 300), [[0, 10], [50, 60]]);
  assert.equal(readSegments([[10, 5]], 300), null);
  assert.equal(readSegments(Array.from({ length: 21 }, () => [0, 1]), 300), null);
  assert.deepEqual(clipToBudget([[0, 20], [100, 130]], 27.5), [[0, 20], [100, 107.5]]);
  assert.equal(markBuckets("0".repeat(100), [[0, 30]], 300).indexOf("0"), 10);
});

test("learning engine phase 2: XP, ranks, mini-défis, evidence, admin", { skip: !process.env.BUGI_QA_POSTGRES_PORT, timeout: 300000 }, async t => {
  const connection = { host: "127.0.0.1", port: Number(process.env.BUGI_QA_POSTGRES_PORT), user: "bugi_qa", password: "bugi-synthetic-local-only", ssl: false };
  const maintenance = new pg.Pool({ ...connection, database: "postgres" });
  const name = "learning_xp_" + randomUUID().replaceAll("-", "");
  const root = new URL("../../database/", import.meta.url);
  const envKeys = ["DATABASE_URL", "DB_SSL", "JWT_SECRET", "CLOUDFLARE_ACCOUNT_ID", "R2_ACCESS_KEY", "R2_SECRET_KEY", "R2_BUCKET",
    "LEARNING_STUDIO_ENABLED", "LEARNING_PRACTICE_ENABLED", "LEARNING_PILOT_USER_IDS", "LEARNING_XP_ENABLED", "LEARNING_QUIZ_SERVER_GRADING",
    "LEARNING_LESSON_EVIDENCE", "LEARNING_PRACTICE_XP_ENABLED", "LEARNING_XP_ALL_STUDENTS"];
  const previous = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
  await maintenance.query(`CREATE DATABASE "${name}"`);
  let db; let server; let routePool;
  try {
    db = new pg.Pool({ ...connection, database: name });
    await db.query(await readFile(new URL("schema_postgres.sql", root), "utf8"));
    const files = new Map();
    // Promoted 2026-12-08: replay production's order — everything before Phase 2 first, then the XP migration. The
    // Phase 3D achievements migration (promoted 2026-12-09) builds on Phase 2, so it stays out of this Phase 2 scenario.
    // The launch economy (202612100001) needs Phase 2 and 3D too; covered by tests/learning-xp-economy.test.js.
    const LATER = new Set([XP_MIGRATION, "202612090001_learning_achievements_streaks.sql", "202612100001_xp_economy_launch.sql"]);
    for (const file of (await readdir(new URL("migrations/", root))).sort()) if (file.endsWith(".sql") && !LATER.has(file)) files.set(file, await readFile(new URL("migrations/" + file, root), "utf8"));
    assert.equal((await runMigrations(db, files)).code, 0, "the inventory before Phase 2 applies");
    const xpSql = await readFile(new URL("migrations/" + XP_MIGRATION, root), "utf8");
    assert.equal(createHash("sha256").update(xpSql).digest("hex"), "b82b6f6786a052cb5aaf87fba68b15bb35a14e27bd6844c9d7d5ed6244382d7b", "promoted unchanged (approved checksum)");

    Object.assign(process.env, {
      DATABASE_URL: `postgresql://${connection.user}:${connection.password}@127.0.0.1:${connection.port}/${name}`, DB_SSL: "false",
      JWT_SECRET: "learning-xp-" + randomUUID(), CLOUDFLARE_ACCOUNT_ID: "0".repeat(32),
      R2_ACCESS_KEY: "synthetic", R2_SECRET_KEY: "synthetic", R2_BUCKET: "synthetic-learning-xp",
      LEARNING_STUDIO_ENABLED: "true", LEARNING_PRACTICE_ENABLED: "true", LEARNING_PILOT_USER_IDS: "",
      LEARNING_XP_ENABLED: "false", LEARNING_QUIZ_SERVER_GRADING: "false", LEARNING_LESSON_EVIDENCE: "false", LEARNING_PRACTICE_XP_ENABLED: "false", LEARNING_XP_ALL_STUDENTS: "true",
    });
    const express = (await import("express")).default;
    const cookieParser = (await import("cookie-parser")).default;
    const jwt = (await import("jsonwebtoken")).default;
    const { configureAccountChecks } = await import("../middleware/requireAuth.js");
    const flags = await import("../services/learning/flags.js");
    const xp = await import("../services/learning/xp.js");
    routePool = (await import("../config/db.js")).default;
    configureAccountChecks(db);
    flags.resetLearningCache();

    const user = async (label, klass = "bac", branch = "informatique", role = "user") => (await db.query(
      "INSERT INTO users(email,password_hash,name,phone,class,branch,role,email_verified) VALUES($1,'x',$2,'22000000',$3,$4,$5,true) RETURNING id",
      [`${label}@example.invalid`, label, klass, branch, role])).rows[0].id;
    const adminId = await user("admin", null, null, "admin");
    const amine = await user("amine");
    const sarra = await user("sarra");
    const outsider = await user("yassine");
    const course = (await db.query("INSERT INTO courses(title,description,is_published,price) VALUES('Python','d',true,30) RETURNING id")).rows[0].id;
    const module = (await db.query("INSERT INTO modules(course_id,title) VALUES($1,'Chapitre 1') RETURNING id", [course])).rows[0].id;
    await db.query("INSERT INTO course_modules(course_id,module_id) VALUES($1,$2) ON CONFLICT DO NOTHING", [course, module]);
    const QUESTIONS = [
      { type: "multiple_choice", text: "Affiche ?", options: ["print", "input"], answer: "print" },
      { type: "ordering", text: "Ordre", items: ["a", "b", "c"], answer: ["a", "b", "c"] },
      { type: "matching", text: "Associe", pairs: [{ left: "x", right: "1" }, { left: "y", right: "2" }] },
    ];
    const lesson = async (title, type, extra = {}) => (await db.query(
      "INSERT INTO lessons(module_id,title,type,content,video_key,pdf_key,duration,is_preview) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id",
      [module, title, type, JSON.stringify(extra.content ?? {}), extra.video ?? null, extra.pdf ?? null, extra.duration ?? null, extra.preview ?? false])).rows[0].id;
    const quiz = await lesson("Mini-défi 1", "quiz", { content: { version: 1, questions: QUESTIONS, timeLimitSeconds: 60 } });
    const previewQuiz = await lesson("Mini-défi aperçu", "quiz", { content: { version: 1, questions: QUESTIONS }, preview: true });
    const video = await lesson("Les variables", "video", { video: "lessons/synthetic.mp4", duration: 300 });
    const pdf = await lesson("Fiche PDF", "pdf", { pdf: "lessons/synthetic.pdf" });
    await db.query("INSERT INTO enrollments(user_id,course_id,amount_paid) VALUES($1,$2,30),($3,$2,30)", [amine, course, sarra]);
    const snapshot = async () => (await db.query(`SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM enrollments) AS enrollments,
      (SELECT COUNT(*) FROM lessons) AS lessons, (SELECT md5(string_agg(content::text, ',' ORDER BY id)) FROM lessons) AS contents,
      (SELECT COUNT(*) FROM transactions) AS transactions, (SELECT COALESCE(SUM(balance),0)::text FROM users) AS balances`)).rows[0];
    const before = await snapshot();

    const app = express();
    app.use(cookieParser(), express.json({ limit: "1mb" }));
    app.use((await import("../routes/learning-api.js")).createLearningRouter(db));
    app.use((await import("../routes/admin-learning-api.js")).createAdminLearningRouter(db));
    app.use((await import("../routes/learning-xp-api.js")).createLearningXpRouter(db));
    app.use("/api/tracking", (await import("../routes/tracking.js")).default);
    app.use("/api/content", (await import("../routes/content.js")).default);
    app.use((req, res) => res.status(404).json({ error: "Route not found" }));
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = `http://127.0.0.1:${server.address().port}`;
    const token = (id, role = "user") => jwt.sign({ id, role, email: "x@example.invalid" }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "1h" });
    const api = async (who, method, path, body) => {
      const response = await fetch(origin + path, { method, redirect: "manual",
        headers: { ...(who ? { cookie: "synta_access=" + token(who, who === adminId ? "admin" : "user") } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined });
      const text = await response.text();
      let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
      return { status: response.status, body: data };
    };
    const ok = (response, status = 200) => { assert.equal(response.status, status, JSON.stringify(response.body)); return response.body; };
    const ledger = async who => (await db.query("SELECT kind, amount, rule_event_type, computation FROM xp_ledger WHERE user_id = $1 ORDER BY id", [who])).rows;
    const total = async who => Number((await db.query("SELECT COALESCE((SELECT total FROM user_xp_totals WHERE user_id = $1), 0) AS t", [who])).rows[0].t);
    const events = async (who, type) => Number((await db.query("SELECT COUNT(*) FROM learning_events WHERE user_id = $1 AND event_type = $2", [who, type])).rows[0].count);

    // Practice content (Phase 1 Studio API, tables already applied by the committed inventory).
    const subject = (await db.query("INSERT INTO course_categories(kind,label,sort_order) VALUES('subject','Algorithmique',10) RETURNING id")).rows[0].id;
    const programme = ok(await api(adminId, "POST", "/api/admin/learning/programmes", {
      slug: "bac-informatique", title: "Bac Informatique", kind: "academic", status: "published", subjectId: subject,
      audiences: [{ class: "bac", branch: "informatique" }], levels: [{ code: "bac", label: "Bac" }],
    }), 201).id;
    const activity = async (title, difficulty) => {
      const id = ok(await api(adminId, "POST", "/api/admin/learning/activities", {
        type: "single_choice", title, externalId: null, subjectId: subject, contentLocale: "fr", programmingLanguage: "python", difficulty, estimatedSeconds: 60,
        audience: { type: "general" }, access: "free", competencyIds: [], programmes: [{ programmeId: programme, levelId: null }],
        content: { prompt: "Quelle fonction affiche ?", options: ["print", "input", "len"] }, solution: { answer: "a", explanation: "print affiche." },
      }), 201).id;
      ok(await api(adminId, "POST", `/api/admin/learning/activities/${id}/publish`, {}));
      return id;
    };
    const easy = await activity("Facile", 1);
    const medium = await activity("Moyen", 3);
    const hard = await activity("Difficile", 5);
    const raced = await activity("Concurrence", 4);
    const solve = async (who, activityId, answer = "a") => {
      const start = ok(await api(who, "POST", "/api/learning/attempts", { activityId, programmeId: programme }));
      return ok(await api(who, "POST", `/api/learning/attempts/${start.attemptId}/submit`, { response: { answer } }));
    };

    await t.test("flags off: XP and quiz URLs are unknown, lesson payloads and position saves unchanged", async () => {
      for (const [who, method, path] of [[amine, "GET", "/api/learning/xp/summary"], [null, "GET", "/api/learning/xp/summary"],
        [amine, "POST", "/api/learning/lesson-quiz/attempts"]]) assert.equal((await api(who, method, path, method === "POST" ? {} : undefined)).status, 404, path);
      const payload = ok(await api(amine, "GET", `/api/content/lesson/${quiz}`));
      assert.equal(payload.lesson.content.questions[0].answer, "print", "legacy payload while the flag is off");
      assert.deepEqual(ok(await api(amine, "POST", "/api/tracking/position", { lessonId: video, position: 12, segments: [[0, 12]], duration: 300 })), { success: true });
      const solved = await solve(amine, easy);
      assert.equal(solved.isCorrect, true);
      assert.equal(solved.xp, undefined, "no XP field while XP is off");
    });

    await t.test("flags on before the Phase 2 migration: 503 for XP routes, legacy quiz payload, nothing created", async () => {
      Object.assign(process.env, { LEARNING_XP_ENABLED: "true", LEARNING_QUIZ_SERVER_GRADING: "true", LEARNING_LESSON_EVIDENCE: "true" });
      flags.resetLearningCache();
      assert.equal((await api(amine, "GET", "/api/learning/xp/summary")).status, 503);
      assert.equal((await api(amine, "POST", "/api/learning/lesson-quiz/attempts", { lessonId: quiz })).status, 503);
      assert.equal((await api(adminId, "GET", "/api/admin/learning/xp")).status, 503);
      assert.equal(ok(await api(amine, "GET", `/api/content/lesson/${quiz}`)).lesson.content.questions[0].answer, "print", "the quiz keeps working");
      assert.deepEqual(ok(await api(amine, "POST", "/api/tracking/position", { lessonId: video, position: 20, segments: [[12, 20]] })), { success: true });
      const solved = await solve(amine, medium);
      assert.equal(solved.xp, undefined, "events still recorded, no XP without the tables");
      assert.equal((await db.query("SELECT to_regclass('xp_ledger') AS t")).rows[0].t, null);
    });

    await t.test("migration: additive, idempotent, seeded; existing rows unchanged; no backfill", async () => {
      const result = await runMigrations(db, new Map([...files, [XP_MIGRATION, xpSql]]));
      assert.equal(result.code, 0, result.logs.join("\n"));
      assert.equal((await runMigrations(db, new Map([...files, [XP_MIGRATION, xpSql]]))).code, 0, "re-running the ledger is a no-op");
      await db.query(xpSql);
      assert.ok(!/\bDROP\b|\bTRUNCATE\b|DELETE FROM|ALTER TABLE/i.test(xpSql), "additive only");
      assert.deepEqual(await snapshot(), before, "no existing row changed");
      const { rows: levels } = await db.query("SELECT level, threshold FROM xp_levels ORDER BY level");
      assert.equal(levels.length, 100);
      assert.deepEqual([levels[1].threshold, levels[10].threshold, levels[99].threshold], [25, 430, 21879]);
      assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM xp_ranks")).rows[0].n, 10);
      assert.deepEqual((await db.query("SELECT amount_by_difficulty FROM xp_rules WHERE event_type = 'activity.solved'")).rows[0].amount_by_difficulty,
        { 1: 5, 2: 5, 3: 10, 4: 20, 5: 20 });
      assert.equal((await db.query("SELECT active FROM xp_rules WHERE event_type = 'activity.practiced'")).rows[0].active, false, "browser coding XP inactive");
      assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM xp_ledger")).rows[0].n, 0, "Phase 1 events are never credited (Decision 5)");
      await db.query("UPDATE xp_rules SET amount = 11 WHERE event_type = 'lesson.completed'");
      await db.query(xpSql);
      assert.equal((await db.query("SELECT amount FROM xp_rules WHERE event_type = 'lesson.completed'")).rows[0].amount, 11, "a re-run never overrides admin edits");
      await db.query("UPDATE xp_rules SET amount = 10 WHERE event_type = 'lesson.completed'");
      flags.resetLearningCache();
      xp.invalidateXpConfig();
    });

    await t.test("practice XP by difficulty snapshot; wrong answers, repeats and old events earn nothing", async () => {
      const wrong = await solve(amine, hard, "b");
      assert.equal(wrong.isCorrect, false);
      assert.equal(wrong.xp, undefined);
      const hardSolved = await solve(amine, hard);
      assert.equal(hardSolved.xp.awarded, 20);
      assert.equal(hardSolved.xp.status, "awarded");
      assert.equal(hardSolved.xp.progress.total, 20);
      assert.equal(hardSolved.xp.progress.rank.key, "novice");
      const again = await solve(amine, hard);
      assert.equal(again.firstSolve, false);
      assert.equal(again.xp, undefined, "a revision earns nothing");
      assert.equal((await solve(amine, medium)).xp, undefined, "solved before the migration: never credited");
      await db.query("UPDATE learning_activities SET difficulty = 1 WHERE id = $1", [hard]);
      assert.deepEqual((await ledger(amine)).map(row => row.amount), [20], "the past award is self-describing and unchanged");
      assert.equal((await solve(sarra, hard)).xp.awarded, 5, "a new solve uses the difficulty at solve time");
    });

    await t.test("concurrency: ten parallel correct submissions → one event, one ledger row", async () => {
      const starts = [];
      const first = ok(await api(sarra, "POST", "/api/learning/attempts", { activityId: raced, programmeId: programme }));
      starts.push(first.attemptId);
      const results = await Promise.all(Array.from({ length: 10 }, () => api(sarra, "POST", `/api/learning/attempts/${first.attemptId}/submit`, { response: { answer: "a" } })));
      assert.ok(results.every(result => result.status === 200), JSON.stringify(results.map(r => r.status)));
      assert.equal(results.filter(result => result.body.xp?.awarded === 20).length, 1);
      assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM xp_ledger l JOIN learning_events e ON e.id = l.event_id WHERE l.user_id = $1 AND e.source_id = $2", [sarra, raced])).rows[0].n, 1);
      assert.equal(await total(sarra), 25);
    });

    await t.test("caps: per rule, global 150 (Africa/Tunis day), partial award, cap never blocks learning", async () => {
      const client = await db.connect();
      const capUser = await user("cap");
      const award = async (eventType, metadata = {}) => {
        await client.query("BEGIN");
        const { rows: [event] } = await client.query(
          "INSERT INTO learning_events (user_id, event_type, source_type, source_id, dedupe_key, verification, metadata) VALUES ($1,$2,'lesson',$3,$4,'server',$5) RETURNING id",
          [capUser, eventType, randomUUID(), `${eventType}:${randomUUID()}`, JSON.stringify(metadata)]);
        const result = await xp.awardForEvent(client, { userId: capUser, eventId: event.id, eventType, metadata });
        await client.query("COMMIT");
        return result;
      };
      try {
        const quizzes = [];
        for (let index = 0; index < 5; index++) quizzes.push(await award("quiz.passed"));
        assert.deepEqual(quizzes.map(row => row.awarded), [15, 15, 15, 15, 0], "quiz rule cap 60/day");
        assert.equal(quizzes[4].status, "capped");
        assert.equal(quizzes[4].message, xp.CAP_MESSAGE);
        const solved = [];
        for (let index = 0; index < 6; index++) solved.push(await award("activity.solved", { difficulty: 5 }));
        // 60 (quizzes) + 4 × 20 = 140, then 10 left under the global 150 → partial, then nothing.
        assert.deepEqual(solved.map(row => row.awarded), [20, 20, 20, 20, 10, 0]);
        assert.equal(solved[4].status, "partial");
        assert.deepEqual(solved[4].today, { earned: 150, cap: 150, reached: true });
        assert.equal(solved[5].status, "capped");
        assert.equal(await events(capUser, "activity.solved"), 6, "capped events are still recorded (learning never blocked)");
        assert.equal(await total(capUser), 150);
        const { rows: [counter] } = await db.query(
          "SELECT period_key::text = (NOW() AT TIME ZONE 'Africa/Tunis')::date::text AS tunis FROM xp_period_counters WHERE user_id = $1 AND scope = 'global'", [capUser]);
        assert.equal(counter.tunis, true, "the day is the Africa/Tunis day");
        assert.equal((await ledger(capUser)).at(-1).computation.cappedFrom, 20, "partial awards keep their computation");
      } finally {
        await client.query("ROLLBACK").catch(() => {});
        client.release();
      }
    });

    await t.test("ledger: append-only for living accounts; account deletion still cascades", async () => {
      await assert.rejects(db.query("UPDATE xp_ledger SET amount = 999 WHERE user_id = $1", [amine]), /append-only/);
      await assert.rejects(db.query("DELETE FROM xp_ledger WHERE user_id = $1", [amine]), /cannot be removed/);
      await assert.rejects(db.query("INSERT INTO xp_ledger (user_id, kind, amount, dedupe_key) VALUES ($1, 'award', 5, 'x:forged')", [amine]), /xp_ledger_award_shape/);
      const leaving = await user("leaving");
      await solve(leaving, easy);
      assert.equal(await total(leaving), 5);
      await db.query("DELETE FROM users WHERE id = $1", [leaving]);
      assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM xp_ledger WHERE user_id = $1", [leaving])).rows[0].n, 0);
    });

    let quizAttempt;
    await t.test("mini-défis: answers removed from the payload, graded per question, 2/3 passes once", async () => {
      const payload = ok(await api(amine, "GET", `/api/content/lesson/${quiz}`));
      const text = JSON.stringify(payload);
      assert.equal(payload.lesson.content.graded, "server");
      assert.ok(!text.includes('"answer"'), "no answer key anywhere");
      assert.ok(!payload.lesson.content.questions[2].pairs.some(pair => "right" in pair), "matching rights are not paired");
      assert.deepEqual([...payload.lesson.content.questions[2].rights].sort(), ["1", "2"]);
      assert.equal((await api(outsider, "POST", "/api/learning/lesson-quiz/attempts", { lessonId: quiz })).status, 403, "no enrollment");
      assert.equal((await api(amine, "POST", "/api/learning/lesson-quiz/attempts", { lessonId: "nope" })).status, 404);
      const start = ok(await api(amine, "POST", "/api/learning/lesson-quiz/attempts", { lessonId: quiz }));
      quizAttempt = start.attemptId;
      assert.equal(start.total, 3);
      assert.ok(start.remainingMs > 55000 && start.remainingMs <= 60000, String(start.remainingMs));
      assert.ok(!JSON.stringify(start).includes('"answer"'));
      assert.equal(ok(await api(amine, "POST", "/api/learning/lesson-quiz/attempts", { lessonId: quiz })).attemptId, quizAttempt, "resumes the open attempt");
      assert.equal((await api(sarra, "POST", `/api/learning/lesson-quiz/attempts/${quizAttempt}/answers`, { index: 0, response: "print" })).status, 404, "someone else's attempt");
      assert.equal((await api(amine, "POST", `/api/learning/lesson-quiz/attempts/${quizAttempt}/answers`, { index: 1, response: ["a"] })).status, 400, "malformed");
      // The teacher edits the quiz during the attempt: the snapshot keeps grading the questions the student saw.
      await db.query("UPDATE lessons SET content = jsonb_set(content, '{questions,0,answer}', '\"input\"') WHERE id = $1", [quiz]);
      const first = ok(await api(amine, "POST", `/api/learning/lesson-quiz/attempts/${quizAttempt}/answers`, { index: 0, response: "print", isCorrect: false }));
      assert.equal(first.isCorrect, true);
      assert.deepEqual(first.correction, { answer: "print" });
      const resend = ok(await api(amine, "POST", `/api/learning/lesson-quiz/attempts/${quizAttempt}/answers`, { index: 0, response: "input" }));
      assert.equal(resend.alreadyAnswered, true);
      assert.equal(resend.isCorrect, true, "an answer is graded once; a re-send returns the stored result");
      assert.equal(ok(await api(amine, "POST", `/api/learning/lesson-quiz/attempts/${quizAttempt}/answers`, { index: 1, response: ["c", "b", "a"] })).isCorrect, false);
      assert.equal(ok(await api(amine, "POST", `/api/learning/lesson-quiz/attempts/${quizAttempt}/answers`, { index: 2, response: { 0: "1", 1: "2" } })).isCorrect, true);
      const finish = ok(await api(amine, "POST", `/api/learning/lesson-quiz/attempts/${quizAttempt}/finish`, { passed: false }));
      assert.deepEqual([finish.correct, finish.total, finish.passed, finish.firstPass], [2, 3, true, true], "2 of 3 passes");
      assert.equal(finish.xp.awarded, 15);
      assert.equal(ok(await api(amine, "POST", `/api/learning/lesson-quiz/attempts/${quizAttempt}/finish`, {})).alreadyFinished, true);
      await assert.rejects(db.query("UPDATE lesson_quiz_attempts SET passed = false WHERE id = $1", [quizAttempt]), /immutable/);
      // A second passing attempt: allowed, stored, no second event or XP.
      const second = ok(await api(amine, "POST", "/api/learning/lesson-quiz/attempts", { lessonId: quiz }));
      assert.notEqual(second.attemptId, quizAttempt);
      for (const [index, response] of [[0, "input"], [1, ["a", "b", "c"]], [2, { 0: "1", 1: "2" }]]) {
        ok(await api(amine, "POST", `/api/learning/lesson-quiz/attempts/${second.attemptId}/answers`, { index, response }));
      }
      const secondFinish = ok(await api(amine, "POST", `/api/learning/lesson-quiz/attempts/${second.attemptId}/finish`, {}));
      assert.equal(secondFinish.correct, 3, "the new attempt grades the edited quiz");
      assert.equal(secondFinish.firstPass, false);
      assert.equal(secondFinish.xp, undefined);
      assert.equal(await events(amine, "quiz.passed"), 1);
      await db.query("UPDATE lessons SET content = jsonb_set(content, '{questions,0,answer}', '\"print\"') WHERE id = $1", [quiz]);
    });

    await t.test("mini-défis: 1/3 fails; deadline enforced; preview lessons open to all and earn XP", async () => {
      const start = ok(await api(sarra, "POST", "/api/learning/lesson-quiz/attempts", { lessonId: quiz }));
      ok(await api(sarra, "POST", `/api/learning/lesson-quiz/attempts/${start.attemptId}/answers`, { index: 0, response: "print" }));
      const finish = ok(await api(sarra, "POST", `/api/learning/lesson-quiz/attempts/${start.attemptId}/finish`, {}));
      assert.deepEqual([finish.correct, finish.passed, finish.answered], [1, false, 1]);
      assert.equal(await events(sarra, "quiz.passed"), 0);
      const { rows: [late] } = await db.query(
        `INSERT INTO lesson_quiz_attempts (user_id, lesson_id, questions, quiz_hash, total, started_at, deadline_at)
         VALUES ($1, $2, $3, $4, 3, NOW() - interval '5 minutes', NOW() - interval '1 minute') RETURNING id`,
        [sarra, quiz, JSON.stringify(QUESTIONS), "0".repeat(64)]);
      const tooLate = await api(sarra, "POST", `/api/learning/lesson-quiz/attempts/${late.id}/answers`, { index: 0, response: "print" });
      assert.equal(tooLate.status, 409, "answers after the deadline (+ grace) are refused");
      const restart = ok(await api(sarra, "POST", "/api/learning/lesson-quiz/attempts", { lessonId: quiz }));
      assert.notEqual(restart.attemptId, late.id, "an expired open attempt is closed, a new one starts");
      assert.equal((await db.query("SELECT finished_at IS NOT NULL AS closed FROM lesson_quiz_attempts WHERE id = $1", [late.id])).rows[0].closed, true);
      const preview = ok(await api(outsider, "POST", "/api/learning/lesson-quiz/attempts", { lessonId: previewQuiz }));
      for (const [index, response] of [[0, "print"], [1, ["a", "b", "c"]]]) ok(await api(outsider, "POST", `/api/learning/lesson-quiz/attempts/${preview.attemptId}/answers`, { index, response }));
      const previewFinish = ok(await api(outsider, "POST", `/api/learning/lesson-quiz/attempts/${preview.attemptId}/finish`, {}));
      assert.equal(previewFinish.passed, true, "2/3 with a skipped question still passes");
      assert.equal(previewFinish.xp.awarded, 15, "free preview lessons earn XP like premium ones");
    });

    await t.test("legacy /api/tracking/response keeps working while the quiz is server-graded", async () => {
      const legacy = ok(await api(amine, "POST", "/api/tracking/response", { lessonId: quiz, questionId: "q1", selectedOption: JSON.stringify("print") }));
      assert.deepEqual(legacy, { success: true, isCorrect: true });
    });

    await t.test("lesson evidence: steady watching earns once; seeks, speed and replays add nothing; PDFs never", async () => {
      const save = (who, body) => api(who, "POST", "/api/tracking/position", { lessonId: video, ...body });
      const rewind = (who, seconds) => db.query("UPDATE lesson_watch_coverage SET last_save_at = NOW() - make_interval(secs => $3) WHERE user_id = $1 AND lesson_id = $2", [who, video, seconds]);
      const coverage = async who => (await db.query("SELECT duration_seconds, length(replace(buckets::text, '0', '')) AS covered, accepted_seconds, completed_event_id FROM lesson_watch_coverage WHERE user_id = $1 AND lesson_id = $2", [who, video])).rows[0];
      // Seek straight to the end: one save after a few seconds cannot cover more than its time budget.
      ok(await save(sarra, { position: 300, segments: [[0, 10], [200, 300]], duration: 9999 }));
      let row = await coverage(sarra);
      assert.equal(row.duration_seconds, 300, "the lesson's own duration wins over the player's");
      assert.ok(row.accepted_seconds <= 39 && row.covered <= 16, JSON.stringify(row));
      // 3× speed: 30 media seconds every 10 wall seconds are clipped to 2.25×.
      await rewind(sarra, 10);
      ok(await save(sarra, { position: 330, segments: [[10, 40]] }));
      row = await coverage(sarra);
      assert.ok(row.accepted_seconds < 39 + 28, JSON.stringify(row));
      // Replaying the same seconds never adds buckets.
      const coveredBefore = row.covered;
      await rewind(sarra, 60);
      ok(await save(sarra, { position: 36, segments: [[0, 36], [0, 36]] }));
      assert.equal((await coverage(sarra)).covered, coveredBefore);
      assert.equal(await events(sarra, "lesson.completed"), 0);
      // Steady watching, 10 s at a time: completes at ≥ 80 % of buckets and ≥ 50 % of the duration, once.
      let awarded = null;
      for (let start = 0; start < 300; start += 10) {
        await rewind(amine, 10).catch(() => {});
        const response = ok(await save(amine, { position: start + 10, segments: [[start, start + 10]], duration: 300 }));
        if (response.xp) { assert.equal(awarded, null, "awarded once"); awarded = { start, xp: response.xp }; }
      }
      assert.ok(awarded && awarded.start >= 230 && awarded.start < 260, JSON.stringify(awarded?.start));
      assert.equal(awarded.xp.awarded, 10);
      assert.equal(await events(amine, "lesson.completed"), 1);
      assert.equal((await db.query("SELECT verification FROM learning_events WHERE user_id = $1 AND event_type = 'lesson.completed'", [amine])).rows[0].verification, "browser");
      assert.equal((await save(amine, { position: 10, segments: [["x", 3]] })).status, 200, "a malformed segment list never loses the position");
      assert.equal((await db.query("SELECT last_position FROM lesson_progress WHERE user_id = $1 AND lesson_id = $2", [amine, video])).rows[0].last_position, 10);
      ok(await api(amine, "POST", "/api/tracking/position", { lessonId: pdf, position: 3, segments: [[0, 3]], duration: 60 }));
      assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM lesson_watch_coverage WHERE lesson_id = $1", [pdf])).rows[0].n, 0, "PDF lessons never collect evidence");
      assert.equal((await api(outsider, "POST", "/api/tracking/position", { lessonId: video, position: 3, segments: [[0, 3]] })).status, 403);
    });

    await t.test("student summary, private history, celebration acknowledged once", async () => {
      const summary = ok(await api(amine, "GET", "/api/learning/xp/summary"));
      assert.equal(summary.progress.total, 20 + 15 + 10);
      assert.equal(summary.progress.level, 2);
      assert.equal(summary.progress.rank.label, "Novice");
      assert.equal(summary.ranks.length, 10);
      assert.equal(summary.today.cap, 150);
      assert.deepEqual(summary.celebrate, { level: 2, rankUp: false, rank: summary.progress.rank });
      const history = ok(await api(amine, "GET", "/api/learning/xp/history"));
      assert.deepEqual(history.entries.map(entry => [entry.amount, entry.label, entry.title]),
        [[10, "Leçon vidéo suivie", "Les variables"], [15, "Mini-défi réussi", "Mini-défi 1"], [20, "Exercice réussi", "Difficile"]]);
      assert.equal(ok(await api(amine, "POST", "/api/learning/xp/celebrated", { level: 99 })).celebratedLevel, 2, "never beyond the real level");
      assert.equal(ok(await api(amine, "GET", "/api/learning/xp/summary")).celebrate, null);
      assert.equal((await api(amine, "GET", "/api/learning/xp/history?before=abc")).status, 400);
    });

    await t.test("pilot list: students outside it keep today's behaviour everywhere", async () => {
      process.env.LEARNING_PILOT_USER_IDS = amine;
      try {
        const pilotOff = await user("pilotoff");
        await db.query("INSERT INTO enrollments(user_id,course_id,amount_paid) VALUES($1,$2,0)", [pilotOff, course]);
        assert.equal((await api(pilotOff, "GET", "/api/learning/xp/summary")).status, 404);
        assert.equal((await api(pilotOff, "POST", "/api/learning/lesson-quiz/attempts", { lessonId: previewQuiz })).status, 404);
        assert.equal(ok(await api(pilotOff, "GET", `/api/content/lesson/${previewQuiz}`)).lesson.content.questions[0].answer, "print", "legacy quiz outside the pilot");
        assert.deepEqual(ok(await api(pilotOff, "POST", "/api/tracking/position", { lessonId: video, position: 5, segments: [[0, 5]] })), { success: true });
        assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM lesson_watch_coverage WHERE user_id = $1", [pilotOff])).rows[0].n, 0);
        assert.equal(ok(await api(amine, "GET", "/api/learning/xp/summary")).success, true, "the pilot student keeps XP");
      } finally {
        process.env.LEARNING_PILOT_USER_IDS = ""; process.env.LEARNING_XP_ALL_STUDENTS = "true";
      }
    });

    await t.test("lock order: quiz finish, practice submit and evidence in parallel for one student → consistent totals", async () => {
      const racer = await user("racer");
      await db.query("INSERT INTO enrollments(user_id,course_id,amount_paid) VALUES($1,$2,0)", [racer, course]);
      const quizStart = ok(await api(racer, "POST", "/api/learning/lesson-quiz/attempts", { lessonId: quiz }));
      for (const [index, response] of [[0, "print"], [1, ["a", "b", "c"]], [2, { 0: "1", 1: "2" }]]) ok(await api(racer, "POST", `/api/learning/lesson-quiz/attempts/${quizStart.attemptId}/answers`, { index, response }));
      const practice = ok(await api(racer, "POST", "/api/learning/attempts", { activityId: medium, programmeId: programme }));
      const results = await Promise.all([
        api(racer, "POST", `/api/learning/lesson-quiz/attempts/${quizStart.attemptId}/finish`, {}),
        api(racer, "POST", `/api/learning/attempts/${practice.attemptId}/submit`, { response: { answer: "a" } }),
        api(racer, "POST", "/api/tracking/position", { lessonId: video, position: 10, segments: [[0, 10]], duration: 300 }),
      ]);
      assert.deepEqual(results.map(result => result.status), [200, 200, 200]);
      const { rows: [sum] } = await db.query("SELECT SUM(amount)::int AS s FROM xp_ledger WHERE user_id = $1", [racer]);
      assert.equal(await total(racer), sum.s);
      assert.equal(sum.s, 25);
    });

    await t.test("admin « XP et niveaux »: requireAdmin, validation, audit, adjustments, reversal, recompute", async () => {
      assert.equal((await api(null, "GET", "/api/admin/learning/xp")).status, 401);
      assert.equal((await api(amine, "GET", "/api/admin/learning/xp")).status, 403);
      assert.equal((await api(amine, "POST", `/api/admin/learning/xp/students/${amine}/adjust`, { amount: 500, reason: "je me donne des XP" })).status, 403);
      const overview = ok(await api(adminId, "GET", "/api/admin/learning/xp"));
      assert.equal(overview.levels.length, 100);
      assert.equal(overview.settings.globalDailyCap, 150);
      assert.equal(overview.status.inconsistent_totals, 0);
      const badRule = await api(adminId, "PUT", "/api/admin/learning/xp/rules/quiz.passed", { amount: -3 });
      assert.equal(badRule.status, 400);
      assert.equal((await api(adminId, "PUT", "/api/admin/learning/xp/rules/unknown.rule", { amount: 3 })).status, 404);
      const rule = ok(await api(adminId, "PUT", "/api/admin/learning/xp/rules/quiz.passed", { amount: 16, dailyCap: 64 })).rule;
      assert.deepEqual([rule.amount, rule.daily_cap, rule.revision], [16, 64, 2]);
      assert.equal((await db.query("SELECT rule_revision FROM xp_ledger WHERE rule_event_type = 'quiz.passed' AND user_id = $1", [amine])).rows[0].rule_revision, 1, "past awards keep their revision");
      ok(await api(adminId, "PUT", "/api/admin/learning/xp/rules/quiz.passed", { amount: 15, dailyCap: 60 }));
      assert.equal((await api(adminId, "PUT", "/api/admin/learning/xp/settings", { quizPass: { numerator: 4, denominator: 3 } })).status, 400);
      assert.equal((await api(adminId, "PUT", "/api/admin/learning/xp/settings", { timezone: "Mars/Olympus" })).status, 400);
      ok(await api(adminId, "PUT", "/api/admin/learning/xp/settings", { globalDailyCap: 150, timezone: "Africa/Tunis" }));
      // Levels: validation, preview, lowering needs confirmation.
      const formula = Array.from({ length: 100 }, (_, index) => ({ level: index + 1, threshold: threshold(index + 1) }));
      assert.equal((await api(adminId, "PUT", "/api/admin/learning/xp/levels", { levels: [{ level: 1, threshold: 0 }, { level: 2, threshold: 0 }] })).status, 400);
      assert.equal((await api(adminId, "PUT", "/api/admin/learning/xp/levels", { levels: formula.slice(0, 50) })).status, 400, "ranks would start on missing levels");
      const harder = formula.map(row => ({ level: row.level, threshold: row.threshold * 2 }));
      const preview = ok(await api(adminId, "PUT", "/api/admin/learning/xp/levels", { levels: harder, preview: true }));
      assert.ok(preview.lowered >= 1, JSON.stringify(preview));
      assert.equal((await api(adminId, "PUT", "/api/admin/learning/xp/levels", { levels: harder })).status, 409, "lowering levels needs confirmation");
      ok(await api(adminId, "PUT", "/api/admin/learning/xp/levels", { levels: harder, confirmLower: true }));
      ok(await api(adminId, "PUT", "/api/admin/learning/xp/levels", { levels: formula }));
      assert.equal(ok(await api(adminId, "PUT", "/api/admin/learning/xp/ranks/2", { labels: { fr: "Apprenti", en: "Learner", ar: "متعلّم" } })).rank.labels.ar, "متعلّم");
      // Adjustments (pilot reward, Decision 5) and reversal.
      assert.equal((await api(adminId, "POST", `/api/admin/learning/xp/students/${amine}/adjust`, { amount: 30, reason: "court" })).status, 400);
      assert.equal((await api(adminId, "POST", `/api/admin/learning/xp/students/${amine}/adjust`, { amount: -1000, reason: "correction trop forte" })).status, 409);
      const bonus = ok(await api(adminId, "POST", `/api/admin/learning/xp/students/${amine}/adjust`, { amount: 30, reason: "Récompense du pilote Phase 1" }));
      assert.equal(bonus.total, 75);
      const reversed = ok(await api(adminId, "POST", `/api/admin/learning/xp/ledger/${bonus.ledgerId}/reverse`, { reason: "Erreur de saisie corrigée" }));
      assert.equal(reversed.total, 45);
      assert.equal((await api(adminId, "POST", `/api/admin/learning/xp/ledger/${bonus.ledgerId}/reverse`, { reason: "Erreur de saisie corrigée" })).status, 409, "once");
      assert.equal((await api(adminId, "POST", `/api/admin/learning/xp/ledger/${reversed.ledgerId}/reverse`, { reason: "annuler une annulation" })).status, 409);
      const studentView = ok(await api(adminId, "GET", `/api/admin/learning/xp/students/${amine}`));
      assert.deepEqual(studentView.entries.slice(0, 2).map(entry => [entry.kind, entry.amount]), [["reversal", -30], ["adjustment", 30]]);
      assert.equal(studentView.entries[1].reversed, true);
      assert.equal(ok(await api(amine, "GET", "/api/learning/xp/history")).entries[0].label, "Correction de l'équipe Synta", "the student sees a neutral label, not the admin reason");
      assert.ok(!JSON.stringify(ok(await api(amine, "GET", "/api/learning/xp/history"))).includes("pilote"), "admin reasons stay private");
      assert.equal(ok(await api(adminId, "GET", "/api/admin/learning/xp/students?q=ami")).students[0].id, amine);
      // Drift repair.
      await db.query("UPDATE user_xp_totals SET total = 9999 WHERE user_id = $1", [amine]);
      assert.equal(ok(await api(adminId, "GET", "/api/admin/learning/xp")).status.inconsistent_totals, 1);
      assert.equal(ok(await api(adminId, "POST", "/api/admin/learning/xp/recompute", {})).fixed, 1);
      assert.equal(await total(amine), 45);
      const actions = (await db.query("SELECT action FROM admin_audit_log WHERE action LIKE 'learning.xp.%' ORDER BY id")).rows.map(row => row.action);
      for (const action of ["learning.xp.rule_update", "learning.xp.settings_update", "learning.xp.levels_update", "learning.xp.rank_update",
        "learning.xp.adjust", "learning.xp.reverse", "learning.xp.recompute"]) assert.ok(actions.includes(action), action);
    });

    await t.test("rollback: flags off → legacy behaviour, data kept", async () => {
      Object.assign(process.env, { LEARNING_XP_ENABLED: "false", LEARNING_QUIZ_SERVER_GRADING: "false", LEARNING_LESSON_EVIDENCE: "false" });
      assert.equal((await api(amine, "GET", "/api/learning/xp/summary")).status, 404);
      assert.equal(ok(await api(amine, "GET", `/api/content/lesson/${quiz}`)).lesson.content.questions[0].answer, "print");
      assert.deepEqual(ok(await api(amine, "POST", "/api/tracking/position", { lessonId: video, position: 5, segments: [[0, 5]] })), { success: true });
      assert.equal((await solve(sarra, easy)).xp, undefined);
      assert.equal(await total(amine), 45, "XP is kept while the feature is off");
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
