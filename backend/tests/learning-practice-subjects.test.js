// Entraînement organised by the existing « Matières & formations » (no migration), through the real routes.
// Covers:
// - Studio rule (school programme → academic matière, server side) and the non-blocking level warning;
// - several programmes sharing one matière, several matières, a single matière;
// - programmes without a matière, and independent programmes with a formation category;
// - per-matière modes and counts without double-counting a shared activity;
// - XP once across programmes, free vs premium, and the completed state;
// - one global Quiz du jour, and pilot isolation;
// - with TIMED_QA_CHROME: filters, URL and back navigation, and sessions per matière on desktop and mobile.
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import pg from "pg";
import { runMigrations } from "./migration-runner-fixture.js";
import { withTimedOfferBrowser } from "./timed-offer-browser.js";

test("Entraînement by matière through the real routes", { skip: !process.env.BUGI_QA_POSTGRES_PORT, timeout: 300000 }, async t => {
  const connection = { host: "127.0.0.1", port: Number(process.env.BUGI_QA_POSTGRES_PORT), user: "bugi_qa", password: "bugi-synthetic-local-only", ssl: false };
  const maintenance = new pg.Pool({ ...connection, database: "postgres" });
  const name = "practice_subjects_" + randomUUID().replaceAll("-", "");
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
      JWT_SECRET: "practice-subjects-" + randomUUID(), CLOUDFLARE_ACCOUNT_ID: "0".repeat(32),
      R2_ACCESS_KEY: "synthetic", R2_SECRET_KEY: "synthetic", R2_BUCKET: "synthetic-practice-subjects",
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
    const yasmine = await user("Yasmine Trabelsi", "3eme", "sciences");
    const omar = await user("Omar", "2eme", "sciences");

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
    const hub = async who => ok(await api(who, "GET", "/api/learning/hub"));

    // ── Existing matières and one formation category (as the « Matières & formations » page creates them) ──
    const category = async (kind, label, sort) => (await db.query("INSERT INTO course_categories(kind,label,sort_order) VALUES($1,$2,$3) RETURNING id", [kind, label, sort])).rows[0].id;
    const info = await category("subject", "Informatique", 10);
    const maths = await category("subject", "Mathématiques", 20);
    const marketing = await category("training", "Marketing", 10);
    await db.query("INSERT INTO course_subject_levels(category_id,class,branch) VALUES($1,'bac','mathematiques')", [maths]);
    const level3 = [{ class: "3eme", branch: "sciences" }];
    const programme = async (slug, title, kind, subjectId, audiences = level3) => {
      const result = ok(await api(adminId, "POST", "/api/admin/learning/programmes",
        { slug, title, kind, status: "published", subjectId, audiences: kind === "academic" ? audiences : [], levels: [] }), 201);
      return { id: result.id, warnings: result.warnings };
    };

    await t.test("Studio: a school programme needs an academic matière (server side); level mismatch only warns", async () => {
      const refused = await api(adminId, "POST", "/api/admin/learning/programmes",
        { slug: "x-marketing", title: "X", kind: "academic", status: "draft", subjectId: marketing, audiences: level3, levels: [] });
      assert.equal(refused.status, 400);
      assert.match(JSON.stringify(refused.body.errors), /catégorie de formation/);
      const unknown = await api(adminId, "POST", "/api/admin/learning/programmes",
        { slug: "x-unknown", title: "X", kind: "academic", status: "draft", subjectId: randomUUID(), audiences: level3, levels: [] });
      assert.equal(unknown.status, 400);
    });

    const p1 = await programme("3eme-sciences-info-pilote", "Informatique — 3ème Sciences (pilote)", "academic", info);
    assert.deepEqual(p1.warnings, [], "Informatique has no level rows: available for every level, no warning");
    const p2 = await programme("info-algo-3sc", "Algorithmique — 3ème Sciences", "academic", info);
    const p3 = await programme("maths-3sc", "Mathématiques — 3ème Sciences", "academic", maths);
    assert.equal(p3.warnings.length, 1, "Mathématiques is configured for Bac Maths only: non-blocking warning");
    assert.match(p3.warnings[0], /Mathématiques.*3ème Sciences/);
    const p4 = await programme("revisions-3sc", "Révisions — 3ème Sciences", "academic", null);
    const p5 = await programme("marketing-libre", "Initiation au marketing", "independent", marketing);
    const p6 = await programme("info-2sc", "Informatique — 2ème Sciences", "academic", info, [{ class: "2eme", branch: "sciences" }]);
    assert.equal((await db.query("SELECT label FROM course_categories WHERE id = $1", [info])).rows[0].label, "Informatique", "matières never renamed");

    // ── Content: the pilot file in P1; one activity shared by P1 and P2; Maths free + premium; P4; P5; P6 ──
    const pilotFile = JSON.parse(await readFile(new URL("../../docs/learning-pilot/3eme-sciences-info-pilote.json", import.meta.url), "utf8"));
    ok(await api(adminId, "POST", "/api/admin/learning/import?dryRun=0", pilotFile));
    const premiumCourse = (await db.query("INSERT INTO courses(title,description,is_published,price) VALUES('Maths Premium','d',true,30) RETURNING id")).rows[0].id;
    await db.query("INSERT INTO enrollments(user_id,course_id,amount_paid) VALUES($1,$2,30)", [yasmine, premiumCourse]);
    const trueFalse = async (title, programmeIds, { access = "free", levels = level3, difficulty = 1 } = {}) => {
      const id = ok(await api(adminId, "POST", "/api/admin/learning/activities", {
        type: "true_false", title, externalId: null, contentLocale: "fr", programmingLanguage: null, difficulty, estimatedSeconds: 30,
        audience: { type: "academic", levels }, access, courseIds: access === "premium" ? [premiumCourse] : [], competencyIds: [],
        programmes: programmeIds.map(programmeId => ({ programmeId, levelId: null })),
        content: { prompt: title + " : vrai ?" }, solution: { answer: true, explanation: "Oui." },
      }), 201).id;
      ok(await api(adminId, "POST", `/api/admin/learning/activities/${id}/publish`, {}));
      return id;
    };
    for (const { id } of (await db.query("SELECT id FROM learning_activities")).rows) ok(await api(adminId, "POST", `/api/admin/learning/activities/${id}/publish`, {}));
    const shared = await trueFalse("Variables partagées", [p1.id, p2.id]);
    const maths1 = await trueFalse("Fractions", [p3.id]);
    const maths2 = await trueFalse("Puissances", [p3.id]);
    const mathsPremium = await trueFalse("Équations (premium)", [p3.id], { access: "premium" });
    const other1 = await trueFalse("Révision 1", [p4.id]);
    await trueFalse("Révision 2", [p4.id]);
    await trueFalse("Marketing 1", [p5.id]);
    await trueFalse("Marketing 2", [p5.id]);
    await trueFalse("Info 2ème 1", [p6.id], { levels: [{ class: "2eme", branch: "sciences" }] });
    await trueFalse("Info 2ème 2", [p6.id], { levels: [{ class: "2eme", branch: "sciences" }] });
    ok(await api(sami, "POST", `/api/learning/programmes/${p5.id}/join`, {}));
    ok(await api(yasmine, "POST", `/api/learning/programmes/${p5.id}/join`, {}));
    const answer = async (who, activityId, programmeId) => {
      const attempt = ok(await api(who, "POST", "/api/learning/attempts", { activityId, programmeId }));
      return ok(await api(who, "POST", `/api/learning/attempts/${attempt.attemptId}/submit`, { response: { answer: true } }));
    };

    await t.test("matières with content, shared programmes, no double counting, free vs premium", async () => {
      const mine = await hub(sami);
      assert.deepEqual(mine.subjects.map(s => s.label), ["Informatique", "Mathématiques"], "ordered as on the Matières page; no formation category");
      const [informatique, mathematiques] = mine.subjects;
      assert.deepEqual(informatique.programmeIds.sort(), [p1.id, p2.id].sort(), "two programmes share one matière");
      assert.equal(informatique.stats.available, 7, "6 pilot + 1 shared activity, counted once");
      assert.deepEqual(mathematiques.stats, { available: 2, solved: 0, locked: 1 }, "premium counted as locked, never planned");
      const mathItems = mathematiques.modes.flatMap(m => m.items ?? []).map(i => i.activityId);
      assert.ok(mathItems.length && mathItems.every(id => [maths1, maths2].includes(id)), "Maths modes use Maths activities only");
      assert.ok(informatique.modes.flatMap(m => m.items ?? []).every(i => !mathItems.includes(i.activityId)));
      assert.equal(mine.stats.available, 7 + 2 + 2 + 2, "« Toutes »: Informatique + Maths + Autres + Programmes libres, deduplicated");
      assert.equal(mine.following.find(p => p.id === p4.id).subject_id, null, "a programme without a matière stays followed (« Autres programmes »)");
      assert.equal(mine.following.find(p => p.id === p5.id).subject_kind, "training", "independent programme with a formation category");
      const hers = await hub(yasmine);
      assert.deepEqual(hers.subjects[1].stats, { available: 3, solved: 0, locked: 0 }, "the course entitlement opens the premium activity");
      assert.ok(hers.subjects[1].modes[0].items.some(i => i.activityId === mathsPremium));
      assert.deepEqual((await hub(omar)).subjects.map(s => s.label), ["Informatique"], "a single matière for 2ème Sciences");
    });

    await t.test("XP once across programmes and matières; completed state; new content reopens it", async () => {
      const first = await answer(sami, shared, p2.id);
      assert.ok(first.xp.awarded > 0);
      const total = await xpTotal(sami);
      const again = await answer(sami, shared, p1.id);
      assert.equal(again.isCorrect, true);
      assert.equal(again.xp, undefined, "solved through another programme: no second award");
      assert.equal(await xpTotal(sami), total);
      let mine = await hub(sami);
      assert.equal(mine.subjects[0].stats.solved, 1);
      assert.equal(mine.following.find(p => p.id === p1.id).solved_count, 1);
      assert.equal(mine.following.find(p => p.id === p2.id).solved_count, 1);
      await answer(sami, maths1, p3.id);
      await answer(sami, maths2, p3.id);
      await answer(sami, other1, p4.id);
      mine = await hub(sami);
      assert.deepEqual(mine.subjects[1].recommendation, { mode: "rapide", kind: "review" }, "all open Maths activities solved: revision");
      assert.equal(mine.subjects[1].modes[0].revision, true);
      const fresh = await trueFalse("Nouvelle activité Maths", [p3.id]);
      mine = await hub(sami);
      assert.deepEqual(mine.subjects[1].recommendation, { mode: "rapide", kind: "continue" }, "a new open activity reopens the matière");
      assert.ok(mine.subjects[1].modes[0].items.some(i => i.activityId === fresh));
    });

    await t.test("Quiz du jour stays global; pilot isolation", async () => {
      const mine = await hub(sami);
      assert.ok(mine.dailyQuiz, "one daily quiz");
      assert.ok(mine.subjects.every(s => s.dailyQuiz === undefined), "no per-matière quiz");
      const viewer = await loadViewer(db, sami);
      const groups = new Set();
      const inInfo = new Set(mine.activities.filter(a => a.subjectIds.includes(info)).map(a => a.id));
      const inMaths = new Set(mine.activities.filter(a => a.subjectIds.includes(maths)).map(a => a.id));
      for (let d = 0; d < 8; d += 1) {
        const quiz = (await practiceHub(db, viewer, { now: new Date(Date.UTC(2027, 1, 1 + d, 10)) })).dailyQuiz;
        for (const item of quiz.items) groups.add(inInfo.has(item.activityId) ? "info" : inMaths.has(item.activityId) ? "maths" : "other");
      }
      assert.ok(groups.size >= 2, "the quiz draws from every matière and programme: " + [...groups]);
      process.env.LEARNING_PILOT_USER_IDS = yasmine;
      assert.equal((await api(sami, "GET", "/api/learning/hub")).status, 404);
      process.env.LEARNING_PILOT_USER_IDS = "";
    });

    if (process.env.TIMED_QA_CHROME) {
      await t.test("browser: filters, URL and back, per-matière session, single matière, mobile", async () => {
        const shots = process.env.LEARNING_QA_SCREENSHOTS;
        if (shots) await mkdir(shots, { recursive: true });
        await withTimedOfferBrowser(process.env.TIMED_QA_CHROME, origin, async ({ open, evaluate, until, screenshot, errors }) => {
          const shot = async file => { if (shots) { await evaluate("new Promise(r => setTimeout(r, 350))"); await screenshot(shots + file); } };
          await open("/app/entrainement", token(sami), 1280);
          await until(() => evaluate("document.querySelectorAll('.px-subject').length === 3"), "filters");
          assert.deepEqual(await evaluate("[...document.querySelectorAll('.px-subject-label')].map(n => n.textContent)"), ["Toutes", "Informatique", "Mathématiques"]);
          assert.equal(await evaluate("document.querySelector('.px-subject.is-active .px-subject-label').textContent"), "Toutes");
          assert.deepEqual(await evaluate("[...document.querySelectorAll('.px-subject-title')].map(n => n.textContent)"), ["Informatique", "Mathématiques", "Autres programmes"]);
          assert.equal(await evaluate("document.querySelectorAll('.px-subject-group')[0].querySelectorAll('.px-track').length"), 2, "two programmes under Informatique");
          assert.ok(await evaluate("[...document.querySelectorAll('.px-group > h2')].some(h => h.textContent === 'Programmes libres')"));
          assert.ok(await evaluate("[...document.querySelectorAll('.px-track h3')].some(h => h.textContent === 'Initiation au marketing')"), "joined independent programme listed");
          assert.ok(await evaluate("document.getElementById('practice-hub').firstElementChild.classList.contains('px-quiz')"), "quiz card still first");
          await shot("10-subjects-all_1280.png");
          await evaluate("[...document.querySelectorAll('.px-subject')].find(a => a.textContent.startsWith('Mathématiques')).click()");
          await until(() => evaluate(`location.search === '?matiere=${maths}' && document.getElementById('practice-modes-title').textContent === 'T’entraîner en Mathématiques'`), "maths filter");
          assert.ok(await evaluate("document.querySelector('.px-mode-rapide .px-mode-facts').textContent.startsWith('3 exercices')"), "Maths modes only");
          assert.deepEqual(await evaluate("[...document.querySelectorAll('.px-track h3')].map(h => h.textContent)"), ["Mathématiques — 3ème Sciences"]);
          await shot("11-subject-maths_1280.png");
          await evaluate("document.querySelector('.px-mode-rapide .px-mode-btn').click()");
          await until(() => evaluate(`location.search === '?session=' + encodeURIComponent('matiere:${maths}:rapide') && /\\/ 3$/.test(document.getElementById('practice-step').textContent)`), "maths session");
          assert.ok((await evaluate("document.getElementById('practice-sheet-kind').textContent")).includes("Mathématiques"));
          await evaluate("document.getElementById('practice-close').click()");
          await until(() => evaluate(`location.search === '?matiere=${maths}' && document.getElementById('practice-sheet').hidden`), "back to the Maths view");
          await evaluate("history.back()");
          await until(() => evaluate("location.search === '' && document.querySelector('.px-subject.is-active .px-subject-label').textContent === 'Toutes'"), "back to Toutes");
          await open("/app/entrainement", token(sami), 375);
          await until(() => evaluate("document.querySelectorAll('.px-subject').length === 3"), "mobile filters");
          assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"), "no page overflow at 375");
          assert.ok(await evaluate("[...document.querySelectorAll('.px-subject')].every(n => n.getBoundingClientRect().height >= 44)"), "44px filters");
          await evaluate("document.querySelector('.px-subjects').scrollIntoView({ block: 'start' })");
          await shot("12-subjects_375.png");
          await open("/app/entrainement", token(omar), 1280);
          await until(() => evaluate("document.querySelector('.px-subject-title') !== null"), "single matière");
          assert.equal(await evaluate("document.querySelector('.px-subjects')"), null, "no filter with a single matière");
          await shot("13-single-subject_1280.png");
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
