// Learning engine Phase 3D — achievements (« Mes succès ») and the learning streak, on disposable PostgreSQL through the
// real routes, with the promoted migration database/migrations/202612090001_learning_achievements_streaks.sql applied
// here. Covers: readiness before the migration, additive/idempotent migration, unlock rules, duplicate and concurrent
// unlocks, quiet reconciliation of history, First Code (browser, personal, no XP, no day, no verified achievement),
// forged browser results, Africa/Tunis day boundaries, same-day dedupe, missing days and the longest streak, revision
// without XP, Quiz du jour « Sans faute », class change, pilot isolation, header markup (wallet balance removed) and the
// « Mes succès » page. With TIMED_QA_CHROME: header indicators and popovers (desktop, 375 and 320 px), the update after a
// learning action without reload, the First Code celebration and the collection. Optional ACHIEVEMENTS_SCREENSHOTS=<dir>.
import assert from "node:assert/strict";
import test from "node:test";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import pg from "pg";
import { runMigrations } from "./migration-runner-fixture.js";
import { streakFrom } from "../services/learning/achievements.js";
import { dailyQuiz, tunisDay } from "../services/learning/practice-modes.js";

const MIGRATION = "202612090001_learning_achievements_streaks.sql";
// Builds on MIGRATION, so it stays out of this Phase 3D scenario (covered by tests/learning-xp-economy.test.js).
const ECONOMY = "202612100001_xp_economy_launch.sql";

test("streak and day helpers (pure)", () => {
  assert.equal(tunisDay(new Date("2026-12-08T22:59:59Z")).key, "2026-12-08", "23:59:59 in Tunis is still the same day");
  assert.equal(tunisDay(new Date("2026-12-08T23:00:00Z")).key, "2026-12-09", "midnight in Tunis starts the next day");
  assert.deepEqual(streakFrom([], "2026-12-09"), { current: 0, longest: 0, learnedToday: false,
    recent: ["03", "04", "05", "06", "07", "08", "09"].map(d => ({ day: `2026-12-${d}`, done: false })) });
  const yesterdayOnly = streakFrom(["2026-12-06", "2026-12-07", "2026-12-08"], "2026-12-09");
  assert.equal(yesterdayOnly.current, 3, "still alive all day when yesterday qualified");
  assert.equal(yesterdayOnly.learnedToday, false);
  const withToday = streakFrom(["2026-12-08", "2026-12-09", "2026-12-09"], "2026-12-09");
  assert.deepEqual([withToday.current, withToday.longest, withToday.learnedToday], [2, 2, true], "a date counts once");
  const broken = streakFrom(["2026-11-01", "2026-11-02", "2026-11-03", "2026-11-04", "2026-12-07"], "2026-12-09");
  assert.deepEqual([broken.current, broken.longest], [0, 4], "a missed day ends the streak, the record stays");
  assert.deepEqual(streakFrom(["2026-12-31", "2027-01-01"], "2027-01-01").current, 2, "across months and years");
  const cards = ["a", "b", "c"].map((id, index) => ({ id, programmeId: "p", type: index ? "single_choice" : "ordering", difficulty: 1,
    estimatedSeconds: 60, locked: false, doneToday: true, correctToday: true, firstCorrectToday: id !== "b" }));
  assert.equal(dailyQuiz(cards, { userId: "u", day: "2026-12-09" }).perfect, false, "a first wrong answer is not « sans faute »");
  assert.equal(dailyQuiz(cards.map(c => ({ ...c, firstCorrectToday: true })), { userId: "u", day: "2026-12-09" }).perfect, true);
});

