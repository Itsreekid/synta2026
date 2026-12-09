// Launch XP economy (migration database/migrations/202612100001_xp_economy_launch.sql, promoted 2026-12-09) on disposable
// PostgreSQL, through the real routes. Covers: the new curve XP(L) = (L − 1)(L + 23) and rank boundaries; the migration
// applied by the production runner (scripts/migrate.js, its destructive-statement guard included): rollback on failure,
// recorded once, re-run safe, constraints, ranks/artwork keys unchanged; fair credit for existing students from reliable evidence only
// (ledger awards not reversed, « Sans faute » for the Quiz du jour) without celebration spam; live discovery bonuses
// (once per student, outside the daily caps, concurrency, lifetime maximum, class change, students who had no XP yet);
// the first completed Quiz du jour; no extra learning events, counters or learning days.
import assert from "node:assert/strict";
import test from "node:test";
import { createHash, randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { once } from "node:events";
import pg from "pg";
import { runMigrations } from "./migration-runner-fixture.js";
import { progressFor } from "../services/learning/xp.js";

const ECONOMY = "202612100001_xp_economy_launch.sql";
const XP = level => (level - 1) * (level + 23);
const RANKS = [["novice", 1], ["learner", 8], ["explorer", 16], ["achiever", 25], ["builder", 35],
  ["specialist", 46], ["expert", 56], ["master", 67], ["grandmaster", 79], ["legend", 92]];

test("launch curve: thresholds and rank boundaries", () => {
  const config = {
    levels: Array.from({ length: 100 }, (_, index) => ({ level: index + 1, threshold: XP(index + 1) })),
    ranks: RANKS.map(([key, first], index) => ({ position: index + 1, key, first_level: first, labels: { fr: key } })),
  };
  assert.deepEqual([1, 2, 5, 8, 11, 16, 25, 92, 100].map(XP), [0, 25, 112, 217, 340, 585, 1152, 10465, 12177]);
  for (let level = 2; level <= 100; level++) assert.equal(XP(level) - XP(level - 1), 2 * level + 21, "each level costs 2 XP more than the previous one");
  RANKS.forEach(([key, first], index) => {
    assert.equal(progressFor(XP(first), config).level, first);
    assert.equal(progressFor(XP(first), config).rank.key, key, `${key} starts at level ${first}`);
    if (index > 0) assert.equal(progressFor(XP(first) - 1, config).rank.key, RANKS[index - 1][0], `one XP short of ${key}`);
  });
  assert.equal(progressFor(XP(100) - 1, config).level, 99);
  assert.equal(progressFor(XP(100), config).level, 100);
  assert.equal(progressFor(XP(100), config).nextLevelAt, null);
  assert.equal(progressFor(10_000_000, config).level, 100);
});

test("launch XP economy through the real routes", { skip: !process.env.BUGI_QA_POSTGRES_PORT, timeout: 300000 }, async t => {
  const connection = { host: "127.0.0.1", port: Number(process.env.BUGI_QA_POSTGRES_PORT), user: "bugi_qa", password: "bugi-synthetic-local-only", ssl: false };
  const maintenance = new pg.Pool({ ...connection, database: "postgres" });
  const name = "xp_economy_" + randomUUID().replaceAll("-", "");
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
    // Promoted: replay production's order — everything before it first, then this migration through the runner (below).
    for (const file of (await readdir(new URL("migrations/", root))).sort()) if (file.endsWith(".sql") && file !== ECONOMY) files.set(file, await readFile(new URL("migrations/" + file, root), "utf8"));
    assert.equal((await runMigrations(db, files)).code, 0, "the inventory before the economy applies");
    const economySql = await readFile(new URL("migrations/" + ECONOMY, root), "utf8");    // Same checksum rule as backend/scripts/migrate.js (CRLF normalised): reported for the owner's approval.
    const economyChecksum = createHash("sha256").update(economySql.replace(/\r\n/g, "\n")).digest("hex");
    console.log(`[xp-economy] ${ECONOMY} sha256 ${economyChecksum}`);

    Object.assign(process.env, {
      DATABASE_URL: `postgresql://${connection.user}:${connection.password}@127.0.0.1:${connection.port}/${name}`, DB_SSL: "false",
      JWT_SECRET: "xp-economy-" + randomUUID(), CLOUDFLARE_ACCOUNT_ID: "0".repeat(32),
      R2_ACCESS_KEY: "synthetic", R2_SECRET_KEY: "synthetic", R2_BUCKET: "synthetic-xp-economy",
      LEARNING_STUDIO_ENABLED: "true", LEARNING_PRACTICE_ENABLED: "true", LEARNING_PILOT_USER_IDS: "",
      LEARNING_XP_ENABLED: "true", LEARNING_QUIZ_SERVER_GRADING: "false", LEARNING_LESSON_EVIDENCE: "false",
      LEARNING_PRACTICE_XP_ENABLED: "false", LEARNING_XP_ALL_STUDENTS: "true",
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

    const user = async (label, role = "user") => (await db.query(
      "INSERT INTO users(email,password_hash,name,phone,class,branch,role,email_verified) VALUES($1,'x',$2,'22000000',$3,$4,$5,true) RETURNING id",
      [`${label}@example.invalid`, label, role === "user" ? "3eme" : null, role === "user" ? "sciences" : null, role])).rows[0].id;
    const adminId = await user("admin", "admin");
    const [pioneer, climber, reversed, champion, newbie, capper, racer, quizzer, latecomer, maxer] =
      await Promise.all(["pioneer", "climber", "reversed", "champion", "newbie", "capper", "racer", "quizzer", "latecomer", "maxer"].map(label => user(label)));

    const app = express();
    app.use(cookieParser(), express.json({ limit: "3mb" }));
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
    const total = async who => Number((await db.query("SELECT COALESCE((SELECT total FROM user_xp_totals WHERE user_id = $1), 0) AS t", [who])).rows[0].t);
    const bonuses = async who => (await db.query(
      "SELECT rule_event_type AS type, amount FROM xp_ledger WHERE user_id = $1 AND kind = 'bonus' ORDER BY rule_event_type", [who])).rows.map(r => [r.type, r.amount]);
    const counter = async who => Number((await db.query("SELECT COALESCE(SUM(amount), 0) AS n FROM xp_period_counters WHERE user_id = $1 AND scope = 'global'", [who])).rows[0].n);
    const count = async (sql, params = []) => Number((await db.query(sql, params)).rows[0].n);
    const drift = () => count(`SELECT COUNT(*) AS n FROM user_xp_totals t
      WHERE t.total <> COALESCE((SELECT SUM(amount) FROM xp_ledger l WHERE l.user_id = t.user_id), 0)`);

    // Content: the committed pilot file (6 activities, several types) in a published programme.
    const programme = ok(await api(adminId, "POST", "/api/admin/learning/programmes", {
      slug: "3eme-sciences-info-pilote", title: "Informatique — 3ème Sciences (pilote)", kind: "academic", status: "published",
      audiences: [{ class: "3eme", branch: "sciences" }], levels: [],
    }), 201).id;
    const pilotFile = JSON.parse(await readFile(new URL("../../docs/learning-pilot/3eme-sciences-info-pilote.json", import.meta.url), "utf8"));
    ok(await api(adminId, "POST", "/api/admin/learning/import?dryRun=0", pilotFile));
    const byExternal = Object.fromEntries((await db.query("SELECT id, external_id FROM learning_activities")).rows.map(r => [r.external_id, r.id]));
    const external = Object.fromEntries(Object.entries(byExternal).map(([key, id]) => [id, key]));
    for (const id of Object.values(byExternal)) ok(await api(adminId, "POST", `/api/admin/learning/activities/${id}/publish`, {}));
    const RIGHT = {
      "pilote-3sc-info-001": { answer: "b" }, "pilote-3sc-info-002": { answer: false },
      "pilote-3sc-info-003": { pairs: { l1: "r1", l2: "r2", l3: "r3", l4: "r4" } }, "pilote-3sc-info-004": { blanks: ["if", "else"] },
      "pilote-3sc-info-005": { line: 3 }, "pilote-3sc-info-006": { output: "13" },
    };
    const WRONG = { "pilote-3sc-info-001": { answer: "a" }, "pilote-3sc-info-002": { answer: true }, "pilote-3sc-info-005": { line: 1 },
      "pilote-3sc-info-006": { output: "12" }, "pilote-3sc-info-004": { blanks: ["while", "else"] },
      "pilote-3sc-info-003": { pairs: { l1: "r2", l2: "r1", l3: "r3", l4: "r4" } } };
    const start = async (who, activityId) => ok(await api(who, "POST", "/api/learning/attempts", { activityId, programmeId: programme })).attemptId;
    const submit = async (who, attemptId, activityId, right = true) =>
      ok(await api(who, "POST", `/api/learning/attempts/${attemptId}/submit`, { response: (right ? RIGHT : WRONG)[external[activityId]] }));
    const solve = async (who, key, right = true) => submit(who, await start(who, byExternal[key]), byExternal[key], right);
    // A verified event of another kind, through the same award function the mini-défi and video routes use.
    const direct = async (who, eventType) => {
      const client = await db.connect();
      try {
        await client.query("BEGIN");
        const { rows: [event] } = await client.query(
          "INSERT INTO learning_events (user_id, event_type, source_type, source_id, dedupe_key, verification, metadata) VALUES ($1,$2,'lesson',$3,$4,'server','{}') RETURNING id",
          [who, eventType, randomUUID(), `${eventType}:${randomUUID()}`]);
        const result = await xp.awardForEvent(client, { userId: who, eventId: event.id, eventType, metadata: {} });
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        throw error;
      } finally { client.release(); }
    };
    const reason = "Réglage du jeu d'essai de l'économie XP";
    const setTotal = async (who, value) => { const delta = value - await total(who); if (delta) await xp.adjustXp(db, adminId, who, { amount: delta, reason }); };

    let before;
    await t.test("before the migration: no bonus, current curve; existing history is set up", async () => {
      const first = await solve(pioneer, "pilote-3sc-info-001");
      assert.ok(first.xp.awarded > 0);
      assert.equal(first.xp.bonus, undefined, "no discovery bonus before the migration");
      await direct(pioneer, "lesson.completed");
      await direct(pioneer, "quiz.passed");
      await setTotal(pioneer, 100); // old curve: level 4
      await solve(climber, "pilote-3sc-info-002");
      await setTotal(climber, 197); // old curve: level 6 (« Apprentissage rapide » already earned)
      await solve(reversed, "pilote-3sc-info-001");
      const { rows: [award] } = await db.query("SELECT id FROM xp_ledger WHERE user_id = $1 AND kind = 'award'", [reversed]);
      await xp.reverseXp(db, adminId, award.id, { reason });
      await db.query("INSERT INTO user_achievements (user_id, achievement_key, verification, seen_at) VALUES ($1, 'top_performer', 'server', NOW())", [champion]);
      // A student whose first solve happened while XP was not yet open to all students.
      process.env.LEARNING_XP_ALL_STUDENTS = "false";
      const silent = await solve(latecomer, "pilote-3sc-info-001");
      assert.equal(silent.xp, undefined);
      process.env.LEARNING_XP_ALL_STUDENTS = "true";
      for (const who of [pioneer, climber]) {
        const summary = ok(await api(who, "GET", "/api/learning/xp/summary"));
        ok(await api(who, "POST", "/api/learning/xp/celebrated", { level: summary.progress.level }));
      }
      assert.equal(ok(await api(pioneer, "GET", "/api/learning/xp/summary")).progress.level, 4);
      assert.equal(ok(await api(climber, "GET", "/api/learning/xp/summary")).progress.level, 6);
      before = {
        ranks: (await db.query("SELECT position, key, labels FROM xp_ranks ORDER BY position")).rows,
        events: await count("SELECT COUNT(*) AS n FROM learning_events"),
        counters: await count("SELECT COALESCE(SUM(amount), 0) AS n FROM xp_period_counters"),
        days: await count("SELECT COUNT(*) AS n FROM learning_days"),
      };
    });

    await t.test("migration through the production runner: rollback on failure, then applied once, re-run safe", async () => {
      const withEconomy = new Map([...files, [ECONOMY, economySql]]);
      const snapshot = async () => ({
        levels: (await db.query("SELECT level, threshold FROM xp_levels ORDER BY level")).rows,
        ranks: (await db.query("SELECT key, first_level FROM xp_ranks ORDER BY position")).rows,
        ledger: (await db.query("SELECT id, kind, amount FROM xp_ledger ORDER BY id")).rows,
        totals: (await db.query("SELECT user_id, total, celebrated_level FROM user_xp_totals ORDER BY user_id")).rows,
        settings: (await db.query("SELECT key FROM xp_settings ORDER BY key")).rows,
        kindCheck: (await db.query("SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'xp_ledger_kind_check'")).rows,
      });
      const untouched = await snapshot();
      assert.ok(untouched.levels.length === 100 && untouched.levels.every(row => row.threshold === 25 * (row.level - 1) + 2 * (row.level - 1) * (row.level - 2)),
        "production-equivalent start: the 202612070001 seed curve");
      // A failure late in the file (the history credit, after the ledger, level and rank changes) rolls everything back.
      await db.query(`CREATE FUNCTION economy_test_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'simulated failure'; END $$;
        CREATE TRIGGER economy_test_fail BEFORE INSERT ON xp_ledger FOR EACH ROW WHEN (NEW.kind = 'bonus') EXECUTE FUNCTION economy_test_fail();`);
      const failed = await runMigrations(db, withEconomy);
      await db.query("DROP TRIGGER economy_test_fail ON xp_ledger; DROP FUNCTION economy_test_fail();");
      assert.equal(failed.code, 1, "the runner stops on the failure");
      assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM schema_migrations WHERE filename = $1", [ECONOMY])).rows[0].n, 0, "not recorded");
      assert.deepEqual(await snapshot(), untouched, "nothing of the migration remains after the rollback");
      // The real run: passes the runner's destructive-statement guard, applies once and records the checksum.
      const applied = await runMigrations(db, withEconomy);
      assert.equal(applied.code, 0, applied.logs.join("\n"));
      assert.ok(applied.logs.includes(`[migrate] applied: ${ECONOMY}`), applied.logs.join("\n"));
      const { rows: [recorded] } = await db.query("SELECT checksum FROM schema_migrations WHERE filename = $1", [ECONOMY]);
      assert.equal(recorded.checksum, economyChecksum);
      const ledgerAfterFirst = (await db.query("SELECT user_id, kind, amount, dedupe_key FROM xp_ledger ORDER BY id")).rows;
      const totalsAfterFirst = (await db.query("SELECT user_id, total, celebrated_level FROM user_xp_totals ORDER BY user_id")).rows;
      const again = await runMigrations(db, withEconomy); // the next deploy
      assert.equal(again.code, 0);
      assert.ok(again.logs.includes(`[migrate] already applied: ${ECONOMY}`));
      await db.query(economySql); // even executed twice by hand, the SQL itself changes nothing more
      assert.deepEqual((await db.query("SELECT user_id, kind, amount, dedupe_key FROM xp_ledger ORDER BY id")).rows, ledgerAfterFirst);
      assert.deepEqual((await db.query("SELECT user_id, total, celebrated_level FROM user_xp_totals ORDER BY user_id")).rows, totalsAfterFirst);
      xp.invalidateXpConfig();
      const levels = (await db.query("SELECT level, threshold FROM xp_levels ORDER BY level")).rows;
      assert.equal(levels.length, 100);
      assert.ok(levels.every(row => row.threshold === XP(row.level)), "XP(L) = (L − 1)(L + 23)");
      const ranks = (await db.query("SELECT position, key, first_level, labels FROM xp_ranks ORDER BY position")).rows;
      assert.deepEqual(ranks.map(r => [r.key, r.first_level]), RANKS);
      assert.deepEqual(ranks.map(({ position, key, labels }) => ({ position, key, labels })), before.ranks, "keys (artwork) and labels unchanged");
      // The new kind is narrow: a bonus has no event, no admin, and its dedupe key matches its type.
      await assert.rejects(db.query("INSERT INTO xp_ledger (user_id, kind, amount, rule_event_type, dedupe_key) VALUES ($1, 'bonus', 5, 'discovery.first_video', 'discovery:other')", [newbie]), /bonus_shape/);
      await assert.rejects(db.query("INSERT INTO xp_ledger (user_id, kind, amount, rule_event_type, dedupe_key) VALUES ($1, 'bonus', -5, 'discovery.first_video', 'discovery:first_video')", [newbie]), /check/);
      await assert.rejects(db.query("INSERT INTO xp_ledger (user_id, kind, amount, dedupe_key) VALUES ($1, 'adjustment', 5, 'x:1')", [newbie]), /admin_shape/, "adjustments still need an admin and a reason");
    });

    await t.test("existing students: fair credit from evidence, no celebration, nothing else touched", async () => {
      assert.deepEqual(await bonuses(pioneer), [["discovery.first_practice", 20], ["discovery.first_quiz", 15], ["discovery.first_video", 15]]);
      assert.deepEqual(await bonuses(climber), [["discovery.first_practice", 20]]);
      assert.deepEqual(await bonuses(reversed), [], "a reversed award is not evidence");
      assert.deepEqual(await bonuses(champion), [["discovery.daily_quiz", 30]], "« Sans faute » proves a completed Quiz du jour");
      assert.deepEqual(await bonuses(latecomer), [], "no XP-era evidence yet: credited at the first rewarded solve");
      assert.deepEqual(await bonuses(newbie), []);
      assert.equal(await total(pioneer), 150);
      assert.equal(await total(climber), 217);
      assert.equal(await total(champion), 30);
      assert.equal(await drift(), 0, "every total equals its ledger");
      assert.equal(await count("SELECT COUNT(*) AS n FROM learning_events"), before.events, "no learning event created");
      assert.equal(await count("SELECT COALESCE(SUM(amount), 0) AS n FROM xp_period_counters"), before.counters, "daily counters untouched");
      assert.equal(await count("SELECT COUNT(*) AS n FROM learning_days"), before.days, "no streak day created");
      // Levels rose (4 → 6, 6 → 8 with a new rank, 1 → 2) without any level or rank note, and the history
      // reconciliation stores « Apprentissage rapide » as already seen.
      const pioneerSummary = ok(await api(pioneer, "GET", "/api/learning/xp/summary"));
      assert.deepEqual([pioneerSummary.progress.level, pioneerSummary.celebrate], [6, null]);
      assert.deepEqual(pioneerSummary.achievements.celebrate, [], "no achievement popup from the rebalance");
      assert.deepEqual((await db.query("SELECT achievement_key, seen_at IS NOT NULL AS seen FROM user_achievements WHERE user_id = $1", [pioneer])).rows,
        [{ achievement_key: "fast_learner", seen: true }]);
      assert.equal((await db.query("SELECT reconciled_version FROM learning_progress_state WHERE user_id = $1", [pioneer])).rows[0].reconciled_version, 2);
      const climberSummary = ok(await api(climber, "GET", "/api/learning/xp/summary"));
      assert.deepEqual([climberSummary.progress.level, climberSummary.progress.rank.key, climberSummary.celebrate], [8, "learner", null]);
      assert.equal(ok(await api(champion, "GET", "/api/learning/xp/summary")).celebrate, null);
      const history = ok(await api(pioneer, "GET", "/api/learning/xp/history")).entries.map(e => e.label);
      assert.ok(history.includes("Bonus découverte : premier exercice réussi") && history.includes("Bonus découverte : premier mini-défi réussi"), JSON.stringify(history));
    });

    await t.test("live: once per student, with the first reward of its kind, shown as one « +N XP »", async () => {
      const first = await solve(newbie, "pilote-3sc-info-001");
      assert.equal(first.xp.bonus, 20);
      assert.equal(first.xp.awarded, first.xp.bonus + (await count("SELECT amount AS n FROM xp_ledger WHERE user_id = $1 AND kind = 'award'", [newbie])));
      assert.equal(first.xp.today.earned, await counter(newbie), "today's capped amount excludes the bonus");
      const second = await solve(newbie, "pilote-3sc-info-002");
      assert.equal(second.xp.bonus, undefined);
      const video = await direct(newbie, "lesson.completed");
      assert.deepEqual([video.bonus, video.awarded], [15, 10 + 15]);
      assert.equal((await direct(newbie, "lesson.completed")).bonus, undefined, "the second video: normal XP only");
      // Changing class or subscription never resets a bonus (lifetime, keyed on the student only).
      await db.query("UPDATE users SET class = 'bac', branch = 'informatique' WHERE id = $1", [newbie]);
      assert.equal((await direct(newbie, "activity.solved")).bonus, undefined);
      await db.query("UPDATE users SET class = '3eme', branch = 'sciences' WHERE id = $1", [newbie]);
      assert.deepEqual(await bonuses(newbie), [["discovery.first_practice", 20], ["discovery.first_video", 15]]);
      // The latecomer's first rewarded solve brings the bonus it never had.
      const late = await solve(latecomer, "pilote-3sc-info-002");
      assert.equal(late.xp.bonus, 20);
      assert.equal(await drift(), 0);
    });

    await t.test("daily caps: a capped day still gives the one-time bonus, which never uses the cap", async () => {
      await db.query(`INSERT INTO xp_period_counters (user_id, scope, period_key, amount)
        VALUES ($1, 'global', (NOW() AT TIME ZONE 'Africa/Tunis')::date, 150)`, [capper]);
      const capped = await solve(capper, "pilote-3sc-info-001");
      assert.deepEqual([capped.xp.status, capped.xp.awarded, capped.xp.bonus], ["partial", 20, 20], "the award is capped, the bonus is not");
      assert.equal(capped.xp.message, xp.CAP_MESSAGE);
      assert.deepEqual(capped.xp.today, { earned: 150, cap: 150, reached: true });
      assert.equal(await counter(capper), 150, "the bonus is not counted in the day");
      assert.equal(await total(capper), 20);
      assert.equal((await solve(capper, "pilote-3sc-info-002")).xp.status, "capped", "later answers: capped as before");
    });

    await t.test("concurrency: parallel first solves give exactly one bonus", async () => {
      const keys = ["pilote-3sc-info-001", "pilote-3sc-info-002", "pilote-3sc-info-005"];
      const attempts = [];
      for (const key of keys) attempts.push([await start(racer, byExternal[key]), byExternal[key]]);
      const results = await Promise.all(attempts.map(([attempt, activity]) => submit(racer, attempt, activity)));
      assert.equal(results.filter(r => r.xp?.bonus === 20).length, 1, JSON.stringify(results.map(r => r.xp)));
      assert.deepEqual(await bonuses(racer), [["discovery.first_practice", 20]]);
      assert.equal(await drift(), 0);
    });

    await t.test("lifetime maximum: bonuses never exceed it, even when amounts are edited", async () => {
      const original = (await db.query("SELECT value FROM xp_settings WHERE key = 'discovery_bonuses'")).rows[0].value;
      assert.deepEqual(original, { first_practice: 20, first_video: 15, first_quiz: 15, daily_quiz: 30, lifetime_max: 80 });
      await db.query("UPDATE xp_settings SET value = $1 WHERE key = 'discovery_bonuses'", [JSON.stringify({ ...original, first_practice: 70 })]);
      xp.invalidateXpConfig();
      try {
        assert.equal((await solve(maxer, "pilote-3sc-info-001")).xp.bonus, 70);
        assert.equal((await direct(maxer, "lesson.completed")).bonus, 10, "only 10 left under the lifetime maximum of 80");
        assert.equal((await direct(maxer, "quiz.passed")).bonus, undefined, "nothing left");
        assert.equal(await count("SELECT SUM(amount) AS n FROM xp_ledger WHERE user_id = $1 AND kind = 'bonus'", [maxer]), 80);
      } finally {
        await db.query("UPDATE xp_settings SET value = $1 WHERE key = 'discovery_bonuses'", [JSON.stringify(original)]);
        xp.invalidateXpConfig();
      }
    });

    await t.test("Quiz du jour: the completing answer carries the one-time bonus, even when it is wrong", async () => {
      const quiz = ok(await api(quizzer, "GET", "/api/learning/hub")).dailyQuiz;
      assert.ok(quiz.count >= 3);
      const responses = [];
      for (const [index, step] of quiz.items.entries()) {
        const last = index === quiz.items.length - 1;
        responses.push(await submit(quizzer, await start(quizzer, step.activityId), step.activityId, !last));
      }
      const last = responses.at(-1);
      assert.equal(last.isCorrect, false);
      assert.deepEqual([last.xp.awarded, last.xp.bonus, last.xp.label], [30, 30, "Bonus découverte : premier Quiz du jour terminé"]);
      assert.equal(responses[0].xp.bonus, 20, "the first correct answer brought « premier exercice »");
      assert.deepEqual(await bonuses(quizzer), [["discovery.daily_quiz", 30], ["discovery.first_practice", 20]]);
      assert.equal(ok(await api(quizzer, "GET", "/api/learning/hub")).dailyQuiz.status, "completed");
      const again = await submit(quizzer, await start(quizzer, quiz.items.at(-1).activityId), quiz.items.at(-1).activityId, false);
      assert.equal(again.xp, undefined, "completed already: no second bonus");
      assert.equal(await count("SELECT COUNT(*) AS n FROM learning_events WHERE user_id = $1", [quizzer]), quiz.items.length - 1, "one event per solved activity, none for bonuses");
      assert.equal(await count("SELECT COUNT(*) AS n FROM learning_days WHERE user_id = $1", [quizzer]), 1);
      assert.equal(await drift(), 0);
    });

    await t.test("mini-défi through the real routes: first pass +15 + 15 discovery, another +15, a repeat nothing; graded in the browser, no XP", async () => {
      const student = await user("minidefi");
      const course = (await db.query("INSERT INTO courses(title,description,is_published,price) VALUES('Python','d',true,30) RETURNING id")).rows[0].id;
      const module = (await db.query("INSERT INTO modules(course_id,title) VALUES($1,'Chapitre 1') RETURNING id", [course])).rows[0].id;
      await db.query("INSERT INTO course_modules(course_id,module_id) VALUES($1,$2)", [course, module]);
      const QUESTIONS = [
        { type: "multiple_choice", text: "Affiche ?", options: ["print", "input"], answer: "print" },
        { type: "multiple_choice", text: "Lit ?", options: ["print", "input"], answer: "input" },
        { type: "multiple_choice", text: "Boucle ?", options: ["for", "if"], answer: "for" },
      ];
      const quizLesson = async title => (await db.query("INSERT INTO lessons(module_id,title,type,content) VALUES($1,$2,'quiz',$3) RETURNING id",
        [module, title, JSON.stringify({ version: 1, questions: QUESTIONS, timeLimitSeconds: 60 })])).rows[0].id;
      const [first, second] = [await quizLesson("Mini-défi 1"), await quizLesson("Mini-défi 2")];
      await db.query("INSERT INTO enrollments(user_id,course_id,amount_paid) VALUES($1,$2,30)", [student, course]);
      const play = async (lessonId, responses) => {
        const attempt = ok(await api(student, "POST", "/api/learning/lesson-quiz/attempts", { lessonId }));
        for (const [index, response] of responses.entries()) ok(await api(student, "POST", `/api/learning/lesson-quiz/attempts/${attempt.attemptId}/answers`, { index, response }));
        return ok(await api(student, "POST", `/api/learning/lesson-quiz/attempts/${attempt.attemptId}/finish`, {}));
      };
      process.env.LEARNING_QUIZ_SERVER_GRADING = "true";
      try {
        const pass = await play(first, ["print", "print", "for"]); // 2 of 3
        assert.deepEqual([pass.correct, pass.passed, pass.firstPass, pass.xp?.awarded, pass.xp?.bonus], [2, true, true, 30, 15], JSON.stringify(pass));
        assert.deepEqual(await bonuses(student), [["discovery.first_quiz", 15]]);
        assert.equal(await total(student), 30);
        const other = await play(second, ["print", "input", "for"]);
        assert.deepEqual([other.firstPass, other.xp?.awarded, other.xp?.bonus], [true, 15, undefined]);
        const repeat = await play(first, ["print", "input", "for"]);
        assert.deepEqual([repeat.passed, repeat.firstPass, repeat.xp], [true, false, undefined], "no duplicate XP");
        assert.equal(await total(student), 45);
        const summary = ok(await api(student, "GET", "/api/learning/xp/summary"));
        assert.equal(summary.progress.total, 45, "the header summary reads the same total");
        assert.equal(await drift(), 0);
      } finally { process.env.LEARNING_QUIZ_SERVER_GRADING = "false"; }
      // Server grading off: the Mini-défi routes are closed, so the browser grades the quiz and no XP can exist.
      assert.equal((await api(student, "POST", "/api/learning/lesson-quiz/attempts", { lessonId: second })).status, 404);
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
