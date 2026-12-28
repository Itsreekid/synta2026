// « Équipe » and « Mes appels » on disposable PostgreSQL through the real routes: closed before the migration, accounts managed by
// the admin only, an employee who reads the students of their classes and adds signed notes, everything else refused.
// With TIMED_QA_CHROME: both screens and the shared login page. Optional STAFF_SHOTS=<dir>.
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import pg from "pg";
import { runMigrations } from "./migration-runner-fixture.js";

const MIGRATION = "202612280002_staff_members.sql";

test("équipe", { skip: !process.env.BUGI_QA_POSTGRES_PORT, timeout: 240000 }, async t => {
  const connection = { host: "127.0.0.1", port: Number(process.env.BUGI_QA_POSTGRES_PORT), user: "bugi_qa", password: "bugi-synthetic-local-only", ssl: false };
  const maintenance = new pg.Pool({ ...connection, database: "postgres" });
  const name = "staff_space_" + randomUUID().replaceAll("-", "");
  const root = new URL("../../database/", import.meta.url);
  const shots = process.env.STAFF_SHOTS || null;
  if (shots) await mkdir(shots, { recursive: true });
  await maintenance.query(`CREATE DATABASE "${name}"`);
  let db, server, routePool;
  try {
    db = new pg.Pool({ ...connection, database: name });
    await db.query(await readFile(new URL("schema_postgres.sql", root), "utf8"));
    const files = new Map();
    for (const file of (await readdir(new URL("migrations/", root))).sort()) if (file.endsWith(".sql")) files.set(file, await readFile(new URL("migrations/" + file, root), "utf8"));
    const sql = files.get(MIGRATION);
    files.delete(MIGRATION);
    assert.equal((await runMigrations(db, files)).code, 0);
    // The live database is older than schema_postgres.sql: its offers table never had a "price" column, only fixed_price.
    await db.query("ALTER TABLE offers DROP COLUMN price");

    Object.assign(process.env, {
      DATABASE_URL: `postgresql://${connection.user}:${connection.password}@127.0.0.1:${connection.port}/${name}`, DB_SSL: "false",
      JWT_SECRET: "staff-" + randomUUID(), CLOUDFLARE_ACCOUNT_ID: "0".repeat(32), R2_ACCESS_KEY: "synthetic", R2_SECRET_KEY: "synthetic", R2_BUCKET: "synthetic-staff",
      RESEND_API_KEY: "", ADMIN_EMAILS: "",
    });
    const express = (await import("express")).default;
    const cookieParser = (await import("cookie-parser")).default;
    const jwt = (await import("jsonwebtoken")).default;
    const { configureAccountChecks } = await import("../middleware/requireAuth.js");
    const { createAdminPageGuard } = await import("../middleware/requireAdmin.js");
    routePool = (await import("../config/db.js")).default;
    configureAccountChecks(db);
    await (await import("../services/live-features.js")).detectLiveFeatures(db);

    const one = async (text, params) => (await db.query(text, params)).rows[0];
    const user = async (label, role = "user", klass = "bac", branch = "informatique", phone = "22000000") => (await one(
      `INSERT INTO users(email,password_hash,name,phone,class,branch,role,email_verified,balance) VALUES($1,'x',$2,$3,$4,$5,$6,true,777) RETURNING id`,
      [`${label.toLowerCase().replaceAll(" ", "-")}@example.invalid`, label, phone, klass, branch, role])).id;
    const offer = async (title, price, classes, branches, active = true) => (await one(
      "INSERT INTO offers(title,fixed_price,target_classes,target_branches,is_active,description) VALUES($1,$2,$3,$4,$5,'Cours et séances en direct') RETURNING id", [title, price, classes, branches, active])).id;

    const admin = await user("Admin Synta", "admin"), teacher = await user("Prof", "teacher");
    const amira = await user("Amira Ben Salah", "user", "bac", "informatique", "22 111 222"), omar = await user("Omar", "user", "bac", "mathematiques");
    const lina = await user("Lina", "user", "3eme", "informatique"), closed = await user("Closed");
    await db.query("UPDATE users SET deactivated_at = NOW() WHERE id = $1", [closed]);
    const bacInfo = await offer("Pack Bac Info", 200, ["bac"], ["informatique"]), everyone = await offer("Offre pour tous", 50, [], []);
    await offer("Pack 3ème", 90, ["3eme"], []);
    await offer("Ancienne offre", 10, ["bac"], [], false);
    const course = (await one("INSERT INTO courses(title,description,price,is_published) VALUES('Algorithmique','x',50,true) RETURNING id")).id;
    const draft = (await one("INSERT INTO courses(title,description,price,is_published) VALUES('Brouillon','x',50,false) RETURNING id")).id;
    await db.query("INSERT INTO offer_courses(offer_id,course_id) VALUES($1,$2),($1,$3)", [bacInfo, course, draft]);
    await db.query("INSERT INTO payments(user_id,offer_id,amount,status) VALUES($1,$2,200,'admin_authorized')", [omar, everyone]);

    const app = express();
    app.use(cookieParser(), express.json());
    app.use("/admin", createAdminPageGuard());
    app.use(express.static(fileURLToPath(new URL("../public", import.meta.url))));
    app.set("view engine", "ejs"); app.set("views", fileURLToPath(new URL("../views", import.meta.url)));
    // Same order as server.js.
    app.use((await import("../routes/auth-api.js")).default);
    app.use((await import("../routes/teacher.js")).createTeacherRouter({ db }));
    app.use("/api/offers", (await import("../routes/offers.js")).default);
    app.use("/api/live", (await import("../routes/live.js")).default);
    app.use("/api/session", (await import("../routes/session.js")).default);
    app.use((await import("../routes/admin-student-activity.js")).default);
    app.use((await import("../routes/admin-student-notes.js")).createAdminStudentNotesRouter(db));
    app.use((await import("../routes/admin-studio.js")).createAdminStudioRouter(db));
    app.use((await import("../routes/admin-teachers.js")).createAdminTeachersRouter(db));
    app.use((await import("../routes/admin-staff.js")).createAdminStaffRouter(db));
    app.use((await import("../routes/staff.js")).createStaffRouter({ db }));
    app.use((await import("../routes/admin-api.js")).default);
    app.use((await import("../routes/pages.js")).default);
    app.use((req, res) => res.status(404).json({ error: "Route not found" }));
    server = app.listen(0, "127.0.0.1"); await once(server, "listening");
    const origin = `http://127.0.0.1:${server.address().port}`;
    const roles = new Map([[admin, "admin"], [teacher, "teacher"], ...[amira, omar, lina, closed].map(id => [id, "user"])]);
    const token = (who, role = roles.get(who) || "staff") => jwt.sign({ id: who, role, email: "x@example.invalid" }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "1h" });
    const api = async (who, method, path, body, role) => {
      const response = await fetch(origin + path, { method, redirect: "manual",
        headers: { ...(who ? { cookie: "synta_access=" + token(who, role) } : {}), "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await response.text();
      let data; try { data = JSON.parse(text); } catch { data = text; }
      return { status: response.status, body: data, text, location: response.headers.get("location") };
    };
    const tunis = days => new Date(Date.parse(new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Tunis" })) + days * 86400000).toISOString().slice(0, 10);

    await t.test("closed before the migration; the admin's notes keep working; the migration is repeatable", async () => {
      const early = await user("Early", "staff");
      assert.equal((await api(admin, "GET", "/api/admin/staff")).status, 503);
      assert.equal((await api(early, "GET", "/equipe")).status, 503);
      assert.equal((await api(early, "GET", "/api/staff/students")).status, 503);
      assert.equal((await api(admin, "POST", `/api/admin/students/${omar}/call-notes`, { note: "Note de l'admin" })).status, 201);
      assert.equal((await api(admin, "GET", `/api/admin/students/${omar}/call-notes`)).body.notes[0].result, null);
      files.set(MIGRATION, sql);
      const run = await runMigrations(db, files);
      assert.equal(run.code, 0, run.logs.join("\n"));
      await db.query(sql);
      assert.equal((await api(early, "GET", "/api/staff/students")).status, 403, "a staff role without a job opens nothing");
      await db.query("DELETE FROM users WHERE id = $1", [early]);
    });

    let wiem;
    const details = { name: "Wiem", email: "Wiem@Example.invalid", password: "motdepasse-wiem", job: "sales_calls", classes: ["bac"] };
    await t.test("only the admin creates an account, with a known job and classes", async () => {
      for (const [who, status] of [[null, 401], [amira, 403], [teacher, 403]]) assert.equal((await api(who, "POST", "/api/admin/staff", details)).status, status);
      for (const wrong of [{ password: "court" }, { job: "patron" }, { job: "constructor" }, { classes: ["licence"] }, { classes: undefined }, { name: " " }, { email: "x" }]) {
        assert.equal((await api(admin, "POST", "/api/admin/staff", { ...details, ...wrong })).status, 400, JSON.stringify(wrong));
      }
      const created = await api(admin, "POST", "/api/admin/staff", details);
      assert.equal(created.status, 201, created.text);
      wiem = created.body.id;
      assert.equal((await api(admin, "POST", "/api/admin/staff", details)).status, 409);
      assert.equal((await api(admin, "POST", "/api/admin/staff", { ...details, email: "amira-ben-salah@example.invalid" })).status, 409, "a student is never converted");
      const list = await api(admin, "GET", "/api/admin/staff");
      assert.deepEqual(list.body.staff.map(row => [row.name, row.email, row.job, row.classes, row.active, row.results]), [["Wiem", "wiem@example.invalid", "sales_calls", ["bac"], true, null]]);
      assert.ok(!/password|hash/.test(list.text));
      const login = await api(null, "POST", "/api/auth/login", { email: details.email, password: details.password });
      assert.deepEqual([login.status, login.body.user.role], [200, "staff"]);
      assert.equal((await one("SELECT COUNT(*)::int AS n FROM admin_audit_log WHERE action = 'staff.create'")).n, 1);
    });

    await t.test("the list: only active students of the employee's classes, without balance or payment data", async () => {
      const list = await api(wiem, "GET", "/api/staff/students");
      assert.deepEqual(list.body.students.map(row => row.name).sort(), ["Amira Ben Salah", "Omar"]);
      assert.ok(!/"777|balance|debt|password|payment/.test(list.text), list.text);
      assert.equal(list.body.pages, 1);
      const names = async query => (await api(wiem, "GET", "/api/staff/students?" + query)).body.students.map(row => row.name);
      assert.deepEqual(await names("offer=without"), ["Amira Ben Salah"]);
      assert.deepEqual(await names("offer=with"), ["Omar"]);
      assert.deepEqual(await names("branch=mathematiques"), ["Omar"]);
      assert.deepEqual(await names("search=%2B216%2022111222"), ["Amira Ben Salah"]);
      assert.deepEqual(await names("status=never"), ["Amira Ben Salah"], "Omar already has the admin's note");
      assert.deepEqual(await names("class=3eme"), [], "a filter never widens the classes");
      assert.deepEqual(await names("search=lina"), []);
      for (const wrong of ["status=x", "class=x", "branch=x", "offer=x", "status=constructor"]) assert.equal((await api(wiem, "GET", "/api/staff/students?" + wrong)).status, 400);
    });

    await t.test("one student: offers for their class, already bought or not", async () => {
      const sheet = await api(wiem, "GET", "/api/staff/students/" + amira);
      assert.deepEqual(sheet.body.offers.map(row => [row.title, Number(row.price), row.owned, row.courses]), [["Offre pour tous", 50, false, []], ["Pack Bac Info", 200, false, ["Algorithmique"]]]);
      assert.ok(!/"777|balance|password|token|Brouillon/.test(sheet.text));
      const other = await api(wiem, "GET", "/api/staff/students/" + omar);
      assert.deepEqual(other.body.offers.map(row => [row.title, row.owned]), [["Offre pour tous", true]]);
      assert.deepEqual(other.body.notes.map(row => [row.note, row.author]), [["Note de l'admin", "Admin Synta"]]);
      for (const hidden of [lina, closed, admin, teacher, wiem, randomUUID(), "x"]) assert.equal((await api(wiem, "GET", "/api/staff/students/" + hidden)).status, 404);
    });

    await t.test("notes are signed by the account, with a result and a day to call back", async () => {
      const add = (who, student, body) => api(who, "POST", `/api/staff/students/${student}/notes`, body);
      for (const wrong of [{}, { note: "  " }, { note: "x".repeat(2001) }, { result: "vendu" }, { result: ["callback"] }, { result: "callback" }, { result: "callback", callbackOn: tunis(-1) },
        { result: "callback", callbackOn: tunis(200) }, { result: "callback", callbackOn: "2027-02-31" }]) assert.equal((await add(wiem, amira, wrong)).status, 400, JSON.stringify(wrong));
      for (const hidden of [lina, closed, admin]) assert.equal((await add(wiem, hidden, { note: "x" })).status, 404);
      assert.equal((await add(wiem, amira, { result: "no_answer" })).status, 201);
      assert.equal((await add(wiem, amira, { note: "Veut en parler à ses parents", result: "callback", callbackOn: tunis(3), author_id: admin, authorId: admin })).status, 201);
      const notes = (await api(admin, "GET", `/api/admin/students/${amira}/call-notes`)).body.notes;
      assert.deepEqual(notes.map(row => [row.note, row.author, row.result, row.callback_on]),
        [["Veut en parler à ses parents", "Wiem", "callback", tunis(3)], ["Pas de réponse", "Wiem", "no_answer", null]]);
      const row = (await api(admin, "GET", "/api/admin/students?pageSize=50")).body.data.find(item => item.id === amira);
      assert.equal(row.last_call_note.author, "Wiem");
    });

    await t.test("the day to call back puts the student first; a plain note does not erase it, a new call does", async () => {
      const names = async (query = "") => (await api(wiem, "GET", "/api/staff/students" + query)).body;
      assert.equal((await names()).due, 0);
      assert.equal((await names()).students[0].name, "Omar", "newest first when nobody is due");
      await db.query("UPDATE student_call_notes SET callback_on = $2 WHERE student_id = $1 AND result = 'callback'", [amira, tunis(0)]);
      await api(admin, "POST", `/api/admin/students/${amira}/call-notes`, { note: "Simple remarque" });
      const list = await names();
      assert.deepEqual([list.due, list.students[0].name, list.students[0].due, list.students[0].last_note.note], [1, "Amira Ben Salah", true, "Simple remarque"]);
      assert.deepEqual((await names("?status=due")).students.map(row => row.name), ["Amira Ben Salah"]);
      await api(wiem, "POST", `/api/staff/students/${amira}/notes`, { result: "interested" });
      assert.equal((await names()).due, 0);
      assert.deepEqual((await names("?status=interested")).students.map(row => row.name), ["Amira Ben Salah"]);
    });

    await t.test("nothing else is open: no delete, no change, no admin page", async () => {
      const note = (await api(admin, "GET", `/api/admin/students/${amira}/call-notes`)).body.notes.at(-1).id;
      const before = JSON.stringify((await db.query("SELECT * FROM users WHERE role = 'user' ORDER BY id")).rows) + JSON.stringify((await db.query("SELECT * FROM student_call_notes ORDER BY id")).rows);
      const refused = [
        ["GET", "/api/admin/students"], ["GET", "/api/admin/student/" + amira], ["DELETE", "/api/admin/student/" + amira], ["PATCH", `/api/admin/student/${amira}/status`, { active: false }],
        ["POST", `/api/admin/student/${amira}/generate-token`], ["POST", `/api/admin/student/${amira}/enroll-partial`, { offerId: bacInfo, amount: 1 }], ["POST", `/api/admin/student/${amira}/pay-debt`, { amount: 1 }],
        ["POST", "/api/admin/change-student-password", { studentId: amira, newPassword: "nouveau-motdepasse" }], ["GET", `/api/admin/students/${amira}/activity`],
        ["GET", `/api/admin/students/${amira}/call-notes`], ["POST", `/api/admin/students/${amira}/call-notes`, { note: "x" }], ["DELETE", `/api/admin/students/${amira}/call-notes/${note}`],
        ["GET", "/api/admin/staff"], ["POST", "/api/admin/staff", details], ["PATCH", "/api/admin/staff/" + wiem, { classes: [] }], ["DELETE", "/api/admin/staff/" + wiem],
        ["GET", "/api/admin/teachers"], ["GET", "/api/admin/courses"], ["GET", "/api/admin/studio/chapters"], ["GET", "/api/admin/offers"], ["GET", "/api/admin/transactions"], ["GET", "/api/live/admin/students"],
      ];
      for (const [method, path, body] of refused) for (const role of ["staff", "admin"]) {
        const answer = await api(wiem, method, path, body, role);
        assert.ok([403, 404].includes(answer.status), `${method} ${path} → ${answer.status}`);
      }
      for (const method of ["DELETE", "PATCH", "PUT"]) for (const path of [`/api/staff/students/${amira}/notes/${note}`, `/api/staff/students/${amira}/notes`, `/api/staff/students/${amira}`]) {
        assert.equal((await api(wiem, method, path, { note: "x" })).status, 404, "no such route");
      }
      for (const page of ["dashboard.html", "pages/students.html", "pages/payments.html", "pages/staff.html", "js/staff.js", "pages/studio.html"]) assert.equal((await api(wiem, "GET", "/admin/" + page)).status, 403, page);
      const after = JSON.stringify((await db.query("SELECT * FROM users WHERE role = 'user' ORDER BY id")).rows) + JSON.stringify((await db.query("SELECT * FROM student_call_notes ORDER BY id")).rows);
      assert.equal(after, before);
      for (const [who, status] of [[null, 401], [amira, 403], [teacher, 403], [admin, 403]]) assert.equal((await api(who, "GET", "/api/staff/students")).status, status);
      assert.equal((await api(wiem, "GET", "/dashboard")).location, "/equipe");
      assert.equal((await api(amira, "GET", "/equipe")).location, "/dashboard");
      assert.equal((await api(wiem, "GET", "/enseignant")).location, "/dashboard");
    });

    await t.test("the admin follows calls and later purchases", async () => {
      const results = async () => (await api(admin, "GET", "/api/admin/staff")).body;
      const before = await results();
      assert.deepEqual(before.staff[0].results, { calls: 3, students: 1, today: 3, interested: 1, callback: 1, no_answer: 1, not_interested: 0, buyers: 0 });
      assert.ok(before.notes.length === 3 && before.notes.every(row => row.author === "Wiem" && row.student === "Amira Ben Salah"));
      await api(wiem, "POST", `/api/staff/students/${omar}/notes`, { result: "not_interested" });
      assert.equal((await results()).staff[0].results.buyers, 0, "Omar bought before the call");
      await db.query("INSERT INTO payments(user_id,offer_id,amount,status,created_at) VALUES($1,$2,200,'admin_authorized',NOW() + INTERVAL '1 minute'),($1,$3,50,'pending',NOW() + INTERVAL '1 minute')", [amira, bacInfo, everyone]);
      assert.equal((await results()).staff[0].results.buyers, 1);
    });

    if (process.env.TIMED_QA_CHROME) await t.test("the screens work on phone and desktop, from the admin's login page", async () => {
      await db.query("INSERT INTO student_call_notes(student_id,author_id,note,result,callback_on) VALUES($1,$2,'Rappeler après 18 h','callback',$3)", [omar, wiem, tunis(0)]);
      const { withTimedOfferBrowser } = await import("./timed-offer-browser.js");
      await withTimedOfferBrowser(process.env.TIMED_QA_CHROME, origin, async ({ open, evaluate, until, errors, screenshot }) => {
        const shoot = async label => { if (shots) await screenshot(`${shots}/${label}.png`); };
        const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
        await open("/admin/login.html", "none", 1440);
        await evaluate(`document.getElementById('email').value = 'wiem@example.invalid'; document.getElementById('password').value = 'motdepasse-wiem'; document.getElementById('loginBtn').click()`);
        await until(() => evaluate("location.pathname === '/equipe'"), "same login page, own space");
        for (const width of [360, 1440]) {
          await open("/equipe", token(wiem), width);
          await until(() => evaluate("document.querySelectorAll('#students tr').length === 2"), "list");
          assert.deepEqual(await evaluate("[document.querySelector('#students strong').textContent, document.querySelector('#students .due').textContent, document.getElementById('due-count').textContent]"), ["Omar", "À rappeler aujourd’hui", "1"]);
          assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "no sideways scroll in the list");
          await shoot("list-" + width);
          await click("#menu-toggle");
          if (width === 360) { await new Promise(resolve => setTimeout(resolve, 400)); await shoot("menu-" + width); }
          await click("[data-status=due]");
          await until(() => evaluate("document.querySelectorAll('#students tr').length === 1 && document.getElementById('context').textContent === 'À rappeler'"), "menu filters the list");
          assert.equal(await evaluate("document.getElementById('sidebar').classList.contains('active')"), false, "the menu closes");
          await click('[data-status=""]');
          await until(() => evaluate("document.querySelectorAll('#students tr').length === 2"), "whole list again");
          await evaluate("[...document.querySelectorAll('#students tr')].find(item => item.textContent.includes('Amira')).click()");
          await until(() => evaluate("document.querySelectorAll('.offers > li').length === 2"), "offers");
          assert.equal(await evaluate("document.querySelector('.who .launch').getAttribute('href')"), "tel:+21622111222");
          assert.match(decodeURIComponent(await evaluate("document.querySelector('.offers a').href")), /^https:\/\/wa\.me\/21622111222\?text=Bonjour Amira,[\s\S]*Offre pour tous[\s\S]*50 DT[\s\S]*\/app\/offers$/);
          assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "no sideways scroll");
          assert.equal(await evaluate("[...document.querySelectorAll('#sheet button')].some(item => /supprimer|modifier/i.test(item.textContent))"), false);
          await shoot("student-" + width);
          await click('[name=result][value=callback]');
          assert.equal(await evaluate("document.querySelector('[name=callbackOn]').closest('label').hidden"), false);
          await evaluate(`document.querySelector('.call-form textarea').value = 'Appel ${width} <b>x</b>'; document.querySelector('.call-form').requestSubmit()`);
          await until(() => evaluate(`document.querySelector('.notes p')?.textContent === 'Appel ${width} <b>x</b>'`), "note saved and shown as text");
          assert.match(await evaluate("document.querySelector('.notes footer').textContent"), /^Wiem, /);
          await shoot("saved-" + width);
          await evaluate("history.back()");
          await until(() => evaluate("!document.body.classList.contains('has-student') && document.querySelector('.queue').offsetWidth > 0 && document.querySelector('.sheet').offsetWidth === 0"), "back to the list");
          await open("/admin/pages/staff.html", token(admin), width);
          await until(() => evaluate("document.querySelectorAll('#staff dl').length === 1"), "team");
          assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"));
          await shoot("team-" + width);
          await click("#staff .actions button");
          assert.deepEqual(await evaluate("[...document.querySelectorAll('#classes input:checked')].map(item => item.value)"), ["bac"]);
          await shoot("team-edit-" + width);
        }
        await db.query("INSERT INTO users(email,password_hash,name,phone,class,branch,role) SELECT 'many-' || n || '@example.invalid','x','Many ' || n,'22000000','bac','informatique','user' FROM generate_series(1,30) n");
        await open("/equipe", token(wiem), 1440);
        await until(() => evaluate("document.getElementById('page-info').textContent === 'Page 1 sur 2'"), "two pages");
        assert.deepEqual(await evaluate("[document.querySelectorAll('#students tr').length, document.getElementById('previous').disabled]"), [25, true]);
        await click("#next");
        await until(() => evaluate("document.getElementById('page-info').textContent === 'Page 2 sur 2' && document.querySelectorAll('#students tr').length === 7"), "second page");
        assert.equal(await evaluate("document.getElementById('next').disabled"), true);
        await db.query("DELETE FROM users WHERE email LIKE 'many-%'");
        await click("#refresh");
        await until(() => evaluate("document.getElementById('pages').hidden && document.querySelectorAll('#students tr').length === 2"), "a page that no longer exists falls back to the last one");
        await open("/admin/pages/students.html", token(admin), 1440);
        await until(() => evaluate("[...document.querySelectorAll('.call-note-hint')].some(item => item.textContent.includes('Wiem'))"), "author in the admin list");
        await evaluate("[...document.querySelectorAll('.call-note-hint')].find(item => item.textContent.includes('Appel 1440')).click()");
        await until(() => evaluate("document.querySelectorAll('#callNotesList .call-note').length > 3"), "admin notes");
        assert.match(await evaluate("document.querySelector('#callNotesList .call-note-meta').textContent"), /Wiem · À rappeler le \d/);
        await shoot("admin-notes");
        assert.deepEqual(errors.filter(message => !/Failed to load resource|ERR_/.test(message)), []);
      });
    });

    await t.test("classes, deactivation, new password and deletion apply at once; notes keep the name", async () => {
      const patch = body => api(admin, "PATCH", "/api/admin/staff/" + wiem, body);
      const login = password => api(null, "POST", "/api/auth/login", { email: "wiem@example.invalid", password });
      const sessions = async () => (await one("SELECT COUNT(*)::int AS n FROM refresh_tokens WHERE user_id = $1 AND revoked_at IS NULL", [wiem])).n;
      assert.equal((await api(admin, "PATCH", "/api/admin/staff/" + amira, { name: "Pas une employée" })).status, 404);
      assert.equal((await api(admin, "DELETE", "/api/admin/staff/" + amira)).status, 404, "this route never deletes a student");
      assert.equal((await patch({ classes: [] })).status, 200);
      assert.ok((await api(wiem, "GET", "/api/staff/students")).body.students.some(row => row.name === "Lina"), "no class chosen = every class");
      await login("motdepasse-wiem");
      assert.ok(await sessions() > 0);
      assert.equal((await patch({ active: false })).status, 200);
      assert.equal(await sessions(), 0);
      assert.equal((await api(wiem, "GET", "/api/staff/students")).status, 403);
      assert.equal((await login("motdepasse-wiem")).status, 403);
      assert.equal((await patch({ active: true, password: "nouveau-motdepasse" })).status, 200);
      assert.equal((await login("nouveau-motdepasse")).status, 200);
      const count = (await one("SELECT COUNT(*)::int AS n FROM student_call_notes WHERE author_id = $1", [wiem])).n;
      assert.equal((await api(admin, "DELETE", "/api/admin/staff/" + wiem)).status, 200);
      assert.equal(await sessions(), 0);
      assert.equal((await api(wiem, "GET", "/api/staff/students")).status, 403);
      assert.notEqual((await login("nouveau-motdepasse")).status, 200);
      assert.deepEqual((await api(admin, "GET", "/api/admin/staff")).body.staff, []);
      assert.equal((await one("SELECT COUNT(*)::int AS n FROM student_call_notes WHERE author_id = $1", [wiem])).n, count);
      assert.ok((await api(admin, "GET", `/api/admin/students/${amira}/call-notes`)).body.notes.some(row => row.author === "Wiem"));
      assert.equal((await api(admin, "POST", "/api/admin/staff", details)).status, 201, "the address can be used again");
    });
  } finally {
    server?.closeAllConnections?.(); server?.close();
    await routePool?.end().catch(() => {});
    await db?.end().catch(() => {});
    await maintenance.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await maintenance.end();
  }
});
