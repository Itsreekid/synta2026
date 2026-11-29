// Admin « Gestion des avatars » in real headless Chrome (disposable PostgreSQL + isolated local storage).
// Also verifies the BUG-008 server-side admin guard against every existing admin page and the real
// admin login flow. Runs only with BUGI_QA_POSTGRES_PORT and TIMED_QA_CHROME (like other browser suites).
// Optional AVATAR_QA_SCREENSHOTS=<directory> saves screenshots.
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import pg from "pg";
import { runMigrations } from "./migration-runner-fixture.js";
import { withTimedOfferBrowser } from "./timed-offer-browser.js";

const ready = process.env.BUGI_QA_POSTGRES_PORT && process.env.TIMED_QA_CHROME;

test("admin avatar management UI, admin guard compatibility and admin login (Chrome)", { skip: !ready, timeout: 240000 }, async t => {
  const connection = { host: "127.0.0.1", port: Number(process.env.BUGI_QA_POSTGRES_PORT), user: "bugi_qa", password: "bugi-synthetic-local-only", ssl: false };
  const maintenance = new pg.Pool({ ...connection, database: "postgres" });
  const name = "avatar_ui_" + randomUUID().replaceAll("-", "");
  const root = new URL("../../database/", import.meta.url);
  const storageDir = await mkdtemp(path.join(tmpdir(), "synta-avatar-ui-"));
  const shots = process.env.AVATAR_QA_SCREENSHOTS || null;
  if (shots) await mkdir(shots, { recursive: true });
  await maintenance.query(`CREATE DATABASE "${name}"`);
  let db; let server;
  try {
    db = new pg.Pool({ ...connection, database: name });
    await db.query(await readFile(new URL("schema_postgres.sql", root), "utf8"));
    const files = new Map();
    for (const file of (await readdir(new URL("migrations/", root))).sort()) if (file.endsWith(".sql")) files.set(file, await readFile(new URL("migrations/" + file, root), "utf8"));
    assert.equal((await runMigrations(db, files)).code, 0);

    // Real routes read the shared pool from DATABASE_URL: point it at the disposable database first.
    Object.assign(process.env, {
      DATABASE_URL: `postgresql://${connection.user}:${connection.password}@127.0.0.1:${connection.port}/${name}`, DB_SSL: "false",
      JWT_SECRET: process.env.JWT_SECRET || "avatar-ui-secret-" + randomUUID(), SOCIAL_AVATAR_ADMIN_ENABLED: "true",
      SOCIAL_AVATAR_STORAGE: "local", SOCIAL_AVATAR_LOCAL_DIR: storageDir,
    });
    delete process.env.SOCIAL_ENABLED;
    const bcrypt = (await import("bcrypt")).default;
    const express = (await import("express")).default;
    const cookieParser = (await import("cookie-parser")).default;
    const jwt = (await import("jsonwebtoken")).default;
    const { configureAccountChecks } = await import("../middleware/requireAuth.js");
    const { createAdminPageGuard } = await import("../middleware/requireAdmin.js");
    const { socialFlags } = await import("../services/social/flags.js");
    const { setPublicAssetCache } = await import("../utils/homepageDelivery.js");
    const authApiRoutes = (await import("../routes/auth-api.js")).default;
    const userApiRoutes = (await import("../routes/user-api.js")).default;
    const adminSocialRoutes = (await import("../routes/admin-social-api.js")).default;

    const password = "Synthetic-" + randomUUID();
    const adminId = (await db.query("INSERT INTO users(email,password_hash,name,role,email_verified) VALUES('admin-ui@example.invalid',$1,'Admin QA','admin',true) RETURNING id",
      [await bcrypt.hash(password, 4)])).rows[0].id;
    const studentId = (await db.query("INSERT INTO users(email,password_hash,name,class,email_verified) VALUES('student-ui@example.invalid','x','Élève QA','bac',true) RETURNING id")).rows[0].id;

    const app = express();
    app.use(cookieParser(), express.json({ limit: "5mb" }));
    configureAccountChecks(db);
    const publicDir = fileURLToPath(new URL("../public", import.meta.url));
    const adminResponses = [];
    app.use((req, res, next) => { res.on("finish", () => { if (req.path.startsWith("/admin")) adminResponses.push([req.path, res.statusCode]); }); next(); });
    app.use("/admin", createAdminPageGuard({ featureGates: {
      "/pages/avatars.html": () => socialFlags().avatarAdmin, "/js/avatar-admin.js": () => socialFlags().avatarAdmin } }));
    app.use(express.static(publicDir, { setHeaders: setPublicAssetCache }));
    app.use(authApiRoutes, userApiRoutes, adminSocialRoutes);
    app.use((req, res) => res.status(404).json({ error: "Route not found" }));
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = `http://127.0.0.1:${server.address().port}`;
    const adminToken = jwt.sign({ id: adminId, role: "admin", email: "admin-ui@example.invalid" }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "1h" });

    await withTimedOfferBrowser(process.env.TIMED_QA_CHROME, origin, async ({ open, evaluate, until, errors, screenshot, pressKey, command }) => {
      const shot = async label => { if (shots) await screenshot(path.join(shots, label + ".png")); };
      const noOverflow = () => evaluate("document.documentElement.scrollWidth <= innerWidth + 1 && document.body.scrollWidth <= innerWidth + 1");
      const text = selector => evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent || ''`);

      await t.test("BUG-008 guard: every existing admin page loads its own assets for an admin", async () => {
        const pages = ["dashboard.html", ...(await readdir(path.join(publicDir, "admin", "pages"))).filter(f => f.endsWith(".html")).map(f => "pages/" + f)];
        for (const page of pages) {
          adminResponses.length = 0;
          await open("/admin/" + page, adminToken, 1280);
          await new Promise(resolve => setTimeout(resolve, 300));
          const denied = adminResponses.filter(([, status]) => status === 401 || status === 403);
          assert.deepEqual(denied, [], page + " requested a guarded admin file without access");
          assert.ok(adminResponses.some(([p, s]) => p === "/admin/" + page && s === 200), page + " served");
        }
      });

      await t.test("real admin login flow works through the guard; dashboard shows the flagged section", async () => {
        await command("Network.clearBrowserCookies");
        await command("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
        await command("Page.navigate", { url: origin + "/admin/dashboard.html" });
        await until(() => evaluate("location.pathname === '/admin/login.html' && document.readyState === 'complete'"), "anonymous redirect to login");
        await evaluate(`(() => { document.getElementById('email').value = 'admin-ui@example.invalid';
          document.getElementById('password').value = ${JSON.stringify(password)};
          document.getElementById('loginForm').requestSubmit(); })()`);
        await until(() => evaluate("location.pathname === '/admin/dashboard.html' && document.readyState === 'complete'"), "dashboard after login");
        await until(() => evaluate("!document.getElementById('nav-avatars-item').hidden"), "avatar section visible");
        await evaluate("document.getElementById('nav-avatars').click()");
        await until(() => evaluate("document.getElementById('adminIframe').contentDocument?.querySelector('.state-panel h2')?.textContent.includes('Aucun avatar')"), "empty catalog inside dashboard");
        await shot("dashboard-1280");
      });

      const errorBaseline = errors.length;
      await t.test("empty catalog state at 320px", async () => {
        await open("/admin/pages/avatars.html", adminToken, 320);
        await until(() => evaluate("document.querySelector('.state-panel h2')?.textContent === 'Aucun avatar pour l’instant'"), "empty state");
        assert.ok(await noOverflow());
        await shot("empty-320");
      });

      // Real PNG files drawn on a canvas in the page (no external assets).
      const makeFiles = `(async () => {
        const draw = (w, h, color, label) => new Promise(resolve => { const c = document.createElement('canvas'); c.width = w; c.height = h;
          const g = c.getContext('2d'); g.fillStyle = color; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.beginPath(); g.arc(w/2, h/2.4, w/5, 0, 7); g.fill();
          g.fillRect(w*0.25, h*0.62, w*0.5, h*0.3); g.font = 'bold ' + Math.round(w/8) + 'px sans-serif'; g.fillStyle = '#012b40'; g.fillText(label, w*0.08, h*0.14);
          c.toBlob(blob => resolve(blob), 'image/png'); });
        const specs = [['astro-bleu.png',256,256,'#219ebc','A'],['astro-orange.png',256,256,'#f6851f','B'],['robot-vert.png',512,512,'#2a9d8f','C'],
          ['echec-temporaire.png',256,256,'#8338ec','D'],['bannière-large.png',400,200,'#e76f51','E'],['lune.png',128,128,'#264653','F']];
        const dt = new DataTransfer();
        for (const [name, w, h, color, label] of specs) dt.items.add(new File([await draw(w, h, color, label)], name, { type: 'image/png' }));
        const count = dt.files.length; const input = document.getElementById('file-input'); input.files = dt.files; input.dispatchEvent(new Event('change'));
        return count; })()`;

      await t.test("bulk upload: previews, pre-checks, bounded concurrency, per-file results, retry without duplicates", async () => {
        await db.query(`CREATE FUNCTION ui_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected'; END $$`);
        await db.query(`CREATE TRIGGER ui_fail BEFORE INSERT ON avatar_catalog FOR EACH ROW WHEN (NEW.slug = 'echec-temporaire') EXECUTE FUNCTION ui_fail()`);
        await open("/admin/pages/avatars.html", adminToken, 390);
        await until(() => evaluate("!!document.querySelector('.state-panel')"), "catalog loaded");
        await evaluate("document.getElementById('open-upload').click()");
        assert.equal(await evaluate("document.getElementById('upload-dialog').open"), true);
        assert.equal(await evaluate(makeFiles), 6);
        await until(() => evaluate("[...document.querySelectorAll('.upload-status')].every(s => !['Lecture…'].includes(s.textContent)) && document.querySelectorAll('.upload-item').length === 6"), "files read");
        assert.equal(await evaluate("document.querySelectorAll('.upload-preview[src^=\"data:image/png\"]').length"), 6, "previews before upload");
        assert.match(await evaluate("[...document.querySelectorAll('.upload-item')][4].textContent"), /non carrée/);
        await evaluate("document.getElementById('default-category').value = 'espace'; document.getElementById('default-active').checked = true");
        assert.ok(await noOverflow());
        await shot("upload-ready-390");
        // Count concurrent requests from the page: never more than 3 in flight.
        await evaluate(`(() => { let live = 0; window.__maxLive = 0; const open = XMLHttpRequest.prototype.send;
          XMLHttpRequest.prototype.send = function (...a) { live++; window.__maxLive = Math.max(window.__maxLive, live);
            // readyState 4 fires before 'load', i.e. before the page can start the next request.
            this.addEventListener('readystatechange', () => { if (this.readyState === 4) live--; }); return open.apply(this, a); }; })()`);
        await evaluate("document.getElementById('start-upload').click()");
        await until(() => evaluate("!document.querySelector('progress') && document.getElementById('upload-summary').textContent.includes('4 réussis')"), "bulk finished");
        const maxLive = await evaluate("window.__maxLive");
        assert.ok(maxLive >= 1 && maxLive <= 3, "bounded concurrency, observed " + maxLive);
        const items = await evaluate("[...document.querySelectorAll('.upload-item')].map(i => i.querySelector('.upload-status').textContent)");
        assert.deepEqual(items, ["Ajouté", "Ajouté", "Ajouté", "Échec", "Refusé", "Ajouté"]);
        await shot("upload-results-390");
        await db.query("DROP TRIGGER ui_fail ON avatar_catalog; DROP FUNCTION ui_fail()");
        await evaluate("[...document.querySelectorAll('.upload-item')][3].querySelector('button').click()");
        await until(() => evaluate("[...document.querySelectorAll('.upload-item')][3].querySelector('.upload-status').textContent === 'Ajouté'"), "retry");
        const rows = (await db.query("SELECT slug, is_active, category FROM avatar_catalog ORDER BY slug")).rows;
        assert.deepEqual(rows.map(r => r.slug), ["astro-bleu", "astro-orange", "echec-temporaire", "lune", "robot-vert"]);
        assert.ok(rows.every(r => r.is_active && r.category === "espace"));
        // Uploading the same files again changes nothing (idempotent per stable identifier).
        await pressKey("Escape", 27);
        await evaluate("document.getElementById('open-upload').click()");
        await evaluate(makeFiles);
        await until(() => evaluate("document.querySelectorAll('.upload-item').length === 6 && ![...document.querySelectorAll('.upload-status')].some(s => s.textContent === 'Lecture…')"), "files read again");
        await evaluate("document.getElementById('start-upload').click()");
        await until(() => evaluate("!document.querySelector('progress') && [...document.querySelectorAll('.upload-status')].filter(s => s.textContent.startsWith('Déjà présent') || s.textContent === 'Identifiant déjà utilisé').length === 5"), "second pass");
        assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM avatar_catalog")).rows[0].n, 5, "no duplicates");
        const objects = (await readdir(path.join(storageDir, "social-avatars"), { recursive: true })).filter(f => /\.png$/.test(f));
        assert.equal(objects.length, 5, "one object per avatar in isolated storage");
        await pressKey("Escape", 27);
        assert.equal(await evaluate("document.getElementById('upload-dialog').open"), false, "Escape closes the dialog");
      });

      await t.test("responsive catalog grid from 320px with status and assignment indicators", async () => {
        const astro = (await db.query("SELECT id FROM avatar_catalog WHERE slug = 'astro-bleu'")).rows[0].id;
        await db.query(`INSERT INTO student_profiles(user_id, username, display_name, display_name_search, avatar_id, rules_version)
          VALUES($1, 'eleve.qa', 'Élève Q.', 'eleve q.', $2, '2026-11-28')`, [studentId, astro]);
        for (const width of [320, 360, 375, 390, 430, 768, 1024, 1280, 1440]) {
          await open("/admin/pages/avatars.html", adminToken, width);
          await until(() => evaluate("document.querySelectorAll('.avatar-card').length === 5 && [...document.querySelectorAll('.avatar-thumb img')].every(i => i.complete && i.naturalWidth > 0)"), "grid " + width);
          assert.ok(await noOverflow(), "no horizontal overflow at " + width + " " + await evaluate("JSON.stringify({sw: document.documentElement.scrollWidth, iw: innerWidth, bad: [...document.querySelectorAll('body *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1).slice(0, 6).map(e => e.tagName + '.' + e.className + ':' + Math.round(e.getBoundingClientRect().right))})"));
          const layout = await evaluate(`(() => { const cards = [...document.querySelectorAll('.avatar-card')];
            return { minWidth: Math.min(...cards.map(c => c.getBoundingClientRect().width)), overflow: cards.some(c => c.scrollWidth > c.clientWidth + 1),
              buttonsTall: [...document.querySelectorAll('.card-actions button')].every(b => b.getBoundingClientRect().height >= 34) }; })()`);
          assert.ok(layout.minWidth >= 120 && !layout.overflow && layout.buttonsTall, JSON.stringify({ width, ...layout }));
          if ([320, 768, 1280].includes(width)) await shot("catalog-" + width);
        }
        const used = await evaluate(`(() => { const card = [...document.querySelectorAll('.avatar-card')].find(c => c.querySelector('.avatar-slug').textContent === 'astro-bleu');
          return { usage: card.querySelector('.usage').textContent, deleteDisabled: card.querySelector('.btn-danger').disabled, status: card.querySelector('.chip').textContent }; })()`);
        assert.match(used.usage, /Attribué à 1 élève/);
        assert.equal(used.deleteDisabled, true, "assigned avatars cannot be deleted");
        assert.match(used.status, /Actif/);
      });

      await t.test("safe deactivation confirmation, editing, filters and deletion", async () => {
        await open("/admin/pages/avatars.html", adminToken, 375);
        await until(() => evaluate("document.querySelectorAll('.avatar-card').length === 5"), "loaded");
        const card = slug => `[...document.querySelectorAll('.avatar-card')].find(c => c.querySelector('.avatar-slug').textContent === '${slug}')`;
        await evaluate(`${card("astro-bleu")}.querySelector('.card-actions button:nth-child(2)').click()`);
        assert.equal(await evaluate("document.getElementById('confirm-dialog').open"), true);
        assert.match(await text("#confirm-text"), /attribué à 1 élève.*le gardent/);
        await shot("confirm-deactivate-375");
        await evaluate("document.getElementById('confirm-ok').click()");
        await until(() => evaluate(`${card("astro-bleu")}?.classList.contains('is-inactive')`), "deactivated");
        assert.equal((await db.query("SELECT avatar_id IS NOT NULL AS kept FROM student_profiles WHERE user_id = $1", [studentId])).rows[0].kept, true, "existing reference preserved");
        // Edit name, category and future rarity.
        await evaluate(`${card("lune")}.querySelector('.card-actions button').click()`);
        assert.equal(await evaluate("document.getElementById('edit-slug').readOnly"), true, "stable identifier is read-only");
        // Ready-made categories with accents, locked « Légendes » defaults, then a brand-new category « Nuit ».
        assert.deepEqual(await evaluate("[...document.getElementById('edit-category').options].map(o => o.textContent).slice(0, 5)"), ["Normal", "Espace", "Garçons", "Filles", "Légendes 🔒"]);
        await evaluate("{ const s = document.getElementById('edit-category'); s.value = 'legendes'; s.dispatchEvent(new Event('change')); }");
        assert.deepEqual(await evaluate("[document.getElementById('edit-availability').value, document.getElementById('edit-rarity').value]"), ["unlockable", "legendary"], "Légendes → À débloquer + Légendaire");
        await evaluate("{ const s = document.getElementById('edit-category'); s.value = '__new__'; s.dispatchEvent(new Event('change')); }");
        assert.equal(await evaluate("document.getElementById('edit-category-new').hidden"), false, "new category field shown");
        await evaluate("document.getElementById('edit-name').value = 'Lune argentée'; document.getElementById('edit-category-new').value = 'Nuit'; document.getElementById('edit-availability').value = 'free'; document.getElementById('edit-rarity').value = 'rare'");
        await shot("edit-375");
        await evaluate("document.getElementById('edit-form').requestSubmit()");
        await until(() => evaluate(`${card("lune")}?.querySelector('.avatar-name').textContent === 'Lune argentée'`), "edited");
        assert.match(await evaluate(`${card("lune")}.textContent`), /Nuit.*Rare/, "category shown with its label, stored as « nuit »");
        // Category filter (from existing categories) and search.
        await until(() => evaluate("[...document.getElementById('filter-category').options].some(o => o.value === 'nuit')"), "category option");
        await evaluate("{ const s = document.getElementById('filter-category'); s.value = 'nuit'; s.dispatchEvent(new Event('change')); }");
        await until(() => evaluate("document.querySelectorAll('.avatar-card').length === 1"), "category filter");
        await evaluate("document.getElementById('filters').reset()");
        await until(() => evaluate("document.querySelectorAll('.avatar-card').length === 5"), "reset");
        await evaluate("{ const q = document.getElementById('filter-q'); q.value = 'robot'; q.dispatchEvent(new Event('input')); }");
        await until(() => evaluate("document.querySelectorAll('.avatar-card').length === 1"), "search");
        await evaluate("{ const q = document.getElementById('filter-q'); q.value = 'zzz'; q.dispatchEvent(new Event('input')); }");
        await until(() => evaluate("document.querySelector('.state-panel h2')?.textContent === 'Aucun avatar ne correspond'"), "no result state");
        await evaluate("document.getElementById('filters').reset()");
        await until(() => evaluate("document.querySelectorAll('.avatar-card').length === 5"), "reset again");
        // Delete an unassigned avatar.
        await evaluate(`${card("astro-orange")}.querySelector('.btn-danger').click()`);
        await evaluate("document.getElementById('confirm-ok').click()");
        await until(() => evaluate("document.querySelectorAll('.avatar-card').length === 4"), "deleted");
        assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM admin_audit_log WHERE action LIKE 'social.avatar.%'")).rows[0].n >= 8, true);
      });

      await t.test("pagination appears beyond one page; errors stay visible and recoverable", async () => {
        for (let i = 0; i < 22; i++) await db.query("INSERT INTO avatar_catalog(slug,name,category,display_order) VALUES($1,$2,'brouillon',100)", [`brouillon-${i}`, `Brouillon ${i}`]);
        await open("/admin/pages/avatars.html", adminToken, 390);
        await until(() => evaluate("!document.getElementById('pager').hidden"), "pager");
        assert.match(await text("#page-label"), /Page 1 \/ 2/);
        await evaluate("document.getElementById('page-next').click()");
        await until(() => evaluate("document.getElementById('page-label').textContent === 'Page 2 / 2'"), "page 2");
        assert.ok(await evaluate("[...document.querySelectorAll('.chip.is-missing')].length > 0"), "entries without image flagged");
        await shot("pagination-390");
        // Turning the flag off: the page and its API disappear (404), the UI explains it.
        process.env.SOCIAL_AVATAR_ADMIN_ENABLED = "false";
        await evaluate("window.avatarAdmin.load()");
        await until(() => evaluate("document.querySelector('[role=alert] h2')?.textContent === 'Impossible de charger le catalogue'"), "error state");
        assert.match(await text("[role=alert]"), /désactivée/);
        await command("Page.navigate", { url: origin + "/admin/pages/avatars.html" });
        await until(() => evaluate("document.readyState === 'complete'"), "reload");
        assert.equal(await evaluate("document.body.textContent.trim()"), "Not found");
        process.env.SOCIAL_AVATAR_ADMIN_ENABLED = "true";
      });

      // Only errors raised after the guard sweep: the other admin pages call APIs this harness does not mount.
      const relevant = errors.slice(errorBaseline).filter(error => !/Failed to load resource|net::ERR|fonts\.googleapis|cdnjs/.test(error));
      assert.deepEqual(relevant, [], "no page errors");
    });
  } finally {
    server?.close();
    await db?.end();
    await maintenance.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await maintenance.end();
    await rm(storageDir, { recursive: true, force: true });
  }
});
