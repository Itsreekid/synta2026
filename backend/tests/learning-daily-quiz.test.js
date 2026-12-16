// Learning engine Phase 3B « Quiz du jour », pure selection + disposable PostgreSQL through the real routes.
// Covers: Africa/Tunis day boundaries, same quiz all day (also after answering), priorities (mistakes + never tried,
// then least recent revision), mixed formats, small and empty banks, premium never planned, audience, status from
// today's attempts (available → in progress → completed), no duplicate XP, pilot isolation, and (with TIMED_QA_CHROME)
// the card under the hero on desktop and mobile, resume after answers given elsewhere, and the completed state.
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import pg from "pg";
import { runMigrations } from "./migration-runner-fixture.js";
import { withTimedOfferBrowser } from "./timed-offer-browser.js";
import { QUIZ_MAX_ITEMS, dailyQuiz, tunisDay } from "../services/learning/practice-modes.js";

const card = (id, type, difficulty, extra = {}) => ({ id, programmeId: "p1", type, title: id, difficulty, estimatedSeconds: 60,
  locked: false, solvedBefore: false, attemptedBefore: false, lastBefore: null, doneToday: false, correctToday: false, ...extra });

test("two long questions: one answer allows resume and two finish the quiz", () => {
  const options = { userId: "local", day: "2026-12-16" };
  const bank = [card("a1", "find_error", 4, { estimatedSeconds: 120 }),
    card("a2", "predict_output", 4, { estimatedSeconds: 150 })];
  const first = dailyQuiz(bank, options);
  assert.equal(first.seconds, 270);
  bank[0].doneToday = true;
  assert.equal(dailyQuiz(bank, options).status, "in_progress");
  bank[1].doneToday = true;
  assert.equal(dailyQuiz(bank, options).status, "completed");
});

test("tunisDay: the day turns at midnight in Tunis (23:00 UTC), not at UTC midnight", () => {
  const late = tunisDay(new Date("2026-12-08T22:59:59Z"));
  assert.equal(late.key, "2026-12-08");
  assert.equal(late.start.toISOString(), "2026-12-07T23:00:00.000Z");
  assert.equal(late.end.toISOString(), "2026-12-08T23:00:00.000Z");
  assert.equal(tunisDay(new Date("2026-12-08T23:00:00Z")).key, "2026-12-09", "00:00 in Tunis is already the next day");
  assert.equal(tunisDay(new Date("2026-12-08T23:30:00.500Z")).start.toISOString(), "2026-12-08T23:00:00.000Z");
  assert.equal(tunisDay(new Date("2027-07-01T10:00:00Z")).key, "2027-07-01");
});