test("learning engine phase 3D: achievements and streak", { skip: !process.env.BUGI_QA_POSTGRES_PORT, timeout: 600000 }, async t => {
  const connection = { host: "127.0.0.1", port: Number(process.env.BUGI_QA_POSTGRES_PORT), user: "bugi_qa", password: "bugi-synthetic-local-only", ssl: false };
  const maintenance = new pg.Pool({ ...connection, database: "postgres" });
  const name = "learning_ach_" + randomUUID().replaceAll("-", "");
  const root = new URL("../../database/", import.meta.url);
  const envKeys = ["DATABASE_URL", "DB_SSL", "JWT_SECRET", "CLOUDFLARE_ACCOUNT_ID", "R2_ACCESS_KEY", "R2_SECRET_KEY", "R2_BUCKET",
    "LEARNING_STUDIO_ENABLED", "LEARNING_PRACTICE_ENABLED", "LEARNING_PILOT_USER_IDS", "LEARNING_XP_ENABLED", "LEARNING_QUIZ_SERVER_GRADING",
    "LEARNING_LESSON_EVIDENCE", "LEARNING_PRACTICE_XP_ENABLED", "LEARNING_XP_ALL_STUDENTS", "SOCIAL_ENABLED", "SOCIAL_AVATARS_ENABLED"];
  const previous = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
  const shots = process.env.ACHIEVEMENTS_SCREENSHOTS || null;
  if (shots) await mkdir(shots, { recursive: true });
  await maintenance.query(`CREATE DATABASE "${name}"`);
  let db; let server; let routePool;
  try {
    db = new pg.Pool({ ...connection, database: name });
    await db.query(await readFile(new URL("schema_postgres.sql", root), "utf8"));
    const files = new Map();
    // Promoted 2026-12-08: replay production's order — everything before it first, then this migration (tested below).
    for (const file of (await readdir(new URL("migrations/", root))).sort()) if (file.endsWith(".sql") && file !== MIGRATION && file !== ECONOMY) files.set(file, await readFile(new URL("migrations/" + file, root), "utf8"));
    assert.equal((await runMigrations(db, files)).code, 0);
    const migrationSql = await readFile(new URL("migrations/" + MIGRATION, root), "utf8");

    Object.assign(process.env, {
      DATABASE_URL: `postgresql://${connection.user}:${connection.password}@127.0.0.1:${connection.port}/${name}`, DB_SSL: "false",
      JWT_SECRET: "learning-ach-" + randomUUID(), CLOUDFLARE_ACCOUNT_ID: "0".repeat(32),
      R2_ACCESS_KEY: "synthetic", R2_SECRET_KEY: "synthetic", R2_BUCKET: "synthetic-learning-ach",
      LEARNING_STUDIO_ENABLED: "true", LEARNING_PRACTICE_ENABLED: "true", LEARNING_PILOT_USER_IDS: "",
      LEARNING_XP_ENABLED: "true", LEARNING_QUIZ_SERVER_GRADING: "false", LEARNING_LESSON_EVIDENCE: "false",
      LEARNING_PRACTICE_XP_ENABLED: "false", LEARNING_XP_ALL_STUDENTS: "false",
    });
    delete process.env.SOCIAL_ENABLED; delete process.env.SOCIAL_AVATARS_ENABLED;
    const express = (await import("express")).default;
    const cookieParser = (await import("cookie-parser")).default;
    const jwt = (await import("jsonwebtoken")).default;
    const { configureAccountChecks } = await import("../middleware/requireAuth.js");
    const flags = await import("../services/learning/flags.js");
    const xp = await import("../services/learning/xp.js");
    const achievements = await import("../services/learning/achievements.js");
    routePool = (await import("../config/db.js")).default;
    configureAccountChecks(db);
    flags.resetLearningCache();
    achievements.resetAchievementsCache();

    const user = async (label, role = "user") => (await db.query(
      "INSERT INTO users(email,password_hash,name,phone,class,branch,role,email_verified,balance) VALUES($1,'x',$2,'22000000',$3,$4,$5,true,42.5) RETURNING id",
      [`${label}@example.invalid`, label[0].toUpperCase() + label.slice(1) + " Test", role === "user" ? "bac" : null, role === "user" ? "informatique" : null, role])).rows[0].id;
    const adminId = await user("admin", "admin");
    const [amine, lina, nour, omar, rania, tarek, hiba, sarra, salma] = await Promise.all(["amine", "lina", "nour", "omar", "rania", "tarek", "hiba", "sarra", "salma"].map(label => user(label)));
    const pilots = [amine, lina, nour, omar, rania, tarek, hiba, salma];
    process.env.LEARNING_PILOT_USER_IDS = pilots.join(","); // sarra is not in the pilot

    const app = express();
    app.use(cookieParser(), express.json({ limit: "1mb" }));
    app.use(express.static(fileURLToPath(new URL("../public", import.meta.url))));
    app.set("view engine", "ejs");
    app.set("views", fileURLToPath(new URL("../views", import.meta.url)));
    app.get("/api/live/upcoming", (req, res) => res.json({ sessions: [] }));
    app.use((await import("../routes/learning-api.js")).createLearningRouter(db));
    app.use((await import("../routes/admin-learning-api.js")).createAdminLearningRouter(db));
    app.use((await import("../routes/learning-xp-api.js")).createLearningXpRouter(db));
    app.use((await import("../routes/user-api.js")).default);
    app.use((await import("../routes/pages.js")).default);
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
    const ok = (response, status = 200) => { assert.equal(response.status, status, JSON.stringify(response.body)?.slice(0, 400)); return response.body; };

    // Content: one programme, 30 graded exercises, one code challenge (official pilot sample).
    const subject = (await db.query("INSERT INTO course_categories(kind,label,sort_order) VALUES('subject','Algorithmique',10) RETURNING id")).rows[0].id;
    const programme = ok(await api(adminId, "POST", "/api/admin/learning/programmes", {
      slug: "bac-informatique", title: "Bac Informatique", kind: "academic", status: "published", subjectId: subject,
      audiences: [{ class: "bac", branch: "informatique" }], levels: [{ code: "bac", label: "Bac" }],
    }), 201).id;
    const exercises = [];
    for (let index = 0; index < 30; index += 1) {
      const id = ok(await api(adminId, "POST", "/api/admin/learning/activities", {
        type: "single_choice", title: `Exercice ${index + 1}`, externalId: null, subjectId: subject, contentLocale: "fr", programmingLanguage: "python",
        difficulty: 1 + (index % 3), estimatedSeconds: 60, audience: { type: "general" }, access: "free", competencyIds: [], programmes: [{ programmeId: programme, levelId: null }],
        content: { prompt: "Quelle fonction affiche ?", options: ["print", "input", "len"] }, solution: { answer: "a", explanation: "print affiche." },
      }), 201).id;
      ok(await api(adminId, "POST", `/api/admin/learning/activities/${id}/publish`, {}));
      exercises.push(id);
    }
    const sample = JSON.parse(await readFile(new URL("../../docs/learning-pilot/code-challenges-pilote.json", import.meta.url), "utf8")).activities[0];
    const challenge = ok(await api(adminId, "POST", "/api/admin/learning/activities", {
      type: "code_challenge", title: "Défi pilote", externalId: null, subjectId: subject, contentLocale: "fr", programmingLanguage: "python", difficulty: 2,
      estimatedSeconds: 300, audience: { type: "general" }, access: "free", courseIds: [], competencyIds: [], programmes: [{ programmeId: programme, levelId: null }],
      content: sample.content, solution: sample.solution, evaluation: sample.evaluation,
    }), 201).id;
    ok(await api(adminId, "POST", `/api/admin/learning/activities/${challenge}/publish`, {}));

    const solve = async (who, activityId, answer = "a") => {
      const start = ok(await api(who, "POST", "/api/learning/attempts", { activityId, programmeId: programme }));
      return ok(await api(who, "POST", `/api/learning/attempts/${start.attemptId}/submit`, { response: { answer } }));
    };
    const passChallenge = async who => {
      const start = ok(await api(who, "POST", "/api/learning/attempts", { activityId: challenge, programmeId: programme }));
      return ok(await api(who, "POST", `/api/learning/attempts/${start.attemptId}/submit`,
        { response: { code: "print('forged')", results: start.activity.content.tests.map(() => ({ passed: true })) } }));
    };
    const earned = async who => (await db.query("SELECT achievement_key, verification, seen_at FROM user_achievements WHERE user_id = $1 ORDER BY achievement_key", [who])).rows;
    const keys = async who => (await earned(who)).map(row => row.achievement_key);
    const days = async who => (await db.query("SELECT day::text AS day FROM learning_days WHERE user_id = $1 ORDER BY day", [who])).rows.map(row => row.day);
    const ledgerRows = async who => Number((await db.query("SELECT COUNT(*)::int AS n FROM xp_ledger WHERE user_id = $1", [who])).rows[0].n);
    const today = tunisDay().key;
    const dayOffset = offset => new Date(Date.parse(today + "T12:00:00Z") + offset * 86400000).toISOString().slice(0, 10);

    await t.test("before the migration: nothing breaks and nothing is shown", async () => {
      for (const id of exercises.slice(0, 10)) assert.equal((await solve(lina, id)).isCorrect, true);
      const summary = ok(await api(lina, "GET", "/api/learning/xp/summary"));
      assert.equal(summary.streak, undefined);
      assert.equal(summary.achievements, undefined);
      assert.equal((await api(lina, "GET", "/app/succes")).status, 404);
      const page = ok(await api(lina, "GET", "/app/profile"));
      assert.doesNotMatch(page, /hdr-progress/, "no header indicators before the tables exist");
      assert.doesNotMatch(page, /id="userBalance"/, "the wallet balance is gone from the header for everyone");
    });

    await t.test("migration: guarded, additive and idempotent", async () => {
      const shape = async () => (await db.query(`SELECT table_name, COUNT(*)::int AS columns FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name NOT IN ('learning_days', 'user_achievements', 'learning_progress_state') GROUP BY table_name ORDER BY table_name`)).rows;
      const before = await shape();
      assert.doesNotMatch(migrationSql.replace(/--[^\n]*/g, ""), /\bDROP\b|\bTRUNCATE\b|\bDELETE\s+FROM\b|\bUPDATE\s+\w+\s+SET\b|\bALTER\s+TABLE\b|\bINSERT\s+INTO\b/i);
      await db.query(migrationSql);
      await db.query(migrationSql);
      assert.deepEqual(await shape(), before, "no existing table changed");
      achievements.resetAchievementsCache();
      console.log(`[phase3d] ${MIGRATION} sha256 ${createHash("sha256").update(migrationSql).digest("hex")}`);
    });

    await t.test("history is reconciled quietly: earned, but never celebrated", async () => {
      const summary = ok(await api(lina, "GET", "/api/learning/xp/summary"));
      assert.deepEqual(summary.achievements.celebrate, [], "no replay of old successes");
      assert.equal(summary.achievements.earned, 1);
      assert.deepEqual((await earned(lina)).map(row => [row.achievement_key, row.verification, row.seen_at !== null]), [["goal_achiever", "server", true]]);
      assert.deepEqual(await days(lina), [today], "today's history became a learning day");
      assert.deepEqual([summary.streak.current, summary.streak.longest, summary.streak.learnedToday], [1, 1, true]);
      // Version 1 while the launch economy migration (202612100001) is not applied, as here; then RECONCILE_VERSION (2).
      assert.equal((await db.query("SELECT reconciled_version FROM learning_progress_state WHERE user_id = $1", [lina])).rows[0].reconciled_version, 1);
      assert.equal(achievements.RECONCILE_VERSION, 2);
      ok(await api(lina, "GET", "/api/learning/xp/summary"));
      assert.equal((await earned(lina)).length, 1, "a second read changes nothing");
    });

    await t.test("live unlock: celebrated once, then seen", async () => {
      ok(await api(amine, "GET", "/api/learning/xp/summary")); // first page load: reconciliation (nothing yet)
      for (const id of exercises.slice(0, 9)) await solve(amine, id);
      assert.deepEqual(await keys(amine), [], "9 exercises are not enough");
      await solve(amine, exercises[9]);
      const summary = ok(await api(amine, "GET", "/api/learning/xp/summary"));
      assert.deepEqual(summary.achievements.celebrate.map(item => item.key), ["goal_achiever"]);
      assert.match(summary.achievements.celebrate[0].artLarge, /achievement-goal-achiever-320\.webp$/);
      assert.equal(summary.achievements.celebrate[0].personal, false);
      assert.deepEqual(ok(await api(amine, "POST", "/api/learning/achievements/seen", { keys: ["goal_achiever", "not_a_key"] })), { success: true, seen: 1 });
      assert.deepEqual(ok(await api(amine, "GET", "/api/learning/xp/summary")).achievements.celebrate, []);
      assert.deepEqual(ok(await api(amine, "POST", "/api/learning/achievements/seen", { keys: ["goal_achiever"] })).seen, 0, "only once");
      assert.deepEqual(await days(amine), [today], "ten successes on one day are one learning day");
    });

    await t.test("duplicate and concurrent awarding: one row per achievement, one row per day", async () => {
      await db.query("DELETE FROM user_achievements WHERE user_id = $1 AND achievement_key = 'goal_achiever'", [amine]);
      await db.query("DELETE FROM learning_days WHERE user_id = $1", [amine]);
      const viewer = { id: amine, role: "user" };
      const results = await Promise.all(Array.from({ length: 8 }, () => achievements.recordProgressNow(db, viewer)));
      assert.equal(results.flat().filter(key => key === "goal_achiever").length, 1, "exactly one request unlocks it");
      assert.deepEqual(await keys(amine), ["goal_achiever"]);
      assert.deepEqual(await days(amine), [today]);
      await Promise.all(exercises.slice(10, 16).map(id => solve(amine, id)));
      assert.deepEqual(await keys(amine), ["goal_achiever"]);
      assert.deepEqual(await days(amine), [today]);
      ok(await api(amine, "POST", "/api/learning/achievements/seen", { keys: ["goal_achiever"] })); // re-awarded above: unseen again
    });

    await t.test("First Code: personal milestone from browser results only, no XP, no day, no verified achievement", async () => {
      ok(await api(nour, "GET", "/api/learning/xp/summary"));
      const result = await passChallenge(nour);
      assert.deepEqual([result.isCorrect, result.verification, result.xp], [true, "browser", undefined]);
      assert.deepEqual((await earned(nour)).map(row => [row.achievement_key, row.verification, row.seen_at]), [["first_code", "browser", null]]);
      assert.deepEqual(await days(nour), [], "browser-checked code never makes a learning day");
      assert.equal(await ledgerRows(nour), 0, "no XP");
      assert.equal(Number((await db.query("SELECT COUNT(*) FROM learning_events WHERE user_id = $1", [nour])).rows[0].count), 0, "no activity.solved");
      for (let index = 0; index < 12; index += 1) await passChallenge(nour); // forged passes, many times
      assert.deepEqual(await keys(nour), ["first_code"], "forged browser results unlock nothing verified");
      const summary = ok(await api(nour, "GET", "/api/learning/xp/summary"));
      assert.deepEqual([summary.streak.current, summary.achievements.celebrate[0].key, summary.achievements.celebrate[0].personal], [0, "first_code", true]);
    });

    await t.test("Africa/Tunis day boundaries on the real write path", async () => {
      const viewer = { id: tarek, role: "user" };
      await achievements.recordProgressNow(db, viewer, { now: new Date("2026-12-08T22:59:59Z") });
      await achievements.recordProgressNow(db, viewer, { now: new Date("2026-12-08T22:00:00Z") });
      await achievements.recordProgressNow(db, viewer, { now: new Date("2026-12-08T23:00:00Z") });
      assert.deepEqual(await days(tarek), ["2026-12-08", "2026-12-09"]);
    });

    await t.test("missing days end the streak without losing the record; revision without XP still counts", async () => {
      await db.query("INSERT INTO learning_days (user_id, day) SELECT $1, d::date FROM unnest($2::text[]) AS d",
        [lina, [dayOffset(-12), dayOffset(-11), dayOffset(-10), dayOffset(-1)]]);
      let summary = ok(await api(lina, "GET", "/api/learning/xp/summary"));
      assert.deepEqual([summary.streak.current, summary.streak.longest], [2, 3]);
      assert.deepEqual(summary.streak.recent.map(entry => entry.done), [false, false, false, false, false, true, true]);
      await db.query("DELETE FROM learning_days WHERE user_id = $1 AND day = $2::date", [lina, today]);
      summary = ok(await api(lina, "GET", "/api/learning/xp/summary"));
      assert.deepEqual([summary.streak.current, summary.streak.learnedToday], [1, false], "yesterday keeps the streak alive today");
      const xpBefore = await ledgerRows(lina);
      const revision = await solve(lina, exercises[0]);
      assert.deepEqual([revision.isCorrect, revision.attemptKind, revision.firstSolve], [true, "revision", false]);
      assert.equal(await ledgerRows(lina), xpBefore, "no new XP for a revision");
      summary = ok(await api(lina, "GET", "/api/learning/xp/summary"));
      assert.deepEqual([summary.streak.current, summary.streak.learnedToday, summary.streak.longest], [2, true, 3]);
      const wrong = await solve(lina, exercises[20], "b");
      assert.equal(wrong.isCorrect, false);
      await db.query("DELETE FROM learning_days WHERE user_id = $1 AND day = $2::date", [lina, today]);
      await solve(lina, exercises[21], "c");
      assert.equal((await days(lina)).includes(today), false, "a wrong answer is not a learning day");
    });

    await t.test("level, rank and seven days: unlocked by the next learning action", async () => {
      const threshold = level => db.query("SELECT threshold FROM xp_levels WHERE level = $1", [level]).then(r => r.rows[0].threshold);
      const legend = (await db.query("SELECT first_level FROM xp_ranks WHERE key = 'legend'")).rows[0].first_level;
      const total = async () => Number((await db.query("SELECT total FROM user_xp_totals WHERE user_id = $1", [amine])).rows[0].total);
      await xp.adjustXp(db, adminId, amine, { amount: (await threshold(5)) - (await total()), reason: "Synthetic test bonus to level 5" });
      await solve(amine, exercises[16]);
      assert.ok((await keys(amine)).includes("fast_learner"));
      assert.equal((await keys(amine)).includes("synta_elite"), false);
      let missing = (await threshold(legend)) - (await total());
      while (missing > 0) { const step = Math.min(missing, 10000); await xp.adjustXp(db, adminId, amine, { amount: step, reason: "Synthetic test bonus to Légende" }); missing -= step; }
      await db.query("INSERT INTO learning_days (user_id, day) SELECT $1, d::date FROM unnest($2::text[]) AS d ON CONFLICT DO NOTHING",
        [amine, [1, 2, 3, 4, 5, 6].map(n => dayOffset(-n))]);
      await solve(amine, exercises[17]);
      assert.deepEqual(await keys(amine), ["fast_learner", "goal_achiever", "seven_day_streak", "synta_elite"]);
      const summary = ok(await api(amine, "GET", "/api/learning/xp/summary"));
      assert.equal(summary.streak.current, 7);
      assert.deepEqual(summary.achievements.celebrate.map(item => item.key).sort(), ["fast_learner", "seven_day_streak", "synta_elite"],
        "unlocked together, delivered together (one consolidated note on the client)");
      ok(await api(amine, "POST", "/api/learning/achievements/seen", { keys: summary.achievements.celebrate.map(item => item.key) }));
    });

    await t.test("Quiz du jour: completed = a learning day; first answers all right = « Sans faute »", async () => {
      for (const [who, firstWrong] of [[omar, false], [rania, true]]) {
        const quiz = ok(await api(who, "GET", "/api/learning/hub")).dailyQuiz;
        assert.ok(quiz && quiz.count >= 2, "a quiz is offered");
        for (const [index, item] of quiz.items.entries()) {
          if (firstWrong && index === 0) assert.equal((await solve(who, item.activityId, "b")).isCorrect, false);
          await solve(who, item.activityId);
        }
        const after = ok(await api(who, "GET", "/api/learning/hub")).dailyQuiz;
        assert.deepEqual([after.status, after.perfect], ["completed", !firstWrong]);
        ok(await api(who, "GET", "/api/learning/hub")); // reloading the hub is harmless
        assert.equal((await keys(who)).includes("top_performer"), !firstWrong);
        assert.deepEqual(await days(who), [today]);
      }
    });

    await t.test("Quiz du jour all wrong: the day is recorded at the last answer, without coming back to the hub", async () => {
      const quiz = ok(await api(salma, "GET", "/api/learning/hub")).dailyQuiz; // the only hub visit
      assert.ok(quiz && quiz.count >= 2);
      for (const [index, item] of quiz.items.entries()) {
        assert.equal((await solve(salma, item.activityId, "b")).isCorrect, false);
        if (index < quiz.items.length - 1) assert.deepEqual(await days(salma), [], "an unfinished quiz with wrong answers is not a day yet");
      }
      assert.deepEqual(await days(salma), [today], "recorded by the last (wrong) answer");
      assert.equal((await keys(salma)).includes("top_performer"), false, "not « Sans faute »");
      assert.equal(await ledgerRows(salma), 0, "no XP for wrong answers");
      const summary = ok(await api(salma, "GET", "/api/learning/xp/summary"));
      assert.deepEqual([summary.streak.current, summary.streak.learnedToday], [1, true]);
      await solve(salma, quiz.items[0].activityId, "b"); // answering again after completion changes nothing
      assert.deepEqual(await days(salma), [today]);
    });

    await t.test("class and subscription changes keep every achievement and day", async () => {
      const before = [await earned(amine), await days(amine)];
      await db.query("UPDATE users SET class = '3eme', branch = 'sciences' WHERE id = $1", [amine]);
      const course = (await db.query("INSERT INTO courses(title,description,is_published,price) VALUES('Premium','d',true,30) RETURNING id")).rows[0].id;
      await db.query("INSERT INTO enrollments(user_id,course_id,amount_paid) VALUES($1,$2,30)", [amine, course]);
      await db.query("DELETE FROM enrollments WHERE user_id = $1", [amine]);
      const summary = ok(await api(amine, "GET", "/api/learning/xp/summary"));
      assert.deepEqual([await earned(amine), await days(amine)], before);
      assert.equal(summary.achievements.earned, 4);
      assert.equal(summary.streak.current, 7);
      await db.query("UPDATE users SET class = 'bac', branch = 'informatique' WHERE id = $1", [amine]);
    });

    await t.test("pilot isolation and flags", async () => {
      assert.equal((await api(sarra, "GET", "/api/learning/xp/summary")).status, 404);
      assert.equal((await api(sarra, "POST", "/api/learning/achievements/seen", { keys: ["first_code"] })).status, 404);
      assert.equal((await api(sarra, "GET", "/app/succes")).status, 404);
      assert.equal((await api(sarra, "POST", "/api/learning/attempts", { activityId: exercises[0], programmeId: programme })).status, 404);
      const page = ok(await api(sarra, "GET", "/app/profile"));
      assert.doesNotMatch(page, /hdr-progress|data-streak-button|\/app\/succes/, "no experimental indicator outside the pilot");
      assert.doesNotMatch(page, /id="userBalance"/);
      assert.deepEqual([await days(sarra), await earned(sarra)], [[], []]);
      process.env.LEARNING_XP_ENABLED = "false";
      try {
        assert.equal((await api(amine, "GET", "/app/succes")).status, 404, "flag off: unknown page");
        assert.doesNotMatch(ok(await api(amine, "GET", "/app/profile")), /hdr-progress/);
        await solve(amine, exercises[18]);
      } finally { process.env.LEARNING_XP_ENABLED = "true"; }
      assert.equal((await api(null, "GET", "/api/learning/xp/summary")).status, 401, "signed out");
    });

    await t.test("header markup, wallet page and « Mes succès »", async () => {
      const profile = ok(await api(amine, "GET", "/app/profile"));
      assert.match(profile, /id="hdrXpButton"/);
      assert.match(profile, /id="hdrStreakButton"/);
      assert.match(profile, /href="\/app\/succes"/);
      assert.doesNotMatch(profile, /id="userBalance"|class="currency-balance"/);
      const wallet = ok(await api(amine, "GET", "/app/paiement"));
      assert.match(wallet, /42[.,]50?/, "the wallet page still shows the balance");
      const page = ok(await api(amine, "GET", "/app/succes"));
      for (const title of ["Mes succès", "Objectif atteint", "Série de 7 jours", "Élite Synta", "Premier code", "Sans faute"]) assert.ok(page.includes(title), title);
      assert.match(page, /<strong>4<\/strong> sur 7/);
      assert.match(page, /Obtenu le/);
      const solved = Number((await db.query("SELECT COUNT(*) FROM learning_events WHERE user_id = $1 AND event_type = 'activity.solved'", [amine])).rows[0].count);
      assert.ok(page.includes(`${solved} / 25`), "Study Pro shows its progress");
      assert.doesNotMatch(page, /Course Master|course-master|achievement-helper|complete-course/, "inactive achievements are not offered");
      assert.match(ok(await api(nour, "GET", "/app/succes")), /Succès personnel/);
    });

    if (process.env.TIMED_QA_CHROME) {
      const helperSource = (await readFile(new URL("./timed-offer-browser.js", import.meta.url), "utf8")).replace(/^\s*"--host-resolver-rules=.*\r?\n/m, "");
      const { withTimedOfferBrowser } = await import("data:text/javascript;base64," + Buffer.from(helperSource).toString("base64"));
      await t.test("browser: header indicators, popovers, live update, celebration, collection", async () => {
        await withTimedOfferBrowser(process.env.TIMED_QA_CHROME, origin, async ({ evaluate, errors, screenshot, command }) => {
          const shot = async file => { if (shots) { await evaluate("new Promise(r => setTimeout(r, 500))"); await screenshot(shots + file); } };
          const waitFor = async (expression, label, ms = 15000) => {
            const end = Date.now() + ms;
            while (Date.now() < end) { if (await evaluate(expression)) return; await new Promise(r => setTimeout(r, 100)); }
            assert.fail("Browser timeout: " + label);
          };
          const visit = async (who, path, width = 1280) => {
            await command("Network.setCookie", { name: "synta_access", value: token(who), url: origin, httpOnly: true });
            await command("Emulation.setDeviceMetricsOverride", { width, height: width < 500 ? 720 : 900, deviceScaleFactor: 1, mobile: width < 500 });
            await command("Page.navigate", { url: origin + path });
            await waitFor("document.readyState === 'complete'", path);
          };
          const filled = "document.querySelector('[data-streak-current]')?.textContent !== '' && document.querySelector('#hdrXpButton [data-xp-total]')?.textContent !== ''";
          // Every sound decision of learning-sounds.js, recorded from the first script of each page (no audio file needed).
          // Real playback too: every HTMLMediaElement.play() with its file, the browser's answer and whether time advanced.
          await command("Page.addScriptToEvaluateOnNewDocument", { source: `window.__sounds = []; document.addEventListener('synta:sound', event => window.__sounds.push(event.detail.event));
            window.__plays = []; window.__audio = [];
            const play = HTMLMediaElement.prototype.play;
            HTMLMediaElement.prototype.play = function () {
              const entry = { file: this.src.split('/').pop(), state: 'pending', t: 0 };
              window.__plays.push(entry); if (!window.__audio.includes(this)) window.__audio.push(this);
              const result = play.call(this);
              result.then(() => { entry.state = 'playing'; setTimeout(() => { entry.t = this.currentTime; }, 250); }, error => { entry.state = error.name; });
              return result;
            };` });
          const sounds = async () => JSON.parse(await evaluate("JSON.stringify(window.__sounds || [])"));
          const plays = async () => JSON.parse(await evaluate("JSON.stringify(window.__plays || [])"));
          const overlapping = () => evaluate("window.__audio.filter(a => !a.paused && !a.ended).length > 1");
          // A student action: the same code, run as a real user gesture (the browser's autoplay rule then allows sound).
          const act = async expression => {
            const result = await command("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
            if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
            return result.result.value;
          };

          // Desktop header for a student with a 7-day streak.
          await visit(amine, "/app/profile");
          await waitFor(filled, "header numbers");
          // amine's rank-up from the earlier subtests is still unannounced: the centered card opens once, without sound.
          await waitFor("!!document.querySelector('.xp-cel--rank')", "pending rank-up shown on page load");
          assert.deepEqual(await sounds(), [], "page load: no sound");
          assert.deepEqual(await plays(), [], "page load: no playback, even for a pending rank-up");
          await evaluate("document.querySelector('.xp-cel__go').click()");
          await waitFor("!document.querySelector('.xp-cel')", "rank-up dismissed");
          assert.equal(await evaluate("document.querySelector('[data-streak-current]').textContent"), "7");
          assert.match(await evaluate("document.querySelector('#hdrStreakButton img').src"), /streak-active-64\.webp$/);
          assert.match(await evaluate("document.getElementById('hdrXpButton').getAttribute('aria-label')"), /^Mes XP : .+ XP, niveau \d+/);
          assert.equal(await evaluate("document.querySelector('#hdrXpButton').textContent.includes('XP')"), false, "no visible « XP » letters in the header");
          assert.equal(await evaluate("/jours?/.test(document.querySelector('#hdrStreakButton').textContent)"), false, "no visible « jours »");
          await shot("phase3d-header_1280.png");
          await evaluate("document.getElementById('hdrXpButton').click()");
          await waitFor("document.getElementById('hdrXpPopover').classList.contains('active')", "XP popover");
          assert.equal(await evaluate("document.getElementById('hdrXpButton').getAttribute('aria-expanded')"), "true");
          assert.match(await evaluate("document.querySelector('#hdrXpPopover [data-xp-rank]').textContent"), /\S/);
          assert.match(await evaluate("document.querySelector('#hdrXpPopover [data-achievements-count]').textContent"), /^4\/7$/);
          await shot("phase3d-xp-popover_1280.png");
          await command("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
          await waitFor("!document.getElementById('hdrXpPopover').classList.contains('active') && document.activeElement?.id === 'hdrXpButton'", "Escape closes, focus back");
          await evaluate("document.getElementById('hdrStreakButton').click()");
          await waitFor("document.getElementById('hdrStreakPopover').classList.contains('active') && document.querySelectorAll('[data-streak-week] li.is-done').length === 7", "streak popover");
          assert.equal(await evaluate("document.getElementById('hdrXpPopover').classList.contains('active')"), false, "one popover at a time");
          assert.match(await evaluate("document.getElementById('hdrStreakTitle').textContent"), /^7\s+jours d’affilée$/);
          assert.equal(await evaluate("document.getElementById('hdrStreakRule').hidden"), true, "the rule waits behind the info button");
          assert.equal(await evaluate("document.querySelectorAll('#hdrStreakPopover p:not([hidden])').length <= 3"), true, "number, record, one line");
          const streakBox = JSON.parse(await evaluate(`JSON.stringify((() => {
            const pop = document.getElementById('hdrStreakPopover').getBoundingClientRect();
            const flame = document.querySelector('.hdr-streak__flame').getBoundingClientRect();
            const count = document.getElementById('hdrStreakTitle').getBoundingClientRect();
            return { w: pop.width, h: pop.height, flame: flame.width, beside: flame.right <= count.left && Math.abs((flame.top + flame.bottom) / 2 - (count.top + count.bottom) / 2) < 24 };
          })())`));
          assert.ok(Math.abs(streakBox.w - 280) <= 4 && streakBox.h <= 190, `compact popover ≈ 280 × 175: ${JSON.stringify(streakBox)}`);
          assert.ok(streakBox.flame >= 44 && streakBox.flame <= 48 && streakBox.beside, `flame 44–48 px beside the number: ${JSON.stringify(streakBox)}`);
          await shot("phase3d-streak-popover_1280.png");
          await evaluate("document.querySelector('#hdrStreakPopover [data-pop-info]').click()");
          assert.deepEqual(JSON.parse(await evaluate("JSON.stringify([document.querySelector('[data-pop-info]').getAttribute('aria-expanded'), document.getElementById('hdrStreakRule').hidden, document.getElementById('hdrStreakPopover').classList.contains('active')])")),
            ["true", false, true], "info shows the rule and keeps the popover open");
          await evaluate("document.querySelector('.profile-picture').click()");
          await waitFor("!document.getElementById('hdrStreakPopover').classList.contains('active') && document.getElementById('profileDropdown').classList.contains('active')", "outside click closes");
          assert.equal(await evaluate("[...document.querySelectorAll('#profileDropdown a')].some(a => a.getAttribute('href') === '/app/succes')"), true);
          // Progression sits in the identity card (no « Ma progression » heading); « Mes succès » closes « Mon espace ».
          await waitFor("document.querySelector('#profileDropdown [data-xp-level]').textContent !== 'Niveau …'", "menu progression filled");
          assert.deepEqual(JSON.parse(await evaluate(`JSON.stringify((() => {
            const menu = document.getElementById('profileDropdown'), row = menu.querySelector('[data-xp-menu]');
            const head = menu.querySelector('.profile-menu__head'), identity = head.querySelector('.profile-menu__identity');
            const space = menu.querySelector('[aria-labelledby="profile-menu-space"]');
            return { inCard: row.parentElement === head, below: row.getBoundingClientRect().top >= identity.getBoundingClientRect().bottom,
              tall: row.getBoundingClientRect().height >= 44, name: row.getAttribute('aria-label').startsWith('Ma progression'), href: row.getAttribute('href'),
              titles: [...menu.querySelectorAll('.profile-menu__title')].map(n => n.textContent.trim()),
              lastInSpace: [...space.querySelectorAll('.dropdown-item')].pop().getAttribute('href'),
              keyboard: [...menu.querySelectorAll('.dropdown-item')].indexOf(row) };
          })())`)), { inCard: true, below: true, tall: true, name: true, href: "/app/profile#progression", titles: ["Mon espace", "Préférences"], lastInSpace: "/app/succes", keyboard: 0 });
          await shot("profile-menu-progression_1280.png");
          // « Sons »: a menuitemcheckbox, stored on this device, kept after a reload; off means no sound decision at all.
          assert.equal(await evaluate("document.querySelector('[data-sound-toggle]').getAttribute('aria-checked')"), "true");
          await evaluate("document.querySelector('[data-sound-toggle]').click()");
          assert.deepEqual(JSON.parse(await evaluate("JSON.stringify([document.querySelector('[data-sound-toggle]').getAttribute('aria-checked'), localStorage.getItem('synta.sounds'), document.getElementById('profileDropdown').classList.contains('active')])")),
            ["false", "off", true], "toggle stored, menu stays open");
          await visit(amine, "/app/profile");
          await waitFor("document.querySelector('[data-sound-toggle]')?.getAttribute('aria-checked') === 'false'", "sound preference kept");
          await act("SyntaSound.play('level-up'); new Promise(r => setTimeout(r, 300))");
          assert.deepEqual(await sounds(), [], "muted: nothing plays");
          assert.deepEqual(await plays(), [], "muted: no audio element is played");
          // The seven official files are served and decode in Chrome (MP3: Chrome desktop and Android).
          const decoded = JSON.parse(await evaluate(`Promise.all(SyntaSound.events.map(name => new Promise(resolve => {
              const audio = new Audio('/source/sounds/' + name + '.mp3');
              audio.addEventListener('loadedmetadata', () => resolve([name, Math.round(audio.duration * 100) / 100]), { once: true });
              audio.addEventListener('error', () => resolve([name, 'error']), { once: true });
              audio.load();
            }))).then(list => JSON.stringify({ list, mpeg: new Audio().canPlayType('audio/mpeg') }))`));
          assert.ok(decoded.mpeg !== "", "MP3 supported");
          for (const [name, duration] of decoded.list) assert.ok(typeof duration === "number" && duration > 0 && duration < 3, `${name}: ${duration}`);
          t.diagnostic("sound durations (s): " + decoded.list.map(([name, duration]) => `${name} ${duration}`).join(", "));
          await act("SyntaSound.setEnabled(true); SyntaSound.play('answer-correct'); SyntaSound.play('achievement-unlocked'); SyntaSound.play('xp-gained'); new Promise(r => setTimeout(r, 600))");
          assert.deepEqual(await sounds(), ["achievement-unlocked"], "simultaneous rewards: only the highest priority sound");
          let played = await plays();
          assert.deepEqual(played.map(p => [p.file, p.state]), [["achievement-unlocked.mp3", "playing"]], JSON.stringify(played));
          assert.ok(played[0].t > 0, "the sound actually advances " + JSON.stringify(played));
          await act("SyntaSound.play('answer-correct'); new Promise(r => setTimeout(r, 300))");
          assert.deepEqual(await sounds(), ["achievement-unlocked"], "a lower sound never interrupts a playing higher one");
          assert.equal((await plays()).length, 1);
          await act("SyntaSound.setEnabled(false)");
          assert.equal(await evaluate("window.__audio.every(a => a.paused)"), true, "muting stops a sound in progress");
          await act("SyntaSound.setEnabled(true)");

          // Phones: compact header, nothing overflows, targets ≥ 44 px, popover inside the screen.
          for (const width of [375, 320]) {
            await visit(amine, "/app/profile", width);
            await waitFor(filled, "header numbers " + width);
            const box = JSON.parse(await evaluate(`JSON.stringify((() => {
              const r = id => document.getElementById(id).getBoundingClientRect();
              const hamburger = document.querySelector('.mobile-menu-toggle').getBoundingClientRect();
              const items = ['hdrXpButton', 'hdrStreakButton'].map(r).concat([document.querySelector('.notification-icon').getBoundingClientRect(), document.querySelector('.profile-picture').getBoundingClientRect()]);
              return { overflow: document.documentElement.scrollWidth > innerWidth, left: Math.min(...items.map(b => b.left)), right: Math.max(...items.map(b => b.right)),
                hamburger: hamburger.right, minHeight: Math.min(r('hdrXpButton').height, r('hdrStreakButton').height) };
            })())`));
            assert.equal(box.overflow, false, `${width}: no horizontal overflow`);
            assert.ok(box.right <= width && box.left >= box.hamburger, `${width}: header items fit beside the menu button ${JSON.stringify(box)}`);
            assert.ok(box.minHeight >= 44, `${width}: touch targets ≥ 44 px`);
            await shot(`phase3d-header_${width}.png`);
            await evaluate("document.getElementById('hdrStreakButton').click()");
            await waitFor("document.getElementById('hdrStreakPopover').classList.contains('active')", "mobile streak popover");
            const pop = JSON.parse(await evaluate("JSON.stringify(document.getElementById('hdrStreakPopover').getBoundingClientRect())"));
            assert.ok(pop.left >= 0 && pop.right <= width, `${width}: popover inside the screen`);
            await shot(`phase3d-streak-popover_${width}.png`);
            // Profile menu on a phone: the progression row stays inside the card and the screen.
            await evaluate("document.querySelector('.profile-picture').click()");
            await waitFor("document.getElementById('profileDropdown').classList.contains('active') && document.querySelector('#profileDropdown [data-xp-level]').textContent !== 'Niveau …'", "mobile profile menu");
            const card = JSON.parse(await evaluate(`JSON.stringify((() => {
              const head = document.querySelector('#profileDropdown .profile-menu__head').getBoundingClientRect(), row = document.querySelector('#profileDropdown [data-xp-menu]').getBoundingClientRect();
              return { inside: row.left >= head.left && row.right <= head.right && row.bottom <= head.bottom, onScreen: row.left >= 0 && row.right <= innerWidth, tall: row.height >= 44 };
            })())`));
            assert.deepEqual(card, { inside: true, onScreen: true, tall: true }, `${width}: progression row in the card`);
            await shot(`profile-menu-progression_${width}.png`);
            await evaluate("document.querySelector('.profile-picture').click()");
          }

          // Live update after a learning action, without a reload; the first day of a brand-new student.
          await visit(hiba, "/app/profile");
          await waitFor(filled, "hiba header");
          assert.equal(await evaluate("document.querySelector('[data-streak-current]').textContent"), "0");
          await evaluate("window.__marker = 'same-page'");
          assert.deepEqual(await sounds(), [], "no sound on page load");
          await evaluate("window.__floats = []; new MutationObserver(list => list.forEach(m => m.addedNodes.forEach(n => n.classList?.contains('xp-float') && __floats.push(n.className + ' ' + n.textContent)))).observe(document.body, { childList: true })");
          await act(`(async () => {
            const post = (url, body) => fetch(url, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
            const start = await post('/api/learning/attempts', { activityId: ${JSON.stringify(exercises[0])}, programmeId: ${JSON.stringify(programme)} });
            const result = await post('/api/learning/attempts/' + start.attemptId + '/submit', { response: { answer: 'a' } });
            window.SyntaXP.reward(result.xp);
          })()`);
          await waitFor("document.querySelector('[data-streak-current]').textContent === '1' && document.querySelector('#hdrXpButton [data-xp-total]').textContent !== '0'", "header updated after the action");
          assert.equal(await evaluate("window.__marker"), "same-page", "no reload");
          assert.match(await evaluate("document.querySelector('#hdrStreakButton img').src"), /streak-warm-64\.webp$/);
          await waitFor("__floats.length >= 2", "XP and flame rise from the header");
          assert.match(await evaluate("__floats.join('|')"), /xp-float--xp.*\+\d+ XP.*\|.*xp-float--streak.*1|xp-float--streak.*1.*\|.*xp-float--xp.*\+\d+ XP/);
          assert.equal(await evaluate("!!document.querySelector('.xp-toast--xp')"), false, "no XP toast any more");
          await waitFor("window.__sounds.includes('streak-extended')", "streak sound after the action");
          await evaluate("new Promise(r => setTimeout(r, 400))");
          const afterAction = await sounds();
          assert.ok(afterAction.length <= 2 && new Set(afterAction).size === afterAction.length, JSON.stringify(afterAction));
          const actionPlays = await plays();
          assert.ok(actionPlays.some(p => p.file === "streak-extended.mp3" && p.state === "playing" && p.t > 0), "real playback after the action " + JSON.stringify(actionPlays));
          assert.equal(await overlapping(), false, "never two sounds at once");

          // Unseen success at page load (nour): the centered card, without sound, then never again.
          await visit(nour, "/app/profile");
          await waitFor("!!document.querySelector('.xp-cel')", "celebration");
          assert.match(await evaluate("document.querySelector('.xp-cel__art img').src"), /achievement-first-code-320\.webp$/);
          assert.deepEqual(JSON.parse(await evaluate("JSON.stringify(['.xp-cel__kicker', '.xp-cel__title'].map(s => document.querySelector(s).textContent))")), ["Nouveau succès personnel", "Premier code"]);
          assert.equal(await evaluate("document.activeElement === document.querySelector('.xp-cel__go') && document.querySelector('.xp-cel__card').getAttribute('aria-modal')"), "true");
          assert.equal(await evaluate("!!document.querySelector('.xp-toast')"), false, "no bottom toast");
          await evaluate("new Promise(r => setTimeout(r, 300))");
          assert.deepEqual(await sounds(), [], "no sound for a celebration found on page load");
          assert.deepEqual(await plays(), [], "no playback on page load");
          await shot("phase3d-first-code-celebration_1280.png");
          await command("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
          await waitFor("!document.querySelector('.xp-cel')", "Escape closes the celebration");
          await new Promise(r => setTimeout(r, 400));
          assert.equal((await earned(nour))[0].seen_at !== null, true, "seen once shown");
          await visit(nour, "/app/profile");
          await new Promise(r => setTimeout(r, 1200));
          assert.equal(await evaluate("!!document.querySelector('.xp-cel')"), false, "never replayed");

          // Immediate First Code inside Code Pratique: CSS Focus Mode (desktop), then native fullscreen (phone).
          // The submit is the one code-challenges.js sends after the browser tests pass, followed by its refresh.
          const passInPage = `(async () => {
            const post = (url, body) => fetch(url, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
            const start = await post('/api/learning/attempts', { activityId: ${JSON.stringify(challenge)}, programmeId: ${JSON.stringify(programme)} });
            const data = await post('/api/learning/attempts/' + start.attemptId + '/submit', { response: { code: pyEditor.getValue(), results: start.activity.content.tests.map(() => ({ passed: true })) } });
            if (data.isCorrect) window.SyntaXP.refresh({ fromAction: true });
          })()`;
          const editorMark = () => evaluate("JSON.stringify({ value: pyEditor.getValue(), cursor: pyEditor.getCursor(), undo: pyEditor.historySize().undo })");
          const prepareEditor = async () => {
            await waitFor("typeof pyEditor !== 'undefined' && !!pyEditor && !!document.querySelector('.CodeMirror') && !!window.SyntaXP", "Code Pratique ready", 30000);
            await evaluate("new Promise(r => setTimeout(r, 400))"); // the page puts the cursor at 0:0 50 ms after boot
            await evaluate("pyEditor.setValue('n = 3\\nprint(n * 2)'); pyEditor.replaceRange('# mon code\\n', { line: 0, ch: 0 }); pyEditor.setCursor({ line: 2, ch: 4 }); pyEditor.focus()");
          };
          const coversScreen = "(() => { const hit = document.elementFromPoint(innerWidth / 2, innerHeight / 2); return !!hit?.closest('.xp-cel'); })()";

          await visit(hiba, "/app/code-pratique");
          await prepareEditor();
          const markBefore = await editorMark();
          await evaluate("window.syntaWorkspace.enterFocus()"); // untrusted: the CSS (immersive) Focus Mode
          await waitFor("document.documentElement.classList.contains('cp-focus')", "CSS focus");
          await act(passInPage);
          await waitFor("!!document.querySelector('.xp-cel')", "First Code in Focus Mode");
          assert.equal(await evaluate(coversScreen), true, "visible above the workspace");
          assert.equal(await evaluate("document.querySelector('.xp-cel__title').textContent"), "Premier code");
          await evaluate("new Promise(r => setTimeout(r, 600))");
          assert.deepEqual(await sounds(), ["achievement-unlocked"], "one special sound, after the action");
          played = await plays();
          assert.deepEqual(played.map(p => [p.file, p.state]), [["achievement-unlocked.mp3", "playing"]], "played in Focus Mode " + JSON.stringify(played));
          assert.ok(played[0].t > 0, "the success sound advances " + JSON.stringify(played));
          await shot("phase3d-first-code-focus_1280.png");
          await command("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
          await waitFor("!document.querySelector('.xp-cel')", "closed");
          assert.equal(await evaluate("document.documentElement.classList.contains('cp-focus')"), true, "Escape closed the celebration only, Focus Mode stays");
          assert.equal(await editorMark(), markBefore, "code, cursor and undo history kept");
          assert.equal(await evaluate("pyEditor.hasFocus()"), true, "focus back in the editor");
          assert.equal(await evaluate("pyEditor.undo(), pyEditor.getValue()"), "n = 3\nprint(n * 2)", "undo still works");
          // Duplicate reward: passing again unlocks nothing new, so no card and no sound.
          await act(passInPage);
          await evaluate("new Promise(r => setTimeout(r, 1200))");
          assert.equal(await evaluate("!!document.querySelector('.xp-cel')"), false, "no second card");
          assert.deepEqual(await sounds(), ["achievement-unlocked"], "no sound for a duplicate reward");
          assert.equal((await plays()).length, 1);

          await visit(rania, "/app/code-pratique", 375);
          await prepareEditor();
          const markPhone = await editorMark();
          await evaluate(`(() => {
            let current = null;
            Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => current });
            document.documentElement.requestFullscreen = function () { current = this; setTimeout(() => document.dispatchEvent(new Event('fullscreenchange'))); return Promise.resolve(); };
            document.exitFullscreen = function () { current = null; document.dispatchEvent(new Event('fullscreenchange')); return Promise.resolve(); };
          })()`);
          await evaluate("document.querySelector('.cp-focus-btn').click()");
          await waitFor("document.documentElement.classList.contains('cp-focus') && window.syntaWorkspace.state().nativeFocus && document.fullscreenElement === document.documentElement", "native focus");
          assert.notEqual(await evaluate("new Audio().canPlayType('audio/mpeg')"), "", "MP3 on the mobile profile");
          await act(passInPage);
          await waitFor("!!document.querySelector('.xp-cel')", "First Code in native fullscreen");
          await waitFor("(window.__plays || []).some(p => p.file === 'achievement-unlocked.mp3' && p.state === 'playing' && p.t > 0)", "success sound played on the phone, in fullscreen");
          assert.equal(await overlapping(), false);
          assert.equal(await evaluate("document.documentElement.contains(document.querySelector('.xp-cel')) && " + coversScreen), true, "inside the fullscreen element, on screen");
          await evaluate("new Promise(r => setTimeout(r, 300))");
          assert.equal(await evaluate("[...document.querySelectorAll('.xp-toast')].some(n => n.getClientRects().length)"), false, "no note stacked with the card");
          const card = JSON.parse(await evaluate("JSON.stringify(document.querySelector('.xp-cel__card').getBoundingClientRect())"));
          assert.ok(card.left >= 0 && card.right <= 375 && card.top >= 0 && card.bottom <= 720, `card fits the phone ${JSON.stringify(card)}`);
          assert.ok(JSON.parse(await evaluate("JSON.stringify(document.querySelector('.xp-cel__go').getBoundingClientRect().height)")) >= 44, "Continuer ≥ 44 px");
          await shot("phase3d-first-code-native_375.png");
          await evaluate("document.querySelector('.xp-cel__go').click()");
          await waitFor("!document.querySelector('.xp-cel')", "Continuer closes");
          assert.equal(await evaluate("document.documentElement.classList.contains('cp-focus') && document.fullscreenElement === document.documentElement"), true, "still in fullscreen");
          assert.equal(await editorMark(), markPhone, "editor state kept on the phone");
          await evaluate("delete document.fullscreenElement; delete document.documentElement.requestFullscreen; delete document.exitFullscreen");

          // « Mes succès »: badge gallery, details in a dialog that Android Back closes.
          await visit(amine, "/app/succes");
          await waitFor("document.querySelectorAll('.ach-card').length === 7", "collection");
          assert.equal(await evaluate("document.querySelectorAll('.ach-card.is-earned').length"), 4);
          assert.equal(await evaluate("getComputedStyle(document.querySelector('.ach-card.is-locked .ach-card__art')).filter.includes('grayscale')"), true);
          assert.equal(await evaluate("[...document.querySelectorAll('.ach-detail')].every(d => d.hidden)"), true, "details stay out of the grid");
          await shot("phase3d-collection_1280.png");
          await evaluate("document.querySelector('.ach-card.is-earned .ach-card__open').click()");
          await waitFor("document.getElementById('achDialog').open", "details dialog");
          assert.match(await evaluate("document.getElementById('achDialog').textContent"), /Pour l’obtenir[\s\S]*Obtenu le[\s\S]*Validé par le serveur Synta/);
          assert.equal(await evaluate("document.getElementById('achDialogTitle')?.textContent.length > 0"), true, "dialog named by the badge title");
          await shot("phase3d-collection-detail_1280.png");
          await command("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
          await waitFor("!document.getElementById('achDialog').open", "Escape closes the details");
          await visit(amine, "/app/succes", 375);
          await waitFor("document.querySelectorAll('.ach-card').length === 7", "collection 375");
          assert.equal(await evaluate("document.documentElement.scrollWidth > innerWidth"), false);
          assert.ok(JSON.parse(await evaluate("JSON.stringify(Math.min(...[...document.querySelectorAll('.ach-card__open')].map(b => b.getBoundingClientRect().height)))")) >= 44);
          await shot("phase3d-collection_375.png");
          await evaluate("document.querySelector('.ach-card.is-locked .ach-card__open').click()");
          await waitFor("document.getElementById('achDialog').open", "details on the phone");
          await shot("phase3d-collection-detail_375.png");
          await evaluate("history.back()");
          await waitFor("!document.getElementById('achDialog').open", "Back closes the details");
          assert.match(await evaluate("location.pathname"), /\/app\/succes$/, "Back did not leave the page");
          assert.deepEqual(errors.filter(error => !/favicon|fonts\.googleapis|cdnjs|socket|live\/upcoming|ERR_|net::/i.test(String(error))), []);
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
