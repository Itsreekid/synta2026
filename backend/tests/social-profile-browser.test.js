// Phase 1C « Camarades » student profile, onboarding and shared avatar component in real headless Chrome
// (disposable PostgreSQL + isolated local avatar storage). Covers the existing profile page with the feature
// off, optional activation, cancellation, validation, avatar selection, header updates without reload,
// privacy, blocks, notification avatars, opt-out/reactivation, pilot gating and mobile layouts.
// Runs only with BUGI_QA_POSTGRES_PORT and TIMED_QA_CHROME. Optional SOCIAL_QA_SCREENSHOTS=<directory>.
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

// Real, decodable PNG (solid colour with a light disc) so Chrome actually renders the avatar.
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
    for (let x = 0; x < size; x++) {
      const inside = (x - size / 2) ** 2 + (y - size / 2.3) ** 2 < (size / 4.5) ** 2;
      row.set(inside ? [255, 255, 255, 255] : [r, g, b, 255], 1 + x * 4);
    }
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.concat(rows))), chunk("IEND")]).toString("base64");
}

test("Camarades student profile, onboarding and shared avatar component (Chrome)", { skip: !ready, timeout: 300000 }, async t => {
  const connection = { host: "127.0.0.1", port: Number(process.env.BUGI_QA_POSTGRES_PORT), user: "bugi_qa", password: "bugi-synthetic-local-only", ssl: false };
  const maintenance = new pg.Pool({ ...connection, database: "postgres" });
  const name = "social_ui_" + randomUUID().replaceAll("-", "");
  const root = new URL("../../database/", import.meta.url);
  const storageDir = await mkdtemp(path.join(tmpdir(), "synta-social-ui-"));
  const shots = process.env.SOCIAL_QA_SCREENSHOTS || null;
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
      JWT_SECRET: process.env.JWT_SECRET || "social-ui-secret-" + randomUUID(),
      SOCIAL_AVATAR_STORAGE: "local", SOCIAL_AVATAR_LOCAL_DIR: storageDir,
      CLOUDFLARE_ACCOUNT_ID: "0".repeat(32), R2_ACCESS_KEY: "synthetic-key", R2_SECRET_KEY: "synthetic-secret", R2_BUCKET: "synthetic-social-test",
    });
    delete process.env.SOCIAL_ENABLED; delete process.env.SOCIAL_PILOT_USER_IDS;
    const express = (await import("express")).default;
    const cookieParser = (await import("cookie-parser")).default;
    const jwt = (await import("jsonwebtoken")).default;
    const { configureAccountChecks } = await import("../middleware/requireAuth.js");
    const { createSocialRouter } = await import("../routes/social-api.js");
    const avatars = await import("../services/social/avatars.js");

    const user = async (label, { fullName, verified = true, cls = "bac" } = {}) => (await db.query(
      "INSERT INTO users(email,password_hash,name,phone,class,branch,email_verified) VALUES($1,'x',$2,'22000000',$3,'informatique',$4) RETURNING id",
      [`${label}@example.invalid`, fullName, cls, verified])).rows[0].id;
    const adminId = (await db.query("INSERT INTO users(email,password_hash,name,role,email_verified) VALUES('owner@example.invalid','x','Owner','admin',true) RETURNING id")).rows[0].id;
    const alice = await user("alice", { fullName: "Amira Ben Salah" });
    const bob = await user("bob", { fullName: "Bilel Trabelsi" });
    const legacy = await user("legacy", { fullName: "Leila Haddad" });
    const unverified = await user("unverified", { fullName: "Nour Gharbi", verified: false });
    const taker = await user("taker", { fullName: "Tarek Mansour" });

    const app = express();
    app.use(cookieParser(), express.json({ limit: "2mb" }));
    configureAccountChecks(db);
    app.set("view engine", "ejs");
    app.set("views", fileURLToPath(new URL("../views", import.meta.url)));
    const socialRequests = [];
    app.use((req, res, next) => { if (req.path.startsWith("/api/social")) socialRequests.push(req.method + " " + req.path); next(); });
    app.use(express.static(fileURLToPath(new URL("../public", import.meta.url))));
    app.get("/api/live/upcoming", (req, res) => res.json({ sessions: [] }));
    app.use((await import("../routes/auth-api.js")).default);
    app.use((await import("../routes/user-api.js")).default);
    app.use(createSocialRouter(db));
    app.use((await import("../routes/pages.js")).default);
    app.use((req, res) => res.status(404).json({ error: "Route not found" }));
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = `http://127.0.0.1:${server.address().port}`;
    const token = (id, email) => jwt.sign({ id, role: "user", email }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "1h" });
    const api = async (who, method, pathName, body) => {
      const response = await fetch(origin + pathName, { method, headers: { cookie: "synta_access=" + token(who), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : null };
    };
    const profileCount = async who => (await db.query("SELECT COUNT(*)::int AS n FROM student_profiles WHERE user_id = $1", [who])).rows[0].n;
    const accountRow = async who => (await db.query("SELECT email, name, phone, class, branch, role, balance, email_verified, deactivated_at FROM users WHERE id = $1", [who])).rows[0];

    await withTimedOfferBrowser(process.env.TIMED_QA_CHROME, origin, async ({ open, evaluate, until, errors, screenshot, command }) => {
      // Screenshots frame the Camarades section (or keep the current scroll for header/notification views).
      const shot = async (label, { section = true, target = null } = {}) => {
        if (!shots) return;
        if (target) await evaluate(`document.querySelector(${JSON.stringify(target)})?.scrollIntoView({ block: "start" })`);
        else if (section) await evaluate("document.getElementById('camarades-profile')?.scrollIntoView({ block: 'start' })");
        await screenshot(path.join(shots, label + ".png"));
      };
      // The Camarades section lives in its own profile tab; open it directly like the profile menu does.
      const page = async (who, width) => {
        await open("/app/profile", token(who, who === alice ? "alice@example.invalid" : "x@example.invalid"), width);
        await evaluate("document.getElementById('camarades-profile') && (location.hash = 'camarades-profile')");
      };
      const view = () => evaluate("[...document.querySelectorAll('#camarades-profile [data-view]')].find(v => !v.hidden)?.dataset.view || null");
      const waitView = (name, label) => until(async () => (await view()) === name, label || name);
      const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
      const type = (selector, value) => evaluate(`(() => { const input = document.querySelector(${JSON.stringify(selector)});
        input.value = ${JSON.stringify(value)}; input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      const headerAvatarSrc = () => evaluate("document.querySelector('.header-top .profile-picture img.sa-avatar__img')?.getAttribute('src') || null");
      const layoutOk = () => evaluate(`(() => {
        const width = innerWidth;
        if (document.documentElement.scrollWidth > width + 1 || document.body.scrollWidth > width + 1) return 'page overflow';
        for (const element of document.querySelectorAll('#camarades-profile *')) {
          const box = element.getBoundingClientRect();
          if (!box.width || getComputedStyle(element).visibility === 'hidden') continue;
          if (box.right > width + 1 || box.left < -1) return 'overflow: ' + element.className + ' ' + Math.round(box.left) + '-' + Math.round(box.right);
        }
        return true; })()`);
      const errorsSince = start => errors.slice(start).filter(text => /social|avatar|camarades|SyntaAvatar/i.test(String(text)));

      let iconButtonWidth = 0;
      // ── Feature OFF: the existing profile page is untouched ──
      await t.test("feature off: existing profile page unchanged, no social assets, routes or requests", async () => {
        socialRequests.length = 0;
        await page(legacy, 390);
        await until(() => evaluate("!!document.getElementById('full-name')"), "profile form");
        assert.equal(await evaluate("document.getElementById('full-name').value"), "Leila Haddad");
        assert.equal(await evaluate("!!document.getElementById('camarades-profile')"), false);
        assert.equal(await evaluate("!!document.querySelector('script[src*=\"avatar.js\"], link[href*=\"social.css\"], script[src*=\"social-profile.js\"]')"), false);
        assert.equal(await evaluate("!!document.querySelector('.header-top .profile-picture .fa-user')"), true, "header keeps the account icon");
        iconButtonWidth = await evaluate("document.querySelector('.header-top .profile-picture').getBoundingClientRect().width");
        assert.equal(await evaluate("document.getElementById('profile-initial').textContent.trim()"), "L");
        await new Promise(resolve => setTimeout(resolve, 300));
        assert.deepEqual(socialRequests, [], "no social request while disabled");
        assert.equal((await api(legacy, "GET", "/api/social/me")).status, 404);
      });

      process.env.SOCIAL_ENABLED = "true";
      const baseline = errors.length;

      await t.test("existing account without a social profile: optional explanation, nothing created", async () => {
        const before = await accountRow(legacy);
        await page(legacy, 390);
        await waitView("intro", "intro for an existing student");
        const text = await evaluate("document.getElementById('camarades-profile').textContent");
        assert.match(text, /facultatif/);
        assert.match(text, /Ce que tes camarades peuvent voir/);
        assert.match(text, /Ton nom complet, ton e-mail et ton téléphone/);
        assert.equal(await evaluate("document.querySelector('[data-action=\"start\"]').disabled"), false);
        assert.equal(await evaluate("!!document.querySelector('.header-top .profile-picture .fa-user')"), true, "no avatar before activation");
        assert.equal(await profileCount(legacy), 0);
        assert.deepEqual(await accountRow(legacy), before);
        assert.equal(await layoutOk(), true);
        await shot("intro-390");
      });

      await t.test("unconfirmed email: activation unavailable with a clear reason and a link to confirm", async () => {
        await page(unverified, 360);
        await waitView("intro");
        assert.equal(await evaluate("document.querySelector('[data-action=\"start\"]').disabled"), true);
        assert.match(await evaluate("document.querySelector('[data-blockers]').textContent"), /Confirme d’abord ton adresse e-mail/);
        assert.equal(await evaluate("document.querySelector('[data-blockers] a')?.getAttribute('href')"), "#email-verification-reminder");
        assert.equal((await api(unverified, "POST", "/api/social/me/activate", { username: "nour.g", displayName: "Nour G.", acceptRules: true, rulesVersion: "2026-11-28" })).body.code, "EMAIL_NOT_VERIFIED");
        assert.equal(await layoutOk(), true);
        await shot("blocked-unverified-360");
      });

      await t.test("onboarding: suggestions, empty catalog with initials, cancel leaves the account untouched", async () => {
        socialRequests.length = 0;
        const before = await accountRow(alice);
        await page(alice, 390);
        await waitView("intro");
        await click('[data-action="start"]');
        await waitView("onboarding");
        assert.equal(await evaluate("document.getElementById('social-display-name').value"), "Amira S.", "privacy-friendly display name suggestion");
        await until(() => evaluate("document.querySelector('[data-username-status]').textContent.includes('disponible')"), "suggested username available");
        assert.ok(await evaluate("document.querySelectorAll('[data-suggestions] .social-chip').length >= 1"));
        await shot("onboarding-step1-390");
        await click('[data-action="next"]');
        await until(() => evaluate("!document.querySelector('[data-step=\"2\"]').hidden && !!document.querySelector('.social-empty')"), "empty avatar catalog");
        assert.match(await evaluate("document.querySelector('.social-empty').textContent"), /tes initiales sont utilisées/);
        assert.equal(await evaluate("document.querySelector('[data-picker=\"onboarding\"] input[type=radio]:checked')?.value"), "", "initials selected by default");
        assert.equal(await evaluate("document.querySelector('.social-picker__preview .sa-avatar__initials').textContent"), "AS");
        await shot("onboarding-empty-catalog-390");
        await click('[data-action="cancel"]');
        await waitView("intro", "cancel returns to the explanation");
        await until(() => evaluate("document.querySelector('[data-social-live]').textContent.includes('Rien n’a été modifié')"), "cancellation announced");
        assert.equal(await profileCount(alice), 0, "cancel sends nothing");
        assert.deepEqual(await accountRow(alice), before);
        assert.equal(socialRequests.filter(r => r.startsWith("POST") || r.startsWith("PATCH") || r.startsWith("DELETE")).length, 0);
      });

      // Owner-uploaded catalog (synthetic artwork generated in the test; no external collections).
      const upload = async (slug, label, category, color, extra = {}) => (await avatars.upsertAvatarBySlug(db, adminId, slug,
        { name: label, category, isActive: true, data: realPng(160, color), ...extra })).avatar.id;
      const astro = await upload("astro-bleu", "Astro bleu", "espace", [33, 158, 188]);
      const comet = await upload("comete", "Comète", "espace", [246, 133, 31]);
      const robot = await upload("robot-vert", "Robot vert", "robots", [42, 157, 143]);
      const owl = await upload("hibou", "Hibou", "animaux", [131, 56, 236]);
      const locked = await upload("dragon-or", "Dragon doré", "animaux", [200, 150, 0], { availability: "unlockable" });
      await upload("brouillon", "Brouillon", "robots", [90, 90, 90], { isActive: false });
      await api(bob, "POST", "/api/social/me/activate", { username: "bilel.t", displayName: "Bilel T.", avatarId: owl, acceptRules: true, rulesVersion: "2026-11-28" });

      await t.test("duplicate usernames are caught before and at activation", async () => {
        await page(alice, 390);
        await waitView("intro");
        await click('[data-action="start"]');
        await waitView("onboarding");
        await type("#social-username", "BILEL.T");
        await until(() => evaluate("document.querySelector('[data-username-status]').textContent === 'Ce pseudo est déjà pris.'"), "taken username");
        await type("#social-username", "admin.amira");
        await until(() => evaluate("document.querySelector('[data-username-status]').textContent === 'Ce pseudo n’est pas disponible.'"), "reserved username");
        await click('[data-action="next"]');
        await new Promise(resolve => setTimeout(resolve, 300));
        assert.equal(await evaluate("document.querySelector('[data-step=\"1\"]').hidden"), false, "cannot continue with an unavailable username");
        await type("#social-username", "amira.race");
        await until(() => evaluate("document.querySelector('[data-username-status]').textContent.includes('disponible')"), "free username");
        await click('[data-action="next"]');
        await until(() => evaluate("document.querySelectorAll('[data-picker=\"onboarding\"] .social-avatar-option').length === 5"), "catalog with initials + 4 free avatars");
        await click('[data-action="next"]');
        await evaluate("document.querySelector('[data-accept-rules]').click()");
        // Another student claims the name between the check and the activation.
        assert.equal((await api(taker, "POST", "/api/social/me/activate", { username: "amira.race", displayName: "Tarek M.", acceptRules: true, rulesVersion: "2026-11-28" })).status, 201);
        await click('[data-action="activate"]');
        await until(() => evaluate("!document.querySelector('[data-step=\"1\"]').hidden && document.querySelector('[data-username-status]').textContent === 'Ce pseudo est déjà pris.'"), "409 returns to step 1");
        assert.equal(await profileCount(alice), 0);
        await click('[data-action="cancel"]');
        await waitView("intro");
      });

      await t.test("activation with avatar and privacy choices updates the header without a reload", async () => {
        await page(alice, 390);
        await waitView("intro");
        await evaluate("window.__noReload = 1");
        await click('[data-action="start"]');
        await waitView("onboarding");
        await type("#social-username", "amira.bs");
        await until(() => evaluate("document.querySelector('[data-username-status]').textContent.includes('disponible')"), "username available");
        await click('[data-action="next"]');
        await until(() => evaluate("document.querySelectorAll('[data-picker=\"onboarding\"] .social-avatar-option').length === 5"), "avatar grid");
        assert.equal(await evaluate("[...document.querySelectorAll('.social-avatar-option__name')].some(n => /Dragon|Brouillon/.test(n.textContent))"), false, "unlockable and inactive avatars are not offered");
        assert.equal(await evaluate("document.querySelectorAll('[data-picker=\"onboarding\"] .social-chip').length"), 4, "Tous + 3 categories");
        await evaluate("[...document.querySelectorAll('[data-picker=\"onboarding\"] .social-chip')].find(c => c.textContent === 'Robots').click()");
        assert.equal(await evaluate("document.querySelectorAll('[data-picker=\"onboarding\"] .social-avatar-option').length"), 1, "category filter");
        await evaluate("document.querySelector('[data-picker=\"onboarding\"] input[type=radio]').click()");
        await until(() => evaluate("document.querySelector('.social-picker__preview img')?.complete && document.querySelector('.social-picker__preview img').naturalWidth === 160"), "selected avatar preview loaded");
        assert.match(await evaluate("document.querySelector('.social-picker__preview').textContent"), /Robot vert/);
        await shot("onboarding-avatar-selected-390", { target: "[data-step='2'] legend" });
        await click('[data-action="next"]');
        await evaluate("document.querySelector('#social-onboarding-presenceVisibility').click(); document.querySelector('#social-onboarding-showAcademicInfo').click()");
        assert.match(await evaluate("document.querySelector('[data-preview=\"onboarding\"]').textContent"), /Amira S\.@amira\.bsBac$/, "preview shows exactly the public fields");
        await click('[data-action="activate"]');
        assert.match(await evaluate("document.querySelector('[data-error-for=\"acceptRules\"]').textContent"), /accepter les règles/);
        assert.equal(await profileCount(alice), 0);
        await shot("onboarding-privacy-390", { target: "[data-preview='onboarding']" });
        await evaluate("document.querySelector('[data-accept-rules]').click()");
        await click('[data-action="activate"]');
        await waitView("profile", "activated profile");
        assert.equal(await evaluate("window.__noReload"), 1, "no page reload");
        assert.match(await headerAvatarSrc(), new RegExp(`/api/social/avatars/${robot}/image\\?v=`), "header shows the new avatar");
        assert.match(await evaluate("document.querySelector('.profile-avatar-slot img')?.getAttribute('src') || ''"), new RegExp(robot), "profile picture swapped");
        const row = (await db.query("SELECT username, avatar_id, presence_visibility, show_academic_info, discoverability FROM student_profiles WHERE user_id = $1", [alice])).rows[0];
        assert.deepEqual(row, { username: "amira.bs", avatar_id: robot, presence_visibility: "nobody", show_academic_info: false, discoverability: "classmates" });
        assert.equal(await evaluate("document.querySelector('[data-social-status]').textContent"), "Activé");
        assert.equal(await layoutOk(), true);
        await shot("profile-activated-390");
      });

      await t.test("server-rendered header avatar on every page; changing avatar: cancel keeps, save updates everywhere", async () => {
        await open("/dashboard", token(alice), 1280);
        await until(async () => /robot|image/.test(String(await headerAvatarSrc())), "dashboard header avatar");
        await until(() => evaluate("document.querySelector('.header-top .profile-picture img')?.naturalWidth === 160"), "header avatar decoded");
        await page(alice, 1280);
        await waitView("profile");
        await click('[data-action="change-avatar"]');
        await until(() => evaluate("document.querySelectorAll('[data-picker=\"profile\"] .social-avatar-option').length === 5"), "profile picker");
        assert.equal(await evaluate("document.querySelector('[data-picker=\"profile\"] input:checked').value"), robot);
        assert.match(await evaluate("document.querySelector('[data-picker=\"profile\"] input:checked').closest('label').textContent"), /Actuel/);
        await evaluate(`document.querySelector('[data-picker="profile"] input[value="${comet}"]').click()`);
        await click("[data-picker-cancel]");
        assert.match(await headerAvatarSrc(), new RegExp(robot), "cancel changes nothing");
        assert.equal((await db.query("SELECT avatar_id FROM student_profiles WHERE user_id = $1", [alice])).rows[0].avatar_id, robot);
        await click('[data-action="change-avatar"]');
        await until(() => evaluate("document.querySelectorAll('[data-picker=\"profile\"] .social-avatar-option').length === 5"), "profile picker again");
        await evaluate(`document.querySelector('[data-picker="profile"] input[value="${astro}"]').click()`);
        await shot("profile-avatar-picker-1280", { target: "[data-picker='profile']" });
        await click("[data-picker-save]");
        await until(async () => new RegExp(astro).test(String(await headerAvatarSrc())), "header updated after save");
        assert.match(await evaluate("document.querySelector('[data-summary-avatar] img').getAttribute('src')"), new RegExp(astro));
        assert.match(await evaluate("document.querySelector('.profile-avatar-slot img').getAttribute('src')"), new RegExp(astro));
        assert.equal(await evaluate("document.querySelector('[data-picker=\"profile\"]').hidden"), true);
        assert.equal(await layoutOk(), true);
        await shot("profile-settings-1280");
      });

      await t.test("inactive and unlockable avatars cannot be selected; a retired current avatar stays visible", async () => {
        for (const avatarId of [locked, randomUUID()]) assert.equal((await api(alice, "PATCH", "/api/social/me", { avatarId })).body.code, "AVATAR_UNAVAILABLE");
        await db.query("UPDATE avatar_catalog SET is_active = false WHERE id = $1", [astro]);
        assert.equal((await api(bob, "PATCH", "/api/social/me", { avatarId: astro })).body.code, "AVATAR_UNAVAILABLE", "retired avatars cannot be newly chosen");
        await page(alice, 390);
        await waitView("profile");
        assert.match(await headerAvatarSrc(), new RegExp(astro), "existing reference kept");
        await click('[data-action="change-avatar"]');
        await until(() => evaluate("[...document.querySelectorAll('[data-picker=\"profile\"] .social-avatar-option')].some(o => o.textContent.includes('Plus proposé'))"), "retired current avatar listed");
        assert.equal(await evaluate("document.querySelector('[data-picker=\"profile\"] input:checked').value"), astro);
        await shot("profile-retired-avatar-390", { target: "[data-picker='profile']" });
        await evaluate(`document.querySelector('[data-picker="profile"] input[value="${robot}"]').click()`);
        await click("[data-picker-save]");
        await until(async () => new RegExp(robot).test(String(await headerAvatarSrc())), "switched away");
        await click('[data-action="change-avatar"]');
        await until(() => evaluate("document.querySelectorAll('[data-picker=\"profile\"] .social-avatar-option').length === 4"), "retired avatar gone once replaced");
        await click("[data-picker-cancel]");
      });

      await t.test("missing image recovers to initials without layout shift", async () => {
        const key = (await db.query("SELECT storage_key FROM avatar_catalog WHERE id = $1", [robot])).rows[0].storage_key;
        await rm(path.join(storageDir, ...key.split("/")));
        await command("Network.clearBrowserCache");
        await page(alice, 390);
        await waitView("profile");
        await until(() => evaluate("document.querySelector('.header-top .profile-picture .sa-avatar')?.classList.contains('is-fallback') && !document.querySelector('.header-top .profile-picture img')"), "header fallback");
        assert.equal(await evaluate("document.querySelector('.header-top .profile-picture .sa-avatar__initials').textContent"), "AS");
        assert.equal(await evaluate("document.querySelector('.header-top .profile-picture').getBoundingClientRect().width"), iconButtonWidth, "same header size as the account icon");
        await until(() => evaluate("document.querySelector('.profile-avatar-slot .sa-avatar').classList.contains('is-fallback')"), "profile fallback");
        await shot("profile-missing-image-390");
        await api(alice, "PATCH", "/api/social/me", { avatarId: comet });
      });

      await t.test("privacy changes are saved and reflected in the preview", async () => {
        await page(alice, 768);
        await waitView("profile");
        assert.equal(await evaluate("document.getElementById('social-profile-presenceVisibility').checked"), false, "onboarding choice persisted");
        await evaluate("document.getElementById('social-profile-discoverability').click()");
        assert.match(await evaluate("document.querySelector('[data-preview=\"profile\"]').textContent"), /Tu n’apparais pas dans les suggestions/);
        await evaluate("document.querySelector('[data-form=\"settings\"] button[type=submit]').click()");
        await until(async () => (await db.query("SELECT discoverability FROM student_profiles WHERE user_id = $1", [alice])).rows[0].discoverability === "nobody", "saved");
        await page(alice, 768);
        await waitView("profile");
        assert.equal(await evaluate("document.getElementById('social-profile-discoverability').checked"), false);
        assert.equal(await layoutOk(), true);
        await shot("profile-privacy-768", { target: "[data-form='settings']" });
      });

      await t.test("display name and username edits are validated and enforced server-side", async () => {
        await page(alice, 390);
        await waitView("profile");
        await evaluate("document.getElementById('social-edit-display-name').value = 'A'; document.querySelector('[data-form=\"displayName\"]').requestSubmit()");
        assert.match(await evaluate("document.getElementById('social-edit-display-name-error').textContent"), /2 à 30/);
        await evaluate("document.getElementById('social-edit-display-name').value = 'Équipe Synta'; document.querySelector('[data-form=\"displayName\"]').requestSubmit()");
        await until(() => evaluate("document.getElementById('social-edit-display-name-error').textContent === 'Ce nom affiché n’est pas autorisé.'"), "reserved display name refused by the server");
        await evaluate("document.getElementById('social-edit-display-name').value = 'Amira'; document.querySelector('[data-form=\"displayName\"]').requestSubmit()");
        await until(() => evaluate("document.querySelector('[data-summary-name]').textContent === 'Amira'"), "display name saved");
        await evaluate("document.getElementById('social-edit-username').value = 'bilel.t'; document.querySelector('[data-form=\"username\"]').requestSubmit()");
        await until(() => evaluate("document.getElementById('social-edit-username-error').textContent === 'Ce pseudo est déjà pris.'"), "duplicate username refused");
        await evaluate("document.getElementById('social-edit-username').value = 'amira.new'; document.querySelector('[data-form=\"username\"]').requestSubmit()");
        await until(() => evaluate("document.querySelector('[data-summary-username]').textContent === '@amira.new'"), "username changed");
        await evaluate("document.getElementById('social-edit-username').value = 'amira.again'; document.querySelector('[data-form=\"username\"]').requestSubmit()");
        await until(() => evaluate("/Tu pourras changer de pseudo à partir du/.test(document.getElementById('social-edit-username-error').textContent)"), "cooldown explained");
      });

      await t.test("blocked students: listed with their public view only, unblock works", async () => {
        assert.equal((await api(alice, "POST", "/api/social/blocks", { targetId: bob })).status, 204);
        await page(alice, 360);
        await waitView("profile");
        await until(() => evaluate("document.querySelectorAll('.social-block').length === 1"), "blocked list");
        const listed = await evaluate("document.querySelector('[data-blocks]').textContent");
        assert.match(listed, /Bilel T\.@bilel\.t/);
        assert.doesNotMatch(listed, /Trabelsi|example\.invalid|22000000/);
        assert.equal(await layoutOk(), true);
        await shot("profile-blocked-360", { target: "[data-blocks]" });
        await evaluate("document.querySelector('.social-block button').click()");
        await until(() => evaluate("document.querySelector('[data-blocks]').textContent.includes('aucun élève')"), "unblocked");
        assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM student_blocks WHERE blocker_id = $1", [alice])).rows[0].n, 0);
      });

      await t.test("social notifications show the classmate's avatar while visible and are redacted after a block", async () => {
        await db.query("INSERT INTO notifications(user_id,title,message,type,social_actor_id) VALUES($1,'Nouvelle demande','Bilel T. veut devenir ton camarade.','social_request',$2)", [alice, bob]);
        await db.query("INSERT INTO notifications(user_id,title,message,type) VALUES($1,'Séance de révision','Rappel de séance','info')", [alice]);
        await page(alice, 390);
        await evaluate("toggleNotifications()");
        await until(() => evaluate("document.querySelectorAll('.notification-event-item').length === 2"), "notifications listed");
        assert.equal(await evaluate("[...document.querySelectorAll('.notification-event-item')].find(i => i.textContent.includes('Nouvelle demande'))?.querySelector('.notification-kind--avatar .sa-avatar img')?.getAttribute('src')?.includes(" + JSON.stringify(owl) + ")"), true);
        assert.equal(await evaluate("[...document.querySelectorAll('.notification-event-item')].find(i => i.textContent.includes('Séance'))?.querySelector('.notification-kind svg') !== null"), true, "other notifications unchanged");
        await shot("notifications-avatar-390", { section: false });
        await db.query("UPDATE student_profiles SET social_status = 'hidden' WHERE user_id = $1", [bob]);
        await page(alice, 390);
        await evaluate("toggleNotifications()");
        await until(() => evaluate("document.querySelectorAll('.notification-event-item').length === 2"), "notifications listed again");
        const text = await evaluate("document.getElementById('notificationEventsList').textContent");
        assert.match(text, /Cette notification n’est plus disponible\./);
        assert.doesNotMatch(text, /Bilel/);
        assert.equal(await evaluate("!!document.querySelector('.notification-kind--avatar')"), false);
        await db.query("UPDATE student_profiles SET social_status = 'active' WHERE user_id = $1", [bob]);
      });

      await t.test("opt-out keeps the account and blocks; reactivation works", async () => {
        await api(alice, "POST", "/api/social/blocks", { targetId: bob });
        const before = await accountRow(alice);
        await page(alice, 390);
        await waitView("profile");
        await click('[data-action="optout"]');
        assert.equal(await evaluate("document.querySelector('[data-dialog=\"optout\"]').open"), true);
        await shot("optout-dialog-390");
        await evaluate("document.querySelector('[data-dialog=\"optout\"] button[value=\"cancel\"]').click()");
        assert.equal(await profileCount(alice), 1, "cancel keeps the profile");
        await click('[data-action="optout"]');
        await evaluate("document.querySelector('[data-dialog=\"optout\"] button[value=\"confirm\"]').click()");
        await waitView("intro", "back to the explanation after opt-out");
        assert.equal(await evaluate("!!document.querySelector('.header-top .profile-picture .fa-user')"), true, "header icon restored");
        assert.equal(await profileCount(alice), 0);
        assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM student_blocks WHERE blocker_id = $1", [alice])).rows[0].n, 1, "blocks kept");
        assert.deepEqual(await accountRow(alice), before, "account unchanged");
        await click('[data-action="start"]');
        await waitView("onboarding");
        await type("#social-username", "amira.back");
        await until(() => evaluate("document.querySelector('[data-username-status]').textContent.includes('disponible')"), "username");
        await click('[data-action="next"]');
        await until(() => evaluate("document.querySelectorAll('[data-picker=\"onboarding\"] .social-avatar-option').length >= 3"), "grid");
        await click('[data-action="next"]');
        await evaluate("document.querySelector('[data-accept-rules]').click()");
        await click('[data-action="activate"]');
        await waitView("profile", "reactivated");
        assert.equal(await profileCount(alice), 1);
        assert.equal(await evaluate("document.querySelector('.header-top .profile-picture .sa-avatar__initials')?.textContent"), "AS", "initials avatar in the header");
      });

      await t.test("responsive layouts at 320–1440px for every state", async () => {
        const states = [[legacy, "intro"], [alice, "profile"]];
        for (const width of [320, 360, 390, 768, 1024, 1440]) {
          for (const [who, expected] of states) {
            await page(who, width);
            await waitView(expected, expected + " at " + width);
            assert.equal(await layoutOk(), true, expected + " at " + width);
          }
          await page(legacy, width);
          await waitView("intro");
          await click('[data-action="start"]');
          await waitView("onboarding");
          await click('[data-action="next"]');
          await until(() => evaluate("!document.querySelector('[data-step=\"2\"]').hidden && document.querySelectorAll('[data-picker=\"onboarding\"] .social-avatar-option').length >= 3"), "picker at " + width);
          await until(() => evaluate("[...document.querySelectorAll('[data-picker=\"onboarding\"] img')].every(i => i.complete)"), "images at " + width);
          assert.equal(await layoutOk(), true, "picker at " + width);
          assert.ok(await evaluate("[...document.querySelectorAll('#camarades-profile button:not([hidden])')].filter(b => b.offsetParent).every(b => b.getBoundingClientRect().height >= 36)"), "touch targets at " + width);
          await shot(`onboarding-avatar-${width}`, { target: "[data-step='2'] legend" });
          await page(alice, width);
          await waitView("profile");
          await shot(`profile-${width}`);
        }
      });

      await t.test("pilot list and disabling the flag hide everything again; no social script errors", async () => {
        process.env.SOCIAL_PILOT_USER_IDS = bob;
        await page(alice, 390);
        await until(() => evaluate("!!document.getElementById('full-name')"), "profile page");
        assert.equal(await evaluate("!!document.getElementById('camarades-profile')"), false, "outside the pilot");
        assert.equal(await evaluate("!!document.querySelector('.header-top .profile-picture .fa-user')"), true);
        assert.equal((await api(alice, "GET", "/api/social/me")).status, 404);
        delete process.env.SOCIAL_PILOT_USER_IDS;
        process.env.SOCIAL_ENABLED = "false";
        await page(alice, 390);
        await until(() => evaluate("!!document.getElementById('full-name')"), "profile page");
        assert.equal(await evaluate("!!document.getElementById('camarades-profile')"), false);
        assert.equal(await evaluate("!!document.querySelector('script[src*=\"avatar.js\"]')"), false);
        assert.equal(await evaluate("document.getElementById('profile-initial').textContent.trim()"), "A", "existing profile picture restored");
        assert.deepEqual(errorsSince(baseline), []);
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