test("dailyQuiz: deterministic, priorities, mixed formats, small and empty banks", () => {
  const bank = [
    card("a1", "single_choice", 1), card("a2", "single_choice", 1), card("a3", "single_choice", 2), card("a4", "true_false", 1),
    card("a5", "fill_code", 3, { attemptedBefore: true, lastBefore: 1 }), // a previous mistake
    card("a6", "predict_output", 2, { solvedBefore: true, attemptedBefore: true, lastBefore: 5 }),
    card("a7", "find_error", 4, { solvedBefore: true, attemptedBefore: true, lastBefore: 2 }),
    card("a8", "true_false", 1, { locked: true }),
  ];
  const quiz = dailyQuiz(bank, { userId: "u1", day: "2026-12-08" });
  const ids = quiz.items.map(i => i.activityId);
  assert.equal(quiz.count, QUIZ_MAX_ITEMS);
  assert.ok(quiz.seconds <= 300, "about five minutes");
  assert.ok(!ids.includes("a8"), "premium never planned");
  assert.ok(ids.includes("a5"), "the previous mistake comes back");
  assert.ok(!ids.includes("a6") && !ids.includes("a7"), "unsolved content first: no revision while 5 unsolved exist");
  assert.ok(new Set(quiz.items.map(i => bank.find(a => a.id === i.activityId).type)).size >= 3, "formats are mixed");
  assert.deepEqual(dailyQuiz(bank, { userId: "u1", day: "2026-12-08" }), quiz, "same student, same day, same quiz");
  const difficulties = quiz.items.map(i => bank.find(a => a.id === i.activityId).difficulty);
  assert.deepEqual(difficulties, [...difficulties].sort((x, y) => x - y), "easiest first");
  // Today's answers change the status, never the selection.
  const answered = bank.map(a => (a.id === ids[0] ? { ...a, doneToday: true, correctToday: true } : a.id === ids[1] ? { ...a, doneToday: true } : a));
  const later = dailyQuiz(answered, { userId: "u1", day: "2026-12-08" });
  assert.deepEqual(later.items.map(i => i.activityId), ids);
  assert.deepEqual([later.status, later.done, later.correct], ["in_progress", 2, 1]);
  const all = dailyQuiz(bank.map(a => (ids.includes(a.id) ? { ...a, doneToday: true, correctToday: true } : a)), { userId: "u1", day: "2026-12-08" });
  assert.deepEqual([all.status, all.done, all.correct], ["completed", 5, 5]);
  // Another day or another student: a different order among equals (with enough content), still valid.
  const many = Array.from({ length: 30 }, (_, i) => card("m" + String(i).padStart(2, "0"), ["single_choice", "true_false", "fill_code"][i % 3], 1));
  const days = new Set(["2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"].map(day => dailyQuiz(many, { userId: "u1", day }).items.map(i => i.activityId).join()));
  assert.ok(days.size > 1, "different days give different quizzes when the bank allows it");
  // Small bank: everything solved → revision, least recently practised first.
  const solved = [card("s1", "single_choice", 1, { solvedBefore: true, attemptedBefore: true, lastBefore: 300 }),
    card("s2", "true_false", 1, { solvedBefore: true, attemptedBefore: true, lastBefore: 100 }),
    card("s3", "fill_code", 1, { solvedBefore: true, attemptedBefore: true, lastBefore: 200 })];
  const revision = dailyQuiz(solved, { userId: "u1", day: "2026-12-08" });
  assert.equal(revision.count, 3);
  assert.equal(revision.revision, true);
  const twoOfMany = dailyQuiz([...solved, card("s4", "single_choice", 1, { solvedBefore: true, attemptedBefore: true, lastBefore: 50, estimatedSeconds: 240 })],
    { userId: "u1", day: "2026-12-08" });
  assert.ok(twoOfMany.items.some(i => i.activityId === "s4"), "the oldest revision first");
  assert.equal(dailyQuiz([card("o1", "single_choice", 1)], { userId: "u1", day: "2026-12-08" }), null, "one activity: no daily quiz");
  assert.equal(dailyQuiz([card("o1", "single_choice", 1), card("o2", "true_false", 1, { locked: true })], { userId: "u1", day: "2026-12-08" }), null);
  assert.equal(dailyQuiz([], { userId: "u1", day: "2026-12-08" }), null, "empty bank: no card");
});

