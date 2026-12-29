// Phase 3C v1 — « Défis de code » in Code Pratique, through the real routes and the migration
// database/migrations/202612080001_learning_code_challenge.sql (promoted 2026-12-08; applied last here).
// Covers:
// - the migration (before: clear refusal; idempotent; nothing else changed) and the type validation;
// - JSON import (dry run, import, publish) of the four pilot challenges;
// - eligibility: class/branch audiences, free vs premium, matières, pilot list and flag isolation;
// - exclusion from Entraînement modes, the Quiz du jour and programme lists; the hub entry counts;
// - browser-reported results: history only, never an event, XP or verified mastery, even when forged;
// - with TIMED_QA_CHROME: catalogue, editor, correct and failing solutions, scripted input, multi-line output,
//   infinite loops and termination, excessive output, missing input, unsupported features, repeated runs, draft
//   isolation, mobile; the four reference solutions pass. Optional LEARNING_QA_SCREENSHOTS=<directory>.
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import pg from "pg";
import { runMigrations } from "./migration-runner-fixture.js";

// Code Pratique loads CodeMirror from its CDN: like sidebar-rail-browser.test.js, reuse the browser helper without
// the « block every external host » rule. The verification engine itself is served from our own origin.
const helperSource = (await readFile(new URL("./timed-offer-browser.js", import.meta.url), "utf8")).replace(/^\s*"--host-resolver-rules=.*\r?\n/m, "");
const { withTimedOfferBrowser } = await import("data:text/javascript;base64," + Buffer.from(helperSource).toString("base64"));

test("Défis de code (Phase 3C v1) through the real routes", { skip: !process.env.BUGI_QA_POSTGRES_PORT, timeout: 600000 }, async t => {
  const connection = { host: "127.0.0.1", port: Number(process.env.BUGI_QA_POSTGRES_PORT), user: "bugi_qa", password: "bugi-synthetic-local-only", ssl: false };
  const maintenance = new pg.Pool({ ...connection, database: "postgres" });
  const name = "code_challenges_" + randomUUID().replaceAll("-", "");
  const root = new URL("../../database/", import.meta.url);
  const envKeys = ["DATABASE_URL", "DB_SSL", "JWT_SECRET", "CLOUDFLARE_ACCOUNT_ID", "R2_ACCESS_KEY", "R2_SECRET_KEY", "R2_BUCKET",
    "LEARNING_STUDIO_ENABLED", "LEARNING_PRACTICE_ENABLED", "LEARNING_PILOT_USER_IDS", "LEARNING_XP_ENABLED", "LEARNING_QUIZ_SERVER_GRADING",
    "LEARNING_LESSON_EVIDENCE", "LEARNING_PRACTICE_XP_ENABLED", "LEARNING_XP_ALL_STUDENTS", "SOCIAL_ENABLED", "PRACTICE_ENSEMBLE_ENABLED"];
  const previous = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
  await maintenance.query(`CREATE DATABASE "${name}"`);
  let db; let server; let routePool;
  try {
    db = new pg.Pool({ ...connection, database: name });
    await db.query(await readFile(new URL("schema_postgres.sql", root), "utf8"));
    const files = new Map();
    // Promoted 2026-12-08: replay production's order — everything before it first, then this migration (tested below).
    const CODE_MIGRATION = "202612080001_learning_code_challenge.sql";
    for (const file of (await readdir(new URL("migrations/", root))).sort()) if (file.endsWith(".sql") && file !== CODE_MIGRATION) files.set(file, await readFile(new URL("migrations/" + file, root), "utf8"));
    assert.equal((await runMigrations(db, files)).code, 0);
    const pending = await readFile(new URL("migrations/" + CODE_MIGRATION, root), "utf8");
    Object.assign(process.env, {
      DATABASE_URL: `postgresql://${connection.user}:${connection.password}@127.0.0.1:${connection.port}/${name}`, DB_SSL: "false",
      JWT_SECRET: "code-challenges-" + randomUUID(), CLOUDFLARE_ACCOUNT_ID: "0".repeat(32),
      R2_ACCESS_KEY: "synthetic", R2_SECRET_KEY: "synthetic", R2_BUCKET: "synthetic-code-challenges",
      LEARNING_STUDIO_ENABLED: "true", LEARNING_PRACTICE_ENABLED: "true", LEARNING_PILOT_USER_IDS: "",
      LEARNING_XP_ENABLED: "true", LEARNING_QUIZ_SERVER_GRADING: "false", LEARNING_LESSON_EVIDENCE: "false",
      LEARNING_PRACTICE_XP_ENABLED: "false", LEARNING_XP_ALL_STUDENTS: "true",
    });
    delete process.env.SOCIAL_ENABLED; delete process.env.PRACTICE_ENSEMBLE_ENABLED;
    const express = (await import("express")).default;
    const cookieParser = (await import("cookie-parser")).default;
    const jwt = (await import("jsonwebtoken")).default;
    const { configureAccountChecks } = await import("../middleware/requireAuth.js");
    const flags = await import("../services/learning/flags.js");
    const { validateActivityBody } = await import("../services/learning/types/index.js");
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
    app.get("/api/live/upcoming", (req, res) => res.json({ sessions: [] }));
    app.use((await import("../routes/learning-api.js")).createLearningRouter(db));
    app.use((await import("../routes/admin-learning-api.js")).createAdminLearningRouter(db));
    app.use((await import("../routes/learning-xp-api.js")).createLearningXpRouter(db));
    app.use((await import("../routes/auth-api.js")).default);
    app.use((await import("../routes/user-api.js")).default);
    app.use((await import("../routes/pages.js")).default);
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

    const category = async (kind, label, sort) => (await db.query("INSERT INTO course_categories(kind,label,sort_order) VALUES($1,$2,$3) RETURNING id", [kind, label, sort])).rows[0].id;
    const info = await category("subject", "Informatique", 10);
    const maths = await category("subject", "Mathématiques", 20);
    const level3 = [{ class: "3eme", branch: "sciences" }];
    const level2 = [{ class: "2eme", branch: "sciences" }];
    const programme = async (slug, title, subjectId, audiences = level3) => ok(await api(adminId, "POST", "/api/admin/learning/programmes",
      { slug, title, kind: "academic", status: "published", subjectId, audiences, levels: [] }), 201).id;
    const p1 = await programme("3eme-sciences-info-pilote", "Informatique — 3ème Sciences (pilote)", info);
    const pMaths = await programme("maths-3sc", "Mathématiques — 3ème Sciences", maths);
    const p2eme = await programme("info-2sc", "Informatique — 2ème Sciences", info, level2);
    const premiumCourse = (await db.query("INSERT INTO courses(title,description,is_published,price) VALUES('Maths Premium','d',true,30) RETURNING id")).rows[0].id;
    await db.query("INSERT INTO enrollments(user_id,course_id,amount_paid) VALUES($1,$2,30)", [yasmine, premiumCourse]);

    const challengeFile = JSON.parse(await readFile(new URL("../../docs/learning-pilot/code-challenges-pilote.json", import.meta.url), "utf8"));
    const sample = challengeFile.activities[0];
    const studioChallenge = (title, programmeId, { access = "free", levels = level3 } = {}) => ({
      type: "code_challenge", title, externalId: null, contentLocale: "fr", programmingLanguage: "python", difficulty: 2, estimatedSeconds: 300,
      audience: { type: "academic", levels }, access, courseIds: access === "premium" ? [premiumCourse] : [], competencyIds: [],
      programmes: [{ programmeId, levelId: null }], content: sample.content, solution: sample.solution, evaluation: sample.evaluation,
    });

    await t.test("migration: refused clearly before, idempotent, only the type list changes", async () => {
      const before = await api(adminId, "POST", "/api/admin/learning/activities", studioChallenge("Avant migration", p1));
      assert.equal(before.status, 409, JSON.stringify(before.body));
      assert.match(before.body.error, /202612080001/);
      const constraints = async () => (await db.query(
        "SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = 'learning_activities'::regclass ORDER BY conname")).rows;
      const old = await constraints();
      await db.query(pending);
      await db.query(pending); // re-running is harmless
      const now = await constraints();
      assert.equal(now.length, old.length, "one CHECK replaced, nothing added or removed");
      const typeCheck = now.filter(row => /single_choice/.test(row.def));
      assert.equal(typeCheck.length, 1);
      assert.match(typeCheck[0].def, /code_challenge/);
      assert.deepEqual(now.filter(row => !/single_choice/.test(row.def)), old.filter(row => !/single_choice/.test(row.def)), "other constraints untouched");
    });

    await t.test("type validation: path-precise errors and limits", () => {
      const bad = validateActivityBody("code_challenge", { content: { statement: "x", examples: [] }, evaluation: { tests: [], timeLimitMs: 99999 }, solution: {} });
      const paths = bad.errors.map(error => error.path);
      for (const path of ["content.examples", "evaluation.tests", "evaluation.timeLimitMs", "solution.explanation", "solution.referenceCode"]) assert.ok(paths.includes(path), path);
      const big = validateActivityBody("code_challenge", { ...sample, evaluation: { tests: Array.from({ length: 10 }, () => ({ input: "1", output: "x".repeat(450) })) } });
      assert.ok(big.errors.some(error => /octets/.test(error.message)), "evaluation stays under the 4 KB column limit");
      const good = validateActivityBody("code_challenge", sample);
      assert.equal(good.ok, true);
      assert.deepEqual(good.evaluation, { tests: sample.evaluation.tests, compare: "lines-trimmed", timeLimitMs: 2000 });
    });

    let ids = {};
    await t.test("import: dry run, import and publish the four free pilot challenges", async () => {
      const quizFile = JSON.parse(await readFile(new URL("../../docs/learning-pilot/3eme-sciences-info-pilote.json", import.meta.url), "utf8"));
      ok(await api(adminId, "POST", "/api/admin/learning/import?dryRun=0", quizFile));
      const preview = ok(await api(adminId, "POST", "/api/admin/learning/import?dryRun=1", challengeFile)).report;
      assert.equal(preview.ok, true, JSON.stringify(preview.errors));
      assert.deepEqual(preview.activities.map(a => [a.externalId, a.action]), challengeFile.activities.map(a => [a.externalId, "create"]));
      assert.ok(challengeFile.activities.every(a => a.access === "free"), "the four pilot challenges are free");
      const imported = ok(await api(adminId, "POST", "/api/admin/learning/import?dryRun=0", challengeFile)).report;
      assert.deepEqual(imported.results.map(r => r.action), ["create", "create", "create", "create"], JSON.stringify(imported.results));
      for (const { id } of (await db.query("SELECT id FROM learning_activities WHERE status = 'draft'")).rows) ok(await api(adminId, "POST", `/api/admin/learning/activities/${id}/publish`, {}));
      for (const row of (await db.query("SELECT id, external_id FROM learning_activities WHERE type = 'code_challenge'")).rows) ids[row.external_id] = row.id;
      assert.equal(Object.keys(ids).length, 4);
      const compares = (await db.query(
        `SELECT a.external_id, v.evaluation->>'compare' AS compare FROM learning_activities a
         JOIN learning_activity_versions v ON v.id = a.current_version_id WHERE a.type = 'code_challenge' ORDER BY a.external_id`)).rows;
      assert.deepEqual(compares.map(r => [r.external_id, r.compare]), [["pilote-3sc-defi-001", "lines-trimmed"], ["pilote-3sc-defi-002", "numeric"],
        ["pilote-3sc-defi-003", "numeric"], ["pilote-3sc-defi-004", "lines-trimmed"]], "Maximum and Somme des chiffres are numeric; Pair ou impair and the table stay exact");
      ids.premium = ok(await api(adminId, "POST", "/api/admin/learning/activities", studioChallenge("Défi premium", pMaths, { access: "premium" })), 201).id;
      ids.second = ok(await api(adminId, "POST", "/api/admin/learning/activities", studioChallenge("Défi 2ème", p2eme, { levels: level2 })), 201).id;
      for (const id of [ids.premium, ids.second]) ok(await api(adminId, "POST", `/api/admin/learning/activities/${id}/publish`, {}));
      const preview2 = ok(await api(adminId, "POST", `/api/admin/learning/activities/${ids["pilote-3sc-defi-001"]}/preview`, { source: "published" }));
      assert.equal(preview2.activity.type, "code_challenge");
      assert.equal(preview2.activity.content.solution, undefined);
    });

    await t.test("catalogue eligibility: class/branch, free/premium, matières", async () => {
      const mine = ok(await api(sami, "GET", "/api/learning/challenges"));
      assert.deepEqual(mine.subjects.map(s => s.label), ["Informatique", "Mathématiques"]);
      assert.deepEqual(mine.challenges.map(c => c.title), ["Pair ou impair", "Maximum de trois entiers", "Somme des chiffres", "Table de multiplication", "Défi premium"]);
      assert.ok(mine.challenges.slice(0, 4).every(c => !c.locked && c.access === "free" && c.status === "new" && c.subjectIds[0] === info));
      assert.equal(mine.challenges[4].locked, true, "premium without the course: listed, locked");
      assert.equal((await api(sami, "POST", "/api/learning/attempts", { activityId: ids.premium, programmeId: pMaths })).status, 403);
      const hers = ok(await api(yasmine, "GET", "/api/learning/challenges"));
      assert.equal(hers.challenges.find(c => c.id === ids.premium).locked, false, "the course entitlement opens it");
      const his = ok(await api(omar, "GET", "/api/learning/challenges"));
      assert.deepEqual(his.challenges.map(c => c.title), ["Défi 2ème"], "other class: only its own challenge");
      assert.equal((await api(omar, "POST", "/api/learning/attempts", { activityId: ids["pilote-3sc-defi-001"], programmeId: p1 })).status, 403);
    });

    await t.test("Entraînement: challenges never enter modes, the quiz or programme lists; the hub counts them", async () => {
      const hub = ok(await api(sami, "GET", "/api/learning/hub"));
      const challengeIds = new Set(Object.values(ids));
      const planned = [...hub.modes.flatMap(m => m.items ?? []), ...hub.dailyQuiz.items, ...hub.subjects.flatMap(s => s.modes.flatMap(m => m.items ?? []))];
      assert.ok(planned.length > 0);
      assert.ok(planned.every(item => !challengeIds.has(item.activityId)), "no challenge in a mode or the Quiz du jour");
      assert.ok(hub.activities.every(a => !challengeIds.has(a.id)));
      assert.equal(hub.stats.available, 6, "the six pilot exercises only");
      assert.equal(hub.following.find(p => p.id === p1).activity_count, 6, "programme counts exclude challenges");
      assert.deepEqual(hub.codeChallenges, { total: 4, bySubject: { [info]: 4 } }, "locked premium challenge not counted");
      assert.deepEqual(hub.subjects.map(s => s.label), ["Informatique"], "Maths holds only a locked challenge: not offered");
      const hers = ok(await api(yasmine, "GET", "/api/learning/hub"));
      assert.deepEqual(hers.codeChallenges, { total: 5, bySubject: { [info]: 4, [maths]: 1 } });
      const herMaths = hers.subjects.find(s => s.id === maths);
      assert.ok(herMaths, "a matière with only an open challenge stays selectable");
      assert.equal(herMaths.stats.available, 0);
      assert.deepEqual(herMaths.modes.flatMap(m => m.items ?? []), [], "no challenge planned in its modes");
      const list = ok(await api(sami, "GET", `/api/learning/programmes/${p1}/activities`));
      assert.ok(list.activities.every(a => a.type !== "code_challenge"));
    });

    await t.test("browser results are history only: forged passes give no event, XP or mastery", async () => {
      const xpRows = async who => Number((await db.query("SELECT COUNT(*)::int AS n FROM xp_ledger WHERE user_id = $1", [who])).rows[0].n);
      process.env.LEARNING_PRACTICE_XP_ENABLED = "true"; // even with the browser-XP flag on, a challenge never pays
      try {
        const start = ok(await api(sami, "POST", "/api/learning/attempts", { activityId: ids["pilote-3sc-defi-003"], programmeId: p1 }));
        const view = start.activity.content;
        assert.equal(view.tests.length, 5);
        assert.equal(JSON.stringify(start).includes("referenceCode"), false, "no correction before a submission");
        assert.equal((await api(sami, "POST", `/api/learning/attempts/${start.attemptId}/submit`, { response: { code: "print(1)", results: [{ passed: true }] } })).status, 422);
        const forged = ok(await api(sami, "POST", `/api/learning/attempts/${start.attemptId}/submit`,
          { response: { code: "print('forged')", results: view.tests.map(() => ({ passed: true })) } }));
        assert.equal(forged.isCorrect, true);
        assert.equal(forged.verification, "browser");
        assert.equal(forged.firstSolve, false);
        assert.equal(forged.xp, undefined);
        assert.match(forged.correction.referenceCode, /while n > 0/);
        const again = ok(await api(sami, "POST", "/api/learning/attempts", { activityId: ids["pilote-3sc-defi-003"], programmeId: p1 }));
        assert.equal(again.attemptKind, "revision", "unlimited retries");
        const events = (await db.query("SELECT COUNT(*)::int AS n FROM learning_events WHERE user_id = $1", [sami])).rows[0].n;
        assert.equal(events, 0, "no learning event at all");
        assert.equal(await xpRows(sami), 0, "no XP ledger row");
        const attempts = (await db.query("SELECT DISTINCT verification FROM learning_attempts WHERE user_id = $1 AND status = 'submitted'", [sami])).rows;
        assert.deepEqual(attempts, [{ verification: "browser" }]);
        const hub = ok(await api(sami, "GET", "/api/learning/hub"));
        assert.equal(hub.stats.solved, 0, "no verified mastery");
        const catalogue = ok(await api(sami, "GET", "/api/learning/challenges"));
        assert.equal(catalogue.challenges.find(c => c.id === ids["pilote-3sc-defi-003"]).status, "passed", "the student's own history still shows it");
      } finally {
        process.env.LEARNING_PRACTICE_XP_ENABLED = "false";
      }
    });

    await t.test("isolation: pilot list, flag off, embed and Ensemble pages", async () => {
      const page = async (who, path = "/app/code-pratique") => (await api(who, "GET", path)).body;
      assert.match(await page(sami), /id="cc-entry"/);
      assert.match(await page(sami), /code-challenges\.js/);
      process.env.LEARNING_PILOT_USER_IDS = yasmine;
      assert.equal((await api(sami, "GET", "/api/learning/challenges")).status, 404);
      assert.doesNotMatch(await page(sami), /cc-entry|code-challenges\.js|cc-verify-btn/, "non-pilot student: plain Code Pratique");
      assert.match(await page(yasmine), /id="cc-entry"/);
      process.env.LEARNING_PILOT_USER_IDS = "";
      assert.doesNotMatch(await page(sami, "/app/code-pratique?embed=1"), /cc-entry/, "lesson embed unchanged");
      process.env.LEARNING_PRACTICE_ENABLED = "false";
      assert.equal((await api(sami, "GET", "/api/learning/challenges")).status, 404);
      assert.doesNotMatch(await page(sami), /cc-entry|code-challenges/, "flag off: plain Code Pratique");
      process.env.LEARNING_PRACTICE_ENABLED = "true";
    });

    if (process.env.TIMED_QA_CHROME) {
      await t.test("browser: catalogue, editor, verification, termination, drafts, mobile", async () => {
        const shots = process.env.LEARNING_QA_SCREENSHOTS;
        if (shots) await mkdir(shots, { recursive: true });
        await withTimedOfferBrowser(process.env.TIMED_QA_CHROME, origin, async ({ evaluate, errors, screenshot, command }) => {
          const shot = async file => { if (shots) { await evaluate("new Promise(r => setTimeout(r, 350))"); await screenshot(shots + file); } };
          const waitFor = async (expression, label, ms = 20000) => {
            const end = Date.now() + ms;
            while (Date.now() < end) { if (await evaluate(expression)) return; await new Promise(r => setTimeout(r, 100)); }
            assert.fail("Browser timeout: " + label);
          };
          const visit = async (path, who, width) => {
            await command("Network.setCookie", { name: "synta_access", value: token(who), url: origin, httpOnly: true });
            await command("Emulation.setDeviceMetricsOverride", { width, height: width < 500 ? 844 : 900, deviceScaleFactor: 1, mobile: width < 500 });
            await command("Page.navigate", { url: origin + path });
            await waitFor(`document.readyState === 'complete' && location.pathname === ${JSON.stringify(path.split("?")[0])}`, path);
          };
          const editorReady = "typeof pyEditor !== 'undefined' && !!pyEditor && !!document.querySelector('.CodeMirror')";
          const setCode = code => evaluate(`pyEditor.setValue(${JSON.stringify(code)})`);
          const verify = async label => {
            await evaluate("document.querySelector('.cc-results-title') && (document.querySelector('.cc-results-title').dataset.old = '1'); document.getElementById('cc-verify-btn').click()");
            await waitFor("!document.getElementById('cc-verify-btn').disabled && !!document.querySelector('.cc-test-list, .cc-blocked')", label, 45000);
          };
          const summary = () => evaluate("({ title: document.querySelector('.cc-results-title')?.textContent, pass: document.querySelectorAll('.cc-test.is-pass').length, fail: document.querySelectorAll('.cc-test.is-fail').length, why: [...document.querySelectorAll('.cc-test-why')].map(n => n.textContent), blocked: document.querySelector('.cc-blocked')?.textContent })");
          const openChallenge = async externalId => {
            await evaluate(`history.pushState({}, '', '/app/code-pratique?defi=${ids[externalId]}&programme=${p1}'); dispatchEvent(new PopStateEvent('popstate'))`);
            await waitFor(`document.querySelector('.cc-panel--challenge .cc-title')?.textContent && !document.getElementById('cc-verify-btn').hidden`, externalId);
          };

          // Normal Code Pratique first: its own draft, untouched by everything below.
          await visit("/app/code-pratique", yasmine, 1280);
          await waitFor(editorReady, "editor");
          await evaluate("localStorage.setItem('synta:code-pratique:draft:python', 'print(\"mon brouillon\")')");
          await visit("/app/code-pratique", yasmine, 1280);
          await waitFor(editorReady + " && pyEditor.getValue() === 'print(\"mon brouillon\")'", "normal draft");
          assert.equal(await evaluate("document.getElementById('cc-panel').hidden && document.getElementById('cc-verify-btn').hidden"), true, "plain page by default");

          // Catalogue with matière filters.
          await evaluate("document.getElementById('cc-entry').click()");
          await waitFor("location.search === '?defis=1' && document.querySelectorAll('.cc-item').length === 5", "catalogue");
          assert.deepEqual(await evaluate("[...document.querySelectorAll('.cc-subject')].map(n => n.textContent)"), ["Toutes", "Informatique", "Mathématiques"]);
          assert.deepEqual(await evaluate("[...new Set([...document.querySelectorAll('.cc-status')].map(n => n.textContent))]"), ["Nouveau"]);
          await shot("01-catalogue_1280.png");
          await evaluate("[...document.querySelectorAll('.cc-subject')].find(a => a.textContent === 'Mathématiques').click()");
          await waitFor(`location.search === '?defis=1&matiere=${maths}' && document.querySelectorAll('.cc-item').length === 1`, "maths filter");
          await evaluate("history.back()");
          await waitFor("location.search === '?defis=1' && document.querySelectorAll('.cc-item').length === 5", "back to Toutes");

          // Open « Somme des chiffres »: starter code in the editor, the normal draft untouched.
          await evaluate("[...document.querySelectorAll('.cc-item')].find(li => li.textContent.includes('Somme des chiffres')).querySelector('.cc-open').click()");
          await waitFor("document.querySelector('.cc-panel--challenge .cc-title')?.textContent === 'Somme des chiffres' && !document.getElementById('cc-verify-btn').hidden", "challenge");
          assert.equal(await evaluate("pyEditor.getValue()"), "n = int(input())");
          assert.equal(await evaluate("document.getElementById('python-filename').textContent"), "defi.py");
          assert.equal(await evaluate("localStorage.getItem('synta:code-pratique:draft:python')"), 'print("mon brouillon")');
          await shot("02-editor_1280.png");

          // A wrong solution: individual results with expected vs obtained.
          await setCode("n = int(input())\ns = 0\nwhile n > 9:\n    s = s + n % 10\n    n = n // 10\nprint(s)");
          await verify("wrong solution");
          let result = await summary();
          assert.equal(result.pass + result.fail, 5);
          assert.ok(result.fail >= 3 && result.pass >= 1, JSON.stringify(result));
          assert.match(result.title, /sur 5 réussi/);
          assert.ok(await evaluate("[...document.querySelectorAll('.cc-test.is-fail .cc-io-label')].map(n => n.textContent).join(',').includes('Attendu,Obtenu')"));
          assert.ok(await evaluate("!!document.querySelector('.cc-results .cc-link') && !document.querySelector('.cc-correction')"), "correction offered, not forced");
          assert.ok(await evaluate("document.querySelector('.cc-browser-note').textContent.includes('ne rapporte pas d’XP')"));
          await shot("03-failed_1280.png");
          assert.equal(await evaluate("localStorage.getItem('synta:code-pratique:draft:python')"), 'print("mon brouillon")', "challenge edits never touch the normal draft");

          // Infinite loop: every test is stopped at its time limit, then the page keeps working.
          await setCode("n = int(input())\nwhile n >= 0:\n    s = 0");
          const loopStart = Date.now();
          await verify("infinite loop");
          const loopMs = Date.now() - loopStart;
          result = await summary();
          assert.equal(result.fail, 5);
          assert.ok(result.why.every(text => text.startsWith('Temps dépassé')), JSON.stringify(result.why));
          assert.ok(loopMs < 5 * 2000 + 8000, "terminated near the limits: " + loopMs + " ms");
          assert.equal(await evaluate("1 + 1"), 2, "page responsive");
          // Total limit: a loop that never ends cannot keep the page busy past 30 s overall (5 tests × 2 s here).

          // Excessive output, missing input, syntax error.
          await setCode("n = int(input())\nwhile True:\n    print('x')");
          await verify("excessive output");
          assert.ok((await summary()).why.every(text => text.startsWith('Trop de texte')));
          await setCode("n = int(input())\nm = int(input())\nprint(n)");
          await verify("missing input");
          assert.ok((await summary()).why.every(text => text.includes('plus d’entrées')));
          await setCode("n = int(input()\nprint(n)");
          await verify("syntax error");
          assert.ok((await summary()).why.every(text => /SyntaxError/.test(text)));

          // Unsupported features: explained before anything runs.
          await setCode("import os\nprint(os.getcwd())");
          await verify("import");
          assert.match((await summary()).blocked, /« os » n’y est pas disponible/);
          await setCode("n = int(input())\nmatch n:\n    case 0:\n        print(0)");
          await verify("match");
          assert.match((await summary()).blocked, /match \/ case/);

          // The correct solution, verified twice (repeated execution, fresh state each time).
          const reference = challengeFile.activities.find(a => a.externalId === "pilote-3sc-defi-003").solution.referenceCode;
          await setCode(reference);
          await verify("correct");
          await verify("correct again");
          result = await summary();
          assert.equal(result.pass, 5);
          assert.equal(result.title, "Bravo, tous les tests passent !");
          assert.ok(await evaluate("!!document.querySelector('.cc-correction') && document.querySelector('.cc-results').classList.contains('is-success')"));
          await shot("04-success_1280.png");

          // Drafts: leaving restores the normal draft; reopening restores the challenge draft; reset asks first.
          await evaluate("history.pushState({}, '', '/app/code-pratique'); dispatchEvent(new PopStateEvent('popstate'))");
          await waitFor("document.getElementById('cc-panel').hidden && pyEditor.getValue() === 'print(\"mon brouillon\")'", "normal draft restored");
          assert.equal(await evaluate("document.getElementById('python-filename').textContent"), "main.py");
          await openChallenge("pilote-3sc-defi-003");
          assert.equal(await evaluate("pyEditor.getValue()"), reference, "challenge draft kept");
      // The same challenge continued in another tab: this one takes the newer program, never writes its old one over it.
      assert.deepEqual(await evaluate(`(() => { const key = Object.keys(localStorage).find(k => k.startsWith('synta:code-pratique:challenge:') && localStorage.getItem(k) === pyEditor.getValue());
        const mine = pyEditor.getValue(); localStorage.setItem(key, mine + '\\n# autre onglet'); window.dispatchEvent(new Event('storage'));
        const taken = pyEditor.getValue() === mine + '\\n# autre onglet'; pyEditor.setValue(mine); return [taken, localStorage.getItem(key) === mine]; })()`), [true, true]);
          await evaluate("[...document.querySelectorAll('.cc-link')].find(b => b.textContent.startsWith('Recommencer')).click()");
          assert.match(await evaluate("window.lastConfirmation"), /Remplacer ton code/);
          assert.equal(await evaluate("pyEditor.getValue()"), "n = int(input())");

          // The four reference solutions pass (scripted multi-line input, multi-line output).
          for (const activity of challengeFile.activities) {
            await openChallenge(activity.externalId);
            await setCode(activity.solution.referenceCode);
            await verify(activity.title);
            result = await summary();
            assert.equal(result.fail, 0, activity.title + " " + JSON.stringify(result));
            assert.equal(result.pass, activity.evaluation.tests.length);
          }
          // Comparison modes. Numeric (« Maximum de trois entiers »): one short note, descriptive text accepted, but
          // printing several numbers is refused even though the expected one is among them.
          const readMax = "a = int(input())\nb = int(input())\nc = int(input())\nm = a\nif b > m:\n    m = b\nif c > m:\n    m = c\n";
          await openChallenge("pilote-3sc-defi-002");
          assert.equal(await evaluate("[...document.querySelectorAll('.cc-compare-note')].map(n => n.textContent).join('|')"),
            "Tu peux accompagner ton résultat d’un message. Affiche un seul nombre.");
          await setCode(readMax + "print(\"Le plus grand est :\", m)");
          await verify("numeric with text");
          result = await summary();
          assert.deepEqual([result.pass, result.fail], [6, 0], JSON.stringify(result));
          await shot("04b-numeric-text_1280.png");
          await setCode(readMax + "print(\"Le max de\", a, b, c, \"est\", m)");
          await verify("numeric ambiguous");
          result = await summary();
          assert.deepEqual([result.pass, result.fail], [0, 6], JSON.stringify(result));
          assert.ok(result.why.every(text => text.startsWith("Plusieurs nombres affichés")), JSON.stringify(result.why));
          await setCode(readMax + "print(\"Le plus grand est :\", m + 1)");
          await verify("numeric wrong");
          assert.ok((await summary()).why.every(text => text === "Le nombre affiché n’est pas le bon résultat."));
          // Exact challenges keep the exact comparison and show no note.
          await openChallenge("pilote-3sc-defi-001");
          assert.equal(await evaluate("document.querySelectorAll('.cc-compare-note').length"), 0);
          await setCode("n = int(input())\nprint(\"Résultat :\", \"pair\" if n % 2 == 0 else \"impair\")");
          await verify("exact with text");
          result = await summary();
          assert.deepEqual([result.pass, result.fail], [0, 5], JSON.stringify(result));
          assert.ok(result.why.every(text => text.startsWith("L’affichage est différent. Compare ligne par ligne")));

          const stored = (await db.query("SELECT verification, COUNT(*)::int AS n FROM learning_attempts WHERE user_id = $1 AND status = 'submitted' GROUP BY 1", [yasmine])).rows;
          assert.deepEqual(stored.map(r => r.verification), ["browser"]);
          assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM learning_events WHERE user_id = $1", [yasmine])).rows[0].n, 0);

          // Entraînement entry follows the matière filter.
          await visit("/app/entrainement", yasmine, 1280);
          await waitFor("!!document.querySelector('.px-code-entry')", "hub entry");
          assert.equal(await evaluate("document.querySelector('.px-code-entry').getAttribute('href')"), "/app/code-pratique?defis=1");
          await evaluate("[...document.querySelectorAll('.px-subject')].find(a => a.textContent.startsWith('Mathématiques'))?.click()");
          await waitFor(`location.search === '?matiere=${maths}'`, "maths filter");
          assert.equal(await evaluate("document.querySelector('.px-code-entry').getAttribute('href')"), `/app/code-pratique?defis=1&matiere=${maths}`);
          assert.match(await evaluate("document.querySelector('.px-code-entry').textContent"), /1 programme à écrire en Mathématiques/);
          await evaluate("document.querySelector('.px-code-entry').scrollIntoView({ block: 'center' })");
          await shot("05-entrainement-entry_1280.png");
          // Sami cannot open the premium Maths challenge: Maths is not offered, a single matière means no filter.
          await visit("/app/entrainement", sami, 1280);
          await waitFor("!!document.querySelector('.px-code-entry')", "sami hub");
          assert.equal(await evaluate("document.querySelector('.px-subjects')"), null);
          assert.match(await evaluate("document.querySelector('.px-code-entry').textContent"), /4 programmes à écrire/);
          // 16px between the « Défis de code » card and the block above it, on desktop and on a phone.
          const gapAbove = "(() => { const e = document.querySelector('.px-code-entry'); return Math.round(e.getBoundingClientRect().top - e.previousElementSibling.getBoundingClientRect().bottom); })()";
          assert.equal(await evaluate(gapAbove), 16, "desktop gap above « Défis de code »");
          await visit("/app/entrainement", sami, 375);
          await waitFor("!!document.querySelector('.px-code-entry')", "sami hub mobile");
          assert.equal(await evaluate(gapAbove), 16, "mobile gap above « Défis de code »");
          await evaluate("document.querySelector('.px-code-entry').scrollIntoView({ block: 'center' })");
          await shot("05b-entrainement-entry_375.png");
          assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"), "no horizontal overflow on mobile");

          // Mobile, through a direct link (the page boots twice: DOMContentLoaded, then Turbo's first turbo:load).
          const attemptsOf = async activity => (await db.query("SELECT COUNT(*)::int AS n FROM learning_attempts WHERE user_id = $1 AND activity_id = $2", [yasmine, activity])).rows[0].n;
          const attemptsBeforeMobile = await attemptsOf(ids["pilote-3sc-defi-004"]);
          await visit(`/app/code-pratique?defi=${ids["pilote-3sc-defi-004"]}&programme=${p1}`, yasmine, 375);
          await waitFor("document.querySelector('.cc-panel--challenge .cc-title')?.textContent === 'Table de multiplication'", "mobile challenge");
          assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"), "no horizontal overflow at 375");
          assert.ok(await evaluate("['cc-verify-btn','st-more'].every(id => { const r = document.getElementById(id).getBoundingClientRect(); return r.height >= 44 && r.width >= 44; })"), "44px targets");
          await shot("06-challenge_375.png");
          await setCode("n = int(input())\nfor i in range(1, 10):\n    print(n, 'x', i, '=', n * i)");
          await verify("mobile failing");
          assert.match((await summary()).title, /sur 4 réussi/, "the verification finished (it was abandoned when a second load re-rendered the challenge)");
          await new Promise(r => setTimeout(r, 300));
          assert.equal(await attemptsOf(ids["pilote-3sc-defi-004"]) - attemptsBeforeMobile, 1, "a direct link opens the challenge once (DOMContentLoaded + turbo:load)");
          await shot("07-failed_375.png");
          await visit("/app/code-pratique?defis=1", yasmine, 375);
          await waitFor("document.querySelectorAll('.cc-item').length === 5", "mobile catalogue");
          assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"));
          await shot("08-catalogue_375.png");
          const own = errors.filter(text => /challenge|cc-|syntaChallenges/i.test(String(text)));
          assert.deepEqual(own, [], "no challenge errors");
        });
      });
    }

    // Last, so the extra activity does not change the catalogue counts above.
    await t.test("switching a published challenge to numeric: re-import as draft, publish, earlier attempts keep their version", async () => {
      const source = challengeFile.activities.find(a => a.externalId === "pilote-3sc-defi-002");
      const { compare, ...exactEvaluation } = source.evaluation;
      assert.equal(compare, "numeric");
      const legacy = { ...source, externalId: "maj-defi-002", title: "Maximum (avant mise à jour)", evaluation: exactEvaluation };
      const file = (activity, onExisting) => ({ format: challengeFile.format, version: challengeFile.version,
        options: { onExisting, onDuplicateContent: "create" }, competencies: [], activities: [activity] });
      const importFile = async (activity, onExisting) => ok(await api(adminId, "POST", "/api/admin/learning/import?dryRun=0", file(activity, onExisting))).report;
      const versions = async id => (await db.query(
        "SELECT id, version, evaluation->>'compare' AS compare FROM learning_activity_versions WHERE activity_id = $1 ORDER BY version", [id])).rows;

      // Published first in the old (exact) form, and a student attempt on it.
      const created = await importFile(legacy, "skip");
      assert.equal(created.results[0].action, "create", JSON.stringify(created.results));
      const id = created.results[0].id;
      ok(await api(adminId, "POST", `/api/admin/learning/activities/${id}/publish`, {}));
      const [v1] = await versions(id);
      assert.equal(v1.compare, "lines-trimmed", "no compare field: the default");
      const first = ok(await api(sami, "POST", "/api/learning/attempts", { activityId: id, programmeId: p1 }));
      assert.equal(first.activity.content.compare, "lines-trimmed");
      ok(await api(sami, "POST", `/api/learning/attempts/${first.attemptId}/submit`,
        { response: { code: "print('Le plus grand est :', 5)", results: source.evaluation.tests.map(() => ({ passed: false })) } }));

      // The pilot file's default option (« skip ») leaves a published activity untouched.
      const skipped = await importFile({ ...legacy, evaluation: source.evaluation }, "skip");
      assert.deepEqual([skipped.results[0].action, skipped.results[0].reason], ["skip", "existe déjà (même externalId)"]);
      assert.deepEqual((await versions(id)).map(v => v.compare), ["lines-trimmed"]);

      // « Mettre à jour le brouillon » writes the draft only: students still get version 1 until it is published.
      const updated = await importFile({ ...legacy, evaluation: source.evaluation }, "update_draft");
      assert.equal(updated.results[0].action, "update_draft", JSON.stringify(updated.results));
      assert.deepEqual((await versions(id)).map(v => v.compare), ["lines-trimmed"]);
      assert.equal((await db.query("SELECT draft->'evaluation'->>'compare' AS c FROM learning_activities WHERE id = $1", [id])).rows[0].c, "numeric");

      // Publishing creates version 2; the earlier attempt stays pinned to version 1.
      const published = ok(await api(adminId, "POST", `/api/admin/learning/activities/${id}/publish`, {}));
      assert.equal(published.version, 2);
      const [old, current] = await versions(id);
      assert.deepEqual([old.compare, current.compare], ["lines-trimmed", "numeric"]);
      assert.equal(old.id, v1.id, "version 1 unchanged");
      const pinned = (await db.query("SELECT activity_version_id, status FROM learning_attempts WHERE id = $1", [first.attemptId])).rows[0];
      assert.deepEqual([pinned.activity_version_id, pinned.status], [v1.id, "submitted"], "historical attempt kept on its version");
      const next = ok(await api(sami, "POST", "/api/learning/attempts", { activityId: id, programmeId: p1 }));
      assert.equal(next.activity.content.compare, "numeric");
      assert.equal((await db.query("SELECT activity_version_id FROM learning_attempts WHERE id = $1", [next.attemptId])).rows[0].activity_version_id, current.id);

      // An unsupported mode is refused at import with a French message (nothing written).
      const refused = ok(await api(adminId, "POST", "/api/admin/learning/import?dryRun=1",
        file({ ...legacy, externalId: "maj-defi-bad", evaluation: { ...exactEvaluation, compare: "contains" } }, "skip"))).report;
      assert.equal(refused.ok, false);
      assert.ok(JSON.stringify(refused.activities[0].errors).includes("mode de comparaison inconnu"), JSON.stringify(refused.activities[0]));
    });
  } finally {
    await new Promise(resolve => server ? server.close(resolve) : resolve());
    await routePool?.end().catch(() => {});
    await db?.end().catch(() => {});
    await maintenance.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => {});
    await maintenance.end();
    for (const [key, value] of Object.entries(previous)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
});
