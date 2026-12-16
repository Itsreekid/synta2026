// Learning engine Phase 3A « Entraînement » practice hub, on disposable PostgreSQL through the real routes.
// Content is the committed 3ème Sciences pilot file (docs/learning-pilot), imported with the real Studio importer.
// Covers: deterministic modes (pure), hub payload, premium never planned, direct premium URL refused, every pilot
// activity type graded by the existing endpoints, XP once per activity, pilot isolation, empty states, and (with
// TIMED_QA_CHROME) the browser flow: hub desktop/mobile, session, wrong/right feedback, leave + resume, summary.
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import pg from "pg";
import { runMigrations } from "./migration-runner-fixture.js";
import { withTimedOfferBrowser } from "./timed-offer-browser.js";
import { interleaveByType, practicePlan, quickSession } from "../services/learning/practice-modes.js";

const card = (id, type, difficulty, extra = {}) => ({ id, programmeId: "p1", programmeOrder: 0, sortOrder: Number(id.slice(1)) * 10, type, title: id,
  difficulty, estimatedSeconds: 60, solved: false, attempted: false, locked: false, competencies: [], ...extra });

test("practice modes: deterministic, unsolved first, mixed formats, premium never planned", () => {
  const list = [card("a1", "single_choice", 1), card("a2", "single_choice", 1), card("a3", "predict_output", 3), card("a4", "find_error", 4),
    card("a5", "fill_code", 2, { solved: true }), card("a6", "true_false", 1, { locked: true })];
  assert.deepEqual(interleaveByType(list.slice(0, 4)).map(a => a.id), ["a1", "a3", "a4", "a2"], "round robin by type");
  const quick = quickSession(list);
  const ids = quick.items.map(item => item.activityId);
  assert.ok(!ids.includes("a6"), "a locked premium activity is never planned");
  assert.deepEqual(ids, ["a1", "a2", "a5", "a3", "a4"], "easiest first; the solved one is kept as revision since the session has room");
  assert.equal(quick.unsolved, 4);
  assert.deepEqual(quickSession(list), quick, "same input, same session");
  const long = Array.from({ length: 20 }, (_, i) => card("b" + (i + 1), "single_choice", 1, { estimatedSeconds: 120 }));
  assert.equal(quickSession(long).count, 5, "about ten minutes: 5 × 120 s");
  assert.equal(quickSession([card("c1", "single_choice", 1)]), null, "one activity is not a session");
  const plan = practicePlan(list);
  assert.deepEqual(plan.modes.map(m => m.key), ["rapide", "logique"], "logique has 2 (predict_output, fill_code); a single find_error is not enough");
  assert.deepEqual(plan.stats, { available: 5, solved: 1, locked: 1 });
  assert.deepEqual(plan.recommendation, { mode: "rapide", kind: "continue" });
  assert.equal(practicePlan(list.map(a => ({ ...a, solved: true }))).recommendation.kind, "review");
  assert.equal(practicePlan(list.map(a => ({ ...a, solved: false }))).recommendation.kind, "start");
  assert.equal(practicePlan([]).recommendation, null);
  const tagged = [card("d1", "single_choice", 1, { competencies: [{ slug: "boucles", label: "Boucles" }] }),
    card("d2", "fill_code", 2, { solved: true, competencies: [{ slug: "boucles", label: "Boucles" }] }),
    card("d3", "single_choice", 2, { locked: true, competencies: [{ slug: "boucles", label: "Boucles" }, { slug: "types", label: "Types" }] })];
  const competencies = practicePlan(tagged).competencies;
  assert.deepEqual(competencies.map(c => [c.slug, c.total, c.solved, Boolean(c.session)]), [["boucles", 2, 1, true]],
    "factual counts over open activities; a competency with only locked activities is hidden");
});

