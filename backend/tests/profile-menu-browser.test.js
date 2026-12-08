// Student header profile menu in real headless Chrome: identity block, sections, Camarades entries behind the
// social flags, pending-request counter from the existing notification fetch, deep links to the avatar picker and
// privacy settings, keyboard/outside-click/Escape behaviour, conflicts with the bell and the mobile drawer,
// logout, and layouts from 320 to 1440 px on every student page. Disposable PostgreSQL + local avatar storage.
// Runs only with BUGI_QA_POSTGRES_PORT and TIMED_QA_CHROME. Optional PROFILE_MENU_QA_SCREENSHOTS=<directory>.
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import { deflateSync } from "node:zlib";
import pg from "pg";
import { runMigrations } from "./migration-runner-fixture.js";
import { withTimedOfferBrowser } from "./timed-offer-browser.js";

const ready = process.env.BUGI_QA_POSTGRES_PORT && process.env.TIMED_QA_CHROME;
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = buffer => { let c = 0xffffffff; for (const byte of buffer) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data = Buffer.alloc(0)) => {
  const head = Buffer.alloc(4); head.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const tail = Buffer.alloc(4); tail.writeUInt32BE(crc32(body));
  return Buffer.concat([head, body, tail]);
};
function realPng(size, [r, g, b]) {
  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4);
    for (let x = 0; x < size; x++) row.set((x - size / 2) ** 2 + (y - size / 2.3) ** 2 < (size / 4.5) ** 2 ? [255, 255, 255, 255] : [r, g, b, 255], 1 + x * 4);
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.concat(rows))), chunk("IEND")]).toString("base64");
}

const STUDENT_PAGES = ["/dashboard", "/app/courses", "/app/calendar", "/app/paiement", "/app/offers", "/app/code-pratique", "/app/profile", "/app/camarades"];

