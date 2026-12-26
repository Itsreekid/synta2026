// « Espace enseignant » on disposable PostgreSQL through the real routes: closed before the migration, account creation by the
// admin, a teacher limited to their own courses, everything else refused, live sessions with a fake Zoom (no network).
// With TIMED_QA_CHROME: the teacher's page and the admin page. Optional TEACHER_SHOTS=<dir>.
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import pg from "pg";
import { runMigrations } from "./migration-runner-fixture.js";

const MIGRATION = "202612260002_teacher_courses.sql";
const START_URL = "https://zoom.us/s/host-secret";

test("espace enseignant", { skip: !process.env.BUGI_QA_POSTGRES_PORT, timeout: 240000 }, async t => {
  const connection = { host: "127.0.0.1", port: Number(process.env.BUGI_QA_POSTGRES_PORT), user: "bugi_qa", password: "bugi-synthetic-local-only", ssl: false };
  const maintenance = new pg.Pool({ ...connection, database: "postgres" });
  const name = "teacher_space_" + randomUUID().replaceAll("-", "");
  const root = new URL("../../database/", import.meta.url);
  const shots = process.env.TEACHER_SHOTS || null;
  if (shots) await mkdir(shots, { recursive: true });
  const realFetch = globalThis.fetch;
  await maintenance.query(`CREATE DATABASE "${name}"`);
  let db, server, routePool;
  try {
    db = new pg.Pool({ ...connection, database: name });
    await db.query(await readFile(new URL("schema_postgres.sql", root), "utf8"));
    const files = new Map();
    for (const file of (await readdir(new URL("migrations/", root))).sort()) if (file.endsWith(".sql") && file !== MIGRATION) files.set(file, await readFile(new URL("migrations/" + file, root), "utf8"));
    assert.equal((await runMigrations(db, files)).code, 0);
    // Held in pending-migrations until the owner approves it; the same file once promoted.
    const sql = await readFile(new URL("migrations/" + MIGRATION, root), "utf8").catch(() => readFile(new URL("pending-migrations/" + MIGRATION, root), "utf8"));

    Object.assign(process.env, {
      DATABASE_URL: `postgresql://${connection.user}:${connection.password}@127.0.0.1:${connection.port}/${name}`, DB_SSL: "false",
      JWT_SECRET: "teacher-" + randomUUID(), CLOUDFLARE_ACCOUNT_ID: "0".repeat(32), R2_ACCESS_KEY: "synthetic", R2_SECRET_KEY: "synthetic", R2_BUCKET: "synthetic-teacher",
      ZOOM_ACCOUNT_ID: "synthetic", ZOOM_CLIENT_ID: "synthetic", ZOOM_CLIENT_SECRET: "synthetic", RESEND_API_KEY: "", ADMIN_EMAILS: "",
    });
    // Zoom answers locally; any other outside call fails, so the test can never reach a real service.
    const zoomCalls = [];
    globalThis.fetch = async (url, options = {}) => {
      const target = new URL(url);
      if (target.hostname === "127.0.0.1") return realFetch(url, options);
      if (!/(^|\.)zoom\.us$/.test(target.hostname)) throw new Error("outside call blocked: " + target.hostname);
      if (target.pathname === "/oauth/token") return Response.json({ access_token: "synthetic", expires_in: 3600 });
      zoomCalls.push((options.method || "GET") + " " + target.pathname);
      if (options.method === "PATCH" || options.method === "DELETE") return new Response(null, { status: 204 });
      return Response.json({ id: 9000 + zoomCalls.length, join_url: "https://zoom.us/j/1", start_url: START_URL, password: "x" });
    };

    const express = (await import("express")).default;
    const cookieParser = (await import("cookie-parser")).default;
    const jwt = (await import("jsonwebtoken")).default;
    const bcrypt = (await import("bcrypt")).default;
    const { configureAccountChecks } = await import("../middleware/requireAuth.js");
    const { createAdminPageGuard } = await import("../middleware/requireAdmin.js");
    routePool = (await import("../config/db.js")).default;
    configureAccountChecks(db);
    await (await import("../services/live-features.js")).detectLiveFeatures(db);
    (await import("../services/recording-worker.js")).recordingStorage.head = async () => ({ ContentLength: 1000 });

    const one = async (text, params) => (await db.query(text, params)).rows[0];
    const user = async (label, role) => (await one(
      `INSERT INTO users(email,password_hash,name,phone,class,branch,role,email_verified) VALUES($1,'x',$2,'22000000','bac','informatique',$3,true) RETURNING id`,
      [`${label}@example.invalid`, label, role])).id;
    const course = async title => (await one("INSERT INTO courses(title,description,price,is_published) VALUES($1,'x',50,true) RETURNING id", [title])).id;
    const chapter = async (title, ...courseIds) => {
      const { id } = await one("INSERT INTO modules(course_id,title,order_index) VALUES($1,$2,0) RETURNING id", [courseIds[0], title]);
      for (const [index, courseId] of courseIds.entries()) await db.query("INSERT INTO course_modules(course_id,module_id,order_index) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", [courseId, id, index]);
      return id;
    };
    const lesson = async (moduleId, title) => (await one("INSERT INTO lessons(module_id,title,type,order_index,content,video_key) VALUES($1,$2,'video',0,'{}','lesson-videos/x/y.mp4') RETURNING id", [moduleId, title])).id;
    const file = async lessonId => (await one(`INSERT INTO learning_resources(lesson_id,title,file_name,object_key,content_type,file_size)
      VALUES($1,'Fiche','fiche.pdf',$2,'application/pdf',2048) RETURNING id`, [lessonId, `learning-resources/lessons/${lessonId}/fiche.pdf`])).id;
    const inDays = days => new Date(Date.now() + days * 86400000).toISOString();
    const session = async (courseId, title, days, extra = {}) => {
      const row = { course_id: courseId, title, scheduled_at: inDays(days), duration_minutes: 60, status: "scheduled", zoom_meeting_id: "77" + Math.abs(Math.round(days * 100)), zoom_join_url: "https://zoom.us/j/7", zoom_start_url: START_URL, ...extra };
      const keys = Object.keys(row);
      return (await one(`INSERT INTO live_sessions(${keys}) VALUES(${keys.map((_, index) => "$" + (index + 1))}) RETURNING id`, Object.values(row))).id;
    };

    const admin = await user("admin", "admin"), student = await user("student", "user");
    const [algo, english] = [await course("Algorithmique Bac Info"), await course("Anglais Bac")];
    await db.query("INSERT INTO enrollments(user_id,course_id,amount_paid) VALUES($1,$2,50)", [student, algo]);
    const [mine, shared, foreign] = [await chapter("Les tris", algo), await chapter("Révision commune", algo, english), await chapter("Grammar", english)];
    const [myLesson, sharedLesson, foreignLesson] = [await lesson(mine, "Tri à bulles"), await lesson(shared, "Méthode"), await lesson(foreign, "Tenses")];
    const [myFile, sharedFile, foreignFile] = [await file(myLesson), await file(sharedLesson), await file(foreignLesson)];
    const offer = (await one("INSERT INTO offers(title,fixed_price) VALUES('Offre annuelle',200) RETURNING id")).id;

    const app = express();
    app.use(cookieParser(), express.json());
    app.use("/admin", createAdminPageGuard());
    app.use(express.static(fileURLToPath(new URL("../public", import.meta.url))));
    app.set("view engine", "ejs"); app.set("views", fileURLToPath(new URL("../views", import.meta.url)));
    // Same order as server.js.
    app.use((await import("../routes/teacher.js")).createTeacherRouter({ db, signUrl: async key => "https://files.invalid/" + key }));
    app.use("/api/live", (await import("../routes/live.js")).default);
    app.use("/api/session", (await import("../routes/session.js")).default);
    app.use((await import("../routes/auth-api.js")).default);
    app.use((await import("../routes/admin-studio.js")).createAdminStudioRouter(db));
    app.use((await import("../routes/admin-teachers.js")).createAdminTeachersRouter(db));
    app.use((await import("../routes/admin-api.js")).default);
    app.use((await import("../routes/pages.js")).default);
    app.use((req, res) => res.status(404).json({ error: "Route not found" }));
    server = app.listen(0, "127.0.0.1"); await once(server, "listening");
    const origin = `http://127.0.0.1:${server.address().port}`;
    const token = (who, role) => jwt.sign({ id: who, role, email: "x@example.invalid" }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "1h" });
    const roles = new Map([[admin, "admin"], [student, "user"]]);
    const api = async (who, method, path, body) => {
      const response = await realFetch(origin + path, { method, redirect: "manual",
        headers: { ...(who ? { cookie: "synta_access=" + token(who, roles.get(who) || "teacher") } : {}), "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await response.text();
      let data; try { data = JSON.parse(text); } catch { data = text; }
      return { status: response.status, body: data, text, location: response.headers.get("location") };
    };

    await t.test("closed before the migration, which is repeatable", async () => {
      const early = await user("early", "teacher");
      assert.equal((await api(admin, "GET", "/api/admin/teachers")).status, 503);
      assert.equal((await api(early, "GET", "/enseignant")).status, 503);
      assert.equal((await api(early, "GET", "/api/admin/courses")).status, 403);
      await db.query("DELETE FROM users WHERE id = $1", [early]);
      files.set(MIGRATION, sql);
      const run = await runMigrations(db, files);
      assert.equal(run.code, 0, run.logs.join("\n"));
      await db.query(sql);
    });

    let teacher, other;
    await t.test("only an admin creates a teacher, with valid details and chosen courses", async () => {
      const details = { name: "Prof Algo", email: "Prof@Example.invalid", password: "motdepasse-prof", courseIds: [algo] };
      assert.equal((await api(null, "POST", "/api/admin/teachers", details)).status, 401);
      assert.equal((await api(student, "POST", "/api/admin/teachers", details)).status, 403);
      assert.equal((await api(admin, "POST", "/api/admin/teachers", { ...details, password: "court" })).status, 400);
      assert.equal((await api(admin, "POST", "/api/admin/teachers", { ...details, email: "faux" })).status, 400);
      assert.equal((await api(admin, "POST", "/api/admin/teachers", { ...details, courseIds: [randomUUID()] })).status, 400);
      assert.equal((await db.query("SELECT 1 FROM users WHERE role='teacher'")).rowCount, 0, "a refused creation leaves nothing");
      const created = await api(admin, "POST", "/api/admin/teachers", details);
      assert.equal(created.status, 201, created.text);
      teacher = created.body.id;
      assert.equal((await api(admin, "POST", "/api/admin/teachers", details)).status, 409);
      // An existing student is never converted.
      assert.equal((await api(admin, "POST", "/api/admin/teachers", { ...details, email: "student@example.invalid" })).status, 409);
      other = (await api(admin, "POST", "/api/admin/teachers", { ...details, name: "Prof Anglais", email: "anglais@example.invalid", courseIds: [english] })).body.id;
      const list = await api(admin, "GET", "/api/admin/teachers");
      assert.deepEqual(list.body.teachers.map(row => [row.name, row.course_ids]), [["Prof Algo", [algo]], ["Prof Anglais", [english]]]);
      assert.doesNotMatch(list.text, /password|\$2b\$/);
      const { password_hash } = await one("SELECT password_hash FROM users WHERE id=$1", [teacher]);
      assert.ok(await bcrypt.compare(details.password, password_hash));
      const log = await db.query("SELECT metadata::text AS text FROM admin_audit_log WHERE action LIKE 'teacher.%'");
      assert.equal(log.rowCount, 2);
      assert.ok(log.rows.every(row => !/motdepasse|example/.test(row.text)));
    });

    await t.test("the teacher signs in on the normal page and lands in their space", async () => {
      const login = await api(null, "POST", "/api/auth/login", { email: "prof@example.invalid", password: "motdepasse-prof" });
      assert.equal(login.status, 200, login.text);
      assert.deepEqual([login.body.user.role, login.body.needsOnboarding], ["teacher", false]);
      assert.equal((await api(teacher, "GET", "/dashboard")).location, "/enseignant");
      const page = await api(teacher, "GET", "/enseignant");
      assert.equal(page.status, 200);
      assert.match(page.text, /Prof|x@example\.invalid/);
      assert.equal((await api(student, "GET", "/enseignant")).location, "/dashboard");
      assert.equal((await api(null, "GET", "/enseignant")).status, 302);
    });

    await t.test("sees only their own courses and chapters", async () => {
      const courses = await api(teacher, "GET", "/api/admin/courses");
      assert.deepEqual(courses.body.data.map(row => row.id), [algo]);
      assert.doesNotMatch(courses.text, /price|offers_ids/);
      const chapters = await api(teacher, "GET", "/api/admin/studio/chapters");
      assert.deepEqual(chapters.body.chapters.map(row => [row.title, row.locked]), [["Les tris", false], ["Révision commune", true]]);
      assert.doesNotMatch(chapters.text, /Anglais/);
      const open = await api(teacher, "GET", "/api/admin/studio/chapters/" + shared);
      assert.equal(open.status, 200, open.text);
      assert.doesNotMatch(open.text, /Anglais/);
      assert.equal((await api(teacher, "GET", "/api/admin/studio/chapters/" + foreign)).status, 404);
      assert.equal((await api(teacher, "GET", "/api/admin/studio/chapters/not-an-id")).status, 404);
      const full = await api(admin, "GET", "/api/admin/studio/chapters");
      assert.equal(full.body.chapters.length, 3, "the admin still sees everything");
      assert.ok(!("locked" in full.body.chapters[0]));
    });

    await t.test("edits their own chapters and lessons", async () => {
      const created = await api(teacher, "POST", `/api/admin/courses/${algo}/modules`, { title: "La récursivité", orderIndex: 2 });
      assert.equal(created.status, 201, created.text);
      const added = await api(teacher, "POST", `/api/admin/modules/${created.body.moduleId}/lessons`, { title: "Factorielle", type: "pdf", isPreview: true });
      assert.equal(added.status, 201, added.text);
      assert.equal(added.body.data.is_preview, false, "free preview stays an admin decision");
      assert.equal((await api(teacher, "PATCH", "/api/admin/lessons/" + myLesson, { title: "Tri à bulles (corrigé)", isPreview: true })).status, 200);
      assert.deepEqual(await one("SELECT title, is_preview FROM lessons WHERE id=$1", [myLesson]), { title: "Tri à bulles (corrigé)", is_preview: false });
      assert.equal((await api(teacher, "PATCH", "/api/admin/modules/" + mine, { title: "Les algorithmes de tri" })).status, 200);
      assert.equal((await api(teacher, "PATCH", `/api/admin/courses/${algo}/modules/${mine}`, { orderIndex: 1 })).status, 200);
      const upload = await api(teacher, "POST", "/api/admin/resources/upload-url", { lessonId: myLesson, fileName: "serie.pdf", contentType: "application/pdf", size: 1000 });
      assert.equal(upload.status, 200, upload.text);
      const resource = { lessonId: myLesson, fileName: "serie.pdf", contentType: "application/pdf", size: 1000 };
      assert.equal((await api(teacher, "POST", "/api/admin/resources", { ...resource, key: upload.body.key })).status, 201);
      assert.equal((await api(teacher, "POST", "/api/admin/resources", { ...resource, key: `learning-resources/lessons/${foreignLesson}/a.pdf` })).status, 400);
      assert.equal((await api(teacher, "GET", "/api/teacher/resources/" + myFile)).status, 303);
      assert.equal((await api(teacher, "GET", `/api/teacher/lessons/${myLesson}/video`)).status, 303);
      assert.equal((await api(teacher, "GET", "/api/teacher/resources/" + sharedFile)).status, 303, "a shared chapter can be read");
    });

    const refused = async (who, cases) => {
      for (const [method, path, body] of cases) {
        const { status, text } = await api(who, method, path, body);
        assert.ok(status === 403 || status === 404, `${method} ${path} answered ${status} ${text.slice(0, 120)}`);
      }
    };
    const snapshot = async () => JSON.stringify([
      (await db.query("SELECT * FROM modules WHERE id = ANY($1) ORDER BY id", [[shared, foreign]])).rows, (await db.query("SELECT * FROM lessons WHERE module_id = ANY($1) ORDER BY id", [[shared, foreign]])).rows,
      (await db.query("SELECT * FROM course_modules WHERE course_id = $1 ORDER BY module_id", [english])).rows, (await db.query("SELECT * FROM learning_resources WHERE id = ANY($1) ORDER BY id", [[sharedFile, foreignFile]])).rows]);

    await t.test("shared chapters are read-only and other courses are closed", async () => {
      const before = await snapshot();
      for (const [moduleId, lessonId, fileId] of [[shared, sharedLesson, sharedFile], [foreign, foreignLesson, foreignFile]]) {
        await refused(teacher, [
          ["PATCH", "/api/admin/modules/" + moduleId, { title: "Piraté" }], ["DELETE", "/api/admin/studio/chapters/" + moduleId],
          ["POST", `/api/admin/modules/${moduleId}/lessons`, { title: "Intrus", type: "pdf" }], ["POST", `/api/admin/courses/${algo}/modules`, { moduleId }],
          ["PATCH", "/api/admin/lessons/" + lessonId, { title: "Piraté" }], ["DELETE", "/api/admin/lessons/" + lessonId],
          ["POST", `/api/admin/lessons/${lessonId}/video-upload-url`, { fileName: "a.mp4", size: 10 }], ["PATCH", `/api/admin/lessons/${lessonId}/video`, { key: null }],
          ["GET", `/api/admin/lessons/${lessonId}/video-url`], ["POST", `/api/admin/lessons/${lessonId}/thumbnail-upload-url`, { size: 10 }],
          ["POST", "/api/admin/resources/upload-url", { lessonId, fileName: "a.pdf", contentType: "application/pdf", size: 10 }],
          ["POST", "/api/admin/resources", { lessonId, fileName: "a.pdf", contentType: "application/pdf", size: 10, key: `learning-resources/lessons/${lessonId}/a.pdf` }],
          ["DELETE", "/api/admin/resources/" + fileId],
        ]);
      }
      await refused(teacher, [["GET", `/api/admin/courses/${english}/modules`], ["POST", `/api/admin/courses/${english}/modules`, { title: "Intrus" }],
        ["PATCH", `/api/admin/courses/${english}/modules/${foreign}`, { orderIndex: 9 }], ["DELETE", `/api/admin/courses/${english}/modules/${foreign}`],
        ["GET", "/api/teacher/resources/" + foreignFile], ["GET", `/api/teacher/lessons/${foreignLesson}/video`]]);
      assert.equal(await snapshot(), before);
    });

    await t.test("payments, offers, students, settings and other admin pages stay closed", async () => {
      await refused(teacher, [
        ["GET", "/api/admin/payments"], ["GET", "/api/admin/students"], ["GET", "/api/admin/student/" + student], ["GET", "/api/admin/offers"],
        ["POST", "/api/admin/change-student-password", { studentId: student, newPassword: "motdepasse-pirate" }],
        ["POST", "/api/admin/courses", { id: algo, title: "Gratuit", price: 0, is_free: true }], ["DELETE", "/api/admin/courses/" + algo], ["GET", `/api/admin/courses/${algo}/deletion-preview`],
        ["GET", "/api/admin/modules/library"], ["GET", "/api/admin/course-images"], ["GET", "/api/admin/teachers"], ["POST", "/api/admin/teachers", {}],
        ["PATCH", "/api/admin/teachers/" + teacher, { courseIds: [algo, english] }], ["GET", "/api/live/admin/sessions"], ["POST", "/api/live/replays", {}],
      ]);
      for (const path of ["/admin/dashboard.html", "/admin/pages/payments.html", "/admin/pages/students.html", "/admin/pages/teachers.html", "/admin/js/session-manager.js"]) {
        assert.equal((await api(teacher, "GET", path)).status, 403, path);
      }
      for (const path of ["/admin/pages/studio.html", "/admin/js/studio.js", "/admin/js/lesson-tools.js", "/admin/css/studio.css"]) {
        assert.equal((await api(teacher, "GET", path)).status, 200, path);
        assert.equal((await api(student, "GET", path)).status, 403, path);
      }
      // A student, or a token that lies about its role, gets nothing.
      const liar = await realFetch(origin + "/api/admin/courses", { headers: { cookie: "synta_access=" + token(student, "teacher") } });
      assert.equal(liar.status, 403);
      await refused(student, [["GET", "/api/teacher/sessions"], ["PATCH", "/api/admin/lessons/" + myLesson, { title: "x" }], ["DELETE", "/api/live/" + randomUUID()]]);
    });

    let created;
    await t.test("creates, postpones and cancels their own live sessions", async () => {
      const [englishLive, offerLive, pastLive] = [await session(english, "Oral", 3), await session(algo, "Réservée à une offre", 4, { offer_id: offer }), await session(algo, "Les tableaux", -2, { status: "completed", replay_url: "live-replays/x/replay.mp4" })];
      const body = { courseId: algo, title: "Tri par insertion", description: "Révision", startTimes: [inDays(5), inDays(12)], durationMinutes: 90 };
      for (const bad of [{ title: " " }, { startTimes: [inDays(-1)] }, { startTimes: [] }, { durationMinutes: 5 }, { durationMinutes: 9000 }]) {
        assert.equal((await api(teacher, "POST", "/api/live/schedule", { ...body, ...bad })).status, 400, JSON.stringify(bad));
      }
      assert.equal((await api(teacher, "POST", "/api/live/schedule", { ...body, courseId: english })).status, 403);
      assert.equal(zoomCalls.length, 0, "a refusal never reaches Zoom");
      const clash = await api(teacher, "POST", "/api/live/schedule", { ...body, startTimes: [new Date(Date.parse(inDays(3)) + 600000).toISOString()] });
      assert.equal(clash.status, 409, "one Zoom account: two rooms at once are refused");
      assert.doesNotMatch(clash.text, /Oral/);
      // Offers and invited students sent by hand are dropped.
      const done = await api(teacher, "POST", "/api/live/schedule", { ...body, offerId: offer, grantedStudentIds: [student], courseIds: [english], offerIds: [offer] });
      assert.equal(done.status, 201, done.text);
      assert.doesNotMatch(done.text, /host-secret|start_url/);
      const rows = (await db.query("SELECT id, course_id, offer_id, granted_student_ids FROM live_sessions WHERE title='Tri par insertion' ORDER BY scheduled_at")).rows;
      assert.equal(rows.length, 2);
      assert.ok(rows.every(row => row.course_id === algo && row.offer_id === null && row.granted_student_ids === null));
      created = rows[0].id;

      const list = await api(teacher, "GET", "/api/teacher/sessions");
      assert.doesNotMatch(list.text, /zoom|host-secret|Oral|offer|student/i);
      const rights = Object.fromEntries(list.body.sessions.map(row => [row.title, [row.can_host, row.can_manage, row.has_replay]]));
      assert.deepEqual(rights, { "Tri par insertion": [true, true, false], "Réservée à une offre": [true, false, false], "Les tableaux": [false, false, true] });

      const host = await api(teacher, "GET", `/enseignant/seances/${created}/lancer`);
      assert.deepEqual([host.status, host.location], [303, START_URL]);
      assert.equal((await api(teacher, "GET", `/api/teacher/sessions/${pastLive}/replay`)).status, 303);
      for (const who of [student, other]) assert.equal((await api(who, "GET", `/enseignant/seances/${created}/lancer`)).status, 404);

      const { scheduled_at } = await one("SELECT scheduled_at FROM live_sessions WHERE id=$1", [created]);
      const moved = await api(teacher, "PATCH", `/api/live/${created}/reschedule`, { startTime: inDays(6), expectedStartTime: scheduled_at });
      assert.equal(moved.status, 200, moved.text);
      await refused(teacher, [
        ["GET", `/enseignant/seances/${englishLive}/lancer`], ["DELETE", "/api/live/" + englishLive], ["PATCH", `/api/live/${englishLive}/reschedule`, { startTime: inDays(8), expectedStartTime: inDays(3) }],
        ["DELETE", "/api/live/" + offerLive], ["DELETE", "/api/live/" + pastLive], ["DELETE", `/api/live/${created}?series=true`],
        ["PATCH", `/api/live/${englishLive}/details`, { title: "x" }], ["PATCH", `/api/live/${created}/replay`, { replayKey: "" }],
        ["POST", "/api/admin/resources/upload-url", { liveSessionId: englishLive, fileName: "a.pdf", contentType: "application/pdf", size: 10 }],
      ]);
      const upload = await api(teacher, "POST", "/api/admin/resources/upload-url", { liveSessionId: created, fileName: "support.pdf", contentType: "application/pdf", size: 10 });
      assert.equal(upload.status, 200, upload.text);
      const cancelled = await api(teacher, "DELETE", "/api/live/" + created, { notify: true, note: "Je suis malade" });
      assert.equal(cancelled.status, 200, cancelled.text);
      assert.deepEqual(cancelled.body.cancelledIds, [created]);
      assert.equal((await one("SELECT COUNT(*)::int AS n FROM live_sessions WHERE status='cancelled'")).n, 1);
      assert.ok((await one("SELECT COUNT(*)::int AS n FROM notifications WHERE user_id=$1", [student])).n >= 2, "students are told about the change and the cancellation");
    });

    await t.test("publishes the Zoom replay of their own finished sessions only", async () => {
      const recorded = async (sessionId, start, status = "needs_review") => {
        const { zoom_meeting_id } = await one("SELECT zoom_meeting_id FROM live_sessions WHERE id=$1", [sessionId]);
        const occurrence = "occ-" + sessionId;
        await db.query(`INSERT INTO zoom_recording_occurrences(occurrence_uuid,meeting_id,live_session_id,resolution) VALUES($1,$2,$3,'matched') ON CONFLICT DO NOTHING`, [occurrence, zoom_meeting_id, sessionId]);
        return (await one(`INSERT INTO zoom_recording_imports(zoom_meeting_id,zoom_meeting_uuid,zoom_file_id,recording_start,recording_end,download_url,live_session_id,status,object_key)
          VALUES($1,$2,$3,$4::timestamptz,$4::timestamptz + INTERVAL '40 minutes','https://zoom.us/private-file',$5,$6,$7) RETURNING id`,
        [zoom_meeting_id, occurrence, randomUUID(), start, sessionId, status, `live-replays/${sessionId}/${randomUUID()}.mp4`])).id;
      };
      const [done, soon, english1] = [await session(algo, "Les matrices", -3, { status: "completed" }), await session(algo, "Bientôt", 30), await session(english, "Listening", -4, { status: "completed" })];
      const [first, second] = [await recorded(done, inDays(-3)), await recorded(done, new Date(Date.parse(inDays(-3)) + 3600000).toISOString())];
      await db.query("UPDATE zoom_recording_imports SET recording_end = recording_end + INTERVAL '30 minutes' WHERE id=$1", [second]);
      const [early, foreignPart] = [await recorded(soon, inDays(-1)), await recorded(english1, inDays(-4))];

      const list = await api(teacher, "GET", `/api/teacher/sessions/${done}/recordings`);
      assert.deepEqual(list.body.recordings.map(row => [row.id, row.status]), [[first, "needs_review"], [second, "needs_review"]], list.text);
      assert.deepEqual(list.body.recordings.map(row => row.suggested), [false, true], "the longest part is suggested");
      assert.doesNotMatch(list.text, /private-file|object_key|live-replays/);
      const watch = await api(teacher, "GET", `/api/teacher/recordings/${first}/video`);
      assert.equal(watch.status, 303, watch.text);

      const publish = (who, sessionId, importIds) => api(who, "POST", "/api/live/admin/recordings/publish", { sessionId, importIds });
      for (const [who, sessionId, part] of [[teacher, soon, early], [teacher, english1, foreignPart], [other, done, first], [student, done, first]]) {
        assert.equal((await publish(who, sessionId, [part])).status, 403);
        assert.equal((await api(who, "GET", `/api/teacher/recordings/${part}/video`)).status, 404);
      }
      assert.ok((await publish(teacher, done, [foreignPart])).status >= 400, "a recording of another session is refused");
      assert.equal((await one("SELECT COUNT(*)::int AS n FROM zoom_recording_imports WHERE status='published'")).n, 0);

      const published = await publish(teacher, done, [second]);
      assert.equal(published.status, 200, published.text);
      assert.deepEqual((await db.query("SELECT status FROM zoom_recording_imports WHERE id = ANY($1) ORDER BY recording_start", [[first, second]])).rows.map(row => row.status), ["needs_review", "published"]);
      assert.ok((await one("SELECT replay_url FROM live_sessions WHERE id=$1", [done])).replay_url);
      await refused(teacher, [["GET", "/api/live/admin/recordings"], ["DELETE", "/api/live/admin/recordings/" + first], ["POST", `/api/live/admin/recordings/${first}/retry`],
        ["POST", "/api/live/admin/recordings/zoom-cleanup", { sessionId: done }], ["POST", "/api/live/admin/recordings/resolve", {}], ["PUT", `/api/live/${done}/replay-shares`, {}]]);
      // Left unpublished for the screen test.
      await db.query("UPDATE live_sessions SET replay_url=NULL WHERE id=$1", [done]);
      await db.query("UPDATE zoom_recording_imports SET status='needs_review' WHERE live_session_id=$1", [done]);
    });

    await t.test("details: title and description only, on their own plain sessions", async () => {
      const [mine, foreign, live] = [await session(algo, "Titre à corriger", 40), await session(english, "Pas à lui", 41), await session(algo, "En cours", -0.01)];
      const before = await one("SELECT scheduled_at, duration_minutes, course_id FROM live_sessions WHERE id=$1", [mine]);
      const edit = (who, id, body) => api(who, "PATCH", `/api/live/${id}/details`, body);
      const saved = await edit(teacher, mine, { title: " Corrigé ", description: "Chapitre 2", courseId: english, startTime: inDays(50), durationMinutes: 5 });
      assert.equal(saved.status, 200, saved.text);
      const after = await one("SELECT title, description, scheduled_at, duration_minutes, course_id FROM live_sessions WHERE id=$1", [mine]);
      assert.deepEqual(after, { title: "Corrigé", description: "Chapitre 2", ...before }, "time, duration and course are never taken from the request");
      assert.equal((await edit(teacher, mine, { title: " " })).status, 400);
      for (const [who, id] of [[teacher, foreign], [teacher, live], [other, mine], [student, mine]]) assert.equal((await edit(who, id, { title: "x" })).status, 403);
      await db.query("DELETE FROM live_sessions WHERE id = ANY($1)", [[mine, foreign, live]]);
    });

    await t.test("finishes their own started session only", async () => {
      const [live, soon, foreign] = [await session(algo, "Commencée", -0.01), await session(algo, "Pas encore", 42), await session(english, "Autre prof", -0.01)];
      const finish = (who, id) => api(who, "PATCH", `/api/live/${id}/finish`);
      const flags = async id => (await api(teacher, "GET", "/api/teacher/sessions")).body.sessions.find(row => row.id === id);
      assert.deepEqual([(await flags(live)).can_finish, (await flags(soon)).can_finish], [true, false]);
      for (const [who, id] of [[teacher, soon], [teacher, foreign], [other, live], [student, live]]) assert.equal((await finish(who, id)).status, 403);
      const done = await finish(teacher, live);
      assert.equal(done.status, 200, done.text);
      const after = await flags(live);
      assert.deepEqual([after.status, after.ended, after.can_finish, after.can_host], ["completed", true, false, false]);
      assert.equal((await one("SELECT status FROM live_sessions WHERE id=$1", [foreign])).status, "scheduled");
      await db.query("DELETE FROM live_sessions WHERE id = ANY($1)", [[live, soon, foreign]]);
    });

    if (process.env.TIMED_QA_CHROME) await t.test("the two screens work on phone and desktop", async () => {
      const { withTimedOfferBrowser } = await import("./timed-offer-browser.js");
      const { id: sorting } = await one("SELECT id FROM live_sessions WHERE title='Tri par insertion' AND status='scheduled' LIMIT 1");
      for (const [index, name] of ["Série 4 : les tris.pdf", "tri_insertion.py", "Correction.pdf", "Rappel de cours.pdf", "donnees.csv", "Exercice 2.pdf"].entries()) {
        await db.query("INSERT INTO learning_resources(title,file_name,content_type,file_size,object_key,live_session_id) VALUES($1,$1,'application/octet-stream',$2,$3,$4)", [name, 40000 + index * 900000, "resources/" + randomUUID(), sorting]);
      }
      await session(algo, "Les boucles", -0.01);
      await withTimedOfferBrowser(process.env.TIMED_QA_CHROME, origin, async ({ open, evaluate, until, errors, screenshot }) => {
        const shoot = async label => { if (shots) await screenshot(`${shots}/${label}.png`); };
        const fits = async label => assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), label + " scrolls sideways");
        for (const width of [360, 1440]) {
          await open("/enseignant", token(teacher, "teacher"), width);
          await until(() => evaluate("document.querySelectorAll('.agenda > li').length >= 3"), "sessions listed");
          assert.equal(await evaluate("document.querySelector('.next h2').textContent + '|' + document.querySelectorAll('.next .launch').length"), "Les boucles|1", "the session of the moment is on top");
          assert.equal(await evaluate("document.querySelectorAll('.agenda .launch').length"), 0, "a session of another day has no launch button");
          assert.ok(!await evaluate("document.getElementById('session-list').textContent.includes('Les boucles')"), "not listed twice");
          assert.ok(!/undefined|null|NaN/.test(await evaluate("document.getElementById('view-seances').textContent")), "no stray value on the page");
          assert.equal(await evaluate("new Set([...document.querySelectorAll('[data-filter]')].map(item => item.offsetTop)).size"), 1, "the tabs stay on one line");
          await fits("sessions " + width); await shoot("sessions-" + width);
          await evaluate("document.getElementById('new-session').click()");
          await until(() => evaluate("document.getElementById('session-dialog').open"), "dialog");
          await fits("dialog " + width); await shoot("dialog-" + width);
          await evaluate("history.back()");
          await until(() => evaluate("!document.getElementById('session-dialog').open"), "back closes the dialog");
          // « Gérer la séance » on an upcoming session: files first, then details; back closes only the dialog on top.
          await evaluate("[...document.querySelectorAll('.agenda > li')].find(item => item.textContent.includes('Tri par insertion')).querySelector('.actions button').click()");
          await until(() => evaluate("document.getElementById('manager').open"), "manager");
          assert.equal(await evaluate("document.querySelectorAll('#manager-panel .files > li').length"), 6);
          assert.equal(await evaluate("(() => { const search = document.querySelector('#manager-panel [type=search]'); const shown = value => { search.value = value; search.dispatchEvent(new Event('input')); return [...document.querySelectorAll('#manager-panel .files > li')].filter(item => !item.hidden).length; }; return shown('tri') + '|' + shown(''); })()"), "2|6");
          await fits("files " + width); await shoot("files-" + width);
          await evaluate("document.getElementById('tab-details').click()");
          assert.ok(await evaluate("document.getElementById('manager-panel').textContent.includes('Ouvrir la salle en avance')"));
          await fits("details " + width); await shoot("details-" + width);
          await evaluate("[...document.querySelectorAll('#manager-panel button')].find(item => item.textContent === 'Reporter la séance').click()");
          await until(() => evaluate("document.getElementById('session-dialog').open"), "postpone opens above");
          await evaluate("document.getElementById('session-close').click()");
          await until(() => evaluate("!document.getElementById('session-dialog').open && document.getElementById('manager').open"), "back to the manager");
          await new Promise(resolve => setTimeout(resolve, 150));
          await evaluate("history.back()");
          await until(() => evaluate("!document.getElementById('manager').open"), "back closes the manager");
          await evaluate(`document.querySelector('[data-filter=todo]').click(); [...document.querySelectorAll('.agenda li')].find(item => item.querySelector('h3')?.textContent === 'Les matrices').querySelector('.actions button').click()`);
          await until(() => evaluate("document.querySelectorAll('#recordings video').length === 2"), "recordings listed");
          assert.deepEqual(await evaluate("[[...document.querySelectorAll('#recordings input')].map(input => input.checked), document.getElementById('replay-submit').disabled]"), [[true, false], false], "the longest part is first and ready to publish");
          assert.ok(await evaluate("[...document.querySelectorAll('.publish-files button')].some(item => item.textContent === 'Ajouter des ressources')"), "resources are added in the same place");
          await fits("replay " + width); await shoot("replay-" + width);
          await evaluate("history.back()");
          await until(() => evaluate("!document.getElementById('manager').open"), "back closes the manager again");
          await shoot("todo-" + width);
          await evaluate("location.hash = '#cours'");
          const frame = "document.getElementById('view-cours').contentDocument";
          await until(() => evaluate(`${frame}.querySelectorAll('.chapter-item').length === 3`), "chapters listed");
          if (width > 900) await until(() => evaluate(`!${frame}.getElementById('chapter-view').hidden && ${frame}.getElementById('chapter-title').textContent === ${frame}.querySelector('.chapter-item strong').textContent`), "first chapter already open");
          else assert.equal(await evaluate(`${frame}.getElementById('chapter-view').hidden`), true, "phones start on the list");
          await evaluate(`[...${frame}.querySelectorAll('.chapter-item')].find(item => item.textContent.includes('algorithmes de tri')).click()`);
          await until(() => evaluate(`${frame}.getElementById('chapter-title').textContent.includes('algorithmes de tri') && ${frame}.querySelector('.lesson-block')`), "chapter opened");
          assert.equal(await evaluate(`${frame}.getElementById('new-lesson').offsetParent !== null`), true);
          assert.equal(await evaluate(`[...${frame}.querySelectorAll('.courses-card, .course-level')].some(item => item.offsetParent)`), false, "no course links or activities");
          await shoot("cours-" + width);
          await evaluate(`${frame}.defaultView.history.back()`);
          await evaluate(`[...${frame}.querySelectorAll('.chapter-item')].find(item => item.textContent.includes('Révision')).click()`);
          await until(() => evaluate(`!${frame}.getElementById('chapter-locked').hidden`), "shared chapter is announced");
          assert.equal(await evaluate(`${frame}.getElementById('new-lesson').offsetParent === null`), true);
          await shoot("partage-" + width);

          await open("/admin/pages/teachers.html", token(admin, "admin"), width);
          await until(() => evaluate("document.querySelectorAll('#teachers li').length === 2"), "teachers listed");
          await evaluate("document.querySelector('#teachers button').click()");
          assert.equal(await evaluate("document.querySelectorAll('#courses input:checked').length"), 1);
          await fits("admin " + width); await shoot("admin-" + width);
        }
        // Creating a session from the page itself.
        await open("/enseignant", token(teacher, "teacher"), 1440);
        await until(() => evaluate("!document.getElementById('new-session').disabled && document.querySelector('.agenda li')"), "page ready");
        await evaluate(`document.getElementById('new-session').click(); const f = document.getElementById('session-form').elements;
          f.title.value = 'Séance depuis la page'; f.date.value = '${inDays(20).slice(0, 10)}'; f.time.value = '18:30'; document.getElementById('session-submit').click()`);
        await until(() => evaluate("document.getElementById('session-list').textContent.includes('Séance depuis la page')"), "session created");
        assert.equal((await one("SELECT to_char(scheduled_at AT TIME ZONE 'Africa/Tunis','HH24:MI') AS at FROM live_sessions WHERE title='Séance depuis la page'")).at, "18:30");
        assert.equal(await evaluate("document.querySelectorAll('#view-seances .stop').length"), 1, "only the started session can be finished");
        await evaluate("window.confirm = () => true; document.querySelector('#view-seances .stop').click()");
        await until(() => evaluate("!document.querySelector('#view-seances .stop') && document.querySelector('.next h2').textContent !== 'Les boucles'"), "finished from the card");
        // Renaming, then cancelling, from the pop-up.
        const manage = title => evaluate(`[...document.querySelectorAll('.agenda > li')].find(item => item.querySelector('h3').textContent === '${title}').querySelector('.actions button').click(); document.getElementById('tab-details').click()`);
        await manage("Séance depuis la page");
        await evaluate("document.querySelector('#manager-panel input').value = 'Titre corrigé'; document.querySelector('#manager-panel [type=submit]').click()");
        await until(() => evaluate("document.getElementById('manager-title').textContent === 'Titre corrigé'"), "renamed");
        await evaluate("[...document.querySelectorAll('#manager-panel button')].find(item => item.textContent === 'Annuler la séance').click(); document.getElementById('session-submit').click()");
        await until(() => evaluate("!document.querySelector('dialog[open]') && !document.getElementById('session-list').textContent.includes('Titre corrigé')"), "cancelled, everything closed");
        await evaluate(`document.querySelector('[data-filter=todo]').click(); [...document.querySelectorAll('.agenda li')].find(item => item.querySelector('h3')?.textContent === 'Les matrices').querySelector('.actions button').click()`);
        await until(() => evaluate("document.querySelectorAll('#recordings input').length === 2"), "recordings ready");
        await evaluate("document.getElementById('replay-submit').click()");
        await until(() => evaluate("document.querySelector('#manager-panel .published') && document.getElementById('replay-submit')?.textContent === 'Remplacer le replay'"), "replay published from the page");
        await shoot("published");
        const real = errors.filter(message => !/Failed to load resource|ERR_/.test(message));
        assert.deepEqual(real, []);
      });
    });

    if (process.env.TIMED_QA_CHROME) await t.test("same course name in two classes: grouped and named by class", async () => {
      const { withTimedOfferBrowser } = await import("./timed-offer-browser.js");
      const twins = [];
      for (const [level, title] of [["3eme", "Boucles 3ème"], ["bac", "Récursivité Bac"]]) {
        const id = await course("Algorithme");
        twins.push(id);
        await db.query("UPDATE courses SET audience_type='academic' WHERE id=$1", [id]);
        await db.query("INSERT INTO course_audiences(course_id,class,branch) VALUES($1,$2,'informatique')", [id, level]);
        await db.query("INSERT INTO teacher_courses(teacher_id,course_id) VALUES($1,$2)", [other, id]);
        await session(id, title, level === "3eme" ? 12 : 11); await session(id, title + " (suite)", 20);
      }
      const chapter = (await one("INSERT INTO modules(course_id,title) VALUES($1,'Introduction') RETURNING id", [twins[1]])).id;
      await db.query("INSERT INTO course_modules(course_id,module_id) VALUES($1,$2) ON CONFLICT DO NOTHING", [twins[1], chapter]);
      await withTimedOfferBrowser(process.env.TIMED_QA_CHROME, origin, async ({ open, evaluate, until, errors, screenshot }) => {
        for (const width of [360, 1440]) {
          await open("/enseignant", token(other, "teacher"), width);
          await until(() => evaluate("document.querySelectorAll('.course-group').length >= 2"), "groups");
          const heads = await evaluate("[...document.querySelectorAll('.course-group > h2')].map(item => item.textContent)");
          assert.ok(heads.indexOf("Bac Info Algorithme") >= 0 && heads.indexOf("Bac Info Algorithme") < heads.indexOf("3ème Info Algorithme"), heads.join(" | "));
          assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"));
          if (shots) await screenshot(`${shots}/classes-${width}.png`);
          await evaluate(`{ const select = document.getElementById('course-filter'); select.value = '${twins[0]}'; select.dispatchEvent(new Event('change')); document.getElementById('new-session').click(); }`);
          assert.deepEqual(await evaluate("[...document.querySelectorAll('.agenda h3')].map(item => item.textContent)"), ["Boucles 3ème", "Boucles 3ème (suite)"]);
          assert.equal(await evaluate("document.querySelector('[data-filter=upcoming] span').textContent"), "2");
          assert.equal(await evaluate("document.getElementById('session-form').elements.courseId.selectedOptions[0].textContent"), "3ème Info — Algorithme");
          await evaluate("history.back()");
          await until(() => evaluate("!document.getElementById('session-dialog').open"), "closed");
          await evaluate("location.hash = '#cours'");
          const frame = "document.getElementById('view-cours').contentDocument";
          await until(() => evaluate(`[...${frame}.querySelectorAll('.chapter-group')].map(item => item.textContent).join('|').includes('3ème Info — Algorithme')`), "chapters by class");
          if (shots) await screenshot(`${shots}/classes-cours-${width}.png`);
        }
        await open("/admin/pages/teachers.html", token(admin, "admin"), 1440);
        await until(() => evaluate("document.getElementById('teachers').textContent.includes('Bac Info — Algorithme')"), "admin list names the class");
        await evaluate("[...document.querySelectorAll('#teachers li')].find(item => item.textContent.includes('3ème Info')).querySelector('button').click()");
        if (shots) await screenshot(`${shots}/classes-admin.png`);
        assert.deepEqual(errors.filter(message => !/Failed to load resource|ERR_/.test(message)), []);
      });
      await db.query("DELETE FROM live_sessions WHERE course_id = ANY($1)", [twins]);
      await db.query("DELETE FROM modules WHERE id=$1", [chapter]);
      await db.query("DELETE FROM courses WHERE id = ANY($1)", [twins]);
    });

    await t.test("free sessions: the chosen teacher gets every date, old campaigns included", async () => {
      const path = "/api/session/admin/campaigns";
      const details = { slug: "decouverte-algo", title: "Découverte Algorithme", target_class: "3eme", target_branches: ["informatique", "mathematiques"], duration_minutes: 60, is_active: true, is_default: false };
      const listed = async who => (await api(who, "GET", "/api/teacher/sessions")).body.sessions.filter(row => row.free);
      assert.deepEqual((await api(admin, "GET", path)).body.teachers.map(row => row.id).sort(), [teacher, other].sort());
      assert.equal((await api(teacher, "GET", path)).status, 403);
      assert.equal((await api(admin, "POST", path, { ...details, teacher_id: student })).status, 400, "only a teacher account");
      assert.equal((await api(admin, "POST", path, { ...details, teacher_id: "x" })).status, 400);
      const made = await api(admin, "POST", path, { ...details, scheduled_at: inDays(40), teacher_id: teacher });
      assert.equal(made.status, 201, made.text);
      const id = made.body.campaign.id, first = made.body.zoom.liveSessionId;
      assert.equal(made.body.campaign.teacher_id, teacher);
      const later = await session(null, "Séance gratuite · date suivante", 47, { free_session_id: id });
      await db.query("INSERT INTO free_session_reservations(live_session_id,user_id) VALUES($1,$2)", [later, student]);

      const mineNow = await listed(teacher);
      assert.deepEqual(mineNow.map(row => row.id).sort(), [first, later].sort(), "a date added later is included");
      assert.deepEqual(mineNow[0].free.audiences, [{ class: "3eme", branch: "informatique" }, { class: "3eme", branch: "mathematiques" }]);
      assert.equal(mineNow.find(row => row.id === later).free.reserved, 1);
      const text = JSON.stringify(mineNow);
      assert.ok(!text.includes(START_URL) && !text.includes(student) && !text.includes("student@"), "no host link, no student");
      assert.ok(mineNow.every(row => row.can_host && row.can_edit_files && !row.can_manage && !row.can_rename && !row.can_finish));
      assert.deepEqual(await listed(other), []);
      assert.equal((await api(teacher, "GET", "/enseignant/seances/" + first + "/lancer")).status, 303);
      assert.equal((await api(other, "GET", "/enseignant/seances/" + first + "/lancer")).status, 404);
      await refused(teacher, [
        ["PATCH", "/api/live/" + first + "/reschedule", { startTime: inDays(50) }],
        ["PATCH", "/api/live/" + first + "/details", { title: "x" }],
        ["PATCH", "/api/live/" + first + "/finish"],
        ["DELETE", "/api/live/" + first],
        ["PUT", path + "/" + id, details],
        ["GET", path + "/" + id + "/students"],
      ]);

      await db.query("UPDATE live_sessions SET scheduled_at = NOW() - INTERVAL '5 minutes' WHERE id = $1", [later]);
      await refused(other, [["PATCH", "/api/live/" + later + "/finish"]]);
      assert.equal((await api(teacher, "PATCH", "/api/live/" + later + "/finish")).status, 200);
      assert.equal((await listed(teacher)).find(row => row.id === later).ended, true);

      // An older browser page that does not send the field keeps the teacher; null removes them; another one replaces them.
      const saved = { ...details, scheduled_at: made.body.campaign.scheduled_at };
      assert.equal((await api(admin, "PUT", path + "/" + id, saved)).body.campaign.teacher_id, teacher);
      assert.equal((await api(admin, "PUT", path + "/" + id, { ...saved, teacher_id: other })).status, 200);
      assert.deepEqual([(await listed(teacher)).length, (await listed(other)).length], [0, 2]);
      assert.equal((await api(teacher, "GET", "/enseignant/seances/" + first + "/lancer")).status, 404);
      assert.equal((await api(admin, "PUT", path + "/" + id, { ...saved, teacher_id: null })).body.campaign.teacher_id, null);
      assert.deepEqual(await listed(other), []);

      // An old, closed campaign: reactivated with a new date and a teacher.
      const old = (await one("INSERT INTO free_sessions(slug,title,scheduled_at,is_active) VALUES('ancienne','Ancienne séance',NOW() - INTERVAL '60 days',false) RETURNING id")).id;
      await session(null, "Séance gratuite · Ancienne séance", -60, { free_session_id: old, status: "completed" });
      const revived = await api(admin, "PUT", path + "/" + old, { slug: "ancienne", title: "Ancienne séance", is_active: true, is_default: false, duration_minutes: 60, scheduled_at: inDays(44), teacher_id: teacher });
      assert.equal(revived.status, 200, revived.text);
      assert.deepEqual([revived.body.zoom.status, revived.body.campaign.is_active, revived.body.campaign.teacher_id], ["created", true, teacher]);
      assert.deepEqual((await listed(teacher)).map(row => row.ended), [false, true], "the new date and the past one");
      assert.equal((await api(admin, "PUT", path + "/" + id, { ...saved, teacher_id: teacher })).status, 200);

      if (process.env.TIMED_QA_CHROME) {
        const { withTimedOfferBrowser } = await import("./timed-offer-browser.js");
        await withTimedOfferBrowser(process.env.TIMED_QA_CHROME, origin, async ({ open, evaluate, until, errors, screenshot }) => {
          for (const width of [360, 1440]) {
            await open("/enseignant", token(teacher, "teacher"), width);
            await until(() => evaluate("document.querySelectorAll('.class-name.is-free').length === 2"), "free groups");
            const heads = await evaluate("[...document.querySelectorAll('.course-group > h2')].map(item => item.textContent)");
            assert.ok(heads.includes("Gratuite 3ème Info + 3ème Math Découverte Algorithme") && heads.includes("Gratuite Toutes les classes Ancienne séance"), heads.join(" | "));
            assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"));
            await evaluate(`{ const select = document.getElementById('course-filter'); select.value = '${id}'; select.dispatchEvent(new Event('change')); }`);
            assert.equal(await evaluate("document.querySelectorAll('.agenda h3').length"), 1);
            assert.match(await evaluate("document.querySelector('.agenda h3').textContent"), /^[A-Z][a-zé]+ \d+/, "the day replaces the repeated title");
            if (shots) await screenshot(`${shots}/free-${width}.png`);
            await open("/admin/pages/free-session.html", token(admin, "admin"), width);
            await until(() => evaluate(`Boolean(document.querySelector('.campaign[data-id="${id}"] [data-edit]'))`), "campaigns");
            await evaluate(`document.querySelector('.campaign[data-id="${id}"] [data-edit]').click()`);
            assert.deepEqual(await evaluate("[document.getElementById('c-teacher').value, document.getElementById('c-teacher-wrap').hidden]"), [teacher, false]);
            await evaluate("document.getElementById('c-teacher').scrollIntoView({ block: 'center' })");
            if (shots) await screenshot(`${shots}/free-admin-${width}.png`);
          }
          await evaluate("document.getElementById('c-teacher').value = ''; document.getElementById('btnSaveCampaign').click()");
          await until(async () => (await one("SELECT teacher_id FROM free_sessions WHERE id=$1", [id])).teacher_id === null, "removed from the form");
          assert.deepEqual(errors.filter(message => !/Failed to load resource|ERR_/.test(message)), []);
        });
      }
    });

    await t.test("changes by the admin apply at once", async () => {
      assert.equal((await api(admin, "PATCH", "/api/admin/teachers/" + student, { name: "Pas un prof" })).status, 404);
      assert.equal((await api(admin, "PATCH", "/api/admin/teachers/" + teacher, { courseIds: [algo, english] })).status, 200);
      assert.equal((await api(teacher, "GET", "/api/admin/studio/chapters")).body.chapters.every(row => !row.locked), true, "every course of the shared chapter is theirs now");
      assert.equal((await api(admin, "PATCH", "/api/admin/teachers/" + teacher, { courseIds: [] })).status, 200);
      assert.deepEqual((await api(teacher, "GET", "/api/admin/courses")).body.data, []);
      await refused(teacher, [["PATCH", "/api/admin/lessons/" + myLesson, { title: "x" }]]);
      assert.equal((await api(admin, "PATCH", "/api/admin/teachers/" + teacher, { active: false, courseIds: [algo] })).status, 200);
      assert.equal((await api(teacher, "GET", "/api/admin/courses")).status, 403);
      assert.equal((await one("SELECT COUNT(*)::int AS n FROM refresh_tokens WHERE user_id=$1 AND revoked_at IS NULL", [teacher])).n, 0);
      assert.equal((await api(null, "POST", "/api/auth/login", { email: "prof@example.invalid", password: "motdepasse-prof" })).status, 403);
      assert.equal((await api(admin, "PATCH", "/api/admin/teachers/" + teacher, { active: true, password: "nouveau-motdepasse" })).status, 200);
      assert.equal((await api(null, "POST", "/api/auth/login", { email: "prof@example.invalid", password: "nouveau-motdepasse" })).status, 200);
    });
  } finally {
    globalThis.fetch = realFetch;
    server?.closeAllConnections?.(); server?.close();
    await routePool?.end().catch(() => {});
    await db?.end().catch(() => {});
    await maintenance.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await maintenance.end();
  }
});