test("Quiz du jour (Phase 3B) through the real routes", { skip: !process.env.BUGI_QA_POSTGRES_PORT, timeout: 300000 }, async t => {
  const connection = { host: "127.0.0.1", port: Number(process.env.BUGI_QA_POSTGRES_PORT), user: "bugi_qa", password: "bugi-synthetic-local-only", ssl: false };
  const maintenance = new pg.Pool({ ...connection, database: "postgres" });
  const name = "daily_quiz_" + randomUUID().replaceAll("-", "");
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
    for (const file of (await readdir(new URL("migrations/", root))).sort()) if (file.endsWith(".sql")) files.set(file, await readFile(new URL("migrations/" + file, root), "utf8"));
    assert.equal((await runMigrations(db, files)).code, 0, "the committed inventory applies; no new migration");
    Object.assign(process.env, {
      DATABASE_URL: `postgresql://${connection.user}:${connection.password}@127.0.0.1:${connection.port}/${name}`, DB_SSL: "false",
      JWT_SECRET: "daily-quiz-" + randomUUID(), CLOUDFLARE_ACCOUNT_ID: "0".repeat(32),
      R2_ACCESS_KEY: "synthetic", R2_SECRET_KEY: "synthetic", R2_BUCKET: "synthetic-daily-quiz",
      LEARNING_STUDIO_ENABLED: "true", LEARNING_PRACTICE_ENABLED: "true", LEARNING_PILOT_USER_IDS: "",
      LEARNING_XP_ENABLED: "true", LEARNING_QUIZ_SERVER_GRADING: "false", LEARNING_LESSON_EVIDENCE: "false",
      LEARNING_PRACTICE_XP_ENABLED: "false", LEARNING_XP_ALL_STUDENTS: "true",
    });
    const express = (await import("express")).default;
    const cookieParser = (await import("cookie-parser")).default;
    const jwt = (await import("jsonwebtoken")).default;
    const { configureAccountChecks } = await import("../middleware/requireAuth.js");
    const flags = await import("../services/learning/flags.js");
    const { loadViewer, practiceHub } = await import("../services/learning/practice.js");
    routePool = (await import("../config/db.js")).default;
    configureAccountChecks(db);
    flags.resetLearningCache();

    const user = async (label, klass, branch, role = "user") => (await db.query(
      "INSERT INTO users(email,password_hash,name,phone,class,branch,role,email_verified) VALUES($1,'x',$2,'22000000',$3,$4,$5,true) RETURNING id",
      [`${label.replaceAll(" ", ".")}@example.invalid`, label, klass, branch, role])).rows[0].id;
    const adminId = await user("admin", null, null, "admin");
    const sami = await user("Sami Ben Ali", "3eme", "sciences");
    const rania = await user("Rania", "2eme", "sciences");

    const app = express();
    app.use(cookieParser(), express.json({ limit: "3mb" }));
    app.use(express.static(fileURLToPath(new URL("../public", import.meta.url))));
    app.set("view engine", "ejs");
    app.set("views", fileURLToPath(new URL("../views", import.meta.url)));
    app.use((await import("../routes/learning-api.js")).createLearningRouter(db));
    app.use((await import("../routes/admin-learning-api.js")).createAdminLearningRouter(db));
    app.use((await import("../routes/learning-xp-api.js")).createLearningXpRouter(db));
    app.use((req, res) => res.status(404).json({ error: "Route not found" }));
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = `http://127.0.0.1:${server.address().port}`;
    const token = (id, role = "user") => jwt.sign({ id, role, email: "x@example.invalid" }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "1h" });
    const api = async (who, method, path, body) => {
      const response = await fetch(origin + path, { method, redirect: "manual",
        headers: { cookie: "synta_access=" + token(who, who === adminId ? "admin" : "user"), ...(body !== undefined ? { "content-type": "application/json" } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined });
      const text = await response.text();
      let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
      return { status: response.status, body: data };
    };
    const ok = (response, status = 200) => { assert.equal(response.status, status, JSON.stringify(response.body)); return response.body; };
    const xpTotal = async who => Number((await db.query("SELECT COALESCE((SELECT total FROM user_xp_totals WHERE user_id = $1), 0) AS t", [who])).rows[0].t);

    // Content: the committed pilot file (6 activities, all types) and one premium activity, as in Phase 3A.
    const programme = ok(await api(adminId, "POST", "/api/admin/learning/programmes", {
      slug: "3eme-sciences-info-pilote", title: "Informatique — 3ème Sciences (pilote)", kind: "academic", status: "published",
      audiences: [{ class: "3eme", branch: "sciences" }], levels: [],
    }), 201).id;
    const pilotFile = JSON.parse(await readFile(new URL("../../docs/learning-pilot/3eme-sciences-info-pilote.json", import.meta.url), "utf8"));
    ok(await api(adminId, "POST", "/api/admin/learning/import?dryRun=0", pilotFile));
    const external = Object.fromEntries((await db.query("SELECT id, external_id FROM learning_activities")).rows.map(r => [r.id, r.external_id]));
    for (const id of Object.keys(external)) ok(await api(adminId, "POST", `/api/admin/learning/activities/${id}/publish`, {}));
    const premiumCourse = (await db.query("INSERT INTO courses(title,description,is_published,price) VALUES('Informatique Premium','d',true,30) RETURNING id")).rows[0].id;
    const premium = ok(await api(adminId, "POST", "/api/admin/learning/activities", {
      type: "true_false", title: "Premium : listes", externalId: "pilote-premium-001", contentLocale: "fr", programmingLanguage: "python", difficulty: 1,
      estimatedSeconds: 30, audience: { type: "academic", levels: [{ class: "3eme", branch: "sciences" }] }, access: "premium", courseIds: [premiumCourse],
      competencyIds: [], programmes: [{ programmeId: programme, levelId: null }],
      content: { prompt: "Une liste peut contenir des types différents." }, solution: { answer: true, explanation: "Oui." },
    }), 201).id;
    ok(await api(adminId, "POST", `/api/admin/learning/activities/${premium}/publish`, {}));
    const RIGHT = {
      "pilote-3sc-info-001": { answer: "b" }, "pilote-3sc-info-002": { answer: false },
      "pilote-3sc-info-003": { pairs: { l1: "r1", l2: "r2", l3: "r3", l4: "r4" } }, "pilote-3sc-info-004": { blanks: ["if", "else"] },
      "pilote-3sc-info-005": { line: 3 }, "pilote-3sc-info-006": { output: "13" },
    };
    const WRONG = { "pilote-3sc-info-001": { answer: "a" }, "pilote-3sc-info-002": { answer: true }, "pilote-3sc-info-005": { line: 1 },
      "pilote-3sc-info-006": { output: "12" }, "pilote-3sc-info-004": { blanks: ["while", "else"] },
      "pilote-3sc-info-003": { pairs: { l1: "r2", l2: "r1", l3: "r3", l4: "r4" } } };
    const answer = async (who, step, right = true) => {
      const attempt = ok(await api(who, "POST", "/api/learning/attempts", { activityId: step.activityId, programmeId: step.programmeId }));
      return ok(await api(who, "POST", `/api/learning/attempts/${attempt.attemptId}/submit`, { response: (right ? RIGHT : WRONG)[external[step.activityId]] }));
    };
    const quizOf = async who => ok(await api(who, "GET", "/api/learning/hub")).dailyQuiz;

    await t.test("same quiz all day; status follows today's attempts; XP only once", async () => {
      const first = await quizOf(sami);
      assert.equal(first.day, tunisDay().key);
      assert.equal(first.status, "available");
      assert.ok(first.count >= 2 && first.count <= 5, "two to five questions within the time budget");
      if (first.count === 2) assert.equal(first.seconds, 270, "only the 120s and 150s pair leaves no room for another 45s question");
      assert.ok(first.seconds <= 300);
      assert.equal(first.items.length, first.count);
      assert.ok(!first.items.some(i => i.activityId === premium), "premium never planned without the course");
      assert.deepEqual(await quizOf(sami), first, "a refresh gives the same quiz");
      const one = await answer(sami, first.items[0], false);
      assert.equal(one.isCorrect, false);
      assert.equal((await quizOf(sami)).status, "in_progress");
      const second = await answer(sami, first.items[1]);
      assert.ok(second.xp.awarded > 0, "the existing activity XP, once");
      const mid = await quizOf(sami);
      assert.deepEqual(mid.items.map(i => i.activityId), first.items.map(i => i.activityId), "answering does not reshuffle today's quiz");
      assert.deepEqual([mid.status, mid.done, mid.correct], [first.count === 2 ? "completed" : "in_progress", 2, 1]);
      assert.deepEqual(mid.items.slice(0, 2).map(i => [i.doneToday, i.correctToday]), [[true, false], [true, true]]);
      for (const step of first.items.slice(2)) await answer(sami, step);
      const total = await xpTotal(sami);
      const done = await quizOf(sami);
      assert.deepEqual([done.status, done.done, done.correct], ["completed", first.count, first.count - 1]);
      const again = await answer(sami, first.items[1]);
      assert.equal(again.xp, undefined, "a solved activity never awards again, quiz or not");
      assert.equal(await xpTotal(sami), total);
      assert.equal(JSON.stringify(done).includes('"solution"'), false);
    });

    await t.test("next Tunis day: a new quiz that brings back mistakes and the activity not tried yet", async () => {
      const viewer = await loadViewer(db, sami);
      const today = tunisDay();
      const tomorrow = (await practiceHub(db, viewer, { now: new Date(today.end.getTime() + 3600000) })).dailyQuiz;
      assert.notEqual(tomorrow.day, today.key);
      assert.equal(tomorrow.status, "available", "yesterday's answers do not mark the new quiz as done");
      const todays = (await practiceHub(db, viewer)).dailyQuiz;
      const missing = Object.keys(external).filter(id => !todays.items.some(i => i.activityId === id));
      const mistake = todays.items[0].activityId;
      const ids = tomorrow.items.map(i => i.activityId);
      assert.ok(ids.some(id => missing.includes(id)), "a never-tried activity comes the next day");
      assert.ok(ids.includes(mistake), "yesterday's mistake comes back");
      // One second before midnight in Tunis is still today: the quiz is unchanged.
      const lastSecond = (await practiceHub(db, viewer, { now: new Date(today.end.getTime() - 1000) })).dailyQuiz;
      assert.deepEqual(lastSecond, todays);
    });

    await t.test("audience, premium entitlement, empty bank and pilot isolation", async () => {
      assert.equal(await quizOf(rania), null, "another class: no quiz card");
      const yasmine = await user("Yasmine", "3eme", "sciences");
      await db.query("INSERT INTO enrollments(user_id,course_id,amount_paid) VALUES($1,$2,30)", [yasmine, premiumCourse]);
      const viewer = await loadViewer(db, yasmine);
      const daysWithPremium = [];
      for (let d = 0; d < 10; d += 1) {
        const quiz = (await practiceHub(db, viewer, { now: new Date(Date.UTC(2027, 0, 1 + d, 10)) })).dailyQuiz;
        if (quiz.items.some(i => i.activityId === premium)) daysWithPremium.push(d);
      }
      assert.ok(daysWithPremium.length > 0, "with the course, the premium activity can be part of the quiz");
      process.env.LEARNING_PILOT_USER_IDS = sami;
      assert.equal((await api(yasmine, "GET", "/api/learning/hub")).status, 404, "a non-pilot student sees nothing");
      assert.equal((await api(sami, "GET", "/api/learning/hub")).status, 200);
      process.env.LEARNING_PILOT_USER_IDS = "";
    });

    if (process.env.TIMED_QA_CHROME) {
      await t.test("browser: card under the hero, start, resume after answers elsewhere, completed", async () => {
        const shots = process.env.LEARNING_QA_SCREENSHOTS;
        if (shots) await mkdir(shots, { recursive: true });
        const nour = await user("Nour Haddad", "3eme", "sciences");
        await withTimedOfferBrowser(process.env.TIMED_QA_CHROME, origin, async ({ open, evaluate, until, screenshot, errors }) => {
          const shot = async file => { if (shots) { await evaluate("new Promise(r => setTimeout(r, 350))"); await screenshot(shots + file); } };
          for (const width of [1280, 375]) {
            await open("/app/entrainement", token(nour), width);
            await until(() => evaluate("document.querySelector('.px-quiz-go') !== null && document.querySelectorAll('.px-mode').length === 3"), "quiz card " + width);
            assert.equal(await evaluate("document.getElementById('practice-hub').firstElementChild.classList.contains('px-quiz')"), true, "right under the hero");
            assert.equal(await evaluate("document.querySelector('.px-quiz-go').textContent"), "C’est parti !");
            const planned = (await quizOf(nour)).count;
            assert.ok((await evaluate("document.querySelector('.px-quiz-facts').textContent")).startsWith(planned + " questions, environ"));
            assert.equal(await evaluate("document.querySelector('.px-quiz-art img').naturalWidth > 0"), true, "official asset loaded");
            assert.ok(await evaluate("document.querySelector('.px-quiz-go').getBoundingClientRect().height >= 44"));
            assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"), "no overflow at " + width);
            assert.equal(await evaluate("document.getElementById('practice-start').textContent"), "Commencer mon entraînement", "Phase 3A hero unchanged");
            await shot(`7-quiz-available_${width}.png`);
          }
          await open("/app/entrainement", token(nour), 1280);
          await until(() => evaluate("document.querySelector('.px-quiz-go') !== null"), "card");
          await evaluate("document.querySelector('.px-quiz-go').click()");
          const day = tunisDay().key;
          const quiz = await quizOf(nour);
          const n = quiz.count;
          await until(() => evaluate(`location.search === '?session=quiz%3A${day}' && document.getElementById('practice-step').textContent === '1 / ${n}'`), "quiz session opens");
          assert.equal(await evaluate("document.getElementById('practice-sheet-kind').textContent.startsWith('Quiz du jour')"), true);
          await evaluate("document.getElementById('practice-close').click()");
          await until(() => evaluate("document.getElementById('practice-sheet').hidden && document.querySelector('.px-quiz-go') !== null"), "left");
          // Leave at least one unanswered question even when the two longest activities fill the budget.
          const answered = Math.min(2, n - 1);
          await answer(nour, quiz.items[0]);
          if (answered === 2) await answer(nour, quiz.items[1], false);
          await open("/app/entrainement", token(nour), 1280);
          await until(() => evaluate("document.querySelector('.px-quiz-go') && document.querySelector('.px-quiz-go').textContent === 'Continuer mon quiz'"), "in progress");
          assert.equal(await evaluate("document.querySelector('.px-quiz-facts').textContent"), answered === 1 ? "1 question sur 2 faite." : `2 questions sur ${n} faites.`);
          await shot("8-quiz-in-progress_1280.png");
          await open("/app/entrainement", token(nour), 375);
          await until(() => evaluate("document.querySelector('.px-quiz.is-in-progress') !== null"), "in progress mobile");
          await shot("8-quiz-in-progress_375.png");
          await evaluate("document.querySelector('.px-quiz-go').click()");
          await until(() => evaluate(`document.getElementById('practice-step').textContent === '${answered + 1} / ${n}'`), "resumes at first unanswered question");
          assert.deepEqual(await evaluate(`[...document.querySelectorAll('.px-step-dot')].slice(0, ${answered}).map(d => d.className.replace('px-step-dot', '').trim())`), ["is-right", "is-wrong"].slice(0, answered));
          for (let i = answered; i < n; i++) await answer(nour, quiz.items[i], i !== 1);
          await open("/app/entrainement", token(nour), 1280);
          await until(() => evaluate("document.querySelector('.px-quiz.is-completed') !== null"), "completed");
          assert.equal(await evaluate("document.querySelector('.px-quiz h2').textContent"), "Quiz du jour terminé !");
          assert.equal(await evaluate("document.querySelector('.px-quiz-go')"), null, "no button once done");
          assert.equal(await evaluate("document.querySelector('.px-quiz-facts').textContent"), `${n - 1} bonne${n - 1 > 1 ? "s" : ""} réponse${n - 1 > 1 ? "s" : ""} sur ${n}. Un nouveau quiz sera prêt demain.`);
          await shot("9-quiz-completed_1280.png");
          await open("/app/entrainement", token(nour), 375);
          await until(() => evaluate("document.querySelector('.px-quiz.is-completed') !== null"), "completed mobile");
          await shot("9-quiz-completed_375.png");
          await open("/app/entrainement", token(rania), 1280);
          await until(() => evaluate("document.querySelector('.px-empty-state') !== null"), "empty");
          assert.equal(await evaluate("document.querySelector('.px-quiz')"), null, "no card without content");
          assert.deepEqual(errors, [], "no page errors");
        });
      });
    }
  } finally {
    await new Promise(resolve => server ? server.close(resolve) : resolve());
    await routePool?.end().catch(() => {});
    await db?.end().catch(() => {});
    await maintenance.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => {});
    await maintenance.end();
    for (const [key, value] of Object.entries(previous)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
});