test("student profile menu: sections, Camarades entries, deep links, keyboard and mobile (Chrome)", { skip: !ready, timeout: 400000 }, async t => {
  const connection = { host: "127.0.0.1", port: Number(process.env.BUGI_QA_POSTGRES_PORT), user: "bugi_qa", password: "bugi-synthetic-local-only", ssl: false };
  const maintenance = new pg.Pool({ ...connection, database: "postgres" });
  const name = "profile_menu_" + randomUUID().replaceAll("-", "");
  const root = new URL("../../database/", import.meta.url);
  const storageDir = await mkdtemp(path.join(tmpdir(), "synta-profile-menu-"));
  const shots = process.env.PROFILE_MENU_QA_SCREENSHOTS || null;
  if (shots) await mkdir(shots, { recursive: true });
  await maintenance.query(`CREATE DATABASE "${name}"`);
  let db; let server;
  try {
    db = new pg.Pool({ ...connection, database: name });
    await db.query(await readFile(new URL("schema_postgres.sql", root), "utf8"));
    const files = new Map();
    for (const file of (await readdir(new URL("migrations/", root))).sort()) if (file.endsWith(".sql")) files.set(file, await readFile(new URL("migrations/" + file, root), "utf8"));
    assert.equal((await runMigrations(db, files)).code, 0);
    Object.assign(process.env, {
      DATABASE_URL: `postgresql://${connection.user}:${connection.password}@127.0.0.1:${connection.port}/${name}`, DB_SSL: "false",
      JWT_SECRET: process.env.JWT_SECRET || "profile-menu-secret-" + randomUUID(),
      SOCIAL_AVATAR_STORAGE: "local", SOCIAL_AVATAR_LOCAL_DIR: storageDir,
      CLOUDFLARE_ACCOUNT_ID: "0".repeat(32), R2_ACCESS_KEY: "synthetic-key", R2_SECRET_KEY: "synthetic-secret", R2_BUCKET: "synthetic-menu-test",
    });
    delete process.env.SOCIAL_ENABLED; delete process.env.SOCIAL_PILOT_USER_IDS;
    const express = (await import("express")).default;
    const cookieParser = (await import("cookie-parser")).default;
    const jwt = (await import("jsonwebtoken")).default;
    const { configureAccountChecks } = await import("../middleware/requireAuth.js");
    const { createSocialRouter } = await import("../routes/social-api.js");
    const avatars = await import("../services/social/avatars.js");

    const paid = (await db.query("INSERT INTO courses(title,is_free,is_published) VALUES('Bac Info',false,true) RETURNING id")).rows[0].id;
    const user = async (label, fullName, role = "user") => {
      const id = (await db.query("INSERT INTO users(email,password_hash,name,phone,class,branch,role,email_verified) VALUES($1,'x',$2,'22000000','bac','informatique',$3,true) RETURNING id",
        [`${label}@example.invalid`, fullName, role])).rows[0].id;
      await db.query("INSERT INTO enrollments(user_id,course_id) VALUES($1,$2)", [id, paid]);
      return id;
    };
    const adminId = await user("owner", "Owner", "admin");
    const amira = await user("amira", "Amira Ben Salah");
    const bilel = await user("bilel", "Bilel Trabelsi");
    const legacy = await user("legacy", "Leila Haddad");

    const app = express();
    app.use(cookieParser(), express.json({ limit: "2mb" }));
    configureAccountChecks(db);
    app.set("view engine", "ejs");
    app.set("views", fileURLToPath(new URL("../views", import.meta.url)));
    const socialCalls = [];
    app.use((req, res, next) => { if (req.path.startsWith("/api/social")) socialCalls.push(req.method + " " + req.path); next(); });
    app.use(express.static(fileURLToPath(new URL("../public", import.meta.url))));
    app.get("/api/live/upcoming", (req, res) => res.json({ sessions: [] }));
    app.use((await import("../routes/auth-api.js")).default);
    app.use((await import("../routes/user-api.js")).default);
    app.use(createSocialRouter(db));
    app.use((await import("../routes/pages.js")).default);
    app.use((req, res) => res.status(404).type("text/html").send("<h1>404</h1>"));
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = `http://127.0.0.1:${server.address().port}`;
    const token = id => jwt.sign({ id, role: "user", email: "x@example.invalid" }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "1h" });
    const api = async (who, method, pathName, body) => {
      const response = await fetch(origin + pathName, { method, headers: { cookie: "synta_access=" + token(who), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : null };
    };

    await withTimedOfferBrowser(process.env.TIMED_QA_CHROME, origin, async ({ open, evaluate, until, errors, screenshot, pressKey, command }) => {
      const shot = async label => { if (shots) await screenshot(path.join(shots, label + ".png")); };
      const go = async (who, url, width = 390) => {
        await open(url.split("#")[0], token(who), width);
        if (url.includes("#")) { await command("Page.navigate", { url: origin + url }); await until(() => evaluate("document.readyState === 'complete'"), url); }
      };
      const openMenu = async () => {
        await evaluate("document.querySelector('#app-header-top .profile-picture').click()");
        await until(() => evaluate("document.getElementById('profileDropdown').classList.contains('active') && getComputedStyle(document.getElementById('profileDropdown')).visibility === 'visible'"), "menu open");
        await new Promise(resolve => setTimeout(resolve, 260)); // opening transition
      };
      const entries = () => evaluate("[...document.querySelectorAll('#profileDropdown .dropdown-item')].map(i => i.textContent.trim().replace(/\\s+/g, ' '))");
      const sections = () => evaluate("[...document.querySelectorAll('#profileDropdown .profile-menu__title')].map(i => i.textContent.trim())");
      const menuFits = () => evaluate(`(() => {
        const menu = document.getElementById('profileDropdown'); const box = menu.getBoundingClientRect();
        if (document.documentElement.scrollWidth > innerWidth + 1) return 'page overflow';
        if (box.left < -0.5 || box.right > innerWidth + 0.5) return 'menu outside viewport ' + box.left + '-' + box.right;
        if (box.bottom > innerHeight + 0.5) return 'menu below viewport';
        for (const item of menu.querySelectorAll('.dropdown-item')) {
          const r = item.getBoundingClientRect();
          if (r.height < 44) return 'touch target ' + r.height;
          if (r.right > box.right + 0.5 || r.left < box.left - 0.5) return 'clipped item ' + item.textContent.trim();
          if (item.scrollWidth > item.clientWidth + 1) return 'truncated ' + item.textContent.trim();
        }
        return true; })()`);

      await t.test("feature off: account menu on every student page, no social entries or requests", async () => {
        for (const page of STUDENT_PAGES.filter(p => p !== "/app/camarades")) {
          await go(legacy, page, 390);
          await openMenu();
          assert.deepEqual(await entries(), ["Mon profil", "Paramètres", "Déconnexion"], page);
          assert.deepEqual(await sections(), ["Mon espace", "Préférences"], page);
          assert.equal(await evaluate("document.querySelector('#profileDropdown .profile-menu__name').textContent"), "Leila Haddad");
          assert.equal(await evaluate("document.querySelector('#profileDropdown .profile-menu__level').textContent"), "Bac Informatique");
          assert.equal(await evaluate("document.querySelector('#profileDropdown .sa-avatar__initials').textContent"), "L");
          assert.equal(await evaluate("!!document.querySelector('#profileDropdown .profile-menu__username')"), false, "no invented username without a social profile");
          assert.equal(await menuFits(), true, page);
        }
        await shot("menu-feature-off-390");
        assert.deepEqual(socialCalls, [], "no social request while disabled");
        assert.equal(await evaluate("!!document.querySelector('script[src*=\"avatar.js\"]')"), false);
      });

      process.env.SOCIAL_ENABLED = "true";
      const errorBaseline = errors.length;
      const owl = (await avatars.upsertAvatarBySlug(db, adminId, "hibou", { name: "Hibou", category: "bugi", isActive: true, data: realPng(160, [131, 56, 236]) })).avatar.id;
      await avatars.upsertAvatarBySlug(db, adminId, "renard", { name: "Renard", category: "gaming", isActive: true, data: realPng(160, [246, 133, 31]) });
      assert.equal((await api(amira, "POST", "/api/social/me/activate", { username: "amira.bs", displayName: "Amira S.", avatarId: owl, acceptRules: true, rulesVersion: "2026-11-28" })).status, 201);
      assert.equal((await api(bilel, "POST", "/api/social/me/activate", { username: "bilel.t", displayName: "Bilel T.", acceptRules: true, rulesVersion: "2026-11-28" })).status, 201);
      assert.equal((await api(bilel, "POST", "/api/social/connections", { targetId: amira })).status, 200);

      await t.test("activated student: identity, sections, pending counter on every student page and width", async () => {
        for (const width of [320, 360, 390, 768, 1024, 1440]) {
          for (const page of STUDENT_PAGES) {
            await go(amira, page, width);
            await until(() => evaluate("!document.getElementById('profileMenuCamaradesCount').hidden"), "counter on " + page);
            await openMenu();
            assert.deepEqual(await entries(), ["Mon profil", "Mes avatars", "Mes camarades 1", "Paramètres", "Confidentialité", "Déconnexion"], page + " " + width);
            assert.equal(await evaluate("document.querySelector('#profileDropdown .profile-menu__name').textContent"), "Amira S.");
            assert.equal(await evaluate("document.querySelector('#profileDropdown .profile-menu__username').textContent"), "@amira.bs");
            assert.equal(await evaluate("document.querySelector('#profileDropdown .profile-menu__level').textContent"), "Bac Informatique");
            assert.equal(await evaluate("getComputedStyle(document.getElementById('profileMenuCamaradesCount')).backgroundColor"), "rgb(246, 133, 31)", "orange counter");
            assert.equal(await menuFits(), true, page + " at " + width);
            assert.equal(await evaluate("document.querySelectorAll('#profileDropdown .profile-menu__chevron').length"), 5, "chevrons on navigation entries, not on logout");
            assert.equal(await evaluate("getComputedStyle(document.querySelector('.profile-menu__logout')).color"), "rgb(185, 28, 28)", "danger colour for logout");
            assert.equal(await evaluate("getComputedStyle(document.getElementById('profileDropdown')).backgroundColor"), "rgb(255, 255, 255)", "light theme");
            assert.doesNotMatch(await evaluate("document.getElementById('profileDropdown').innerText"), /@example\.invalid|22000000|Ben Salah/);
          }
          await go(amira, "/dashboard", width);
          await openMenu();
          await until(() => evaluate("document.querySelector('#profileDropdown .profile-menu__head img')?.naturalWidth === 160"), "avatar image at " + width);
          await shot(`menu-${width}`);
        }
        // The menu is server-rendered and reads its counter from the bell's existing fetch: opening it on a page
        // without social content (dashboard) makes no social API request at all.
        socialCalls.length = 0;
        await go(amira, "/dashboard", 1280);
        await openMenu();
        await new Promise(resolve => setTimeout(resolve, 300));
        assert.deepEqual(socialCalls, [], "the menu itself never calls the social API");
      });

      await t.test("keyboard, outside click, Escape, and no conflict with the bell or the mobile drawer", async () => {
        await go(amira, "/dashboard", 390);
        // amira is a new student: /dashboard opens the modal « Bienvenue » sheet, which makes the page (header
        // included) inert. Close it as a student would before testing keyboard focus in the menu.
        await evaluate("document.querySelector('#welcome-sheet[open] [data-welcome-close]')?.click()");
        await until(() => evaluate("!document.querySelector('#welcome-sheet[open]')"), "welcome sheet closed");
        await openMenu();
        assert.equal(await evaluate("document.activeElement.textContent.trim()"), "Mon profil", "focus moves into the menu");
        assert.equal(await evaluate("document.querySelector('#app-header-top .profile-picture').getAttribute('aria-expanded')"), "true");
        await pressKey("ArrowDown", 40);
        assert.equal(await evaluate("document.activeElement.textContent.trim()"), "Mes avatars");
        await pressKey("End", 35);
        assert.equal(await evaluate("document.activeElement.textContent.trim()"), "Déconnexion");
        await pressKey("ArrowDown", 40);
        assert.equal(await evaluate("document.activeElement.textContent.trim()"), "Mon profil", "wraps around");
        await pressKey("Escape", 27);
        assert.equal(await evaluate("document.getElementById('profileDropdown').classList.contains('active')"), false);
        assert.equal(await evaluate("document.activeElement === document.querySelector('#app-header-top .profile-picture')"), true, "focus returns to the avatar");
        await openMenu();
        await evaluate("document.querySelector('.main-section, #main-section, body').dispatchEvent(new MouseEvent('click', { bubbles: true }))");
        assert.equal(await evaluate("document.getElementById('profileDropdown').classList.contains('active')"), false, "outside click closes");
        await openMenu();
        await evaluate("toggleNotifications()");
        assert.deepEqual(await evaluate("[document.getElementById('profileDropdown').classList.contains('active'), document.getElementById('notificationDropdown').classList.contains('active')]"), [false, true], "bell closes the menu");
        await openMenu();
        assert.equal(await evaluate("document.getElementById('notificationDropdown').classList.contains('active')"), false, "menu closes the bell");
        await evaluate("document.getElementById('profileDropdown').classList.remove('active'); toggleMobileMenu()");
        assert.equal(await evaluate("document.getElementById('app-sidebar').classList.contains('active')"), true);
        await openMenu();
        assert.equal(await evaluate("document.getElementById('app-sidebar').classList.contains('active')"), false, "drawer closed when the menu opens");
        assert.equal(await menuFits(), true);
      });

      await t.test("short mobile screens: the menu scrolls inside the viewport", async () => {
        await go(amira, "/dashboard", 320);
        await command("Emulation.setDeviceMetricsOverride", { width: 320, height: 420, deviceScaleFactor: 1, mobile: true });
        await openMenu();
        const metrics = await evaluate("(() => { const m = document.getElementById('profileDropdown'); const r = m.getBoundingClientRect(); return { bottom: r.bottom, height: innerHeight, scrolls: m.scrollHeight > m.clientHeight, overflow: getComputedStyle(m).overflowY }; })()");
        assert.ok(metrics.bottom <= metrics.height, JSON.stringify(metrics));
        assert.equal(metrics.scrolls, true);
        assert.equal(metrics.overflow, "auto");
        await evaluate("document.querySelector('.profile-menu__logout').scrollIntoView({ block: 'nearest' })");
        assert.equal(await evaluate("(() => { const r = document.querySelector('.profile-menu__logout').getBoundingClientRect(); return r.bottom <= innerHeight && r.top >= 0; })()"), true, "last entry reachable");
        await shot("menu-320x420-scroll");
      });

      await t.test("Mes avatars opens the avatar picker; Confidentialité opens privacy; same-page links work too", async () => {
        await go(amira, "/dashboard", 390);
        await openMenu();
        await evaluate("document.querySelector('#profileDropdown [data-menu=\"avatars\"]').click()");
        await until(() => evaluate("location.pathname === '/app/profile' && location.hash === '#camarades-avatar' && document.readyState === 'complete'"), "profile page");
        await until(() => evaluate("!document.querySelector('[data-picker=\"profile\"]').hidden && document.querySelectorAll('[data-picker=\"profile\"] .social-avatar-option').length === 3"), "avatar picker opened directly");
        assert.equal(await evaluate("document.querySelector('[data-picker=\"profile\"] input:checked').value"), owl);
        await shot("menu-avatars-deeplink-390");
        await openMenu();
        await evaluate("document.querySelector('#profileDropdown [data-menu=\"privacy\"]').click()");
        await until(() => evaluate("location.hash === '#camarades-privacy' && document.activeElement?.id === 'social-profile-discoverability'"), "privacy settings focused (same page)");
        assert.equal(await evaluate("document.getElementById('profileDropdown').classList.contains('active')"), false, "menu closed after choosing");
        await openMenu();
        await evaluate("[...document.querySelectorAll('#profileDropdown .dropdown-item')].find(i => i.textContent.includes('Paramètres')).click()");
        await until(() => evaluate("location.hash === '#account-settings'"), "account settings anchor");
        assert.equal(await evaluate("!!document.getElementById('account-settings')"), true);
      });

      await t.test("Mes camarades navigates to /app/camarades; the counter follows accept without extra requests", async () => {
        await go(amira, "/dashboard", 390);
        await openMenu();
        await evaluate("document.querySelector('#profileDropdown [data-menu=\"camarades\"]').click()");
        await until(() => evaluate("location.pathname === '/app/camarades' && document.readyState === 'complete' && !!document.querySelector('.cam-tabs')"), "Camarades page");
        assert.equal(await evaluate("!!document.querySelector('#app-sidebar a[href=\"/app/camarades\"]')"), false, "no sidebar entry");
        await evaluate("document.querySelector('[data-tab=\"recues\"]').click()");
        await until(() => evaluate("!!document.querySelector('[data-list=\"recues\"] [data-action=\"accept\"]')"), "received request");
        await evaluate("document.querySelector('[data-list=\"recues\"] [data-action=\"accept\"]').click()");
        await until(() => evaluate("document.getElementById('profileMenuCamaradesCount').hidden"), "counter cleared after accepting");
      });

      await t.test("« Changer d’avatar » on the identity card opens the Camarades picker on the first tap (phone)", async () => {
        await go(amira, "/app/profile", 390);
        await until(() => evaluate("!document.querySelector('[data-view=\"profile\"]').hidden"), "settings loaded");
        assert.equal(await evaluate("document.getElementById('pf-panel-camarades').hidden"), true, "Informations tab first");
        await evaluate("window.__noReload = 1; document.querySelector('.pf-id__action').click()");
        await until(() => evaluate("location.hash === '#camarades-avatar' && !document.getElementById('pf-panel-camarades').hidden && !document.querySelector('[data-picker=\"profile\"]').hidden"), "picker opened on the first tap");
        await until(() => evaluate("document.querySelectorAll('[data-picker=\"profile\"] .social-avatar-option').length === 3 && !!document.activeElement?.closest('#camarades-avatar')"), "picker loaded, focus in the avatar section");
        assert.ok(await evaluate("(() => { const r = document.getElementById('camarades-avatar').getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; })()"), "avatar section in view");
        assert.equal(await evaluate("window.__noReload"), 1, "no reload");
        await evaluate("history.back()");
        await until(() => evaluate("location.hash === '' && !document.getElementById('pf-panel-informations').hidden"), "Back returns to Informations");
      });

      await t.test("profile edits update the menu identity without reload", async () => {
        await go(amira, "/app/profile", 390);
        await until(() => evaluate("!document.querySelector('[data-view=\"profile\"]').hidden"), "settings");
        await evaluate("window.__noReload = 1; document.getElementById('social-edit-display-name').value = 'Amira'; document.querySelector('[data-form=\"displayName\"]').requestSubmit()");
        await until(() => evaluate("document.querySelector('#profileDropdown .profile-menu__name').textContent === 'Amira'"), "menu name updated");
        assert.equal(await evaluate("window.__noReload"), 1);
      });

      await t.test("students who have not activated Camarades are led to the optional onboarding", async () => {
        await go(legacy, "/dashboard", 390);
        await openMenu();
        assert.deepEqual(await entries(), ["Mon profil", "Mes avatars", "Mes camarades", "Paramètres", "Confidentialité", "Déconnexion"]);
        assert.equal(await evaluate("document.getElementById('profileMenuCamaradesCount').hidden"), true);
        await shot("menu-not-activated-390");
        await evaluate("document.querySelector('#profileDropdown [data-menu=\"avatars\"]').click()");
        await until(() => evaluate("location.hash === '#camarades-avatar' && document.querySelector('[data-view=\"intro\"]')?.hidden === false && document.activeElement?.dataset.action === 'start'"), "onboarding intro focused");
        assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM student_profiles WHERE user_id = $1", [legacy])).rows[0].n, 0, "nothing activated automatically");
        await openMenu();
        await evaluate("document.querySelector('#profileDropdown [data-menu=\"camarades\"]').click()");
        await until(() => evaluate("location.pathname === '/app/camarades' && !!document.querySelector('#camarades-profile [data-view=\"intro\"]:not([hidden])')"), "Camarades onboarding");
      });

      await t.test("pilot exclusion hides the social entries again", async () => {
        process.env.SOCIAL_PILOT_USER_IDS = bilel;
        await go(amira, "/dashboard", 390);
        await openMenu();
        assert.deepEqual(await entries(), ["Mon profil", "Paramètres", "Déconnexion"]);
        delete process.env.SOCIAL_PILOT_USER_IDS;
      });

      await t.test("logout from the menu still signs out", async () => {
        await go(amira, "/dashboard", 1280);
        await openMenu();
        await evaluate("document.querySelector('.profile-menu__logout').click()");
        await until(() => evaluate("location.pathname === '/login'"), "redirected to login");
        const cookies = (await command("Network.getCookies", { urls: [origin] })).cookies.map(cookie => cookie.name);
        assert.ok(!cookies.includes("synta_access"), "session cookie cleared");
        assert.deepEqual(errors.slice(errorBaseline).filter(text => /profile|menu|avatar|social|camarades/i.test(String(text))), []);
      });
    });
  } finally {
    delete process.env.SOCIAL_ENABLED; delete process.env.SOCIAL_PILOT_USER_IDS;
    server?.close();
    await db?.end();
    await maintenance.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await maintenance.end();
    await rm(storageDir, { recursive: true, force: true });
  }
});
