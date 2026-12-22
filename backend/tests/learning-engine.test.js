// Learning engine Phase 1 on disposable PostgreSQL, through the real routes:
// flags/readiness, the learning migration (applied after the earlier inventory, idempotent, additive), immutability,
// Studio (programmes, competencies, drafts → versions, archive, bulk, preview/test), JSON import/export,
// student practice (context validation, audience, premium, independent programmes, attempts, deduplicated events,
// concurrency, version pinning) and the student page + admin bank in a real browser (TIMED_QA_CHROME).
// Optional LEARNING_QA_SCREENSHOTS=<file prefix> saves screenshots.
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import pg from "pg";
import { runMigrations } from "./migration-runner-fixture.js";
import { withTimedOfferBrowser } from "./timed-offer-browser.js";

const PENDING = "202612060003_learning_core.sql";
const LEARNING_TABLES = ["learning_programmes", "learning_programme_levels", "learning_programme_audiences", "learning_programme_memberships",
  "learning_competencies", "learning_programme_competencies", "learning_activities", "learning_activity_versions", "learning_activity_audiences",
  "learning_activity_competencies", "learning_activity_programmes", "learning_activity_courses", "learning_attempts", "learning_events"];

test("learning engine phase 1: migration, studio, import/export, practice, security", {
  skip: !process.env.BUGI_QA_POSTGRES_PORT, timeout: 300000,
}, async t => {
  const connection = { host: "127.0.0.1", port: Number(process.env.BUGI_QA_POSTGRES_PORT), user: "bugi_qa", password: "bugi-synthetic-local-only", ssl: false };
  const maintenance = new pg.Pool({ ...connection, database: "postgres" });
  const name = "learning_engine_" + randomUUID().replaceAll("-", "");
  const root = new URL("../../database/", import.meta.url);
  const envKeys = ["DATABASE_URL", "DB_SSL", "JWT_SECRET", "CLOUDFLARE_ACCOUNT_ID", "R2_ACCESS_KEY", "R2_SECRET_KEY", "R2_BUCKET",
    "LEARNING_STUDIO_ENABLED", "LEARNING_PRACTICE_ENABLED", "LEARNING_PILOT_USER_IDS"];
  const previous = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
  await maintenance.query(`CREATE DATABASE "${name}"`);
  let db; let server; let routePool;
  try {
    db = new pg.Pool({ ...connection, database: name });
    await db.query(await readFile(new URL("schema_postgres.sql", root), "utf8"));
    const files = new Map();
    for (const file of (await readdir(new URL("migrations/", root))).sort()) if (file.endsWith(".sql")) files.set(file, await readFile(new URL("migrations/" + file, root), "utf8"));
    // Promoted 2026-12-07 (owner approval). The test first applies the inventory WITHOUT it (a production database
    // before the deploy), checks flags + 503, then applies it on top: the same order a real deploy follows.
    const pendingSql = files.get(PENDING);
    assert.ok(pendingSql, "the learning migration is in database/migrations/");
    files.delete(PENDING);
    // Phase 2 XP, Phase 3C code challenges (both promoted 2026-12-08) and Phase 3D achievements (promoted 2026-12-09)
    // depend on the Phase 1 core, so they are left out of this Phase 1 scenario.
    files.delete("202612070001_learning_xp.sql");
    files.delete("202612080001_learning_code_challenge.sql");
    files.delete("202612090001_learning_achievements_streaks.sql");
    files.delete("202612100001_xp_economy_launch.sql");
    files.delete("202612160001_learning_releases.sql"); // Requires the learning core.
    assert.equal((await runMigrations(db, files)).code, 0, "the inventory before the learning migration applies");

    Object.assign(process.env, {
      DATABASE_URL: `postgresql://${connection.user}:${connection.password}@127.0.0.1:${connection.port}/${name}`, DB_SSL: "false",
      JWT_SECRET: "learning-" + randomUUID(), CLOUDFLARE_ACCOUNT_ID: "0".repeat(32),
      R2_ACCESS_KEY: "synthetic", R2_SECRET_KEY: "synthetic", R2_BUCKET: "synthetic-learning-test",
      LEARNING_STUDIO_ENABLED: "false", LEARNING_PRACTICE_ENABLED: "false", LEARNING_PILOT_USER_IDS: "",
    });
    const express = (await import("express")).default;
    const cookieParser = (await import("cookie-parser")).default;
    const jwt = (await import("jsonwebtoken")).default;
    const { configureAccountChecks } = await import("../middleware/requireAuth.js");
    const flags = await import("../services/learning/flags.js");
    routePool = (await import("../config/db.js")).default;

    // ── Existing data (before the migration) ──
    const user = async (label, klass, branch, role = "user") => (await db.query(
      "INSERT INTO users(email,password_hash,name,phone,class,branch,role,email_verified) VALUES($1,'x',$2,'22000000',$3,$4,$5,true) RETURNING id",
      [`${label}@example.invalid`, label, klass, branch, role])).rows[0].id;
    const adminId = await user("admin", null, null, "admin");
    const bacInfo = await user("amine", "bac", "informatique");
    const bacSci = await user("sarra", "bac", "sciences");
    const third = await user("yassine", "3eme", "informatique");
    const independent = await user("leila", "other", "other");
    const course = async title => (await db.query("INSERT INTO courses(title,description,is_published,price) VALUES($1,'d',true,30) RETURNING id", [title])).rows[0].id;
    const premiumCourse = await course("Algorithmique Premium");
    const otherCourse = await course("Autre cours");
    const subject = (await db.query("INSERT INTO course_categories(kind,label,sort_order) VALUES('subject','Algorithmique',10) RETURNING id")).rows[0].id;
    const snapshot = async () => (await db.query(`SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM courses) AS courses,
      (SELECT COUNT(*) FROM enrollments) AS enrollments, (SELECT COUNT(*) FROM course_categories) AS categories,
      (SELECT COUNT(*) FROM transactions) AS transactions`)).rows[0];
    const before = await snapshot();

    const app = express();
    app.use(cookieParser(), express.json({ limit: "3mb" }));
    configureAccountChecks(db);
    app.use(express.static(fileURLToPath(new URL("../public", import.meta.url))));
    app.set("view engine", "ejs");
    app.set("views", fileURLToPath(new URL("../views", import.meta.url)));
    app.use((await import("../routes/learning-api.js")).createLearningRouter(db));
    app.use((await import("../routes/admin-learning-api.js")).createAdminLearningRouter(db));
    app.use((await import("../routes/admin-course-categories.js")).createAdminCourseCategoryRouter(db));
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

    await t.test("flags off: every learning URL behaves like an unknown one, signed in or not", async () => {
      for (const [who, path] of [[null, "/api/learning/programmes"], [bacInfo, "/api/learning/programmes"], [adminId, "/api/admin/learning/meta"], [null, "/api/admin/learning/meta"]]) {
        assert.equal((await api(who, "GET", path)).status, 404, path);
      }
      const page = await fetch(origin + "/app/entrainement", { redirect: "manual", headers: { cookie: "synta_access=" + token(bacInfo) } });
      assert.equal(page.status, 404, "the page does not exist while the flag is off");
    });

    await t.test("flags on before the migration: 503, nothing created", async () => {
      process.env.LEARNING_STUDIO_ENABLED = "true";
      process.env.LEARNING_PRACTICE_ENABLED = "true";
      flags.resetLearningCache();
      assert.equal((await api(adminId, "GET", "/api/admin/learning/meta")).status, 503);
      assert.equal((await api(bacInfo, "GET", "/api/learning/programmes")).status, 503);
      assert.equal((await db.query("SELECT to_regclass('learning_activities') AS t")).rows[0].t, null);
    });

    await t.test("migration: applies after the inventory, is idempotent and additive", async () => {
      const withPending = new Map([...files, [PENDING, pendingSql]]);
      const first = await runMigrations(db, withPending);
      assert.equal(first.code, 0, first.logs.join("\n"));
      const again = await runMigrations(db, withPending);
      assert.equal(again.code, 0, "re-running the ledger is a no-op");
      await db.query(pendingSql); // the file itself is re-runnable (IF NOT EXISTS / guarded DO blocks)
      for (const table of LEARNING_TABLES) assert.ok((await db.query("SELECT to_regclass($1) AS t", [table])).rows[0].t, table);
      assert.deepEqual(await snapshot(), before, "no existing row changed");
      assert.ok(!/\bDROP\b|\bTRUNCATE\b|DELETE FROM|ALTER TABLE (?!learning_)/i.test(pendingSql), "additive only: only new tables are altered");
      flags.resetLearningCache();
    });

    await t.test("permissions: students and anonymous users never reach the Studio", async () => {
      assert.equal((await api(bacInfo, "GET", "/api/admin/learning/meta")).status, 403);
      assert.equal((await api(null, "GET", "/api/admin/learning/meta")).status, 401);
      assert.equal((await api(adminId, "GET", "/api/learning/programmes")).status, 404, "practice is for students");
      assert.equal((await api(null, "POST", "/api/learning/attempts", {})).status, 401);
    });

    // ── Studio: programmes and competencies ──
    let bacProgramme; let englishProgramme; let competency; let bacLevel;
    await t.test("studio: academic and independent programmes, shared competencies, precise validation errors", async () => {
      const invalid = await api(adminId, "POST", "/api/admin/learning/programmes", { slug: "Bac Info", title: "", kind: "academic", audiences: [] });
      assert.equal(invalid.status, 400);
      assert.deepEqual(invalid.body.errors.map(e => e.path).sort(), ["audiences", "slug", "title"]);
      const created = ok(await api(adminId, "POST", "/api/admin/learning/programmes", {
        slug: "bac-informatique", title: "Bac Informatique", kind: "academic", status: "published", subjectId: subject,
        audiences: [{ class: "bac", branch: "informatique" }, { class: "3eme", branch: "informatique" }], levels: [{ code: "bac", label: "Bac" }, { code: "3eme", label: "3ème" }],
      }), 201);
      bacProgramme = created.id;
      bacLevel = created.programmes.find(p => p.id === bacProgramme).levels.find(l => l.code === "bac").id;
      englishProgramme = ok(await api(adminId, "POST", "/api/admin/learning/programmes", {
        slug: "anglais-b1", title: "Anglais B1", kind: "independent", status: "published", contentLocale: "en", levels: [{ code: "b1", label: "B1" }],
      }), 201).id;
      const wrongKind = await api(adminId, "POST", "/api/admin/learning/programmes", { slug: "cyber", title: "Cyber", kind: "independent", audiences: [{ class: "bac", branch: null }] });
      assert.equal(wrongKind.status, 400, "an independent programme has no school audience");
      const kindChange = await api(adminId, "PUT", "/api/admin/learning/programmes/" + englishProgramme, { slug: "anglais-b1", title: "Anglais B1", kind: "academic", audiences: [{ class: "bac" }] });
      assert.equal(kindChange.status, 409);
      competency = ok(await api(adminId, "POST", "/api/admin/learning/competencies", { slug: "boucles-for", label: "Boucles for", subjectId: subject, programmeIds: [bacProgramme, englishProgramme] }), 201).id;
      const duplicate = await api(adminId, "POST", "/api/admin/learning/competencies", { slug: "boucles-for", label: "Doublon" });
      assert.equal(duplicate.status, 409);
      const list = ok(await api(adminId, "GET", "/api/admin/learning/competencies")).competencies;
      assert.deepEqual(list.find(c => c.id === competency).programme_ids.sort(), [bacProgramme, englishProgramme].sort(), "one competency, two programmes");
    });

    // ── Studio: activities ──
    const activityBody = (overrides = {}) => ({
      type: "single_choice", title: "Affichage", externalId: null, subjectId: subject, contentLocale: "fr", programmingLanguage: "python",
      difficulty: 2, estimatedSeconds: 60, audience: { type: "academic", levels: [{ class: "bac", branch: "informatique" }, { class: "3eme", branch: "informatique" }] },
      access: "free", competencyIds: [competency], programmes: [{ programmeId: bacProgramme, levelId: bacLevel }],
      content: { prompt: "Quelle fonction affiche ?", options: ["print", "input", "len"] }, solution: { answer: "a", explanation: "print affiche." },
      ...overrides,
    });
    let freeActivity; let premiumActivity; let sciActivity; let englishActivity;
    await t.test("studio: drafts are invisible, publish creates immutable v1, edits stay in the draft", async () => {
      const bad = await api(adminId, "POST", "/api/admin/learning/activities", activityBody({ content: { prompt: "?", options: ["seul"] }, solution: { answer: "z" } }));
      assert.equal(bad.status, 400);
      assert.ok(bad.body.errors.some(e => e.path.startsWith("content.options")));
      const missing = await api(adminId, "POST", "/api/admin/learning/activities", activityBody({ competencyIds: [randomUUID()] }));
      assert.equal(missing.status, 400);
      assert.equal(missing.body.errors[0].path, "competencyIds[0]");

      const created = ok(await api(adminId, "POST", "/api/admin/learning/activities", activityBody({ externalId: "bac-info-print-001" })), 201);
      freeActivity = created.id;
      assert.equal(created.activity.status, "draft");
      assert.equal(created.activity.current_version_id, null);
      const published = ok(await api(adminId, "POST", `/api/admin/learning/activities/${freeActivity}/publish`, {}));
      assert.equal(published.version, 1);
      assert.equal(published.activity.status, "published");
      assert.equal(published.activity.draft, null);
      assert.equal((await api(adminId, "POST", `/api/admin/learning/activities/${freeActivity}/publish`, {})).status, 409, "nothing to publish");

      const versionRow = (await db.query("SELECT id FROM learning_activity_versions WHERE activity_id = $1", [freeActivity])).rows[0];
      await assert.rejects(db.query("UPDATE learning_activity_versions SET title = 'x' WHERE id = $1", [versionRow.id]), /immutable/);
      assert.equal((await api(adminId, "DELETE", `/api/admin/learning/activities/${freeActivity}`)).status, 409, "published content is archived, never deleted");

      premiumActivity = ok(await api(adminId, "POST", "/api/admin/learning/activities", activityBody({
        type: "true_false", title: "Listes premium", access: "premium", courseIds: [premiumCourse],
        content: { prompt: "Une liste Python est modifiable." }, solution: { answer: true },
      })), 201).id;
      const noCourse = ok(await api(adminId, "POST", "/api/admin/learning/activities", activityBody({ title: "Premium sans cours", access: "premium", courseIds: [] })), 201).id;
      const refused = await api(adminId, "POST", `/api/admin/learning/activities/${noCourse}/publish`, {});
      assert.equal(refused.status, 400);
      assert.ok(refused.body.errors.some(e => e.path === "courseIds"));
      assert.equal((await api(adminId, "DELETE", `/api/admin/learning/activities/${noCourse}`)).status, 200, "never-published drafts can be deleted");
      sciActivity = ok(await api(adminId, "POST", "/api/admin/learning/activities", activityBody({
        type: "predict_output", title: "Bac sciences seulement", audience: { type: "academic", levels: [{ class: "bac", branch: "sciences" }] },
        content: { prompt: "Affichage ?", code: "print(2 * 3)" }, solution: { output: "6" },
      })), 201).id;
      englishActivity = ok(await api(adminId, "POST", "/api/admin/learning/activities", activityBody({
        type: "matching", title: "Vocabulary", contentLocale: "en", programmingLanguage: null, audience: { type: "general" },
        programmes: [{ programmeId: englishProgramme }],
        content: { prompt: "Match the words.", pairs: [{ left: "dog", right: "chien" }, { left: "cat", right: "chat" }] }, solution: {},
      })), 201).id;
      const bulk = ok(await api(adminId, "POST", "/api/admin/learning/activities/bulk", { ids: [premiumActivity, sciActivity, englishActivity], action: "publish" }));
      assert.equal(bulk.done, 3, JSON.stringify(bulk.results));

      // Linking the free activity to a second programme too (one global reward per activity, tested below).
      ok(await api(adminId, "POST", "/api/admin/learning/activities/bulk", { ids: [freeActivity], action: "add_programme", programmeId: englishProgramme }));
      // R1: a school-audience activity in an independent programme is flagged, not refused.
      const flagged = ok(await api(adminId, "GET", `/api/admin/learning/activities/${freeActivity}`)).activity;
      assert.equal(flagged.warnings.length, 1);
      assert.match(flagged.warnings[0].message, /Anglais B1/);
      assert.deepEqual(ok(await api(adminId, "GET", `/api/admin/learning/activities/${englishActivity}`)).activity.warnings, [], "general audience: no warning");
      const history = ok(await api(adminId, "GET", `/api/admin/learning/activities/${freeActivity}/history`));
      assert.deepEqual(history.entries.map(e => e.action).slice(0, 3), ["learning.activity.add_programme", "learning.activity.publish", "learning.activity.create"]);
    });

    await t.test("studio: preview has no answer, « tester la correction » grades without storing anything", async () => {
      const preview = ok(await api(adminId, "POST", `/api/admin/learning/activities/${freeActivity}/preview`, { source: "published" }));
      assert.ok(!JSON.stringify(preview.activity).includes("explanation"));
      const tested = ok(await api(adminId, "POST", `/api/admin/learning/activities/${freeActivity}/test`, { source: "published", response: { answer: "b" } }));
      assert.equal(tested.result.isCorrect, false);
      assert.equal(tested.correction.answer, "a");
      assert.equal((await api(adminId, "POST", `/api/admin/learning/activities/${freeActivity}/test`, { source: "published", response: {} })).status, 422);
      assert.equal(Number((await db.query("SELECT COUNT(*) FROM learning_attempts")).rows[0].count), 0);
    });

    // ── Student practice ──
    await t.test("practice: programmes follow the class; independent programmes are joined and left", async () => {
      const info = ok(await api(bacInfo, "GET", "/api/learning/programmes"));
      assert.deepEqual(info.following.map(p => p.slug), ["bac-informatique"]);
      assert.deepEqual(info.discover.map(p => p.slug), ["anglais-b1"]);
      assert.equal(info.following[0].activity_count, 2, "free + premium are for Bac Info; the sciences one is not");
      const sci = ok(await api(bacSci, "GET", "/api/learning/programmes"));
      assert.deepEqual(sci.following, [], "Bac sciences does not follow Bac Informatique");
      const free = ok(await api(independent, "GET", "/api/learning/programmes"));
      assert.deepEqual(free.discover.map(p => p.slug), ["anglais-b1"]);
      assert.equal((await api(bacInfo, "POST", `/api/learning/programmes/${bacProgramme}/join`, {})).status, 409, "academic programmes are not joined");
      assert.equal((await api(bacInfo, "POST", `/api/learning/programmes/${bacProgramme}/leave`, {})).status, 409);
      assert.equal((await api(bacInfo, "GET", `/api/learning/programmes/${englishProgramme}/activities`)).status, 403, "join first");
      ok(await api(bacInfo, "POST", `/api/learning/programmes/${englishProgramme}/join`, { levelCode: "b1" }));
      const joined = ok(await api(bacInfo, "GET", "/api/learning/programmes"));
      assert.deepEqual(joined.following.map(p => p.slug).sort(), ["anglais-b1", "bac-informatique"], "Bac Info + English at once");
      ok(await api(bacInfo, "POST", `/api/learning/programmes/${englishProgramme}/leave`, {}));
      assert.deepEqual(ok(await api(bacInfo, "GET", "/api/learning/programmes")).following.map(p => p.slug), ["bac-informatique"]);
      ok(await api(bacInfo, "POST", `/api/learning/programmes/${englishProgramme}/join`, {}));
      assert.equal(Number((await db.query("SELECT COUNT(*) FROM learning_programme_memberships WHERE user_id = $1", [bacInfo])).rows[0].count), 1, "re-joining reuses the row");
    });

    await t.test("practice: the server validates the context; client ids prove nothing", async () => {
      // Activity not linked to that programme.
      assert.equal((await api(bacInfo, "POST", "/api/learning/attempts", { activityId: sciActivity, programmeId: bacProgramme })).status, 404);
      // Programme not followed.
      assert.equal((await api(bacSci, "POST", "/api/learning/attempts", { activityId: freeActivity, programmeId: bacProgramme })).status, 403);
      // Independent learner who has not joined.
      assert.equal((await api(independent, "POST", "/api/learning/attempts", { activityId: englishActivity, programmeId: englishProgramme })).status, 403);
      assert.equal((await api(bacInfo, "POST", "/api/learning/attempts", { activityId: "not-a-uuid", programmeId: bacProgramme })).status, 404);
      assert.equal((await api(bacInfo, "POST", "/api/learning/attempts", { activityId: freeActivity, programmeId: randomUUID() })).status, 404);
    });

    let pinnedAttempt;
    await t.test("practice: attempts, retries, revision, one solved event per activity across programmes", async () => {
      const list = ok(await api(bacInfo, "GET", `/api/learning/programmes/${bacProgramme}/activities`));
      assert.ok(!JSON.stringify(list).includes("print affiche"), "cards carry no content");
      const start = ok(await api(bacInfo, "POST", "/api/learning/attempts", { activityId: freeActivity, programmeId: bacProgramme }));
      assert.equal(start.attemptKind, "first");
      assert.ok(!JSON.stringify(start).includes("explanation") && !JSON.stringify(start).includes('"answer"'), "no answer before the submission");
      const resumed = ok(await api(bacInfo, "POST", "/api/learning/attempts", { activityId: freeActivity, programmeId: bacProgramme }));
      assert.equal(resumed.attemptId, start.attemptId, "an open attempt is resumed, not duplicated");
      assert.equal((await api(bacSci, "POST", `/api/learning/attempts/${start.attemptId}/submit`, { response: { answer: "a" } })).status, 404, "someone else's attempt");
      assert.equal((await api(bacInfo, "POST", `/api/learning/attempts/${start.attemptId}/submit`, { response: { answer: "zzz" } })).status, 422, "malformed answer keeps the attempt open");
      const wrong = ok(await api(bacInfo, "POST", `/api/learning/attempts/${start.attemptId}/submit`, { response: { answer: "b", isCorrect: true, score: 99 } }));
      assert.equal(wrong.isCorrect, false, "client fields are ignored");
      assert.equal(wrong.correction.answer, "a");
      const again = ok(await api(bacInfo, "POST", `/api/learning/attempts/${start.attemptId}/submit`, { response: { answer: "a" } }));
      assert.equal(again.alreadySubmitted, true);
      assert.equal(again.isCorrect, false, "a closed attempt keeps its first result");

      const retry = ok(await api(bacInfo, "POST", "/api/learning/attempts", { activityId: freeActivity, programmeId: bacProgramme }));
      assert.equal(retry.attemptKind, "retry");
      const right = ok(await api(bacInfo, "POST", `/api/learning/attempts/${retry.attemptId}/submit`, { response: { answer: "a" } }));
      assert.equal(right.isCorrect, true);
      assert.equal(right.firstSolve, true);
      // Same activity through the second programme: history grows, the reward event does not.
      const viaEnglish = ok(await api(bacInfo, "POST", "/api/learning/attempts", { activityId: freeActivity, programmeId: englishProgramme }));
      assert.equal(viaEnglish.attemptKind, "revision");
      const revision = ok(await api(bacInfo, "POST", `/api/learning/attempts/${viaEnglish.attemptId}/submit`, { response: { answer: "a" } }));
      assert.equal(revision.isCorrect, true);
      assert.equal(revision.firstSolve, false);
      const events = (await db.query("SELECT event_type, dedupe_key, verification FROM learning_events WHERE user_id = $1", [bacInfo])).rows;
      assert.deepEqual(events, [{ event_type: "activity.solved", dedupe_key: `activity.solved:${freeActivity}`, verification: "server" }]);
      const attempts = (await db.query("SELECT attempt_kind, is_correct, revealed_before FROM learning_attempts WHERE user_id = $1 ORDER BY started_at", [bacInfo])).rows;
      assert.deepEqual(attempts.map(a => [a.attempt_kind, a.is_correct, a.revealed_before]), [["first", false, false], ["retry", true, true], ["revision", true, true]]);
      await assert.rejects(db.query("UPDATE learning_attempts SET score = 0 WHERE user_id = $1 AND status = 'submitted'", [bacInfo]), /immutable/);
      await assert.rejects(db.query("UPDATE learning_events SET verification = 'manual'"), /immutable/);
      const cards = ok(await api(bacInfo, "GET", `/api/learning/programmes/${bacProgramme}/activities`)).activities;
      assert.equal(cards.find(c => c.id === freeActivity).solved, true);
      pinnedAttempt = ok(await api(bacInfo, "POST", "/api/learning/attempts", { activityId: freeActivity, programmeId: bacProgramme })).attemptId;
    });

    await t.test("practice: concurrent submissions of one attempt grade once", async () => {
      const start = ok(await api(third, "POST", "/api/learning/attempts", { activityId: freeActivity, programmeId: bacProgramme }));
      const results = await Promise.all(Array.from({ length: 6 }, () => api(third, "POST", `/api/learning/attempts/${start.attemptId}/submit`, { response: { answer: "a" } })));
      assert.ok(results.every(r => r.status === 200), JSON.stringify(results.map(r => r.status)));
      assert.equal(results.filter(r => !r.body.alreadySubmitted).length, 1);
      assert.equal(Number((await db.query("SELECT COUNT(*) FROM learning_events WHERE user_id = $1", [third])).rows[0].count), 1);
      // Concurrent starts never open two attempts for the same context.
      const starts = await Promise.all(Array.from({ length: 5 }, () => api(third, "POST", "/api/learning/attempts", { activityId: freeActivity, programmeId: bacProgramme })));
      assert.equal(new Set(starts.map(s => s.body.attemptId)).size, 1);
    });

    await t.test("practice: premium activities are listed locked and open with a linked, unexpired enrollment", async () => {
      const cards = ok(await api(bacInfo, "GET", `/api/learning/programmes/${bacProgramme}/activities`)).activities;
      const locked = cards.find(c => c.id === premiumActivity);
      assert.equal(locked.locked, true);
      assert.equal(locked.title, "Listes premium", "metadata stays visible");
      const refused = await api(bacInfo, "POST", "/api/learning/attempts", { activityId: premiumActivity, programmeId: bacProgramme });
      assert.equal(refused.status, 403);
      assert.deepEqual(refused.body.locked.courses.map(c => c.id), [premiumCourse]);
      assert.ok(!JSON.stringify(refused.body).includes("modifiable"), "no content while locked");
      await db.query("INSERT INTO enrollments(user_id,course_id,amount_paid) VALUES($1,$2,0)", [bacInfo, otherCourse]);
      assert.equal((await api(bacInfo, "POST", "/api/learning/attempts", { activityId: premiumActivity, programmeId: bacProgramme })).status, 403, "another course does not unlock it");
      await db.query("INSERT INTO enrollments(user_id,course_id,amount_paid,expires_at) VALUES($1,$2,0,NOW() - interval '1 day')", [bacInfo, premiumCourse]);
      assert.equal((await api(bacInfo, "POST", "/api/learning/attempts", { activityId: premiumActivity, programmeId: bacProgramme })).status, 403, "expired access stays locked");
      await db.query("UPDATE enrollments SET expires_at = NOW() + interval '30 days' WHERE user_id = $1 AND course_id = $2", [bacInfo, premiumCourse]);
      const open = ok(await api(bacInfo, "POST", "/api/learning/attempts", { activityId: premiumActivity, programmeId: bacProgramme }));
      // Access is re-checked at submit: expiring meanwhile closes it.
      await db.query("UPDATE enrollments SET expires_at = NOW() - interval '1 minute' WHERE user_id = $1 AND course_id = $2", [bacInfo, premiumCourse]);
      assert.equal((await api(bacInfo, "POST", `/api/learning/attempts/${open.attemptId}/submit`, { response: { answer: true } })).status, 403);
    });

    await t.test("versions: a new publication never rewrites an attempt in progress; archived activities disappear", async () => {
      ok(await api(adminId, "PATCH", `/api/admin/learning/activities/${freeActivity}`, {
        content: { prompt: "Quelle fonction lit une saisie ?", options: ["print", "input", "len"] }, solution: { answer: "b" },
      }));
      const student = ok(await api(bacSci, "GET", "/api/learning/programmes"));
      assert.equal(student.following.length, 0);
      const draftStart = ok(await api(third, "POST", "/api/learning/attempts", { activityId: freeActivity, programmeId: bacProgramme }));
      assert.ok(draftStart.activity.content.prompt.startsWith("Quelle fonction affiche"), "students keep getting v1 while v2 is a draft");
      assert.equal(ok(await api(adminId, "POST", `/api/admin/learning/activities/${freeActivity}/publish`, {})).version, 2);
      // The attempt started on v1 is graded against v1.
      const pinned = ok(await api(bacInfo, "POST", `/api/learning/attempts/${pinnedAttempt}/submit`, { response: { answer: "a" } }));
      assert.equal(pinned.isCorrect, true);
      const versions = (await db.query("SELECT v.version FROM learning_attempts a JOIN learning_activity_versions v ON v.id = a.activity_version_id WHERE a.id = $1", [pinnedAttempt])).rows[0];
      assert.equal(versions.version, 1);
      ok(await api(adminId, "POST", `/api/admin/learning/activities/${sciActivity}/archive`, {}));
      assert.ok(!ok(await api(bacSci, "GET", "/api/learning/programmes")).following.length);
      ok(await api(adminId, "POST", `/api/admin/learning/activities/${sciActivity}/archive`, { archived: false }));
      const restored = ok(await api(adminId, "POST", `/api/admin/learning/activities/${freeActivity}/restore`, { version: 1 }));
      assert.equal(restored.activity.draft.solution.answer, "a", "restoring copies v1 into the draft only");
      assert.equal(restored.activity.published_version, 2);
    });

    // ── Import / export ──
    const importFile = (activities, options = {}, competencies = []) => ({ format: "synta-activities", version: 1, options, competencies, activities });
    const imported = (externalId, extra = {}) => ({
      externalId, type: "true_false", title: "Import " + externalId, subject: "Algorithmique", contentLocale: "fr", programmingLanguage: "python",
      audience: { type: "academic", levels: [{ class: "bac", branch: "informatique" }] }, access: "free",
      competencies: ["boucles-for", "tableaux"], programmes: [{ slug: "bac-informatique", level: "bac" }],
      content: { prompt: "Affirmation " + externalId }, solution: { answer: true }, ...extra,
    });
    await t.test("import: dry-run writes nothing and reports every error with its path", async () => {
      const broken = importFile([imported("imp-1"), imported("imp-1"), imported("imp-2", { type: "nope" }), imported("imp-3", { programmes: [{ slug: "inconnu" }] })]);
      const report = ok(await api(adminId, "POST", "/api/admin/learning/import?dryRun=1", broken)).report;
      assert.equal(report.ok, false);
      const paths = JSON.stringify(report);
      for (const expected of ["activities[1].externalId", "activities[2].type", "activities[3].programmes[0]", "competencies[1]"]) {
        assert.ok(paths.includes(expected) || paths.includes(expected.replace("competencies[1]", "tableaux")), `missing ${expected}: ${paths}`);
      }
      const refused = ok(await api(adminId, "POST", "/api/admin/learning/import?dryRun=0", broken)).report;
      assert.equal(refused.saved, false, "an invalid file is refused as a whole");
      assert.equal(Number((await db.query("SELECT COUNT(*) FROM learning_activities WHERE external_id LIKE 'imp-%'")).rows[0].count), 0);
      assert.equal((await api(adminId, "POST", "/api/admin/learning/import", { format: "autre", version: 9, activities: "x" })).body.report.ok, false);
    });

    await t.test("import: creates drafts, new competencies, idempotent re-import, never overwrites a published version", async () => {
      const file = importFile([imported("imp-1"), imported("imp-2")], { onExisting: "skip" }, [{ slug: "tableaux", label: "Tableaux", subject: "Algorithmique", programmes: ["bac-informatique"] }]);
      const dry = ok(await api(adminId, "POST", "/api/admin/learning/import?dryRun=1", file)).report;
      assert.equal(dry.ok, true, JSON.stringify(dry));
      assert.deepEqual(dry.summary, { create: 2, update_draft: 0, skip: 0, error: 0 });
      assert.equal(Number((await db.query("SELECT COUNT(*) FROM learning_competencies WHERE slug = 'tableaux'")).rows[0].count), 0, "dry-run: nothing written");
      const done = ok(await api(adminId, "POST", "/api/admin/learning/import?dryRun=0", file)).report;
      assert.equal(done.saved, true);
      assert.deepEqual(done.results.map(r => r.action), ["create", "create"]);
      const rows = (await db.query("SELECT id, status, external_id FROM learning_activities WHERE external_id LIKE 'imp-%' ORDER BY external_id")).rows;
      assert.deepEqual(rows.map(r => r.status), ["draft", "draft"], "imports land as drafts");
      const again = ok(await api(adminId, "POST", "/api/admin/learning/import?dryRun=0", file)).report;
      assert.deepEqual(again.results.map(r => r.action), ["skip", "skip"], "same externalIds: idempotent");
      ok(await api(adminId, "POST", `/api/admin/learning/activities/${rows[0].id}/publish`, {}));
      const update = importFile([imported("imp-1", { content: { prompt: "Version corrigée" } })], { onExisting: "update_draft" });
      assert.deepEqual(ok(await api(adminId, "POST", "/api/admin/learning/import?dryRun=0", update)).report.results.map(r => r.action), ["update_draft"]);
      const after = ok(await api(adminId, "GET", `/api/admin/learning/activities/${rows[0].id}`)).activity;
      assert.equal(after.published_content.prompt, "Affirmation imp-1", "published version untouched");
      assert.equal(after.draft.content.prompt, "Version corrigée");
      const duplicate = importFile([imported("imp-9", { content: { prompt: "Affirmation imp-2" } })]);
      const dupReport = ok(await api(adminId, "POST", "/api/admin/learning/import?dryRun=1", duplicate)).report;
      assert.equal(dupReport.activities[0].action, "skip", "same content under another externalId is detected");
      const audit = (await db.query("SELECT action FROM admin_audit_log WHERE action LIKE 'learning.import%' OR action = 'learning.activity.import'")).rows;
      assert.ok(audit.some(a => a.action === "learning.import") && audit.some(a => a.action === "learning.activity.import"));
    });

    await t.test("import: R1 warning for a school audience in an independent programme, file still accepted", async () => {
      const file = importFile([imported("imp-warn", { programmes: [{ slug: "anglais-b1", level: "b1" }] })]);
      const report = ok(await api(adminId, "POST", "/api/admin/learning/import?dryRun=1", file)).report;
      assert.equal(report.ok, true);
      assert.match(report.activities[0].warnings[0].message, /programme indépendant/);
      assert.equal(report.activities[0].warnings[0].path, "activities[0].audience");
    });

    await t.test("export: same format, re-importable, skipped as already present", async () => {
      const response = await fetch(origin + "/api/admin/learning/export?programmeId=" + bacProgramme, { headers: { cookie: "synta_access=" + token(adminId, "admin") } });
      assert.equal(response.status, 200);
      assert.match(response.headers.get("content-disposition"), /attachment/);
      const file = await response.json();
      assert.equal(file.format, "synta-activities");
      assert.ok(file.activities.length >= 4);
      const report = ok(await api(adminId, "POST", "/api/admin/learning/import?dryRun=1", file)).report;
      assert.equal(report.ok, true, JSON.stringify(report.errors ?? report.activities.filter(a => a.errors)));
      assert.ok(report.activities.every(a => a.action === "skip"), JSON.stringify(report.activities.map(a => a.action)));
      assert.equal((await api(bacInfo, "GET", "/api/admin/learning/export")).status, 403);
    });

    await t.test("premium through a timed offer grant: active opens, revoked or expired closes", async () => {
      // `third` (3ème Info) follows Bac Informatique; the premium activity targets 3ème Info too.
      const offer = (await db.query("INSERT INTO offers(title,fixed_price,access_mode) VALUES('Pack mensuel',30,'monthly') RETURNING id")).rows[0].id;
      const payment = (await db.query("INSERT INTO payments(user_id,amount,status) VALUES($1,30,'pending') RETURNING id", [third])).rows[0].id;
      const grant = (await db.query(
        `INSERT INTO offer_access_grants(user_id,offer_id,payment_id,request_id,request_fingerprint,access_mode,monthly_anchor_day,starts_at,expires_at)
         VALUES($1,$2,$3,gen_random_uuid(),$4,'monthly',1,NOW()-interval '1 day',NOW()+interval '29 days') RETURNING id`,
        [third, offer, payment, "a".repeat(64)])).rows[0].id;
      await db.query("INSERT INTO offer_access_grant_courses(grant_id,course_id) VALUES($1,$2)", [grant, premiumCourse]);
      // Timed purchases create timed-only enrollments: the enrollment alone never opens anything.
      await db.query("INSERT INTO enrollments(user_id,course_id,amount_paid,timed_access_only) VALUES($1,$2,0,true)", [third, premiumCourse]);
      assert.equal((await api(third, "POST", "/api/learning/attempts", { activityId: premiumActivity, programmeId: bacProgramme })).status, 403, "a historical grant without the offer link stays locked");
      await db.query("INSERT INTO offer_courses(offer_id,course_id) VALUES($1,$2)", [offer,premiumCourse]);
      const start = await api(third, "POST", "/api/learning/attempts", { activityId: premiumActivity, programmeId: bacProgramme });
      assert.equal(start.status, 200, "an active grant on a linked course opens the premium activity");
      await db.query("UPDATE offer_access_grants SET revoked_at = NOW() WHERE id = $1", [grant]);
      assert.equal((await api(third, "POST", `/api/learning/attempts/${start.body.attemptId}/submit`, { response: { answer: true } })).status, 403, "revocation closes it, even mid-attempt");
      assert.equal((await api(third, "POST", "/api/learning/attempts", { activityId: premiumActivity, programmeId: bacProgramme })).status, 403);
      await db.query("UPDATE offer_access_grants SET revoked_at = NULL, expires_at = NOW() - interval '1 minute', starts_at = NOW() - interval '2 days' WHERE id = $1", [grant]);
      assert.equal((await api(third, "POST", "/api/learning/attempts", { activityId: premiumActivity, programmeId: bacProgramme })).status, 403, "expired grant stays locked");
      const card = ok(await api(third, "GET", `/api/learning/programmes/${bacProgramme}/activities`)).activities.find(c => c.id === premiumActivity);
      assert.equal(card.locked, true);
    });

    await t.test("class change: programmes follow the new class at once; an open attempt from the old class is refused", async () => {
      const mover = await user("mehdi", "3eme", "informatique");
      const open = ok(await api(mover, "POST", "/api/learning/attempts", { activityId: freeActivity, programmeId: bacProgramme }));
      await db.query("UPDATE users SET class = 'bac', branch = 'sciences' WHERE id = $1", [mover]);
      assert.equal((await api(mover, "POST", `/api/learning/attempts/${open.attemptId}/submit`, { response: { answer: "b" } })).status, 403);
      assert.deepEqual(ok(await api(mover, "GET", "/api/learning/programmes")).following, []);
      await db.query("UPDATE users SET class = 'bac', branch = 'informatique' WHERE id = $1", [mover]);
      assert.deepEqual(ok(await api(mover, "GET", "/api/learning/programmes")).following.map(p => p.slug), ["bac-informatique"]);
      const resumed = ok(await api(mover, "POST", "/api/learning/attempts", { activityId: freeActivity, programmeId: bacProgramme }));
      assert.equal(resumed.attemptId, open.attemptId, "the attempt and its pinned version are kept");
    });

    await t.test("account deletion keeps working for students with learning history (admin safe delete)", async () => {
      const { deleteStudentSafely } = await import("../services/account-status.js");
      const leaver = await user("nour", "other", "other");
      ok(await api(leaver, "POST", `/api/learning/programmes/${englishProgramme}/join`, {}));
      const attempt = ok(await api(leaver, "POST", "/api/learning/attempts", { activityId: englishActivity, programmeId: englishProgramme }));
      const graded = ok(await api(leaver, "POST", `/api/learning/attempts/${attempt.attemptId}/submit`, { response: { pairs: { l1: "r1", l2: "r2" } } }));
      assert.equal(graded.isCorrect, true);
      await deleteStudentSafely(db, leaver);
      const left = (await db.query(`SELECT (SELECT COUNT(*) FROM learning_attempts WHERE user_id = $1) + (SELECT COUNT(*) FROM learning_events WHERE user_id = $1)
        + (SELECT COUNT(*) FROM learning_programme_memberships WHERE user_id = $1) AS n`, [leaver])).rows[0].n;
      assert.equal(Number(left), 0, "the student's own learning rows go with the account");
      assert.ok((await db.query("SELECT 1 FROM learning_activity_versions WHERE activity_id = $1", [englishActivity])).rowCount, "shared content stays");
    });

    await t.test("matières: a subject used by a programme cannot be deleted (409, not a server error)", async () => {
      const response = await api(adminId, "DELETE", `/api/admin/course-categories/${subject}`);
      assert.equal(response.status, 409, JSON.stringify(response.body));
      assert.ok((await db.query("SELECT 1 FROM course_categories WHERE id = $1", [subject])).rowCount);
    });

    await t.test("pilot list: only listed students see practice", async () => {
      process.env.LEARNING_PILOT_USER_IDS = third;
      assert.equal((await api(bacInfo, "GET", "/api/learning/programmes")).status, 404);
      assert.equal((await api(third, "GET", "/api/learning/programmes")).status, 200);
      process.env.LEARNING_PILOT_USER_IDS = "";
    });

    if (process.env.TIMED_QA_CHROME) {
      await t.test("browser: student page, activity sheet with back button, locked premium; admin bank", async () => {
        const shots = process.env.LEARNING_QA_SCREENSHOTS;
        await withTimedOfferBrowser(process.env.TIMED_QA_CHROME, origin, async ({ open, evaluate, until, screenshot, errors }) => {
          for (const width of [1280, 375]) {
            await open("/app/entrainement", token(bacInfo), width);
            await until(() => evaluate("document.querySelectorAll('.px-track').length > 0"), "programmes");
            assert.deepEqual(await evaluate("[...document.querySelectorAll('.px-track h3')].map(h => h.textContent)"), ["Bac Informatique", "Anglais B1"]);
            assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"), "no horizontal overflow at " + width);
            if (shots) await screenshot(`${shots}student-programmes_${width}.png`);
            await evaluate("document.querySelector('.px-track-link').click()");
            await until(() => evaluate("document.querySelectorAll('.px-activity').length >= 2"), "activities");
            assert.equal(await evaluate("location.search"), "?programme=" + bacProgramme);
            assert.ok(await evaluate("[...document.querySelectorAll('.px-activity.is-locked .px-offer-link')].every(a => a.getAttribute('href') === '/app/offers')"));
            if (shots) await screenshot(`${shots}student-activities_${width}.png`);
            await evaluate("[...document.querySelectorAll('.px-activity')].find(li => li.querySelector('h3').textContent === 'Bac sciences seulement') === undefined");
            await evaluate("document.querySelector('.px-activity:not(.is-locked) .px-activity-open').click()");
            await until(() => evaluate("!document.getElementById('practice-sheet').hidden && document.querySelectorAll('.px-option').length === 3"), "sheet");
            assert.ok(await evaluate("location.search.includes('activite=')"), "the sheet is a history entry");
            if (width < 500) {
              assert.ok(await evaluate("[...document.querySelectorAll('.px-option, #practice-submit, #practice-close')].every(n => n.getBoundingClientRect().height >= 44)"), "44px targets");
            }
            await evaluate("document.querySelectorAll('.px-option input')[0].click(); document.getElementById('practice-submit').click()");
            await until(() => evaluate("document.querySelector('.px-verdict') !== null"), "verdict");
            if (shots) await screenshot(`${shots}student-correction_${width}.png`);
            await evaluate("history.back()");
            await until(() => evaluate("document.getElementById('practice-sheet').hidden && !location.search.includes('activite=')"), "back closes the sheet");
          }
          // Deep link (the helper's open() compares pathnames only, so the query is loaded by navigation).
          await evaluate(`location.href = "/app/entrainement?programme=${englishProgramme}"`);
          await until(() => evaluate(`location.search === "?programme=${englishProgramme}" && document.querySelectorAll('.px-activity').length >= 1`), "deep link");
          await evaluate("[...document.querySelectorAll('.px-activity')].find(li => li.querySelector('h3').textContent === 'Vocabulary').querySelector('.px-activity-open').click()");
          await until(() => evaluate("document.querySelectorAll('.px-select').length === 2"), "matching");
          if (shots) await screenshot(`${shots}student-matching_375.png`);
          assert.deepEqual(errors, [], "no page errors");

          await open("/admin/pages/learning-bank.html", token(adminId, "admin"), 1280);
          await until(() => evaluate("document.querySelectorAll('#activity-rows .row-title').length >= 4"), "bank rows");
          if (shots) await screenshot(`${shots}admin-bank_1280.png`);
          await evaluate("document.querySelector('#activity-rows .row-title').click()");
          await until(() => evaluate("!document.getElementById('editor').hidden && document.querySelector('#editor-form textarea') !== null"), "editor");
          await evaluate("document.getElementById('preview-source').value = 'published'; document.getElementById('preview-run').click()");
          await until(() => evaluate("document.querySelector('#preview .px-prompt') !== null"), "preview");
          if (shots) await screenshot(`${shots}admin-editor_1280.png`);
          const orderControl = '#editor-form input[name^="programme-order-"]:enabled';
          assert.ok(await evaluate(`document.querySelector('${orderControl}') !== null`), "selected programme has an order field");
          await evaluate(`document.querySelector('${orderControl}').value = '37'; document.getElementById('editor-save').click()`);
          await until(() => evaluate("!document.getElementById('editor-save').disabled"), "save exercise order");
          assert.equal(await evaluate("document.getElementById('editor-errors').textContent"), "");
          assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM learning_activity_programmes WHERE sort_order = $1", [37])).rows[0].n, 1);
          await evaluate("document.getElementById('editor-close').click(); document.getElementById('open-import').click()");
          if (shots) await screenshot(`${shots}admin-import_1280.png`);
          await open("/admin/pages/learning-programmes.html", token(adminId, "admin"), 1280);
          await until(() => evaluate("document.querySelectorAll('#programme-rows .row-title').length === 2"), "programmes page");
          if (shots) await screenshot(`${shots}admin-programmes_1280.png`);
          assert.deepEqual(errors, [], "no admin page errors");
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
