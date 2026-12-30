// GET /api/courses with every live feature on and a realistic volume (2026-12-30: the page timed out for all students).
// PostgreSQL compiles a query (JIT) above an estimated cost of 100 000, which takes seconds on a query this long.
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import pg from "pg";
import { runMigrations } from "./migration-runner-fixture.js";

test("the catalogue query stays light, and counts what the access rules say", { skip: !process.env.BUGI_QA_POSTGRES_PORT, timeout: 120000 }, async () => {
  const connection = { host: "127.0.0.1", port: Number(process.env.BUGI_QA_POSTGRES_PORT), user: "bugi_qa", password: "bugi-synthetic-local-only", ssl: false };
  const maintenance = new pg.Pool({ ...connection, database: "postgres" });
  const name = "catalog_cost_" + randomUUID().replaceAll("-", "");
  const root = new URL("../../database/", import.meta.url);
  await maintenance.query(`CREATE DATABASE "${name}"`);
  const db = new pg.Pool({ ...connection, database: name });
  let pool;
  try {
    await db.query(await readFile(new URL("schema_postgres.sql", root), "utf8"));
    const files = new Map();
    for (const file of (await readdir(new URL("migrations/", root))).sort()) if (file.endsWith(".sql")) files.set(file, await readFile(new URL("migrations/" + file, root), "utf8"));
    assert.equal((await runMigrations(db, files)).code, 0);
    const ids = async (sql, params) => (await db.query(sql, params)).rows.map(row => row.id);
    const users = await ids("INSERT INTO users(email,password_hash,name,phone,class,branch,role,email_verified) SELECT 'u'||i||'@example.invalid','x','u'||i,'22000000','bac','informatique','user',true FROM generate_series(1,300) i RETURNING id");
    const courses = await ids("INSERT INTO courses(title,is_published,price) SELECT 'c'||i,true,30 FROM generate_series(1,25) i RETURNING id");
    const offers = await ids("INSERT INTO offers(title,is_active) SELECT 'o'||i,true FROM generate_series(1,12) i RETURNING id");
    await db.query("INSERT INTO offer_courses(offer_id,course_id) SELECT ($1::uuid[])[1+i%12], ($2::uuid[])[1+i%25] FROM generate_series(1,60) i", [offers, courses]);
    await db.query("INSERT INTO enrollments(user_id,course_id,amount_paid) SELECT ($1::uuid[])[i], ($2::uuid[])[1+(i*k)%25], 30 FROM generate_series(1,300) i, generate_series(1,2) k WHERE (i*k)%25 <> i%25 OR k=1", [users, courses]);
    // Past replays and planned lives; some sold through an offer, some reserved for one student, some cancelled.
    await db.query(`INSERT INTO live_sessions(course_id,title,scheduled_at,status,replay_url,offer_id,audience_student_ids)
      SELECT ($1::uuid[])[1+i%25],'s'||i,NOW()+((i-200)||' days')::interval - interval '3 hours',
        CASE WHEN i%17=0 THEN 'cancelled' WHEN i<200 AND i%3>0 THEN 'completed' ELSE 'scheduled' END,
        CASE WHEN i<200 AND i%5>0 THEN 'live-replays/'||i||'.mp4' END,
        CASE WHEN i%4=0 AND i%7>0 THEN ($2::uuid[])[1+i%12] END, CASE WHEN i%7=0 THEN ARRAY[($3::uuid[])[1+i%25]] END
      FROM generate_series(1,250) i`, [courses, offers, users]);
    await db.query(`INSERT INTO live_replay_course_shares(session_id,course_id,replay_key)
      SELECT id, ($1::uuid[])[1+(substr(title,2)::int*3)%25], replay_url FROM live_sessions WHERE replay_url IS NOT NULL AND substr(title,2)::int%6=0`, [courses]);
    await db.query("ANALYZE");

    Object.assign(process.env, { DATABASE_URL: `postgresql://${connection.user}:${connection.password}@127.0.0.1:${connection.port}/${name}`, DB_SSL: "false",
      JWT_SECRET: "catalog-cost-" + randomUUID(), CLOUDFLARE_ACCOUNT_ID: "0".repeat(32), R2_ACCESS_KEY: "synthetic", R2_SECRET_KEY: "synthetic", R2_BUCKET: "synthetic" });
    pool = (await import("../config/db.js")).default;
    const features = await (await import("../services/live-features.js")).detectLiveFeatures(pool);
    assert.ok(features.multiAudience && features.freeSessions && features.replayCourseSharing, "same options as production");
    const access = await import("../utils/offerAccess.js");
    const router = (await import("../routes/courses.js")).default;
    const handler = router.stack.find(layer => layer.route?.path === "/").route.stack.at(-1).handle;
    const query = pool.query.bind(pool);
    let main;
    pool.query = (sql, params) => { if (/viewer_sessions|replays_count/.test(sql)) main = [sql, params]; return query(sql, params); };
    const catalogue = async id => {
      let body;
      await handler({ query: {}, user: id ? { id } : null }, { status(code) { assert.fail("HTTP " + code); }, json(value) { body = value; } });
      return Object.fromEntries(body.map(row => [row.id, [row.lives_count, row.replays_count, row.upcoming_lives_count]]));
    };
    const totals = [0, 0, 0];
    for (const id of [null, ...users.slice(0, 26)]) {
      const seen = await catalogue(id);
      const cost = (await db.query("EXPLAIN (FORMAT JSON) " + main[0], main[1])).rows[0]["QUERY PLAN"][0].Plan["Total Cost"];
      assert.ok(cost < 100000, "estimated cost " + Math.round(cost));
      // The same counts, asked course by course straight from the access rules.
      const { rows } = await db.query(`SELECT c.id,
          (SELECT COUNT(*) FROM live_sessions ls WHERE ${access.sessionCourseMatch("c.id")} AND ${access.liveSessionAccess("$1")})::int AS lives,
          (SELECT COUNT(*) FROM live_sessions ls WHERE ls.scheduled_at<NOW() AND btrim(COALESCE(ls.replay_url,''))<>'' AND ls.status<>'cancelled' AND (
            (ls.audience_student_ids IS NULL AND (${access.sessionCourseMatch("c.id")} OR EXISTS (SELECT 1 FROM live_replay_course_shares rs WHERE rs.session_id=ls.id AND rs.course_id=c.id)))
            OR ${access.replayShareAccess("c.id", "$1")} OR (${access.sessionCourseMatch("c.id")} AND ${access.liveSessionAccess("$1")})))::int AS replays,
          (SELECT COUNT(*) FROM live_sessions ls WHERE ${access.sessionCourseMatch("c.id")} AND ls.audience_student_ids IS NULL
            AND ls.status='scheduled' AND ls.scheduled_at + ls.duration_minutes * INTERVAL '1 minute' > NOW())::int AS upcoming
        FROM courses c`, [id]);
      const expected = Object.fromEntries(rows.map(row => [row.id, [row.lives, row.replays, row.upcoming]]));
      assert.deepEqual(seen, expected);
      for (const counts of Object.values(seen)) counts.forEach((count, i) => { totals[i] += count; });
    }
    assert.ok(totals.every(total => total > 0), "the data covers the three counts");
  } finally {
    await pool?.end().catch(() => {});
    await db.end();
    await maintenance.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await maintenance.end();
  }
});