test("practice hub (Phase 3A) through the real routes", { skip: !process.env.BUGI_QA_POSTGRES_PORT, timeout: 300000 }, async t => {
  const connection = { host: "127.0.0.1", port: Number(process.env.BUGI_QA_POSTGRES_PORT), user: "bugi_qa", password: "bugi-synthetic-local-only", ssl: false };
  const maintenance = new pg.Pool({ ...connection, database: "postgres" });
  const name = "practice_hub_" + randomUUID().replaceAll("-", "");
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
    const releaseFile = "202612160001_learning_releases.sql";
    assert.ok(files.has(releaseFile));
    const beforeScheduling = new Map(files);
    beforeScheduling.delete(releaseFile);
    assert.equal((await runMigrations(db, beforeScheduling)).code, 0, "previous release applies");

    Object.assign(process.env, {
      DATABASE_URL: `postgresql://${connection.user}:${connection.password}@127.0.0.1:${connection.port}/${name}`, DB_SSL: "false",
      JWT_SECRET: "practice-hub-" + randomUUID(), CLOUDFLARE_ACCOUNT_ID: "0".repeat(32),
      R2_ACCESS_KEY: "synthetic", R2_SECRET_KEY: "synthetic", R2_BUCKET: "synthetic-practice-hub",
      LEARNING_STUDIO_ENABLED: "true", LEARNING_PRACTICE_ENABLED: "true", LEARNING_PILOT_USER_IDS: "",
      LEARNING_XP_ENABLED: "true", LEARNING_QUIZ_SERVER_GRADING: "false", LEARNING_LESSON_EVIDENCE: "false",
      LEARNING_PRACTICE_XP_ENABLED: "false", LEARNING_XP_ALL_STUDENTS: "true",
    });
    const express = (await import("express")).default;
    const cookieParser = (await import("cookie-parser")).default;
    const jwt = (await import("jsonwebtoken")).default;
    const { configureAccountChecks } = await import("../middleware/requireAuth.js");
    const flags = await import("../services/learning/flags.js");
    routePool = (await import("../config/db.js")).default;
    configureAccountChecks(db);
    flags.resetLearningCache();

    const user = async (label, klass, branch, role = "user") => (await db.query(
      "INSERT INTO users(email,password_hash,name,phone,class,branch,role,email_verified) VALUES($1,'x',$2,'22000000',$3,$4,$5,true) RETURNING id",
      [`${label}@example.invalid`, label, klass, branch, role])).rows[0].id;
    const adminId = await user("admin", null, null, "admin");
    const sami = await user("Sami Ben Ali", "3eme", "sciences");
    const yasmine = await user("Yasmine Trabelsi", "3eme", "sciences");
    const rania = await user("Rania", "2eme", "sciences");
    const premiumCourse = (await db.query("INSERT INTO courses(title,description,is_published,price) VALUES('Informatique Premium','d',true,30) RETURNING id")).rows[0].id;
    await db.query("INSERT INTO enrollments(user_id,course_id,amount_paid) VALUES($1,$2,30)", [yasmine, premiumCourse]);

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

    // ── Content: the pilot programme, the committed import file, one premium activity ──
    const programme = ok(await api(adminId, "POST", "/api/admin/learning/programmes", {
      slug: "3eme-sciences-info-pilote", title: "Informatique — 3ème Sciences (pilote)", kind: "academic", status: "published",
      audiences: [{ class: "3eme", branch: "sciences" }], levels: [],
    }), 201).id;
    const pilotFile = JSON.parse(await readFile(new URL("../../docs/learning-pilot/3eme-sciences-info-pilote.json", import.meta.url), "utf8"));
    const dry = ok(await api(adminId, "POST", "/api/admin/learning/import?dryRun=1", pilotFile)).report;
    assert.deepEqual(dry.activities.map(a => a.action), Array(6).fill("create"), JSON.stringify(dry));
    ok(await api(adminId, "POST", "/api/admin/learning/import?dryRun=0", pilotFile));
    const ids = Object.fromEntries((await db.query("SELECT external_id, id FROM learning_activities")).rows.map(r => [r.external_id, r.id]));
    for (const id of Object.values(ids)) ok(await api(adminId, "POST", `/api/admin/learning/activities/${id}/publish`, {}));
    const premium = ok(await api(adminId, "POST", "/api/admin/learning/activities", {
      type: "true_false", title: "Premium : listes", externalId: "pilote-premium-001", contentLocale: "fr", programmingLanguage: "python", difficulty: 2,
      estimatedSeconds: 45, audience: { type: "academic", levels: [{ class: "3eme", branch: "sciences" }] }, access: "premium", courseIds: [premiumCourse],
      competencyIds: [], programmes: [{ programmeId: programme, levelId: null }],
      content: { prompt: "Une liste peut contenir des types différents." }, solution: { answer: true, explanation: "Oui." },
    }), 201).id;
    ok(await api(adminId, "POST", `/api/admin/learning/activities/${premium}/publish`, {}));
    const pilot = n => ids["pilote-3sc-info-00" + n];

    await t.test("hub: programme card, modes, recommendation; premium counted but never planned", async () => {
      const hub = ok(await api(sami, "GET", "/api/learning/hub"));
      assert.equal(hub.following.length, 1);
      assert.equal(hub.following[0].activity_count, 7);
      assert.equal(hub.following[0].locked_count, 1);
      assert.deepEqual(hub.following[0].competencies.sort(), ["Structures conditionnelles (Python)", "Structures itératives (Python)", "Types et opérateurs (Python)"]);
      assert.deepEqual(hub.stats, { available: 6, solved: 0, locked: 1 });
      assert.deepEqual(hub.recommendation, { mode: "rapide", kind: "start" });
      assert.deepEqual(hub.modes.map(m => m.key), ["rapide", "competences", "logique"], "a single find_error activity does not open « Trouve l'erreur »");
      const quick = hub.modes[0];
      assert.equal(quick.count, 6);
      assert.ok(quick.seconds <= 600, "about ten minutes at most");
      assert.deepEqual(quick.items.map(i => i.activityId), [1, 2, 3, 4, 5, 6].map(pilot), "easiest first (difficulty 1 → 4)");
      const planned = [...hub.modes.flatMap(m => m.items ?? []), ...hub.competencies.flatMap(c => c.session?.items ?? [])].map(i => i.activityId);
      assert.ok(!planned.includes(premium), "premium never appears in a plan");
      assert.ok(planned.every(id => Object.values(ids).includes(id)));
      assert.deepEqual(hub.modes[2].items.map(i => i.activityId).sort(), [pilot(4), pilot(6)].sort(), "logique = fill_code + predict_output");
      assert.equal(JSON.stringify(hub).includes('"solution"'), false, "no answer in the hub");
      // Yasmine has the course: the premium activity is open for her, and only then can it be planned.
      const hers = ok(await api(yasmine, "GET", "/api/learning/hub"));
      assert.equal(hers.stats.available, 7);
      assert.ok(hers.modes[0].items.some(i => i.activityId === premium));
    });

    await t.test("a direct URL to a premium activity is still refused without the entitlement", async () => {
      const refused = await api(sami, "POST", "/api/learning/attempts", { activityId: premium, programmeId: programme });
      assert.equal(refused.status, 403);
      assert.equal(refused.body.locked !== undefined, true);
    });

    await t.test("every pilot activity type is graded by the existing endpoints; XP once; wrong answers cost nothing", async () => {
      const answer = async (n, response) => {
        const attempt = ok(await api(sami, "POST", "/api/learning/attempts", { activityId: pilot(n), programmeId: programme }));
        assert.equal(JSON.stringify(attempt.activity).includes("explanation"), false, "no correction before submitting");
        return ok(await api(sami, "POST", `/api/learning/attempts/${attempt.attemptId}/submit`, { response }));
      };
      const wrong = await answer(1, { answer: "a" });
      assert.equal(wrong.isCorrect, false);
      assert.ok(wrong.correction.explanation.includes("division entière"), "educational correction");
      assert.equal(await xpTotal(sami), 0, "no XP lost or gained on a wrong answer");
      // Launch economy (202612100001): the very first solve also brings the one-time +20 « premier exercice ». Answering
      // all six pilot activities also completes today's Quiz du jour (a subset of them, chosen per day): the answer that
      // completes it carries the one-time +30. Each answer's own XP is unchanged.
      const solves = [];
      for (const [n, response] of [[1, { answer: "b" }], [2, { answer: false }], [3, { pairs: { l1: "r1", l2: "r2", l3: "r3", l4: "r4" } }],
        [4, { blanks: ["if", "else"] }], [5, { line: 3 }], [6, { output: "13" }]]) {
        const xp = (await answer(n, response)).xp;
        solves.push({ xp, quiz: ok(await api(sami, "GET", "/api/learning/hub")).dailyQuiz.status });
      }
      assert.deepEqual(solves.map(s => s.xp.awarded - (s.xp.bonus ?? 0)), [5, 5, 10, 10, 20, 20], "difficulty 1–2 = 5, 3 = 10, 4–5 = 20 XP");
      assert.equal(solves[0].xp.bonus, 20, "first correct answer: plus the « premier exercice » bonus");
      const completing = solves.findIndex(s => s.quiz === "completed");
      assert.ok(completing > 0, "the six answers complete today's quiz");
      assert.deepEqual(solves.map((s, i) => s.xp.bonus ?? 0), solves.map((s, i) => (i === 0 ? 20 : 0) + (i === completing ? 30 : 0)),
        "the « premier Quiz du jour » bonus comes once, with the answer that completes the quiz");
      assert.equal(await xpTotal(sami), 120, "70 for the six activities + 20 + 30 discovery bonuses");
      const again = await answer(1, { answer: "b" });
      assert.equal(again.isCorrect, true);
      assert.equal(again.firstSolve, false);
      assert.equal(again.xp, undefined, "a revision never awards again");
      assert.equal(await xpTotal(sami), 120);
      const hub = ok(await api(sami, "GET", "/api/learning/hub"));
      assert.deepEqual(hub.stats, { available: 6, solved: 6, locked: 1 });
      assert.deepEqual(hub.recommendation, { mode: "rapide", kind: "review" }, "everything solved: revision");
      assert.equal(hub.modes[0].revision, true);
      // Reset Sami's learning rows for the browser walk-through below (XP rows are append-only: a fresh student instead).
    });

    await t.test("pilot isolation and empty states", async () => {
      process.env.LEARNING_PILOT_USER_IDS = sami;
      assert.equal((await api(yasmine, "GET", "/api/learning/hub")).status, 404, "a non-pilot student sees nothing");
      assert.equal((await fetch(origin + "/app/entrainement", { redirect: "manual", headers: { cookie: "synta_access=" + token(yasmine) } })).status, 404);
      assert.equal((await api(sami, "GET", "/api/learning/hub")).status, 200);
      process.env.LEARNING_PILOT_USER_IDS = "";
      const empty = ok(await api(rania, "GET", "/api/learning/hub"));
      assert.deepEqual([empty.following, empty.discover, empty.modes, empty.recommendation], [[], [], [], null]);
    });

    if (process.env.TIMED_QA_CHROME) {
      await t.test("browser: hub desktop and mobile, session, feedback, leave and resume, summary, empty state", async () => {
        const shots = process.env.LEARNING_QA_SCREENSHOTS;
        if (shots) await mkdir(shots, { recursive: true });
        const lina = await user("Lina Gharbi", "3eme", "sciences");
        // Only exercise 1 will be wrong. The daily subset varies with the student and day.
        const daily = ok(await api(lina, "GET", "/api/learning/hub")).dailyQuiz;
        const perfect = !daily.items.some(item => item.activityId === pilot(1));
        await withTimedOfferBrowser(process.env.TIMED_QA_CHROME, origin, async ({ open, evaluate, until, screenshot, errors }) => {
          const shot = async file => { if (shots) { await evaluate("new Promise(r => setTimeout(r, 350))"); await screenshot(shots + file); } };
          for (const width of [1280, 375, 320]) {
            await open("/app/entrainement", token(lina), width);
            await until(() => evaluate("document.querySelectorAll('.px-mode').length === 3 && !document.getElementById('practice-cta').hidden"), "hub " + width);
            assert.equal(await evaluate("document.getElementById('practice-start').textContent"), "Commencer mon entraînement");
            assert.equal(await evaluate("document.querySelector('.px-track h3').textContent"), "Informatique — 3ème Sciences (pilote)");
            assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"), "no horizontal overflow at " + width);
            if (width < 500) {
              assert.ok(await evaluate("[...document.querySelectorAll('#practice-start, .px-mode-btn, .px-track-link')].every(n => n.getBoundingClientRect().height >= 44)"), "44px targets");
            }
            assert.equal(await evaluate("document.querySelectorAll('.px-mode-icon svg').length"), 3, "mode icons without the CDN");
            // Mini Bugi is hidden for now (owner request 2026-12-09); no empty column or title padding is left for it.
            assert.equal(await evaluate("document.querySelector('.px-hero .px-hero-bugi, .px-hero img[src*=\"mini-bugi\"]')"), null, "no Mini Bugi in the hero");
            assert.equal(await evaluate("getComputedStyle(document.querySelector('.px-hero h1')).paddingRight"), "0px", "no space kept for Mini Bugi");
            if (width === 1280) {
              // Desktop: the XP panel sits right after the text column, separated by the grid gap only.
              assert.ok(await evaluate("(() => { const hero = getComputedStyle(document.querySelector('.px-hero')); const text = document.querySelector('.px-hero-text').getBoundingClientRect(); const card = document.querySelector('.px-hero-card').getBoundingClientRect(); return hero.gridTemplateColumns.split(' ').length === 2 && Math.abs(card.left - text.right - parseFloat(hero.columnGap)) < 1; })()"), "panel beside the text");
            } else {
              assert.ok(await evaluate("document.getElementById('practice-start').getBoundingClientRect().bottom <= innerHeight"), "main CTA visible without scrolling at " + width);
            }
            if (width !== 320) await shot(`1-hub_${width}.png`);
          }
          await open("/app/entrainement", token(lina), 1280);
          await until(() => evaluate("!document.getElementById('practice-cta').hidden"), "cta");
          await evaluate("document.getElementById('practice-start').click()");
          await until(() => evaluate("location.search === '?session=rapide' && document.querySelectorAll('.px-option').length === 4"), "session step 1");
          assert.equal(await evaluate("document.getElementById('practice-step').textContent"), "1 / 6");
          // Essential icons are inline SVG (the icon CDN is unreachable in this offline browser).
          assert.ok(await evaluate("(() => { const r = document.querySelector('#practice-close svg').getBoundingClientRect(); return r.width >= 16 && r.height >= 16; })()"), "close icon visible without the CDN");
          // Adaptive height: a short exercise does not fill 92 % of the viewport, and the panel never exceeds it.
          assert.ok(await evaluate("(() => { const h = document.querySelector('.px-sheet-panel').getBoundingClientRect().height; return h < innerHeight * 0.92 - 40 && h <= innerHeight * 0.92 + 1; })()"), "adaptive modal height");
          assert.equal(await evaluate("document.querySelectorAll('.px-step-dot').length"), 6);
          await shot("3-session_1280.png");
          // Step 1, wrong on purpose: an educational correction, no XP.
          await evaluate("[...document.querySelectorAll('.px-option')].find(o => o.textContent.trim() === '3.4').querySelector('input').click(); document.getElementById('practice-submit').click()");
          await until(() => evaluate("document.querySelector('.px-verdict.is-wrong') && document.querySelector('.px-explanation')"), "wrong verdict");
          await shot("4a-incorrect_1280.png");
          await evaluate("document.getElementById('practice-submit').click()");
          // Step 2: right answer → +5 XP line, with Lina's one-time discovery bonus (first solve).
          await until(() => evaluate("document.getElementById('practice-step').textContent === '2 / 6' && document.querySelectorAll('.px-option').length === 2"), "step 2");
          await evaluate("[...document.querySelectorAll('.px-option')].find(o => o.textContent.trim() === 'Faux').querySelector('input').click(); document.getElementById('practice-submit').click()");
          await until(() => evaluate("document.querySelector('.px-verdict.is-right .xp-inline') !== null"), "right verdict with XP");
          assert.equal(await evaluate("document.querySelector('.px-verdict.is-right .xp-inline').textContent"), "+25 XP (dont 20 de bonus découverte)");
          await shot("4b-correct_1280.png");
          await evaluate("document.getElementById('practice-submit').click()");
          await until(() => evaluate("document.getElementById('practice-step').textContent === '3 / 6' && document.querySelectorAll('.px-select').length === 4"), "step 3 matching");
          // Leave mid-session: back on the hub, « Continuer », and the recorded answers are kept after a reload.
          await evaluate("document.getElementById('practice-close').click()");
          await until(() => evaluate("location.search === '' && document.getElementById('practice-sheet').hidden && !document.getElementById('practice-cta').hidden"), "left session");
          await open("/app/entrainement", token(lina), 1280);
          await until(() => evaluate("document.getElementById('practice-start').textContent === 'Continuer mon entraînement'"), "resume CTA");
          // Launch economy: step 2 (5 XP + the one-time +20) already reached level 2 (25 XP). The session was left before
          // its summary, so that level-up is shown once on this page and acknowledged (the session's deferral rule).
          await until(() => evaluate("[...document.querySelectorAll('.xp-toast--level')].some(n => n.textContent.includes('Niveau 2 atteint'))"), "level 2 shown on the next page");
          await until(async () => Number((await db.query("SELECT celebrated_level FROM user_xp_totals WHERE user_id = $1", [lina])).rows[0].celebrated_level) === 2, "level 2 acknowledged");
          await until(() => evaluate("document.querySelectorAll('.xp-toast--level').length === 0"), "the note closes by itself");
          const hint = await evaluate("document.getElementById('practice-cta-hint').textContent");
          assert.ok(hint.includes("2 sur 6"), hint);
          await evaluate("document.getElementById('practice-start').click()");
          await until(() => evaluate("document.getElementById('practice-step').textContent === '3 / 6' && document.querySelectorAll('.px-select').length === 4"), "resumed at step 3");
          assert.deepEqual(await evaluate("[...document.querySelectorAll('.px-step-dot')].slice(0, 2).map(d => d.className.replace('px-step-dot', '').trim())"), ["is-wrong", "is-right"]);
          // Matching, fill code, find the error, predict output: the existing renderers, answered correctly.
          await evaluate(`(() => { const want = { 'len("bac")': '3', 'int("12") + 1': '13', '"ab" * 2': '"abab"', '10 % 3': '1' };
            document.querySelectorAll('.px-match-row').forEach(row => { const select = row.querySelector('select');
              select.value = [...select.options].find(o => o.textContent === want[row.querySelector('.px-match-left').textContent]).value;
              select.dispatchEvent(new Event('change', { bubbles: true })); });
            document.getElementById('practice-submit').click(); })()`);
          await until(() => evaluate("document.querySelector('.px-verdict.is-right') !== null"), "matching right");
          await evaluate("document.getElementById('practice-submit').click()");
          await until(() => evaluate("document.querySelectorAll('.px-blank').length === 2"), "fill code");
          await evaluate("const b = document.querySelectorAll('.px-blank'); b[0].value = 'if'; b[1].value = 'else'; b.forEach(i => i.dispatchEvent(new Event('input', { bubbles: true }))); document.getElementById('practice-submit').click()");
          await until(() => evaluate("document.querySelector('.px-verdict.is-right') !== null"), "fill right");
          await evaluate("document.getElementById('practice-submit').click()");
          await until(() => evaluate("document.querySelectorAll('.px-line').length === 5"), "find error");
          await evaluate("document.querySelectorAll('.px-line')[2].click(); document.getElementById('practice-submit').click()");
          await until(() => evaluate("document.querySelector('.px-verdict.is-right') !== null"), "line right");
          await evaluate("document.getElementById('practice-submit').click()");
          await until(() => evaluate("document.querySelector('.px-output') !== null"), "predict output");
          await evaluate("const o = document.querySelector('.px-output'); o.value = '13'; o.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('practice-submit').click()");
          await until(() => evaluate("document.querySelector('.px-verdict.is-right') !== null && document.getElementById('practice-submit').textContent === 'Voir mon bilan'"), "last right");
          await evaluate("document.getElementById('practice-submit').click()");
          await until(() => evaluate("document.querySelector('.px-summary') !== null && document.querySelector('.px-summary-level').textContent !== ''"), "summary");
          assert.deepEqual(await evaluate("[...document.querySelectorAll('.px-summary-stat dd')].map(n => n.textContent)"), ["6", "5", "+115"],
            "6 done, 5 right, 5+10+10+20+20 XP + 20 (premier exercice) + 30 (the session completes her first Quiz du jour)");
          assert.ok((await evaluate("document.querySelector('.px-summary-level').textContent")).includes("niveau 5"), "115 XP: level 1 → 5 (L5 = 112, L6 = 145)");
          assert.equal(await xpTotal(lina), 115, "the summary matches the server ledger");
          assert.equal(await evaluate("document.querySelectorAll('.xp-toast--level, .xp-toast--rank, .xp-toast--xp').length"), 0, "no stacked toasts: the summary is the celebration");
          await until(async () => Number((await db.query("SELECT celebrated_level FROM user_xp_totals WHERE user_id = $1", [lina])).rows[0].celebrated_level) === 5, "level-up acknowledged");
          assert.equal(await evaluate("document.querySelector('.px-summary-note').textContent.startsWith('1 exercice reste à revoir : il reviendra')"), true, "singular");
          await shot("5-summary_1280.png");
          await evaluate("document.getElementById('practice-submit').click()");
          await until(() => evaluate("location.search === '' && document.getElementById('practice-start').textContent === 'Continuer mon entraînement'"), "back on the hub");
          await new Promise(resolve => setTimeout(resolve, 500));
          assert.equal(await evaluate("document.querySelectorAll('.xp-toast--level, .xp-cel--rank').length"), 0, "the summary's level-up is not announced a second time");
          // Launch economy: 115 XP reaches level 5, which unlocks « Apprentissage rapide ». Successes are not deferred by a
          // session (Phase 3D): one card, once, already marked seen on the server.
          const expected = perfect ? ["Apprentissage rapide", "Sans faute"] : ["Apprentissage rapide"];
          await until(() => evaluate("document.querySelectorAll('.xp-cel__title, .xp-cel__more li').length === " + expected.length), "exact award count");
          assert.deepEqual(await evaluate("[...document.querySelectorAll('.xp-cel__kicker')].map(n => n.textContent)"),
            [perfect ? "2 nouveaux succès" : "Nouveau succès"]);
          assert.deepEqual(await evaluate("[...document.querySelectorAll('.xp-cel__title, .xp-cel__more li span')].map(n => n.textContent).sort()"), expected);
          await until(async () => {
            const awards = (await db.query("SELECT achievement_key, seen_at FROM user_achievements WHERE user_id = $1 ORDER BY achievement_key", [lina])).rows;
            assert.deepEqual(awards.map(row => row.achievement_key), perfect ? ["fast_learner", "top_performer"] : ["fast_learner"]);
            return awards.every(row => row.seen_at);
          }, "every displayed success marked seen");
          await evaluate("document.querySelector('.xp-cel__go').click()");
          await until(() => evaluate("document.querySelectorAll('.xp-cel').length === 0"), "success card closed");
          // A session left before its summary keeps the level-up pending on the server: the next page shows it once.
          await db.query("UPDATE user_xp_totals SET celebrated_level = 4 WHERE user_id = $1", [lina]);
          await open("/app/entrainement", token(lina), 1280);
          await until(() => evaluate("[...document.querySelectorAll('.xp-toast--level')].some(n => n.textContent.includes('Niveau 5 atteint'))"), "deferred level-up shown on the next page");
          await until(async () => Number((await db.query("SELECT celebrated_level FROM user_xp_totals WHERE user_id = $1", [lina])).rows[0].celebrated_level) === 5, "and acknowledged once");
          await open("/app/entrainement", token(lina), 375);
          await until(() => evaluate("!document.getElementById('practice-cta').hidden"), "cta mobile");
          await evaluate("document.getElementById('practice-start').click()");
          await until(() => evaluate("document.querySelectorAll('.px-option').length === 4"), "mobile session");
          assert.ok(await evaluate("[...document.querySelectorAll('.px-option, #practice-submit, #practice-close, #practice-skip')].every(n => n.getBoundingClientRect().height >= 44)"), "44px in session");
          assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"));
          await shot("3b-session_375.png");
          await evaluate("history.back()");
          await until(() => evaluate("document.getElementById('practice-sheet').hidden"), "Android back leaves the session");
          await open("/app/entrainement", token(rania), 1280);
          await until(() => evaluate("document.querySelector('.px-empty-state') !== null"), "empty state");
          assert.equal(await evaluate("document.getElementById('practice-cta').hidden"), true);
          await shot("6-empty_1280.png");
          assert.deepEqual(errors, [], "no page errors");
        });
      });
      await t.test("browser: session lifecycle: completion clears resume, history never starts a session, revision only on request, no duplicate XP", async () => {
        await withTimedOfferBrowser(process.env.TIMED_QA_CHROME, origin, async ({ open, evaluate, until, errors }) => {
          const hero = async () => JSON.parse(await evaluate(`JSON.stringify({ search: location.search, btn: document.getElementById('practice-start').textContent,
            hint: document.getElementById('practice-cta-hint').textContent, sheet: !document.getElementById('practice-sheet').hidden,
            stored: (() => { const v = sessionStorage.getItem('synta.practice.session:' + document.getElementById('practice-root').dataset.user); const s = v && JSON.parse(v); return s ? { finished: s.finished, answered: Object.keys(s.results || {}).length } : null; })() })`));
          const settle = () => new Promise(resolve => setTimeout(resolve, 1200));
          const answers = [
            "document.querySelector('.px-option input[value=\"b\"]').click()",
            "[...document.querySelectorAll('.px-option')].find(o => o.textContent.trim() === 'Faux').querySelector('input').click()",
            `(() => { const want = { 'len("bac")': '3', 'int("12") + 1': '13', '"ab" * 2': '"abab"', '10 % 3': '1' }; document.querySelectorAll('.px-match-row').forEach(row => { const select = row.querySelector('select'); select.value = [...select.options].find(o => o.textContent === want[row.querySelector('.px-match-left').textContent]).value; select.dispatchEvent(new Event('change', { bubbles: true })); }); })()`,
            "(() => { const b = document.querySelectorAll('.px-blank'); b[0].value = 'if'; b[1].value = 'else'; b.forEach(i => i.dispatchEvent(new Event('input', { bubbles: true }))); })()",
            "document.querySelectorAll('.px-line')[2].click()",
            "(() => { const o = document.querySelector('.px-output'); o.value = '13'; o.dispatchEvent(new Event('input', { bubbles: true })); })()"];
          const solve = async (from, to) => {
            for (let i = from; i < to; i += 1) {
              await until(() => evaluate(`document.getElementById('practice-step').textContent === '${i + 1} / 6' && !document.getElementById('practice-submit').disabled && !document.querySelector('.px-verdict')`), "step " + (i + 1));
              await evaluate(answers[i]); await evaluate("document.getElementById('practice-submit').click()");
              await until(() => evaluate("document.querySelector('.px-verdict.is-right') !== null"), "right " + (i + 1));
              if (i < 5) await evaluate("document.getElementById('practice-submit').click()");
            }
          };
          const startAll = async who => {
            await open("/app/entrainement", token(who), 1280);
            await until(() => evaluate("document.getElementById('practice-start').textContent === 'Commencer mon entraînement'"), "start CTA");
            await evaluate("document.getElementById('practice-start').click()");
            await solve(0, 6);
          };

          // 1. Completed through the summary and « Terminer »: no resume state, « Réviser mes exercices ».
          const nour = await user("Nour Session", "3eme", "sciences");
          await startAll(nour);
          await evaluate("document.getElementById('practice-submit').click()");
          await until(() => evaluate("document.querySelector('.px-summary') !== null"), "summary");
          await evaluate("document.getElementById('practice-submit').click()");
          await until(() => evaluate("location.search === '' && document.getElementById('practice-start').textContent === 'Réviser mes exercices'"), "review CTA");
          assert.equal((await hero()).stored, null, "the finished session leaves no resume state");
          const total = await xpTotal(nour);
          // 2. Forward onto the cleared session URL: back on the hub, no new session (was: a silent 0/6 revision at exercise 1).
          await evaluate("history.forward()"); await settle();
          assert.deepEqual(await hero(), { search: "", btn: "Réviser mes exercices", hint: "6 exercices, environ 9 min. Tout est réussi : c’est une révision, sans nouveaux XP.", sheet: false, stored: null });
          await open("/app/entrainement", token(nour), 1280); await settle();
          assert.equal((await hero()).btn, "Réviser mes exercices", "still after a reload");
          // 3. Revision starts on the explicit click only; leaving it unfinished is a genuine resume, kept across a reload.
          await evaluate("document.getElementById('practice-start').click()");
          await solve(0, 1);
          assert.equal(await xpTotal(nour), total, "a revision never awards XP again");
          await evaluate("document.getElementById('practice-submit').click()");
          await until(() => evaluate("document.getElementById('practice-step').textContent === '2 / 6'"), "revision step 2");
          await evaluate("document.getElementById('practice-close').click()");
          await until(() => evaluate("location.search === '' && document.getElementById('practice-sheet').hidden"), "left revision");
          await open("/app/entrainement", token(nour), 1280);
          await until(() => evaluate("document.getElementById('practice-start').textContent === 'Continuer mon entraînement'"), "resume after reload");
          assert.equal((await hero()).hint, "Entraînement rapide : 1 sur 6 fait.");
          await evaluate("document.getElementById('practice-start').click()");
          await until(() => evaluate("document.getElementById('practice-step').textContent === '2 / 6' && document.querySelectorAll('.px-option').length === 2"), "resumed at step 2");
          await evaluate("document.getElementById('practice-close').click()"); await settle();

          // 4. Sheet closed after the last answer, before « Voir mon bilan »: nothing left, so no « Continuer » (was: 6 sur 6 faits).
          const ines = await user("Ines Session", "3eme", "sciences");
          await startAll(ines);
          await evaluate("document.getElementById('practice-close').click()");
          await until(() => evaluate("location.search === '' && document.getElementById('practice-sheet').hidden"), "closed after last answer");
          await until(() => evaluate("document.getElementById('practice-start').textContent === 'Réviser mes exercices'"), "review after close");
          assert.equal((await hero()).stored, null);
          // Android back after the last answer: the hub also offers the revision and drops the completed state.
          const amine = await user("Amine Session", "3eme", "sciences");
          await startAll(amine);
          await evaluate("history.back()");
          await until(() => evaluate("document.getElementById('practice-sheet').hidden && document.getElementById('practice-start').textContent === 'Réviser mes exercices'"), "review after Android back");
          assert.equal((await hero()).stored, null);
          assert.equal(await xpTotal(amine), await xpTotal(ines), "the same lifetime XP whichever way the session was left");
          assert.deepEqual(errors, [], "no page errors");
        });
      });
    }
    await t.test("scheduled chapters: shared classes, two students, direct attempts, lifecycle and concurrent confirmation", async () => {
      const path = "/api/admin/learning/releases";
      assert.equal(ok(await api(adminId,"GET",path)).enabled,false);
      for (const status of ["applied", "already applied"]) {
        const run = await runMigrations(db, files);
        assert.equal(run.code, 0);
        assert.ok(run.logs.includes(`[migrate] ${status}: ${releaseFile}`));
      }
      assert.equal(ok(await api(adminId,"GET",path)).enabled,true);
      const levels = [{class:"3eme",branch:"sciences"},{class:"2eme",branch:"sciences"}];
      const pid = ok(await api(adminId,"POST","/api/admin/learning/programmes",{
        slug:"release-test", title:"Test calendrier",kind:"academic",status:"published",audiences:levels,levels:[]
      }),201).id;
      const competencyId = (await db.query("SELECT id FROM learning_competencies ORDER BY id LIMIT 1")).rows[0].id;
      const exercises = [];
      for(let i=1;i<=5;i++) exercises.push(ok(await api(adminId,"POST","/api/admin/learning/activities",{
        type:"true_false",title:"Calendrier "+i,externalId:"release-test-"+i,contentLocale:"fr",programmingLanguage:"python",
        difficulty:2,estimatedSeconds:45,audience:{type:"academic",levels},access:"free",competencyIds:[competencyId],
        programmes:[{programmeId:pid,levelId:null,sortOrder:i}],content:{prompt:"La valeur "+i+" est positive."},
        solution:{answer:true,explanation:"Oui."}
      }),201).id);
      const base = {programmeId:pid,...levels[0],mode:"progressive",start:"2090-01-01T18:00",quantity:2,days:[1,2,3,4,5],competencyId};
      const post = body => api(adminId,"POST",path,body);
      const confirm = async body => ok(await post({...body,confirm:ok(await post(body)).fingerprint}));
      const list = async who => ok(await api(who,"GET","/api/learning/programmes/"+pid+"/activities")).activities.map(a=>a.id);
      const start = who => api(who,"POST","/api/learning/attempts",{programmeId:pid,activityId:exercises[0]});
      assert.equal((await api(sami,"POST",path,base)).status,403);
      assert.equal((await post({...base,days:[]})).status,400);
      assert.equal((await post({...base,start:"2020-01-01T12:00"})).status,400);
      const proposed=ok(await post(base));
      assert.deepEqual(proposed.preview.map(a=>a.id),exercises);
      assert.equal(new Set(proposed.preview.map(a=>a.at)).size,3);
      assert.ok(proposed.preview.every(a=>a.at.endsWith("17:00:00.000Z") && ![0,6].includes(new Date(a.at).getUTCDay())));
      const responses = await Promise.all([1,2].map(()=>post({...base,confirm:proposed.fingerprint})));
      assert.deepEqual(responses.map(r=>r.status).sort(),[200,409],JSON.stringify(responses));
      const batch=responses.find(r=>r.status===200).body.batch;
      for(const who of [sami,yasmine,rania]) {
        assert.deepEqual(await list(who),[]);
        assert.equal((await start(who)).status,404);
        const hub=ok(await api(who,"GET","/api/learning/hub"));
        assert.equal(hub.following.find(p=>p.id===pid).activity_count,0);
        assert.ok(!JSON.stringify(hub).includes(exercises[0]));
      }
      await confirm({...base,...levels[1],mode:"immediate"});
      assert.deepEqual(await list(rania),exercises);
      assert.deepEqual(await list(sami),[]);
      const change = async (action,days) => ok(await api(adminId,"PATCH",path+"/"+batch,{action,days}));
      await change("pause");
      await change("shift",7);
      await change("resume");
      // Shorten the disposable fixture's wait. No worker or additional write at the boundary.
      await db.query("UPDATE learning_releases SET release_at=clock_timestamp()+interval '2 seconds' WHERE batch_id=$1 AND activity_id=$2",[batch,exercises[0]]);
      assert.deepEqual(await list(sami),[]);
      assert.deepEqual(await list(yasmine),[]);
      await new Promise(resolve => setTimeout(resolve,2100));
      for (const who of [sami,yasmine]) {
        assert.deepEqual(await list(who),exercises.slice(0,1));
        assert.ok((await start(who)).status<300);
      }
      assert.equal((await change("cancel")).count,4);
      assert.deepEqual(await list(sami),exercises.slice(0,1));
      const dated=await confirm({...base,mode:"date"});
      assert.equal(dated.count,4);
      assert.deepEqual(await list(yasmine),exercises.slice(0,1));
      assert.deepEqual(await list(rania),exercises);
      assert.equal((await post({...base,competencyId:null,ids:[pilot(1)],programmeId:programme})).status,409);
      if (process.env.TIMED_QA_CHROME) {
        await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,origin,async ({open,evaluate,until,errors})=>{
          for (const width of [360,390,1440]) {
            await open("/admin/pages/learning-bank.html",token(adminId,"admin"),width);
            await until(()=>evaluate("document.getElementById('open-releases')?.hidden === false"),"scheduler ready");
            await evaluate("document.getElementById('open-releases').click()");
            assert.equal(await evaluate("document.getElementById('releases').scrollWidth <= document.getElementById('releases').clientWidth+1"),true);
            assert.equal(await evaluate("document.querySelectorAll('.release-batch').length"),1);
          }
          assert.deepEqual(errors,[]);
        });
      }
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
