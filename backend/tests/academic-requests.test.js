// « Demander un changement » (class / branch change requests reviewed by an admin) and the admin
// « Dernière activité » column, on disposable PostgreSQL. Browser part runs with TIMED_QA_CHROME.
// Optional ACADEMIC_QA_SCREENSHOTS=<file prefix> saves screenshots.
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import pg from "pg";
import { runMigrations } from "./migration-runner-fixture.js";
import { withTimedOfferBrowser } from "./timed-offer-browser.js";

test("class/branch change requests: student request, admin review, notifications, audit and last activity", {
  skip: !process.env.BUGI_QA_POSTGRES_PORT, timeout: 240000,
}, async t => {
  const connection = { host: "127.0.0.1", port: Number(process.env.BUGI_QA_POSTGRES_PORT), user: "bugi_qa", password: "bugi-synthetic-local-only", ssl: false };
  const maintenance = new pg.Pool({ ...connection, database: "postgres" });
  const name = "academic_req_" + randomUUID().replaceAll("-", "");
  const root = new URL("../../database/", import.meta.url);
  const previous = Object.fromEntries(["DATABASE_URL", "DB_SSL", "JWT_SECRET", "CLOUDFLARE_ACCOUNT_ID", "R2_ACCESS_KEY", "R2_SECRET_KEY", "R2_BUCKET"]
    .map(key => [key, process.env[key]]));
  await maintenance.query(`CREATE DATABASE "${name}"`);
  let db; let server; let routePool;
  try {
    db = new pg.Pool({ ...connection, database: name });
    await db.query(await readFile(new URL("schema_postgres.sql", root), "utf8"));
    const files = new Map();
    for (const file of (await readdir(new URL("migrations/", root))).sort()) if (file.endsWith(".sql")) files.set(file, await readFile(new URL("migrations/" + file, root), "utf8"));
    const REQUESTS = "202611300002_academic_change_requests.sql";
    const ACTIVITY = "202611300003_user_last_active.sql";
    const BACKFILL = "202611300004_backfill_last_active.sql";
    assert.ok(files.has(REQUESTS) && files.has(ACTIVITY) && files.has(BACKFILL), "migrations promoted");
    const withoutNew = new Map([...files].filter(([file]) => ![REQUESTS, ACTIVITY, BACKFILL, "202612220001_faculty_change_requests.sql"].includes(file)));
    assert.equal((await runMigrations(db, withoutNew)).code, 0);

    Object.assign(process.env, {
      DATABASE_URL: `postgresql://${connection.user}:${connection.password}@127.0.0.1:${connection.port}/${name}`, DB_SSL: "false",
      JWT_SECRET: "academic-requests-" + randomUUID(), CLOUDFLARE_ACCOUNT_ID: "0".repeat(32),
      R2_ACCESS_KEY: "synthetic", R2_SECRET_KEY: "synthetic", R2_BUCKET: "synthetic-academic-test",
    });
    const express = (await import("express")).default;
    const cookieParser = (await import("cookie-parser")).default;
    const jwt = (await import("jsonwebtoken")).default;
    const { configureAccountChecks } = await import("../middleware/requireAuth.js");
    const { createAcademicRequestRouter } = await import("../routes/academic-requests.js");
    const { resetAcademicRequestsCache, academicLabel } = await import("../services/academic-requests.js");
    const { resetActivityThrottle } = await import("../services/activity.js");
    routePool = (await import("../config/db.js")).default;

    const user = async (label, role = "user", klass = "bac", branch = "informatique") => (await db.query(
      "INSERT INTO users(email,password_hash,name,phone,class,branch,role,email_verified) VALUES($1,'x',$2,'22000000',$3,$4,$5,true) RETURNING id",
      [`${label}@example.invalid`, label, klass, branch, role])).rows[0].id;
    const adminId = await user("admin", "admin", null, null);
    const maha = await user("maha");
    const ines = await user("ines", "user", "2eme", "sciences");
    const spam = await user("spam");

    const app = express();
    app.use(cookieParser(), express.json());
    configureAccountChecks(db);
    app.use(express.static(fileURLToPath(new URL("../public", import.meta.url))));
    app.set("view engine", "ejs");
    app.set("views", fileURLToPath(new URL("../views", import.meta.url)));
    app.use(createAcademicRequestRouter(db));
    app.use((await import("../routes/admin-student-activity.js")).createAdminStudentActivityRouter(db));
    app.use((await import("../routes/user-api.js")).default);
    app.use("/api/live", (await import("../routes/live.js")).default);
    app.use((await import("../routes/admin-api.js")).default);
    app.use((await import("../routes/pages.js")).default);
    app.use((req, res) => res.status(404).json({ error: "Route not found" }));
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = `http://127.0.0.1:${server.address().port}`;
    const token = (id, role = "user") => jwt.sign({ id, role, email: "x@example.invalid" }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "1h" });
    const api = async (who, method, path, body, role = "user") => {
      const response = await fetch(origin + path, { method, redirect: "manual",
        headers: { ...(who ? { cookie: "synta_access=" + token(who, role) } : {}), ...(body ? { "content-type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined });
      const text = await response.text();
      let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
      return { status: response.status, body: data };
    };
    const account = async id => (await db.query("SELECT class, branch FROM users WHERE id = $1", [id])).rows[0];

    await t.test("before migration 202611300002: 503, profile keeps the contact hint", async () => {
      resetAcademicRequestsCache();
      assert.equal((await api(maha, "GET", "/api/user/academic-request")).status, 503);
      assert.equal((await api(adminId, "GET", "/api/admin/academic-requests", null, "admin")).status, 503);
      const html = await (await fetch(origin + "/app/profile", { headers: { cookie: "synta_access=" + token(maha) } })).text();
      assert.match(html, /contacte l'équipe Synta/);
      assert.doesNotMatch(html, /data-academic-action|academic-request\.js/);
      assert.equal((await api(adminId, "GET", "/api/admin/students?activityFilter=online", null, "admin")).status, 200, "activity filter works before 202611300003");
    });

    // Earlier activity, stored before the last-activity migration: a session renewal 3 days ago (refresh_tokens)
    // and a Bugi message 9 days ago. The migration back-fills the most recent one.
    await db.query(`INSERT INTO refresh_tokens(user_id,family_id,token_hash,created_at,expires_at,family_expires_at)
      VALUES($1,gen_random_uuid(),repeat('a',64),NOW()-interval '3 days',NOW()+interval '1 day',NOW()+interval '1 day')`, [spam]);
    await db.query("INSERT INTO bugi_messages(user_id,role,message,created_at) VALUES($1,'student','Bonjour',NOW()-interval '9 days')", [spam]);
    // Production order: 202611300003 exactly as deployed (column only), then the backfill in its own file.
    const deployedActivity = "-- Admin « Dernière activité »: when each student last used the platform (owner request 2026-11-30).";
    assert.ok(files.get(ACTIVITY).startsWith(deployedActivity) && !files.get(ACTIVITY).includes("UPDATE"), "202611300003 is the deployed version (never edited)");
    assert.equal((await runMigrations(db, new Map([...files].filter(([file]) => file !== BACKFILL)))).code, 0);
    assert.equal((await db.query("SELECT last_active_at FROM users WHERE id = $1", [spam])).rows[0].last_active_at, null);
    assert.equal((await runMigrations(db, files)).code, 0);
    await t.test("migration back-fills the last activity from existing data", async () => {
      const { rows: [row] } = await db.query("SELECT NOW() - last_active_at AS age FROM users WHERE id = $1", [spam]);
      assert.equal(row.age.days, 3);
      assert.equal((await db.query("SELECT last_active_at FROM users WHERE id = $1", [adminId])).rows[0].last_active_at, null, "admins are not tracked");
    });
    resetAcademicRequestsCache();
    resetActivityThrottle();

    await t.test("labels", () => {
      assert.equal(academicLabel("bac", "informatique"), "Bac Informatique");
      assert.equal(academicLabel("2eme", "sciences"), "2ème Sciences");
      assert.equal(academicLabel("1ere", "sciences"), "1ère année");
    });

    await t.test("authorization: anonymous 401, admin account has no student request, student cannot review", async () => {
      assert.equal((await api(null, "GET", "/api/user/academic-request")).status, 401);
      assert.equal((await api(adminId, "GET", "/api/user/academic-request", null, "admin")).status, 404);
      assert.equal((await api(maha, "GET", "/api/admin/academic-requests")).status, 403);
      assert.equal((await api(maha, "POST", `/api/admin/academic-requests/${randomUUID()}/review`, { decision: "approve" })).status, 403);
    });

    let request;
    await t.test("student request: validation, one pending at a time, cancel", async () => {
      const state = await api(maha, "GET", "/api/user/academic-request");
      assert.equal(state.status, 200);
      assert.deepEqual([state.body.current.label, state.body.pending, state.body.latest], ["Bac Informatique", null, null]);
      for (const [body, code] of [[{ requestedClass: "other" }, "INVALID_CLASS"], [{ requestedClass: "2eme" }, "INVALID_BRANCH"],
        [{ requestedClass: "2eme", requestedBranch: "other" }, "INVALID_BRANCH"], [{ requestedClass: "bac", requestedBranch: "informatique" }, "UNCHANGED"],
        [{ requestedClass: "2eme", requestedBranch: "sciences", message: "x".repeat(501) }, "MESSAGE_TOO_LONG"]]) {
        const result = await api(maha, "POST", "/api/user/academic-request", body);
        assert.equal(result.status, 400, JSON.stringify(body));
        assert.equal(result.body.code, code);
      }
      // A forged userId in the body is ignored: identity comes from the session.
      const created = await api(maha, "POST", "/api/user/academic-request", { requestedClass: "2eme", requestedBranch: "sciences", message: "  Je suis passée en 2ème Sciences.  ", userId: ines });
      assert.equal(created.status, 201);
      assert.equal(created.body.request.requestedLabel, "2ème Sciences");
      assert.equal(created.body.request.message, "Je suis passée en 2ème Sciences.");
      assert.equal(created.body.state.pending.currentLabel, "Bac Informatique");
      assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM academic_change_requests WHERE user_id = $1", [ines])).rows[0].n, 0);
      assert.deepEqual(await account(maha), { class: "bac", branch: "informatique" }, "nothing changes before review");
      const again = await api(maha, "POST", "/api/user/academic-request", { requestedClass: "3eme", requestedBranch: "sciences" });
      assert.deepEqual([again.status, again.body.code], [409, "ALREADY_PENDING"]);
      // Concurrent submissions after a cancel: exactly one wins.
      assert.equal((await api(maha, "DELETE", "/api/user/academic-request")).status, 200);
      assert.equal((await api(maha, "DELETE", "/api/user/academic-request")).status, 409);
      const race = await Promise.all([1, 2, 3].map(() => api(maha, "POST", "/api/user/academic-request", { requestedClass: "1ere", requestedBranch: "sciences" })));
      assert.deepEqual(race.map(r => r.status).sort(), [201, 409, 409]);
      request = race.find(r => r.status === 201).body.request;
      assert.equal(request.requestedBranch, null, "1ère année never stores a branch");
      assert.equal(request.requestedLabel, "1ère année");
    });

    await t.test("admin queue and approval: account updated, notification, audit, no second decision", async () => {
      const queue = await api(adminId, "GET", "/api/admin/academic-requests", null, "admin");
      assert.equal(queue.status, 200);
      assert.equal(queue.body.pendingCount, 1);
      assert.deepEqual([queue.body.requests[0].student.name, queue.body.requests[0].requestedLabel], ["maha", "1ère année"]);
      assert.equal((await api(adminId, "POST", `/api/admin/academic-requests/${request.id}/review`, { decision: "maybe" }, "admin")).status, 400);
      assert.equal((await api(adminId, "POST", "/api/admin/academic-requests/not-a-uuid/review", { decision: "approve" }, "admin")).status, 400);
      const decisions = await Promise.all([1, 2].map(() => api(adminId, "POST", `/api/admin/academic-requests/${request.id}/review`, { decision: "approve" }, "admin")));
      assert.deepEqual(decisions.map(d => d.status).sort(), [200, 409], "a request is decided once");
      assert.deepEqual(await account(maha), { class: "1ere", branch: "other" });
      const notice = (await db.query("SELECT title, message, link FROM notifications WHERE user_id = $1", [maha])).rows;
      assert.deepEqual(notice, [{ title: "Changement de niveau accepté", message: "Ton profil indique maintenant : 1ère année.", link: "/app/profile" }]);
      const audit = (await db.query("SELECT action, admin_id, target_user_id, metadata FROM admin_audit_log WHERE subject_id = $1", [request.id])).rows;
      assert.deepEqual(audit, [{ action: "academic_request.approve", admin_id: adminId, target_user_id: maha,
        metadata: { from_class: "bac", from_branch: "informatique", to_class: "1ere", to_branch: "other" } }]);
      const state = (await api(maha, "GET", "/api/user/academic-request")).body;
      assert.deepEqual([state.current.label, state.pending, state.latest.status], ["1ère année", null, "approved"]);
      const history = await api(adminId, "GET", "/api/admin/academic-requests?status=history", null, "admin");
      assert.ok(history.body.requests.some(r => r.id === request.id && r.status === "approved" && r.reviewerName === "admin"));
    });

    await t.test("rejection keeps the account and shows the admin note to the student", async () => {
      const sent = await api(ines, "POST", "/api/user/academic-request", { requestedClass: "bac", requestedBranch: "sciences" });
      assert.equal(sent.status, 201);
      const result = await api(adminId, "POST", `/api/admin/academic-requests/${sent.body.request.id}/review`, { decision: "reject", note: "Envoie-nous ton bulletin." }, "admin");
      assert.equal(result.status, 200);
      assert.deepEqual(await account(ines), { class: "2eme", branch: "sciences" });
      const state = (await api(ines, "GET", "/api/user/academic-request")).body;
      assert.deepEqual([state.latest.status, state.latest.adminNote], ["rejected", "Envoie-nous ton bulletin."]);
      const notice = (await db.query("SELECT message FROM notifications WHERE user_id = $1", [ines])).rows[0].message;
      assert.equal(notice, "Ta demande (Bac Sciences) n’a pas été acceptée : Envoie-nous ton bulletin.");
    });

    await t.test("anti-spam: at most 5 requests in 30 days", async () => {
      for (let i = 0; i < 5; i++) {
        assert.equal((await api(spam, "POST", "/api/user/academic-request", { requestedClass: "3eme", requestedBranch: "sciences" })).status, 201);
        assert.equal((await api(spam, "DELETE", "/api/user/academic-request")).status, 200);
      }
      const blocked = await api(spam, "POST", "/api/user/academic-request", { requestedClass: "3eme", requestedBranch: "sciences" });
      assert.deepEqual([blocked.status, blocked.body.code], [429, "TOO_MANY_REQUESTS"]);
    });

    await t.test("last activity: recorded for students only, throttled, filters for admins", async () => {
      // Accounts created 60 days ago; sign-up counts as the first visit when nothing else is known.
      await db.query("UPDATE users SET last_active_at = NULL, created_at = NOW() - interval '60 days'");
      resetActivityThrottle();
      await api(ines, "GET", "/api/user/academic-request");
      await api(adminId, "GET", "/api/admin/academic-requests", null, "admin");
      await new Promise(resolve => setTimeout(resolve, 150));
      const rows = (await db.query("SELECT id, last_active_at FROM users WHERE last_active_at IS NOT NULL")).rows;
      assert.deepEqual(rows.map(row => row.id), [ines], "admin activity is not recorded");
      const first = rows[0].last_active_at.getTime();
      await api(ines, "GET", "/api/user/academic-request");
      await new Promise(resolve => setTimeout(resolve, 150));
      assert.equal((await db.query("SELECT last_active_at FROM users WHERE id = $1", [ines])).rows[0].last_active_at.getTime(), first, "throttled");
      const online = await api(adminId, "GET", "/api/admin/students?activityFilter=online", null, "admin");
      assert.deepEqual(online.body.data.map(s => s.id), [ines]);
      assert.ok(online.body.data[0].last_active_at);
      await db.query("UPDATE users SET phone = '+216 22 345 678' WHERE id=$1", [ines]);
      for (const term of ["INES", "ines@example.invalid", "22345678", "22-345-678", "+216 22 345 678", "0021622345678", "3456"]) {
        const response = await api(adminId, "GET", "/api/admin/students?searchTerm="+encodeURIComponent(term), null, "admin");
        assert.deepEqual(response.body.data.map(s=>s.id), [ines], term);
        assert.equal(response.body.count, 1);
      }
      const combined = await api(adminId, "GET", "/api/admin/students?activityFilter=online&searchTerm=22000000", null, "admin");
      assert.equal(combined.body.count, 0);
      const inactive = await api(adminId, "GET", "/api/admin/students?activityFilter=inactive&pageSize=50", null, "admin");
      assert.ok(!inactive.body.data.some(s => s.id === ines) && inactive.body.data.some(s => s.id === maha));
      const recent = await api(adminId, "GET", "/api/admin/students?activityFilter=recent&pageSize=50", null, "admin");
      assert.equal(recent.body.data[0].id, ines, "most recently active first");
      assert.equal((await api(adminId, "GET", "/api/admin/students?activityFilter=bogus", null, "admin")).status, 400);
      // Opening a live join link counts as activity (the join route has its own auth guard).
      resetActivityThrottle();
      await api(spam, "GET", `/api/live/${randomUUID()}/join`);
      await new Promise(resolve => setTimeout(resolve, 150));
      assert.ok((await db.query("SELECT last_active_at > NOW() - interval '1 minute' AS fresh FROM users WHERE id = $1", [spam])).rows[0].fresh, "live join recorded");
    });

    await t.test("admin student activity timeline: admin only, newest first, no Bugi text", async () => {
      assert.equal((await api(spam, "GET", `/api/admin/students/${spam}/activity`)).status, 403);
      assert.equal((await api(adminId, "GET", "/api/admin/students/not-a-uuid/activity", null, "admin")).status, 400);
      assert.equal((await api(adminId, "GET", `/api/admin/students/${randomUUID()}/activity`, null, "admin")).status, 404);
      assert.equal((await api(adminId, "GET", `/api/admin/students/${adminId}/activity`, null, "admin")).status, 404, "admins are not students");
      const course = (await db.query("INSERT INTO courses(title) VALUES('Algo Bac') RETURNING id")).rows[0].id;
      const module = (await db.query("INSERT INTO modules(course_id,title) VALUES($1,'Tableaux') RETURNING id", [course])).rows[0].id;
      const lesson = (await db.query("INSERT INTO lessons(module_id,title,type) VALUES($1,'Tri à bulles','video') RETURNING id", [module])).rows[0].id;
      await db.query("INSERT INTO lesson_progress(user_id,lesson_id,completed,progress_percentage,updated_at) VALUES($1,$2,true,100,NOW()-interval '1 hour')", [spam, lesson]);
      await db.query("INSERT INTO enrollments(user_id,course_id,last_accessed,enrolled_at) VALUES($1,$2,NOW()-interval '2 hours',NOW()-interval '5 days')", [spam, course]);
      const result = await api(adminId, "GET", `/api/admin/students/${spam}/activity`, null, "admin");
      assert.equal(result.status, 200);
      assert.deepEqual([result.body.student.name, result.body.student.academic, result.body.summary], ["spam", "Bac Informatique", { lessonsCompleted: 1, courses: 1 }]);
      const kinds = result.body.events.map(event => event.kind);
      for (const kind of ["lesson", "course_open", "enrollment", "login", "bugi", "academic_request"]) assert.ok(kinds.includes(kind), kind);
      const times = result.body.events.map(event => new Date(event.at).getTime());
      assert.deepEqual(times, [...times].sort((a, b) => b - a), "newest first");
      assert.equal(result.body.events.find(e => e.kind === "lesson").detail, "Algo Bac · Terminée");
      assert.ok(!JSON.stringify(result.body).includes("Bonjour"), "Bugi message text is never returned");
      assert.match(result.body.events.find(e => e.kind === "academic_request").detail, /^3ème Sciences · (annulée|en attente)$/);
    });

    await t.test("admin student activity: live joined/absent, replay watched, e-mail confirmation", async () => {
      const course = (await db.query("SELECT id FROM courses WHERE title = 'Algo Bac'")).rows[0].id;
      const live = async (title, startedMinutesAgo, extra = {}) => (await db.query(
        `INSERT INTO live_sessions(course_id,title,scheduled_at,duration_minutes,status,zoom_join_url,replay_url)
         VALUES($1,$2,NOW()-make_interval(mins=>$3),60,$4,$5,$6) RETURNING id`,
        [course, title, startedMinutesAgo, extra.status || "scheduled", extra.join === undefined ? "https://zoom.example.invalid/j/1" : extra.join, extra.replay || null])).rows[0].id;
      // Tracking started 2 days ago: older lives are « Non suivi » (null), later ones joined true/false.
      await db.query("UPDATE schema_migrations SET applied_at = NOW() - interval '2 days' WHERE filename = '202612060001_live_session_activity.sql'");
      await live("Live ancien", 4 * 24 * 60, { status: "completed" });
      const missed = await live("Live manqué", 24 * 60, { status: "completed", replay: "https://example.invalid/replay.mp4" });
      const current = await live("Live en cours", 10);
      // Join through Synta → redirected to Zoom and recorded once (a second click within 5 minutes is not counted).
      const joined = await api(spam, "GET", `/api/live/${current}/join`);
      assert.equal(joined.status, 302);
      await api(spam, "GET", `/api/live/${current}/join`);
      assert.equal((await api(spam, "POST", `/api/live/${missed}/replay-view`)).status, 204);
      assert.equal((await api(spam, "POST", `/api/live/${current}/replay-view`)).status, 404, "no replay yet");
      assert.equal((await api(spam, "POST", "/api/live/not-a-uuid/replay-view")).status, 400);
      assert.equal((await api(null, "POST", `/api/live/${missed}/replay-view`)).status, 401);
      await new Promise(resolve => setTimeout(resolve, 150));
      const rows = (await db.query("SELECT kind, open_count FROM live_session_activity WHERE user_id = $1 ORDER BY kind", [spam])).rows;
      assert.deepEqual(rows, [{ kind: "join", open_count: 1 }, { kind: "replay", open_count: 1 }]);

      await db.query("UPDATE users SET email_verified = false WHERE id = $1", [spam]);
      const result = await api(adminId, "GET", `/api/admin/students/${spam}/activity`, null, "admin");
      assert.equal(result.status, 200);
      assert.equal(result.body.student.emailVerified, false);
      assert.equal(result.body.liveTracking, true);
      const lives = result.body.recentLives.map(item => [item.title, item.joined, item.inProgress, Boolean(item.replayWatchedAt)]);
      assert.deepEqual(lives.slice(0, 3), [["Live en cours", true, true, false], ["Live manqué", false, false, true], ["Live ancien", null, false, false]]);
      const kinds = result.body.events.map(event => event.kind);
      for (const kind of ["live_join", "replay", "signup"]) assert.ok(kinds.includes(kind), kind);
      assert.equal(result.body.events.find(e => e.kind === "signup").detail, "E-mail non confirmé");
      assert.ok(!JSON.stringify(result.body).includes("zoom.example.invalid"), "Zoom links are never returned");
      // Students list: « E-mail non confirmé » filter and flag.
      const unverified = await api(adminId, "GET", "/api/admin/students?verifiedFilter=unverified&pageSize=50", null, "admin");
      assert.equal(unverified.status, 200);
      assert.deepEqual(unverified.body.data.map(row => [row.id, row.email_verified]), [[spam, false]]);
      const verified = await api(adminId, "GET", "/api/admin/students?verifiedFilter=verified&pageSize=50", null, "admin");
      assert.ok(verified.body.data.length && verified.body.data.every(row => row.email_verified === true && row.id !== spam));
      assert.equal((await api(adminId, "GET", "/api/admin/students?verifiedFilter=maybe", null, "admin")).status, 400);
      // « Avec offre » / « Sans offre »: a completed payment counts, a refunded one does not; combines with other filters.
      const offer = (await db.query("INSERT INTO offers(title,fixed_price) VALUES('Pack Bac Info',60) RETURNING id")).rows[0].id;
      await db.query("INSERT INTO payments(user_id,offer_id,amount,status) VALUES($1,$2,60,'wallet_completed')", [maha, offer]);
      await db.query("INSERT INTO payments(user_id,offer_id,amount,status) VALUES($1,$2,60,'refunded')", [ines, offer]);
      const withOffer = await api(adminId, "GET", "/api/admin/students?offerFilter=with&pageSize=50", null, "admin");
      assert.deepEqual(withOffer.body.data.map(row => [row.id, row.offer_titles]), [[maha, ["Pack Bac Info"]]]);
      assert.equal(withOffer.body.count, 1);
      const withoutOffer = await api(adminId, "GET", "/api/admin/students?offerFilter=without&pageSize=50", null, "admin");
      assert.deepEqual(withoutOffer.body.data.map(row => row.id).sort(), [ines, spam].sort());
      assert.ok(withoutOffer.body.data.every(row => Array.isArray(row.offer_titles) && !row.offer_titles.length));
      const combined = await api(adminId, "GET", "/api/admin/students?offerFilter=without&verifiedFilter=unverified&classFilter=bac&pageSize=50", null, "admin");
      assert.deepEqual([combined.body.count, combined.body.data.map(row => row.id)], [1, [spam]]);
      assert.equal((await api(adminId, "GET", "/api/admin/students?offerFilter=maybe", null, "admin")).status, 400);
      assert.equal((await api(spam, "GET", "/api/admin/students?offerFilter=without")).status, 403, "admins only");
      await db.query("DELETE FROM payments WHERE offer_id = $1", [offer]);
      await db.query("DELETE FROM offers WHERE id = $1", [offer]);
      await db.query("UPDATE users SET email_verified = true WHERE id = $1", [spam]);
    });

    await t.test("browser: profile « Demander un changement » and the admin review panel", { skip: !process.env.TIMED_QA_CHROME }, async () => {
      await db.query("DELETE FROM academic_change_requests WHERE user_id = $1", [maha]);
      await db.query("UPDATE users SET class = 'bac', branch = 'informatique' WHERE id = $1", [maha]);
      await withTimedOfferBrowser(process.env.TIMED_QA_CHROME, origin, async ({ open, evaluate, until, errors, screenshot }) => {
        const shot = async label => { if (process.env.ACADEMIC_QA_SCREENSHOTS) await screenshot(process.env.ACADEMIC_QA_SCREENSHOTS + "-" + label + ".png"); };
        const baseline = errors.length;
        for (const width of [390, 1280]) {
          await open("/app/profile", token(maha), width);
          await until(() => evaluate("!!document.querySelector('[data-academic-action=\"open\"]')"), "request button");
          assert.deepEqual(await evaluate(`[document.getElementById('user-class').disabled, document.getElementById('user-branch').disabled,
            document.querySelector('[data-academic-form]').hidden, document.querySelector('[data-academic-action="open"]').getBoundingClientRect().height >= 44,
            document.documentElement.scrollWidth <= innerWidth]`), [true, true, true, true, true]);
          await evaluate("document.querySelector('[data-academic-action=\"open\"]').click()");
          assert.deepEqual(await evaluate(`[document.getElementById('user-class').disabled, document.querySelector('[data-academic-form]').hidden,
            [...document.querySelectorAll('#user-class option')].filter(o => !o.hidden).map(o => o.value)]`), [false, false, ["1ere", "2eme", "3eme", "bac"]]);
          // Sending the current values is refused client-side; « Annuler » restores and locks again.
          await evaluate("document.querySelector('[data-academic-action=\"send\"]').click()");
          assert.equal(await evaluate("document.querySelector('[data-academic-error]').textContent"), "C’est déjà ton niveau et ta branche actuels.");
          await evaluate("document.querySelector('[data-academic-action=\"close\"]').click()");
          assert.deepEqual(await evaluate("[document.getElementById('user-class').disabled, document.getElementById('user-class').value]"), [true, "bac"]);
        }
        await evaluate("document.querySelector('[data-academic-action=\"open\"]').click()");
        await evaluate(`(() => { const c = document.getElementById('user-class'); c.value = '2eme'; c.dispatchEvent(new Event('change'));
          document.getElementById('user-branch').value = 'informatique'; document.getElementById('academic-message').value = 'Changement de section'; })()`);
        await shot("form-1280");
        await evaluate("document.querySelector('[data-academic-action=\"send\"]').click()");
        await until(() => evaluate("document.querySelector('.pf-notice--pending')?.textContent.includes('2ème Informatique')"), "pending notice");
        assert.deepEqual(await evaluate(`[document.querySelector('[data-academic-action="open"]').hidden, document.querySelector('[data-academic-action="withdraw"]').hidden,
          document.getElementById('user-class').disabled, document.getElementById('user-class').value]`), [true, false, true, "bac"]);
        assert.equal((await db.query("SELECT requested_class, requested_branch, message FROM academic_change_requests WHERE user_id = $1 AND status = 'pending'", [maha])).rows[0].message, "Changement de section");
        await shot("pending-1280");
        // Reload: the server renders the same pending state.
        await open("/app/profile", token(maha), 390);
        await until(() => evaluate("!!document.querySelector('.pf-notice--pending')"), "pending after reload");
        await shot("pending-390");

        // Admin panel on the students page: approve through the UI.
        await open("/admin/pages/students.html", token(adminId, "admin"), 1280);
        await until(() => evaluate("document.querySelector('.acr-panel') && !document.querySelector('.acr-panel').hidden && document.querySelectorAll('.acr-item').length === 1"), "admin queue");
        assert.match(await evaluate("document.querySelector('.acr-item').textContent"), /Bac Informatique → 2ème Informatique[\s\S]*Changement de section/);
        await until(() => evaluate("[...document.querySelectorAll('#studentsBody .activity')].length > 0"), "activity column");
        await shot("admin-1280");
        await evaluate("searchInput.value='22 345 678';document.querySelector('#onlineOnly').click()");
        await until(()=>evaluate("document.querySelector('#onlineOnly').getAttribute('aria-pressed')==='true' && activityFilter.value==='online' && document.querySelectorAll('#studentsBody tr').length===1 && studentsBody.textContent.includes('ines@example.invalid')"),"online phone search");
        await evaluate("document.querySelector('#refreshStudents').click()");
        await until(()=>evaluate("document.querySelector('#studentRefreshStatus').textContent.includes('Mis à jour')"),"manual refresh");
        await evaluate("location.reload()");
        await until(()=>evaluate("document.readyState==='complete' && document.querySelector('#searchInput')?.value==='22 345 678' && activityFilter.value==='online' && studentsBody.textContent.includes('ines@example.invalid')"),"browser reload restores filters");
        await evaluate("searchInput.value='';document.querySelector('#onlineOnly').click()");
        await until(()=>evaluate("activityFilter.value==='' && studentsBody.textContent.includes('spam@example.invalid')"),"clear online search");
        // « Activité de l'étudiant » popup from the actions column.
        await evaluate(`[...document.querySelectorAll('#studentsBody tr')].find(r => r.textContent.includes('spam@example.invalid')).querySelector('[data-student-activity]').click()`);
        await until(() => evaluate("document.getElementById('studentActivityModal').style.display === 'flex' && document.querySelectorAll('#studentActivityContent .act-item').length > 3"), "activity popup");
        assert.match(await evaluate("document.getElementById('studentActivityContent').textContent"), /Tri à bulles[\s\S]*Algo Bac · Terminée/);
        await shot("activity-1280");
        await evaluate("closeStudentActivity()");
        await evaluate("window.confirm = () => true; document.querySelector('.acr-approve').click()");
        await until(() => evaluate("document.querySelector('[data-acr-status]').textContent.includes('acceptée')"), "approved in UI");
        assert.deepEqual(await account(maha), { class: "2eme", branch: "informatique" });
        await open("/app/profile", token(maha), 1280);
        await until(() => evaluate("document.querySelector('.pf-notice--ok')?.textContent.includes('Changement accepté')"), "student sees the decision");
        assert.equal(await evaluate("document.querySelector('.pf-chip').textContent.trim()"), "2ème Informatique");
        assert.deepEqual(errors.slice(baseline).filter(text => /academic|profile|acr/i.test(String(text))), []);
      });
    });
    await t.test("licence change requires review and preserves school placeholders", async () => {
      const migration = "202612220001_faculty_change_requests.sql";
      assert.ok(files.has(migration));
      assert.equal((await runMigrations(db, files)).code,0);
      const id = await user("licence","user","other","other");
      const set = code => db.query("UPDATE users SET faculty_program_code=$1 WHERE id=$2",[code,id]);
      await set("ig");
      const path = "/api/user/academic-request";
      for(const requestedLicence of ["unknown","ig"]) assert.equal((await api(id,"POST",path,{requestedLicence})).status,400);
      assert.equal((await api(maha,"POST",path,{requestedLicence:"sg"})).status,400);
      if(process.env.TIMED_QA_CHROME) await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,origin,async({open,evaluate,until})=>{
        for (const width of [1280,320,390,360]) {
          await open("/app/profile",token(id),width);
          await evaluate("document.querySelector('[data-academic-action=open]').click()");
          assert.equal(await evaluate("['user-class','user-branch'].every(id=>!document.getElementById(id).getClientRects().length) && document.querySelector(innerWidth<=768?'#pf-choice':'#academic-licence').clientWidth>0 && document.documentElement.scrollWidth<=innerWidth"),true);
        }
        await evaluate("document.querySelector('#pf-choice').click()");
        assert.equal(await evaluate("document.documentElement.scrollWidth<=innerWidth && document.querySelector('.pf-results').scrollWidth<=document.querySelector('.pf-results').clientWidth"), true);
        await evaluate("const q=document.querySelector('.pf-picker input'); q.value='gestion'; q.dispatchEvent(new Event('input')); document.querySelector('.pf-results button[value=sg]:not([hidden])').click()");
        assert.equal(await evaluate("document.querySelector('#pf-options').hidden && document.querySelector('#academic-licence').value==='sg'"), true);
        await evaluate("document.querySelector('[data-academic-action=send]').click()");
        await until(()=>evaluate("!document.querySelector('[data-academic-action=withdraw]').hidden"),"licence pending");
      });
      else assert.equal((await api(id,"POST",path,{requestedLicence:"sg"})).status,201);
      const pending=(await api(id,"GET",path)).body.pending;
      assert.match(pending.requestedLabel,/gestion/i);
      const review=()=>api(adminId,"POST","/api/admin/academic-requests/"+pending.id+"/review",{decision:"approve"},"admin");
      const current=async()=> (await db.query("SELECT faculty_program_code FROM users WHERE id=$1",[id])).rows[0].faculty_program_code;
      assert.equal(await current(),"ig");
      await set("sg-1");
      assert.equal((await review()).status,409);
      await set("ig");
      assert.equal((await review()).status,200);
      assert.equal(await current(),"sg");
      assert.deepEqual(await account(id),{class:"other",branch:"other"});
    });
    await t.test("admin dashboard reload restores student page 2", {skip:!process.env.TIMED_QA_CHROME}, async()=>{
      for(let i=0;i<12;i++) await user("pager"+i);
      const target = [];
      for(const year of ['bac','3eme','2eme']) {
        for(const branch of ['mathematiques','sciences','technique','informatique']) {
          const id = await user('calls'+year+branch,'user',year,branch);
          if(year!=='2eme' && branch!=='informatique') target.push(id);
        }
      }
      const list=await api(adminId,"GET","/api/admin/students?searchTerm=calls&classFilter=bac,3eme&branchFilter=mathematiques,sciences,technique",null,"admin");
      assert.equal(list.body.count,6);
      assert.deepEqual(list.body.data.map(s=>s.id).sort(),target.sort());
      assert.equal((await api(adminId,"GET","/api/admin/students?branchFilter=sciences,invalid",null,"admin")).status,400);
      await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,origin,async({open,evaluate,until})=>{
        await open("/admin/dashboard.html",token(adminId,"admin"),1280);
        await evaluate("document.querySelector('#nav-students').click()");
        const doc="document.getElementById('adminIframe').contentDocument";
        await until(()=>evaluate(doc+".querySelector('#nextBtn')?.disabled===false"),"student list");
        await evaluate(doc+".querySelector('#nextBtn').click()");
        await until(()=>evaluate(doc+".querySelector('#currentPage')?.textContent==='2'"),"second page");
        await evaluate("location.reload()");
        await until(()=>evaluate("performance.getEntriesByType('navigation')[0].type==='reload' && document.querySelector('#nav-students.active') && "+doc+".querySelector('#currentPage')?.textContent==='2'"),"dashboard reload");
        await evaluate(`(()=>{const d=${doc};d.querySelector('#searchInput').value='calls';d.querySelectorAll('[data-scientific]').forEach(b=>b.click())})()`);
        await until(()=>evaluate(doc+".querySelectorAll('#studentsBody tr').length===6"),"both scientific shortcuts");
        await evaluate("location.reload()");
        await until(()=>evaluate(doc+"?.querySelectorAll('[data-scientific][aria-pressed=true]').length===2 && "+doc+"?.querySelectorAll('#studentsBody tr').length===6"),"scientific filters restored");
        await evaluate(doc+".querySelector('#branchFilterChoices input[value=technique]').click()");
        await until(()=>evaluate(doc+".querySelectorAll('#studentsBody tr').length===4"),"custom sections");
        await evaluate("document.querySelector('#nav-courses').click()");
        await until(()=>evaluate(doc+".location.pathname.endsWith('/courses.html')"),"courses page");
        await evaluate("location.reload()");
        await until(()=>evaluate("document.querySelector('#nav-courses.active') && "+doc+"?.location.pathname.endsWith('/courses.html')"),"restore courses on reload");
      });
    });
  } finally {
    server?.close();
    await routePool?.end().catch(() => {});
    await db?.end();
    await maintenance.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => {});
    await maintenance.end();
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
});
