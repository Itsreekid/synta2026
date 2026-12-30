// Personalized course catalogue (« Mes cours scolaires », « Développe tes compétences », admin « Public cible »)
// on disposable PostgreSQL, through the real routes. Pending migration 202612030001 is applied like a promoted one.
// Browser part runs with TIMED_QA_CHROME. Optional CATALOG_QA_SCREENSHOTS=<file prefix> saves screenshots.
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import pg from "pg";
import { runMigrations } from "./migration-runner-fixture.js";
import { withTimedOfferBrowser } from "./timed-offer-browser.js";

const PENDING = "202612030001_course_catalog_audiences.sql";

test("course catalogue: migration safety, audience matching, admin « Public cible », student sections", {
  skip: !process.env.BUGI_QA_POSTGRES_PORT, timeout: 300000,
}, async t => {
  const connection = { host: "127.0.0.1", port: Number(process.env.BUGI_QA_POSTGRES_PORT), user: "bugi_qa", password: "bugi-synthetic-local-only", ssl: false };
  const maintenance = new pg.Pool({ ...connection, database: "postgres" });
  const name = "course_catalog_" + randomUUID().replaceAll("-", "");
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
    // Promoted to migrations/ on 2026-12-03 (owner approval). The test still starts from the inventory
    // without it, so « before the migration » keeps covering a deployment that has not applied it yet.
    assert.ok(files.has(PENDING), "catalogue migration is promoted to database/migrations/");
    const pendingSql = files.get(PENDING);
    files.delete(PENDING);
    const facultyFile = "202612210002_faculty_course_audiences.sql";
    const facultySql = files.get(facultyFile);
    files.delete(facultyFile);
    // The learning engine migration (promoted 2026-12-07) references course_categories, so a database that predates
    // the catalogue cannot have it either. Deploys apply files in sorted order: catalogue first, learning later.
    files.delete("202612060003_learning_core.sql");
    files.delete("202612070001_learning_xp.sql"); // Phase 2 XP (promoted 2026-12-08) depends on the learning core.
    // Later learning migrations build on the learning core and Phase 2, so they stay out of this scenario too.
    files.delete("202612080001_learning_code_challenge.sql");
    files.delete("202612090001_learning_achievements_streaks.sql");
    files.delete("202612100001_xp_economy_launch.sql");
    files.delete("202612160001_learning_releases.sql"); // Requires the learning core.
    files.delete("202612260001_new_year_gift.sql"); // Requires the XP tables.
    assert.equal((await runMigrations(db, files)).code, 0);

    Object.assign(process.env, {
      DATABASE_URL: `postgresql://${connection.user}:${connection.password}@127.0.0.1:${connection.port}/${name}`, DB_SSL: "false",
      JWT_SECRET: "course-catalog-" + randomUUID(), CLOUDFLARE_ACCOUNT_ID: "0".repeat(32),
      R2_ACCESS_KEY: "synthetic", R2_SECRET_KEY: "synthetic", R2_BUCKET: "synthetic-catalog-test",
    });
    const express = (await import("express")).default;
    const cookieParser = (await import("cookie-parser")).default;
    const jwt = (await import("jsonwebtoken")).default;
    const { configureAccountChecks } = await import("../middleware/requireAuth.js");
    const catalog = await import("../services/course-catalog.js");
    routePool = (await import("../config/db.js")).default;

    // ── Existing data, written before the migration ──
    const user = async (label, klass, branch, role = "user") => (await db.query(
      "INSERT INTO users(email,password_hash,name,phone,class,branch,role,email_verified) VALUES($1,'x',$2,'22000000',$3,$4,$5,true) RETURNING id",
      [`${label}@example.invalid`, label, klass, branch, role])).rows[0].id;
    const adminId = await user("admin", null, null, "admin");
    const bacInfo = await user("amine", "bac", "informatique");
    const bacSci = await user("sarra", "bac", "sciences");
    const third = await user("yassine", "3eme", "informatique");
    const second = await user("ines", "2eme", "informatique");
    const firstYear = await user("omar", "1ere", "other");
    const independent = await user("leila", "other", "other");
    const course = async (title, extra = {}) => (await db.query(
      "INSERT INTO courses(title,description,category,is_published,price) VALUES($1,$2,$3,$4,$5) RETURNING id",
      [title, "Description de " + title, extra.category ?? null, extra.published ?? true, extra.price ?? 30])).rows[0].id;
    const algo = await course("Algorithmique — révision", { category: "bac-info" });
    const sti = await course("STI Bac", { category: "bac-info" });
    const secondOnly = await course("Programmation 2ème", { category: "bac-info" });
    const firstYearCourse = await course("Découverte 1ère");
    const marketing = await course("Marketing digital");
    const uiux = await course("UI/UX pour débutants");
    const retired = await course("Formation retirée");
    const legacyBac = await course("Ancien cours Bac", { category: "bac-math" });
    const legacyOpen = await course("Ancien cours ouvert", { category: "general" });
    const draft = await course("Brouillon", { published: false });
    const offer = async (title, extra = {}) => (await db.query(
      "INSERT INTO offers(title,is_active,target_classes,valid_until) VALUES($1,$2,$3,$4) RETURNING id",
      [title, extra.active ?? true, extra.classes ?? null, extra.until ?? null])).rows[0].id;
    const bacOffer = await offer("Pack Bac", { classes: ["bac"] });
    const oldOffer = await offer("Ancienne offre", { active: false });
    for (const [o, c] of [[bacOffer, legacyBac], [bacOffer, algo], [oldOffer, retired]]) await db.query("INSERT INTO offer_courses(offer_id,course_id) VALUES($1,$2)", [o, c]);
    // Chapter + lessons + progress on the « 2ème » course, owned by the Bac student (exceptional purchase).
    const moduleId = (await db.query("INSERT INTO modules(course_id,title) VALUES($1,'Chapitre 1') RETURNING id", [secondOnly])).rows[0].id;
    await db.query("INSERT INTO course_modules(course_id,module_id) VALUES($1,$2) ON CONFLICT DO NOTHING", [secondOnly, moduleId]);
    const lessons = (await db.query("INSERT INTO lessons(module_id,title,type,order_index) VALUES($1,'L1','video',1),($1,'L2','video',2) RETURNING id", [moduleId])).rows.map(r => r.id);
    await db.query("INSERT INTO lesson_progress(user_id,lesson_id,completed) VALUES($1,$2,true)", [bacInfo, lessons[0]]);
    await db.query("INSERT INTO enrollments(user_id,course_id,amount_paid) VALUES($1,$2,30),($1,$3,30)", [bacInfo, secondOnly, algo]);
    // One lesson each for the owned-but-not-started course (« Commencer ») and the discoverable class course
    // (« Découvrir le cours »). Courses with no content show « Les leçons arrivent bientôt » without an action (2026-12-04).
    const addChapter = async (courseId, { lesson = true } = {}) => {
      const chapter = (await db.query("INSERT INTO modules(course_id,title) VALUES($1,'Chapitre 1') RETURNING id", [courseId])).rows[0].id;
      await db.query("INSERT INTO course_modules(course_id,module_id) VALUES($1,$2) ON CONFLICT DO NOTHING", [courseId, chapter]);
      if (lesson) await db.query("INSERT INTO lessons(module_id,title,type,order_index) VALUES($1,'L1','video',1)", [chapter]);
    };
    const addReplay = (courseId, replayUrl) => db.query(
      "INSERT INTO live_sessions(course_id,title,scheduled_at,status,replay_url) VALUES($1,'Séance enregistrée',NOW()-interval '7 days','completed',$2)",
      [courseId, replayUrl]);
    for (const withContent of [algo, sti]) await addChapter(withContent);
    // Empty-course rule (BR-06a), the four combinations among the Bac student's training courses. Chapters count even
    // without lessons yet; a replay counts only once published (completed with a replay), so `legacyBac` stays empty
    // despite its unrecorded session.
    await addChapter(marketing, { lesson: false });
    await addReplay(marketing, "https://example.invalid/replay-marketing.mp4"); // chapters + replays
    await addChapter(uiux, { lesson: false }); // chapters only
    await addReplay(legacyOpen, "https://example.invalid/replay-ancien.mp4"); // replays only
    await addReplay(legacyBac, null); // neither: a completed session without replay is not a published replay
    // Expired access: never counted as owned.
    await db.query("INSERT INTO enrollments(user_id,course_id,amount_paid,expires_at) VALUES($1,$2,30,NOW()-interval '1 day')", [independent, sti]);
    const snapshot = async () => (await db.query(`SELECT
        (SELECT json_agg(id ORDER BY id) FROM courses) AS courses, (SELECT COUNT(*) FROM modules) AS modules,
        (SELECT COUNT(*) FROM lessons) AS lessons, (SELECT COUNT(*) FROM offer_courses) AS offer_courses,
        (SELECT json_agg(json_build_object('u', user_id, 'c', course_id, 'e', expires_at) ORDER BY id) FROM enrollments) AS enrollments,
        (SELECT COUNT(*) FROM lesson_progress) AS progress`)).rows[0];
    const before = await snapshot();

    const app = express();
    app.use(cookieParser(), express.json());
    configureAccountChecks(db);
    app.use(express.static(fileURLToPath(new URL("../public", import.meta.url))));
    app.set("view engine", "ejs");
    app.set("views", fileURLToPath(new URL("../views", import.meta.url)));
    app.use((await import("../routes/user-api.js")).default);
    app.use("/api/enrollment", (await import("../routes/enrollment.js")).default);
    app.use("/api/purchase", (await import("../routes/purchase.js")).default);
    app.use("/api/offers", (await import("../routes/offers.js")).default);
    app.use("/api/courses", (await import("../routes/courses.js")).default);
    app.use((await import("../routes/admin-course-categories.js")).createAdminCourseCategoryRouter(db));
    app.use((await import("../routes/admin-api.js")).default);
    app.use((await import("../routes/pages.js")).default);
    app.use((req, res) => res.status(404).json({ error: "Route not found" }));
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = `http://127.0.0.1:${server.address().port}`;
    const token = (id, role = "user") => jwt.sign({ id, role, email: "x@example.invalid" }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "1h" });
    const api = async (who, method, path, body, role = who === adminId ? "admin" : "user") => {
      const response = await fetch(origin + path, { method, redirect: "manual",
        headers: { ...(who ? { cookie: "synta_access=" + token(who, role) } : {}), ...(body ? { "content-type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined });
      const text = await response.text();
      let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
      return { status: response.status, body: data };
    };
    const visible = async who => {
      const response = await api(who, "GET", "/api/courses");
      assert.equal(response.status, 200);
      return Object.fromEntries(response.body.map(row => [row.id, row]));
    };

    await t.test("before the migration: today's behavior, admin « Public cible » unavailable", async () => {
      catalog.resetCourseCatalogCache();
      const bac = await visible(bacInfo);
      assert.ok(bac[legacyBac] && bac[algo] && bac[marketing], "offer targeting rule unchanged");
      assert.ok(!bac[retired] && !bac[draft]);
      assert.ok(Object.values(bac).every(row => row.catalog_section === "other" && row.audience_type === null));
      assert.ok(!(await visible(independent))[legacyBac], "Bac-targeted offer still hidden from independents");
      const list = await api(adminId, "GET", "/api/admin/courses");
      assert.equal(list.body.catalog.ready, false);
      assert.equal((await api(adminId, "POST", "/api/admin/course-categories", { kind: "subject", label: "Algorithmique" })).status, 503);
      assert.equal((await api(adminId, "POST", "/api/admin/courses", { id: marketing, title: "Marketing digital", is_published: true, audience_type: "general", training_category_ids: [randomUUID()] })).status, 503);
      // Older body without audience fields (e.g. publish toggle) keeps working.
      assert.equal((await api(adminId, "POST", "/api/admin/courses", { id: marketing, title: "Marketing digital", is_published: true, audience_type: null })).status, 200);
    });

    await t.test("migration: additive, existing rows preserved, everything left unclassified, idempotent", async () => {
      assert.doesNotMatch(pendingSql.replace(/--[^\n]*/g, ""), /\bDROP\s+(TABLE|COLUMN)|\bTRUNCATE\b|\bDELETE\s+FROM\b|\bUPDATE\s+\w+\s+SET\b|\bINSERT\s+INTO\b/i, "no destructive or classifying statement");
      const promoted = new Map([...files, [PENDING, pendingSql], [facultyFile,facultySql]]);
      assert.equal((await runMigrations(db, promoted)).code, 0);
      assert.equal((await runMigrations(db, promoted)).code, 0, "re-run is a no-op");
      await db.query(pendingSql); // IF NOT EXISTS / guarded constraint: replaying the SQL itself is harmless too
      assert.deepEqual(await snapshot(), before);
      assert.equal(Number((await db.query("SELECT COUNT(*) FROM courses WHERE audience_type IS NOT NULL")).rows[0].count), 0);
      catalog.resetCourseCatalogCache();
    });

    await t.test("database constraints", async () => {
      const subject = (await db.query("INSERT INTO course_categories(kind,label) VALUES('subject','Test') RETURNING id")).rows[0].id;
      const training = (await db.query("INSERT INTO course_categories(kind,label) VALUES('training','Test') RETURNING id")).rows[0].id;
      await assert.rejects(db.query("INSERT INTO course_categories(kind,label) VALUES('subject','test')"), { code: "23505" });
      await assert.rejects(db.query("INSERT INTO course_categories(kind,label) VALUES('other','X')"), { code: "23514" });
      await assert.rejects(db.query("INSERT INTO course_audiences(course_id,class,branch) VALUES($1,'1ere','informatique')", [draft]), { code: "23514" });
      await assert.rejects(db.query("INSERT INTO course_audiences(course_id,class,branch) VALUES($1,'bac','other')", [draft]), { code: "23514" });
      await db.query("INSERT INTO course_audiences(course_id,class,branch) VALUES($1,'bac',NULL)", [draft]);
      await assert.rejects(db.query("INSERT INTO course_audiences(course_id,class,branch) VALUES($1,'bac',NULL)", [draft]), { code: "23505" });
      await assert.rejects(db.query("UPDATE courses SET audience_type='everyone' WHERE id=$1", [draft]), { code: "23514" });
      // A training category cannot be a course subject; one subject per course; used categories cannot be deleted.
      await assert.rejects(db.query("INSERT INTO course_category_links(course_id,category_id,kind) VALUES($1,$2,'subject')", [draft, training]), { code: "23503" });
      await db.query("INSERT INTO course_category_links(course_id,category_id,kind) VALUES($1,$2,'subject')", [draft, subject]);
      const other = (await db.query("INSERT INTO course_categories(kind,label) VALUES('subject','Autre test') RETURNING id")).rows[0].id;
      await assert.rejects(db.query("INSERT INTO course_category_links(course_id,category_id,kind) VALUES($1,$2,'subject')", [draft, other]), { code: "23505" });
      // ON DELETE RESTRICT is reported as 23001 or 23503 depending on the PostgreSQL version; both refuse the deletion.
      await assert.rejects(db.query("DELETE FROM course_categories WHERE id=$1", [subject]), error => ["23001", "23503"].includes(error.code));
      // Matière ↔ classes: only subjects have levels, same level vocabulary, deleting the subject removes its levels.
      await assert.rejects(db.query("INSERT INTO course_subject_levels(category_id,class) VALUES($1,'bac')", [training]), { code: "23503" });
      await assert.rejects(db.query("INSERT INTO course_subject_levels(category_id,class,branch) VALUES($1,'1ere','sciences')", [other]), { code: "23514" });
      await db.query("INSERT INTO course_subject_levels(category_id,class,branch) VALUES($1,'bac','sciences')", [other]);
      await assert.rejects(db.query("INSERT INTO course_subject_levels(category_id,class,branch) VALUES($1,'bac','sciences')", [other]), { code: "23505" });
      await db.query("DELETE FROM course_audiences WHERE course_id=$1", [draft]);
      await db.query("DELETE FROM course_category_links WHERE course_id=$1", [draft]);
      await db.query("DELETE FROM course_categories WHERE id = ANY($1)", [[subject, training, other]]);
      assert.equal(Number((await db.query("SELECT COUNT(*) FROM course_subject_levels")).rows[0].count), 0, "levels cascade with the subject");
    });

    const ids = {};
    await t.test("admin manages subjects and training categories", async () => {
      assert.equal((await api(bacInfo, "POST", "/api/admin/course-categories", { kind: "subject", label: "X" })).status, 403);
      assert.equal((await api(null, "POST", "/api/admin/course-categories", { kind: "subject", label: "X" })).status, 401);
      // STI is only taught in Bac Info; Algorithmique in 3ème Info and every Bac section; Programmation everywhere (no level).
      for (const [kind, label, levels] of [
        ["subject", "Algorithmique", [{ class: "3eme", branch: "informatique" }, { class: "bac", branch: null }]],
        ["subject", " STI ", [{ class: "bac", branch: "informatique" }]], ["subject", "Programmation"],
        ["training", "Marketing"], ["training", "UI/UX"], ["training", "E-commerce"]]) {
        const response = await api(adminId, "POST", "/api/admin/course-categories", { kind, label, ...(levels ? { levels } : {}) });
        assert.equal(response.status, 201);
        ids[label.trim()] = response.body.category.id;
      }
      const listed = await api(adminId, "GET", "/api/admin/course-categories");
      assert.equal(listed.status, 200);
      assert.deepEqual(listed.body.categories.find(item => item.id === ids.STI).levels, [{ class: "bac", branch: "informatique" }]);
      assert.deepEqual(listed.body.categories.find(item => item.id === ids.Programmation).levels, []);
      assert.equal((await api(bacInfo, "GET", "/api/admin/course-categories")).status, 403);
      assert.equal((await api(adminId, "POST", "/api/admin/course-categories", { kind: "training", label: "Design", levels: [{ class: "bac" }] })).status, 400, "formations have no classes");
      assert.equal((await api(adminId, "PATCH", `/api/admin/course-categories/${ids.Marketing}`, { levels: [{ class: "bac" }] })).status, 400);
      assert.equal((await api(adminId, "POST", "/api/admin/course-categories", { kind: "subject", label: "Physique", levels: [{ class: "1ere", branch: "sciences" }] })).status, 400);
      // Link and unlink classes on an existing subject.
      const english = (await api(adminId, "POST", "/api/admin/course-categories", { kind: "subject", label: "Anglais", levels: [{ class: "bac", branch: "lettres" }] })).body.category.id;
      const relinked = await api(adminId, "PATCH", `/api/admin/course-categories/${english}`, { levels: [{ class: "2eme", branch: null }, { class: "bac", branch: null }] });
      assert.deepEqual(relinked.body.categories.find(item => item.id === english).levels, [{ class: "2eme", branch: null }, { class: "bac", branch: null }]);
      assert.equal((await api(adminId, "DELETE", `/api/admin/course-categories/${english}`)).status, 200);
      assert.equal((await api(adminId, "POST", "/api/admin/course-categories", { kind: "subject", label: "algorithmique" })).status, 409);
      assert.equal((await api(adminId, "POST", "/api/admin/course-categories", { kind: "subject", label: "" })).status, 400);
      assert.equal((await api(adminId, "POST", "/api/admin/course-categories", { kind: "level", label: "Bac" })).status, 400);
      const renamed = await api(adminId, "PATCH", `/api/admin/course-categories/${ids["E-commerce"]}`, { label: "E-commerce & vente" });
      assert.equal(renamed.status, 200);
      assert.ok(renamed.body.categories.some(item => item.label === "E-commerce & vente"));
      assert.equal((await api(adminId, "PATCH", `/api/admin/course-categories/${ids.Marketing}`, { kind: "subject" })).status, 400);
      assert.equal((await api(adminId, "DELETE", `/api/admin/course-categories/${randomUUID()}`)).status, 404);
    });

    const save = (body) => api(adminId, "POST", "/api/admin/courses", { is_published: true, price: 30, ...body });
    await t.test("admin « Public cible »: validation", async () => {
      const base = { id: algo, title: "Algorithmique — révision" };
      for (const [body, message] of [
        [{ audience_type: "academic", audiences: [], subject_id: ids.Algorithmique }, /au moins un niveau/],
        [{ audience_type: "academic", audiences: [{ class: "bac", branch: "informatique" }] }, /matière/],
        [{ audience_type: "academic", audiences: [{ class: "1ere", branch: "informatique" }], subject_id: ids.Algorithmique }, /1ère/],
        [{ audience_type: "academic", audiences: [{ class: "master" }], subject_id: ids.Algorithmique }, /Niveau/],
        [{ audience_type: "academic", audiences: [{ class: "bac", branch: "informatique" }], subject_id: ids.Marketing }, /Matière introuvable/],
        // STI is linked to Bac Info only: a Bac Sciences course cannot use it.
        [{ audience_type: "academic", audiences: [{ class: "bac", branch: "informatique" }, { class: "bac", branch: "sciences" }], subject_id: ids.STI }, /« STI » n’est pas enseignée en Bac Sciences/],
        [{ audience_type: "academic", audiences: [{ class: "bac", branch: null }], subject_id: ids.STI }, /Bac \(toutes sections\)/],
        [{ audience_type: "general", training_category_ids: [] }, /au moins une catégorie/],
        [{ audience_type: "general", training_category_ids: [ids.Algorithmique] }, /introuvable/],
        [{ audience_type: "everyone" }, /inconnu/],
      ]) {
        const response = await save({ ...base, ...body });
        assert.equal(response.status, 400, JSON.stringify(body));
        assert.match(response.body.error, message);
      }
      assert.equal((await api(bacInfo, "POST", "/api/admin/courses", { ...base, audience_type: null })).status, 403);
      assert.equal(Number((await db.query("SELECT COUNT(*) FROM courses WHERE audience_type IS NOT NULL")).rows[0].count), 0, "rejected saves wrote nothing");
    });

    await t.test("admin « Public cible »: one course, several levels; general training with several categories", async () => {
      assert.equal((await save({ id: algo, title: "Algorithmique — révision", audience_type: "academic", subject_id: ids.Algorithmique, offers_ids: [bacOffer],
        audiences: [{ class: "3eme", branch: "informatique" }, { class: "bac", branch: "informatique" }, { class: "bac", branch: "sciences" }, { class: "bac", branch: "informatique" }] })).status, 200);
      assert.equal((await save({ id: sti, title: "STI Bac", audience_type: "academic", subject_id: ids.STI, audiences: [{ class: "bac", branch: "informatique" }] })).status, 200);
      assert.equal((await save({ id: secondOnly, title: "Programmation 2ème", audience_type: "academic", subject_id: ids.Programmation, audiences: [{ class: "2eme", branch: null }] })).status, 200);
      assert.equal((await save({ id: firstYearCourse, title: "Découverte 1ère", audience_type: "academic", subject_id: ids.Programmation, audiences: [{ class: "1ere" }] })).status, 200);
      assert.equal((await save({ id: marketing, title: "Marketing digital", audience_type: "general", training_category_ids: [ids.Marketing, ids["E-commerce"]] })).status, 200);
      assert.equal((await save({ id: uiux, title: "UI/UX pour débutants", audience_type: "general", training_category_ids: [ids["UI/UX"]] })).status, 200);
      assert.equal((await save({ id: retired, title: "Formation retirée", audience_type: "general", training_category_ids: [ids.Marketing], offers_ids: [oldOffer] })).status, 200);
      const created = await save({ title: "Nouveau cours d’algorithmique", audience_type: "academic", subject_id: ids.Algorithmique, audiences: [{ class: "bac", branch: "informatique" }], is_published: false });
      assert.equal(created.status, 200);
      const list = await api(adminId, "GET", "/api/admin/courses");
      assert.equal(list.body.catalog.ready, true);
      const rows = Object.fromEntries(list.body.data.map(row => [row.id, row]));
      assert.deepEqual(rows[algo].audiences, [{ class: "3eme", branch: "informatique" }, { class: "bac", branch: "informatique" }, { class: "bac", branch: "sciences" }], "duplicates collapsed");
      assert.equal(rows[algo].subject_id, ids.Algorithmique);
      assert.deepEqual([...rows[marketing].training_category_ids].sort(), [ids.Marketing, ids["E-commerce"]].sort());
      assert.equal(rows[legacyBac].audience_type, null, "untouched courses stay « à classer »");
      assert.equal(rows[created.body.id].audience_type, "academic");
      assert.equal(list.body.data.length, 11, "no duplicate course rows");
      // The publish toggle re-sends the listed row: audience preserved.
      assert.equal((await save({ ...rows[algo], is_published: true })).status, 200);
      assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM course_audiences WHERE course_id=$1", [algo])).rows[0].n, 3);
      // A category used by a course cannot be deleted.
      assert.equal((await api(adminId, "DELETE", `/api/admin/course-categories/${ids.Marketing}`)).status, 409);
    });

    await t.test("student catalogue: sections follow the student's level, server-enforced", async () => {
      const bac = await visible(bacInfo);
      assert.equal(bac[algo].catalog_section, "school");
      assert.equal(bac[sti].catalog_section, "school");
      assert.equal(bac[algo].subject.label, "Algorithmique");
      assert.equal(bac[marketing].catalog_section, "training");
      assert.deepEqual(bac[marketing].training_categories.map(item => item.label), ["Marketing", "E-commerce & vente"]);
      assert.equal(bac[secondOnly].catalog_section, "other", "owned course outside the level stays, in « Autres cours »");
      assert.ok(!bac[firstYearCourse] && !bac[retired] && !bac[draft]);
      assert.equal(bac[legacyBac].catalog_section, "other", "unclassified course keeps the offer rule");

      const sci = await visible(bacSci);
      assert.equal(sci[algo]?.catalog_section, "school", "multi-level course: Bac Sciences");
      assert.ok(!sci[sti] && !sci[secondOnly]);
      assert.equal((await visible(third))[algo]?.catalog_section, "school", "multi-level course: 3ème Info");
      const sec = await visible(second);
      assert.ok(!sec[algo] && !sec[sti]);
      assert.equal(sec[secondOnly].catalog_section, "school", "« toutes sections » audience matches any section");
      const first = await visible(firstYear);
      assert.equal(first[firstYearCourse].catalog_section, "school");
      assert.ok(!first[secondOnly]);

      const free = await visible(independent);
      assert.deepEqual(Object.values(free).map(row => row.catalog_section).sort(), ["other", "training", "training"]);
      assert.ok(free[marketing] && free[uiux] && free[legacyOpen] && !free[algo] && !free[sti], "expired access is not ownership");
      assert.ok(!free[retired], "general training whose only offer is retired stays hidden");

      // Course page uses the same rule.
      assert.equal((await api(independent, "GET", `/api/courses/${algo}`)).status, 404);
      assert.equal((await api(second, "GET", `/api/courses/${sti}`)).status, 404);
      assert.equal((await api(bacSci, "GET", `/api/courses/${algo}`)).status, 200);
      assert.equal((await api(bacInfo, "GET", `/api/courses/${secondOnly}`)).status, 200, "paid access never revoked");
      assert.equal((await api(independent, "GET", `/api/courses/${marketing}`)).status, 200);
      const mine = (await api(bacInfo, "GET", "/api/courses/user/my-courses")).body;
      assert.equal(mine.find(row => row.course_id === secondOnly).progress, 50, "progress preserved");
    });

    await t.test("empty-course rule (BR-06a): chapters or published replays, the four combinations", async () => {
      const bac = await visible(bacInfo);
      const shape = id => [bac[id].chapters_count, bac[id].has_published_replays, bac[id].lives_count];
      assert.deepEqual(shape(marketing), [1, true, 0], "chapters + replays");
      assert.deepEqual(shape(uiux), [1, false, 0], "chapters only (no lesson yet)");
      assert.deepEqual(shape(legacyOpen), [0, true, 0], "replays only");
      assert.deepEqual(shape(legacyBac), [0, false, 0], "neither: a completed session without replay is not published");
      // Replay-only courses stay reachable: the course page answers and lists the replay among its previews.
      const replayOnly = await api(bacInfo, "GET", `/api/courses/${legacyOpen}`);
      assert.equal(replayOnly.status, 200);
      assert.deepEqual([replayOnly.body.modules, replayOnly.body.replay_previews.map(row => row.title)], [[], ["Séance enregistrée"]]);
      assert.equal(JSON.stringify(replayOnly.body.replay_previews).includes("replay-ancien"), false, "no media URL in previews");
    });

    await t.test("planned live only: the card says so and opens, for everyone (2026-12-30)", async () => {
      const liveOnly = await course("Cours avec live seulement");
      await db.query("INSERT INTO enrollments(user_id,course_id,amount_paid) VALUES($1,$2,30)", [independent, liveOnly]);
      const live = (await db.query("INSERT INTO live_sessions(course_id,title,scheduled_at,status,zoom_meeting_id) VALUES($1,'Premier live',NOW()+interval '3 days','scheduled','990011') RETURNING id", [liveOnly])).rows[0].id;
      const shape = async () => { const row = (await visible(independent))[liveOnly]; return [row.chapters_count, row.has_published_replays, row.lives_count]; };
      assert.deepEqual(await shape(), [0, false, 1]);
      const card = `(() => { const card = [...document.querySelectorAll('.course-card')].find(node => node.querySelector('.course-card-title')?.textContent.trim() === 'Cours avec live seulement');
        return { note: card.querySelector('.course-card-soon')?.textContent.trim() || null, opens: Boolean(card.getAttribute('href')), stats: card.querySelector('.course-card-stats')?.textContent.replace(/\\s+/g, ' ').trim() }; })()`;
      const check = async (expected, shot, who = independent) => {
        if (!process.env.TIMED_QA_CHROME) return;
        await withTimedOfferBrowser(process.env.TIMED_QA_CHROME, origin, async ({ open, evaluate, until, screenshot }) => {
          await open("/app/courses", token(who), 390);
          await until(() => evaluate("document.querySelectorAll('[data-catalog-section] .course-card-title').length > 0"), "catalogue");
          assert.deepEqual(await evaluate(card), expected);
          if (process.env.CATALOG_QA_SCREENSHOTS && shot) await screenshot(process.env.CATALOG_QA_SCREENSHOTS + shot);
          if (who === independent) return;
          await evaluate("[...document.querySelectorAll('.course-card')].find(node => node.querySelector('.course-card-title')?.textContent.trim() === 'Cours avec live seulement').click()");
          await until(() => evaluate("location.pathname === '/app/course-details' && Boolean(document.querySelector('.modules-empty'))"), "course page");
          assert.match(await evaluate("document.querySelector('.modules-empty').textContent"), /^1 séance live à venirSéance : /);
          assert.deepEqual(await evaluate("[document.querySelector('.modules-empty').offsetHeight > 0, document.getElementById('buy-button').offsetHeight > 0]"), [true, true], "message and offers button");
          if (process.env.CATALOG_QA_SCREENSHOTS) await screenshot(process.env.CATALOG_QA_SCREENSHOTS + "live-only-page_390.png");
        });
      };
      await check({ note: "1 séance live à venir", opens: true, stats: "" }, "live-only_390.png");
      // A student who has not paid: same card, the date, the offers, and never the link.
      await db.query("UPDATE live_sessions SET zoom_join_url='https://zoom.example.invalid/j/secret' WHERE id=$1", [live]);
      const other = (await visible(bacSci))[liveOnly];
      assert.deepEqual([other.lives_count, other.upcoming_lives_count], [0, 1]);
      const page = (await api(bacSci, "GET", "/api/courses/" + liveOnly)).body;
      assert.deepEqual([Object.keys(page.upcoming_lives).sort(), page.upcoming_lives.count], [["count", "next_at"], 1]);
      assert.doesNotMatch(JSON.stringify([other, page]), /secret|Premier live/);
      await check({ note: "1 séance live à venir", opens: true, stats: "" }, null, bacSci);
      // Finished, cancelled, or reserved for chosen students: not announced.
      const count = async () => (await visible(bacSci))[liveOnly].upcoming_lives_count;
      for (const [change, back] of [["status='cancelled'", "status='scheduled'"], ["scheduled_at=NOW()-interval '1 day'", "scheduled_at=NOW()+interval '3 days'"], [`audience_student_ids=ARRAY['${independent}']::uuid[]`, "audience_student_ids=NULL"]]) {
        await db.query("UPDATE live_sessions SET " + change + " WHERE id=$1", [live]);
        assert.equal(await count(), 0, change);
        await db.query("UPDATE live_sessions SET " + back + " WHERE id=$1", [live]);
      }
      assert.equal(await count(), 1);
      // Once its Zoom replay is published, the message goes away for the students who can watch it.
      await db.query("UPDATE live_sessions SET status='completed', scheduled_at=NOW()-interval '1 day', replay_url='live-replays/x.mp4' WHERE id=$1", [live]);
      assert.equal((await shape())[1], true);
      await check({ note: null, opens: true, stats: "1 replay 1 séance live" });
      await db.query("DELETE FROM live_sessions WHERE id=$1", [live]);
      await db.query("DELETE FROM enrollments WHERE course_id=$1", [liveOnly]);
      await db.query("DELETE FROM courses WHERE id=$1", [liveOnly]);
    });

    await t.test("replays only, from Zoom: a new student sees the course open and its replays locked (2026-12-30)", async () => {
      const zoomOnly = await course("Cours avec replays Zoom");
      const add = async (title, fields = {}) => (await db.query(`INSERT INTO live_sessions(course_id,title,scheduled_at,status,zoom_meeting_id,replay_url,offer_id,audience_student_ids)
        VALUES($1,$2,NOW()+$3::interval,$4,'990022',$5,$6,$7) RETURNING id`,
        [zoomOnly, title, fields.when ?? "-3 days", fields.status ?? "completed", fields.url === undefined ? "live-replays/secret.mp4" : fields.url, fields.offer ?? null, fields.audience ?? null])).rows[0].id;
      const seen = async () => { const row = (await visible(independent))[zoomOnly]; return [row.chapters_count, row.has_published_replays, row.lives_count]; };
      const previews = async () => (await api(independent, "GET", "/api/courses/" + zoomOnly)).body.replay_previews;
      // Nothing published for everyone: the course stays « bientôt ».
      await add("Pas encore publié", { url: null });
      await add("Annulée", { status: "cancelled" });
      await add("À venir", { when: "2 days", status: "scheduled" });
      await add("Cours particulier", { audience: [bacInfo] });
      assert.deepEqual([await seen(), await previews()], [[0, false, 0], []]);
      await add("Replay Zoom", { status: "scheduled" }); // publishing does not set « completed »
      await add("Replay de l’offre", { offer: bacOffer, when: "-2 days" });
      assert.deepEqual(await seen(), [0, true, 0], "still no access to the séances");
      const list = await previews();
      assert.deepEqual(list.map(row => row.title), ["Replay de l’offre", "Replay Zoom"]);
      assert.deepEqual(Object.keys(list[0]).sort(), ["duration_minutes", "id", "scheduled_at", "title"], "no link, no file");
      if (process.env.TIMED_QA_CHROME) await withTimedOfferBrowser(process.env.TIMED_QA_CHROME, origin, async ({ open, evaluate, until, screenshot }) => {
        await open("/app/courses", token(independent), 390);
        await until(() => evaluate("document.querySelectorAll('[data-catalog-section] .course-card-title').length > 0"), "catalogue");
        assert.deepEqual(await evaluate(`(() => { const card = [...document.querySelectorAll('.course-card')].find(node => node.querySelector('.course-card-title')?.textContent.trim() === 'Cours avec replays Zoom');
          const seen = [Boolean(card.querySelector('.course-card-soon')), card.querySelector('.course-card-stats').textContent.trim()]; window.zoomCard = card; return seen; })()`), [false, "2 replays"]);
        if (process.env.CATALOG_QA_SCREENSHOTS) { await evaluate("zoomCard.scrollIntoView({ block: 'center' })"); await screenshot(process.env.CATALOG_QA_SCREENSHOTS + "zoom-card_390.png"); }
        await evaluate("zoomCard.click()");
        await until(() => evaluate("location.pathname === '/app/course-details' && document.querySelectorAll('.course-live-session').length === 2"), "locked replays");
        assert.deepEqual(await evaluate("[[...document.querySelectorAll('.course-live-session-action')].map(node => node.textContent.trim()), document.getElementById('course-live-list').offsetHeight > 0, Boolean(document.getElementById('modules-container').offsetHeight)]"),
          [["Voir les offres pour accéder", "Voir les offres pour accéder"], true, false]);
        if (process.env.CATALOG_QA_SCREENSHOTS) await screenshot(process.env.CATALOG_QA_SCREENSHOTS + "zoom-replays_390.png");
      });
      await db.query("DELETE FROM live_sessions WHERE course_id=$1", [zoomOnly]);
      await db.query("DELETE FROM courses WHERE id=$1", [zoomOnly]);
    });

    await t.test("profile change: owned courses stay, new level's courses appear", async () => {
      await db.query("UPDATE users SET class='2eme', branch='sciences' WHERE id=$1", [bacInfo]);
      const changed = await visible(bacInfo);
      assert.equal(changed[algo].catalog_section, "other", "owned Bac course kept after a level change");
      assert.equal(changed[secondOnly].catalog_section, "school");
      assert.ok(!changed[sti]);
      await db.query("UPDATE users SET class='bac', branch='informatique' WHERE id=$1", [bacInfo]);
    });

    await t.test("page: level label for academic learners, independent wording otherwise", async () => {
      const html = async who => (await fetch(origin + "/app/courses", { headers: { cookie: "synta_access=" + token(who) } })).text();
      const bacPage = await html(bacInfo);
      assert.match(bacPage, /data-academic="1" data-academic-label="Bac Informatique"/);
      assert.doesNotMatch(bacPage, /applyCategoryFilter|data-category="bac-info"/, "no hardcoded category chips");
      assert.match(await html(third), /data-academic-label="3ème Informatique"/);
      assert.match(await html(independent), /data-academic="0"[\s\S]*?data-academic-label=""/);
    });

    if (process.env.TIMED_QA_CHROME) {
      await t.test("browser: sections, dynamic filters, search, desktop and mobile", async () => {
        const shots = process.env.CATALOG_QA_SCREENSHOTS;
        await withTimedOfferBrowser(process.env.TIMED_QA_CHROME, origin, async ({ open, evaluate, until, screenshot }) => {
          const state = () => evaluate(`[...document.querySelectorAll('[data-catalog-section]')].map(section => ({
            key: section.dataset.catalogSection,
            title: section.querySelector('.courses-group-title').textContent.replace(/\\s+/g, ' ').trim(),
            chips: [...section.querySelectorAll('[data-section-filter]')].map(chip => chip.textContent.trim()),
            cards: [...section.querySelectorAll('.course-card-title')].map(card => card.textContent.trim()),
            status: [...section.querySelectorAll('.course-status')].map(item => item.textContent.trim()),
            actions: [...section.querySelectorAll('.course-card-action')].map(item => item.textContent.trim()),
          }))`);
          const ready = () => until(async () => evaluate("document.querySelectorAll('[data-catalog-section]').length > 0"), "catalogue");
          for (const width of [1280, 390, 320]) {
            await open("/app/courses", token(bacInfo), width);
            await ready();
            const sections = await state();
            assert.deepEqual(sections.map(section => section.key), ["school", "training"]);
            // Owned out-of-level academic course (Programmation 2ème) stays a school course: the section keeps its name and level.
            assert.equal(sections[0].title, "Mes cours scolaires — Bac Informatique 3");
            assert.ok(sections[0].chips.includes("STI"));
            assert.deepEqual(sections[0].cards.slice(0, 2).sort(), ["Algorithmique — révision", "Programmation 2ème"], "active enrollments come before discoverable class courses");
            assert.deepEqual(sections[0].actions.sort(), ["Commencer", "Continuer", "Découvrir le cours"]);
            assert.equal(sections[1].title, "Autres formations 4");
            assert.deepEqual(sections[1].chips, ["Toutes les formations", "Marketing", "UI/UX", "E-commerce & vente"]);
            assert.ok(!sections[1].cards.includes("Programmation 2ème"));
            // Empty-course rule (BR-06a) on the cards: only the course with neither chapters nor published replays is « bientôt ».
            assert.deepEqual(await evaluate(`Object.fromEntries(["Marketing digital", "UI/UX pour débutants", "Ancien cours ouvert", "Ancien cours Bac"].map(title => {
              const card = [...document.querySelectorAll('.course-card')].find(node => node.querySelector('.course-card-title')?.textContent.trim() === title);
              return [title, card ? (card.querySelector('.course-card-soon') ? 'soon' : card.querySelector('.course-card-action') ? 'action' : 'other') : 'missing'];
            }))`), { "Marketing digital": "action", "UI/UX pour débutants": "action", "Ancien cours ouvert": "action", "Ancien cours Bac": "soon" });
            const columns = await evaluate("getComputedStyle(document.querySelector('[data-catalog-section=\"training\"] .courses-grid')).gridTemplateColumns.split(' ').length");
            if (width < 600) assert.equal(columns, 2, "phones down to 320px: two compact cards per row");
            else assert.ok(columns >= 3, "desktop uses the width: " + columns + " columns");
            if (width < 600) {
              assert.ok(await evaluate("[...document.querySelectorAll('.course-card-description')].every(item => getComputedStyle(item).display === 'none')"), "summaries hidden on phones");
              assert.ok(await evaluate("[...document.querySelectorAll('.course-card-action')].every(item => item.getBoundingClientRect().height >= 44)"), "44px actions");
            } else assert.ok(await evaluate("getComputedStyle(document.querySelector('.course-card-description')).display !== 'none'"), "summaries shown on desktop");
            assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"), "no horizontal page overflow at " + width);
            if (shots) await screenshot(`${shots}bac-info_${width}.png`);
          }
          // Subject filter, then a training category filter that matches several categories of one course.
          await evaluate("[...document.querySelectorAll('[data-section-filter=\"school\"]')].find(chip => chip.textContent.trim() === 'STI').click()");
          let sections = await state();
          assert.deepEqual(sections[0].cards, ["STI Bac"]);
          assert.match(sections[0].title, / 1$/);
          await evaluate("[...document.querySelectorAll('[data-section-filter=\"training\"]')].find(chip => chip.textContent.trim().startsWith('E-commerce')).click()");
          sections = await state();
          assert.deepEqual(sections[1].cards, ["Marketing digital"]);
          assert.deepEqual(sections[0].cards, ["STI Bac"], "filters are independent per section");
          assert.ok(await evaluate("document.activeElement?.dataset.sectionFilter === 'training'"), "focus stays on the chosen chip");
          // Search spans sections and hides empty ones.
          await evaluate("{ const input = document.getElementById('search-courses'); input.value = 'ui/ux'; input.dispatchEvent(new Event('input')); }");
          await until(async () => (await state()).length === 1, "search");
          assert.deepEqual((await state())[0].cards, ["UI/UX pour débutants"]);
          await evaluate("{ const input = document.getElementById('search-courses'); input.value = 'zzzz'; input.dispatchEvent(new Event('input')); }");
          await until(async () => evaluate("Boolean(document.querySelector('.no-courses'))"), "empty search");
          await evaluate("clearCourseFilters()");
          assert.equal((await state()).length, 2);

          for (const width of [1280, 390]) {
            await open("/app/courses", token(independent), width);
            await ready();
            const free = await state();
            assert.deepEqual(free.map(section => section.key), ["training"], "independent learners see one catalogue");
            assert.equal(free[0].title, "Toutes les formations 3");
            assert.deepEqual(free[0].status, ["Disponible", "Disponible", "Disponible"]);
            if (shots) await screenshot(`${shots}independent_${width}.png`);
          }
          await open("/app/courses", token(second), 1280);
          await ready();
          const sec = await state();
          assert.deepEqual(sec.map(section => section.key), ["school", "training"]);
          assert.equal(sec[0].chips.length, 0, "a single subject needs no filter");

          // Admin « Public cible » in the real course editor.
          const row = title => `[...document.querySelectorAll('#coursesBody tr')].find(r => r.querySelector('strong')?.textContent === ${JSON.stringify(title)})`;
          for (const width of [1280, 390]) {
            await open("/admin/pages/courses.html", token(adminId, "admin"), width);
            await until(async () => evaluate("document.querySelectorAll('#coursesBody [data-edit-course]').length > 0"), "admin course list");
            assert.equal(await evaluate(`${row("Ancien cours Bac")}.querySelector('.target-audience').textContent`), "Public cible à classer");
            assert.match(await evaluate(`${row("Algorithmique — révision")}.querySelector('.target-audience').textContent`), /^Scolaire – Algorithmique : 3ème Info, Bac Info, Bac Sciences$/);
            await evaluate(`${row("Algorithmique — révision")}.querySelector('[data-edit-course]').click()`);
            assert.deepEqual(await evaluate(`({ hidden: document.getElementById('audienceBlock').hidden,
              type: document.querySelector('input[name="audience_type"]:checked')?.value,
              levels: [...document.querySelectorAll('#audienceLevels input:checked')].map(i => i.dataset.levelClass + '|' + i.dataset.levelBranch),
              subject: document.getElementById('audienceSubject').selectedOptions[0]?.textContent,
              unclassifiedHint: getComputedStyle(document.getElementById('audienceUnclassifiedHint')).display,
              training: getComputedStyle(document.getElementById('audienceGeneral')).display,
              subjectChoices: [...document.getElementById('audienceSubject').options].slice(1).map(o => o.textContent),
              legacyCategoryHidden: document.getElementById('category').closest('.form-group').hidden,
              difficulty: document.querySelector('label[for="level"]').textContent })`),
              { hidden: false, type: "academic", levels: ["3eme|informatique", "bac|informatique", "bac|sciences"], subject: "Algorithmique",
                unclassifiedHint: "none", training: "none", subjectChoices: ["Algorithmique", "Programmation"],
                legacyCategoryHidden: true, difficulty: "Difficulté" }, "STI is not offered for 3ème Info / Bac Sciences");
            // Only Bac Info ticked: STI becomes available.
            await evaluate(`for (const box of document.querySelectorAll('#audienceLevels input:checked')) if (!(box.dataset.levelClass === 'bac' && box.dataset.levelBranch === 'informatique')) box.click();`);
            assert.deepEqual(await evaluate("[...document.getElementById('audienceSubject').options].slice(1).map(o => o.textContent)"), ["Algorithmique", "STI", "Programmation"]);
            // List filter now follows the new structure.
            assert.ok(await evaluate("[...document.getElementById('categoryFilter').options].some(o => o.textContent === 'Cours scolaires') && ![...document.getElementById('categoryFilter').options].some(o => o.value === 'bac-info')"));
            await evaluate("document.getElementById('audienceBlock').scrollIntoView({ block: 'start' })");
            if (shots) await screenshot(`${shots}admin-public-cible_${width}.png`);
          }
          // « Public cible » list filter: only the courses still to classify.
          await evaluate("closeModal(); { const f = document.getElementById('categoryFilter'); f.value = 'aud:none'; f.dispatchEvent(new Event('change')); }");
          assert.deepEqual((await evaluate("[...document.querySelectorAll('#coursesBody .course-title-cell > strong')].map(s => s.textContent)")).sort(), ["Ancien cours Bac", "Ancien cours ouvert", "Brouillon"]);
          await evaluate("{ const f = document.getElementById('categoryFilter'); f.value = ''; f.dispatchEvent(new Event('change')); }");
          // Classify the draft through the UI: « Bac, toutes sections » + a subject created from « Gérer les matières ».
          await evaluate(`${row("Brouillon")}.querySelector('[data-edit-course]').click()`);
          assert.equal(await evaluate("document.querySelector('input[name=\"audience_type\"]:checked')?.value"), "");
          await evaluate(`document.querySelector('input[name="audience_type"][value="academic"]').click();
            const all = document.querySelector('#audienceLevels input[data-level-class="bac"][data-level-branch=""]'); all.click();
            document.querySelector('[data-manage-kind="subject"]').click();
            document.querySelector('[data-category-new]').value = 'Base de données';
            document.querySelector('[data-category-create]').click();`);
          await until(async () => evaluate("[...document.getElementById('audienceSubject').options].some(o => o.textContent === 'Base de données')"), "subject created");
          assert.ok(await evaluate("[...document.querySelectorAll('#audienceLevels input[data-level-class=\"bac\"]:not([data-level-branch=\"\"])')].every(i => i.checked && i.disabled)"));
          await evaluate(`const select = document.getElementById('audienceSubject');
            select.value = [...select.options].find(o => o.textContent === 'Base de données').value;
            document.querySelector('#courseForm button[type="submit"]').click();`);
          await until(async () => (await db.query("SELECT audience_type FROM courses WHERE id=$1", [draft])).rows[0].audience_type === "academic", "UI save");
          assert.deepEqual((await db.query("SELECT class, branch FROM course_audiences WHERE course_id=$1", [draft])).rows, [{ class: "bac", branch: null }]);
          assert.equal((await db.query("SELECT cc.label FROM course_category_links l JOIN course_categories cc ON cc.id=l.category_id WHERE l.course_id=$1", [draft])).rows[0].label, "Base de données");
          assert.deepEqual((await db.query("SELECT l.class, l.branch FROM course_subject_levels l JOIN course_categories c ON c.id=l.category_id WHERE c.label='Base de données'")).rows,
            [{ class: "bac", branch: null }], "a matière created from the course editor is linked to the ticked levels");

          // « Matières & formations » page.
          for (const width of [1280, 390]) {
            await open("/admin/pages/matieres.html", token(adminId, "admin"), width);
            await until(async () => evaluate("document.querySelectorAll('#subjectList .item').length > 0"), "matières page");
            const names = () => evaluate("[...document.querySelectorAll('#subjectList .item-name')].map(n => n.textContent)");
            assert.deepEqual(await names(), ["Algorithmique", "STI", "Programmation", "Base de données", ...(width === 390 ? ["Français"] : [])]);
            assert.match(await evaluate("[...document.querySelectorAll('#subjectList .item')].find(i => i.querySelector('.item-name').textContent === 'STI').textContent"), /Bac Info[\s\S]*1 cours/);
            await evaluate("{ const f = document.getElementById('subjectFilter'); f.value = 'bac|sciences'; f.dispatchEvent(new Event('change')); }");
            assert.deepEqual(await names(), ["Algorithmique", "Programmation", "Base de données"], "Bac Sciences does not get STI");
            assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"), "no horizontal overflow at " + width);
            if (width === 1280) {
              // Create « Français » for 1ère and 2ème Lettres through the form.
              await evaluate(`document.getElementById('newSubject').click(); document.getElementById('subjectName').value = 'Français';
                document.querySelector('#subjectLevels input[data-level-class="1ere"]').click();
                document.querySelector('#subjectLevels input[data-level-class="2eme"][data-level-branch="lettres"]').click();`);
              if (shots) await screenshot(`${shots}admin-matieres-editor_${width}.png`);
              await evaluate("document.querySelector('#subjectEditor button[type=submit]').click()");
              await until(async () => (await db.query("SELECT COUNT(*)::int AS n FROM course_subject_levels l JOIN course_categories c ON c.id=l.category_id WHERE c.label='Français'")).rows[0].n === 2, "Français saved");
              await evaluate("{ const f = document.getElementById('subjectFilter'); f.value = ''; f.dispatchEvent(new Event('change')); }");
            }
            if (shots) await screenshot(`${shots}admin-matieres_${width}.png`);
          }
        });
      });
    }
    await t.test("faculty discovery, direct enrolment, audience changes and mobile picker", async () => {
      const ig = await user("fac-ig","other","other");
      const marketing = await user("fac-market","other","other");
      const common = await user("fac-common","other","other");
      for (const [id,code] of [[ig,'ig'],[marketing,'sg-1'],[common,'sg']]) {
        await db.query("UPDATE users SET faculty_program_code=$1 WHERE id=$2",[code,id]);
      }
      const form = { title:"Algorithmique en C", audience_type:"faculty", is_free:true, price:0, faculty_program_codes:["ig","sg-1"] };
      const created = await save(form);
      assert.equal(created.status,200,JSON.stringify(created.body));
      const id = created.body.id;
      for (const codes of [[],["unknown"],["ig",null]]) {
        assert.equal((await save({...form,id,title:"Invalid",faculty_program_codes:codes})).status,400);
      }
      for (const who of [ig,marketing,common,bacInfo,independent,null]) {
        const allowed = who===ig || who===marketing;
        assert.equal(Boolean((await visible(who))[id]),allowed);
        assert.equal((await api(who,"GET","/api/courses/"+id)).status,allowed?200:404);
      }
      for (const path of ["/api/enrollment/free-enroll/"+id,"/api/enrollment/enroll","/api/purchase/course"]) {
        assert.equal((await api(common,"POST",path,{courseId:id})).status,404);
      }
      if(process.env.TIMED_QA_CHROME) await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,origin,async({open,evaluate,until})=>{
        for (const width of [360,390,1440]) {
          await open("/app/courses",token(ig),width);
          await until(()=>evaluate("document.body.textContent.includes('Algorithmique en C')"),"eligible student course");
          await open("/app/courses",token(common),width);
          await until(()=>evaluate("document.querySelector('[data-catalog-section]') !== null"),"other student catalogue");
          assert.equal(await evaluate("document.body.textContent.includes('Algorithmique en C')"),false);
          await open("/admin/pages/courses.html",token(adminId,"admin"),width);
          await until(()=>evaluate("document.querySelector('#coursesBody').textContent.includes('Algorithmique en C')"),"faculty list");
          assert.deepEqual(await evaluate(`(() => {
            const original=allOffers;
            allOffers=[['faculty','licence:ig'],['bac','economie'],['bac','informatique'],['3eme','informatique'],['3eme','economie']]
              .map(([year,branch],i)=>({id:i,title:'Test',target_classes:[year],target_branches:[branch]}));
            openModal();
            const search=document.querySelector('#offers-search');
            const visible=()=>[...document.querySelectorAll('.offer-option')].filter(el=>getComputedStyle(el).display!=='none').map(el=>el.querySelector('input').value);
            const query=value=>{search.value=value;search.dispatchEvent(new Event('input'));return visible()};
            const result=[query('bac')];
            query('');
            document.querySelector('[name=audience_type][value=academic]').click();
            for(const year of ['3eme','bac'])document.querySelector('[data-level-class="'+year+'"][data-level-branch=informatique]').click();
            result.push(visible(),query('bac info'));
            query('');
            for (const id of ['2','3']) document.querySelector('.offer-option input[value="'+id+'"]').click();
            document.querySelector('[data-level-class="3eme"][data-level-branch=informatique]').click();
            result.push(document.querySelector('#outside-offers').hidden);
            document.querySelector('#outside-remove').click();
            result.push([...document.querySelectorAll('.offer-option input:checked')].map(el=>el.value));
            allOffers[2].target_classes.push('3eme');
            query('');
            result.push(visible(),document.querySelector('#outside-offers').hidden);
            closeModal();allOffers=original;
            return result;
          })()`),[['1','2'],['2','3'],['2'],false,['2'],['2'],false]);
          await evaluate("editCourse('"+id+"')");
          assert.deepEqual(await evaluate("CourseAudience.collect().faculty_program_codes.sort()"),["ig","sg-1"]);
          assert.equal(await evaluate("(()=>{const list=document.querySelector('#faculty-list');return list.clientWidth>0 && list.scrollWidth<=list.clientWidth+1})()"),true);
          await evaluate("duplicateCourse('"+id+"')");
          assert.equal(await evaluate("CourseAudience.collect().faculty_program_codes.length"),2);
          await evaluate("closeModal();openModal();document.querySelector('[name=audience_type][value=faculty]').click()");
          assert.ok(await evaluate("CourseAudience.validate()"));
          await evaluate("document.querySelector('#faculty-list input[value=ig]').click();const search=document.querySelector('#faculty-search');search.value='marketing';search.dispatchEvent(new Event('input'))");
          assert.deepEqual(await evaluate("CourseAudience.collect().faculty_program_codes"),["ig"]);
          if(width===390) {
            await evaluate("document.querySelector('#title').value='Faculté mobile QA';document.querySelector('#courseForm').requestSubmit()");
            await until(async()=> (await db.query("SELECT 1 FROM courses c JOIN course_faculty_programs fp ON fp.course_id=c.id WHERE c.title='Faculté mobile QA' AND fp.program_code='ig'")).rowCount===1,"mobile course saved");
          }
        }
      });
      assert.equal((await api(ig,"POST","/api/enrollment/free-enroll/"+id,{})).status,200);
      assert.equal((await save({...form,id,faculty_program_codes:["sg"]})).status,200);
      assert.ok((await visible(ig))[id],"existing enrolment remains visible");
      assert.ok(!(await visible(marketing))[id]);
      assert.ok((await visible(common))[id]);
      assert.equal((await save({...form,id,audience_type:null})).status,200);
      assert.equal((await db.query("SELECT 1 FROM course_faculty_programs WHERE course_id=$1",[id])).rowCount,0);
    });
    await t.test("remove 3ème Info and its offer, preserve Bac Info and existing access", async () => {
      const enrolled = await user("existing-third","3eme","informatique");
      const buyer = await user("buyer-third","3eme","informatique");
      const both = await user("buyer-both","3eme","informatique");
      const timed = await user("buyer-timed","3eme","informatique");
      const pack = await offer("Pack troisième",{classes:["3eme"]});
      const id = await course("Cours partagé");
      await db.query("INSERT INTO payments(user_id,offer_id,amount,status) VALUES($1,$3,60,'wallet_completed'),($2,$3,60,'wallet_completed'),($2,$4,60,'wallet_completed')",[buyer,both,pack,bacOffer]);
      const payment=(await db.query("INSERT INTO payments(user_id,offer_id,amount,status) VALUES($1,$2,60,'timed_wallet_completed') RETURNING id",[timed,pack])).rows[0].id;
      await db.query("INSERT INTO offer_access_grants(user_id,offer_id,payment_id,request_id,request_fingerprint,access_mode,monthly_anchor_day,starts_at,expires_at) VALUES($1,$2,$3,$4,repeat('a',64),'monthly',20,NOW()-interval '1 day',NOW()+interval '1 day')",[timed,pack,payment,randomUUID()]);
      const has = async who => (await api(who,'GET','/api/courses/'+id+'/enrollment')).body.enrolled;
      const base = {id,title:"Cours partagé",audience_type:"academic",subject_id:ids.Algorithmique};
      const change = (years, offers_ids) => save({...base,offers_ids,audiences:years.map(year=>({class:year,branch:"informatique"}))});
      const linked = async (who, oid) => {
        const result = await api(who,"GET","/api/offers");
        assert.equal(result.status,200);
        const item = result.body.offers.find(o=>o.id===oid);
        assert.ok(item);
        return item.courses.some(c=>c.id===id);
      };
      assert.equal((await change(["bac","3eme"],[pack,bacOffer])).status,200);
      for(const who of [buyer,both,timed]) assert.equal(await has(who),true);
      await db.query("UPDATE enrollments SET progress=80 WHERE user_id=$1 AND course_id=$2",[buyer,id]);
      assert.ok((await visible(third))[id] && await linked(third,pack));
      await db.query("INSERT INTO enrollments(user_id,course_id,amount_paid) VALUES($1,$2,30)",[enrolled,id]);
      assert.equal((await change(["bac"],[randomUUID()])).status,500);
      assert.ok((await visible(third))[id] && await linked(third,pack));
      assert.equal((await change(["bac"],[bacOffer])).status,200);
      assert.ok(!(await visible(third))[id]);
      assert.equal((await api(third,"GET","/api/courses/"+id)).status,404);
      assert.equal(await linked(third,pack),false);
      assert.ok((await visible(bacInfo))[id] && await linked(bacInfo,bacOffer));
      assert.ok((await visible(enrolled))[id]);
      for(const who of [buyer,timed]) {
        assert.equal(await has(who),false);
        assert.ok(!(await visible(who))[id]);
        assert.equal((await api(who,"GET","/api/enrollment/my-enrollments")).body.some(row=>row.course_id===id),false);
      }
      for(const who of [both,enrolled]) assert.equal(await has(who),true);
      assert.equal((await change(["bac","3eme"],[pack,bacOffer])).status,200);
      for(const who of [buyer,timed]) assert.equal(await has(who),true);
      assert.equal(Number((await db.query("SELECT progress FROM enrollments WHERE user_id=$1 AND course_id=$2",[buyer,id])).rows[0].progress),80);
    });
  } finally {
    await new Promise(resolve => server ? server.close(resolve) : resolve());
    await routePool?.end().catch(() => {});
    await db?.end().catch(() => {});
    await maintenance.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => {});
    await maintenance.end();
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
});
