// Private personal avatar (SOCIAL_AVATARS_ENABLED), independent of Camarades: flag matrix (incl. production without the
// legal acknowledgment), 404/503/401 gates, student-only access, catalog rules (free + active + image; locked Légendes
// and inactive avatars refused), identity from the JWT only, no Camarades profile created, private image delivery,
// admin usage count + delete refusal, and — in real headless Chrome — « Mes avatars » in the dropdown, the picker,
// saving, and the header avatar. Disposable PostgreSQL + local avatar storage (no R2, no network).
// Runs with BUGI_QA_POSTGRES_PORT; the browser part also needs TIMED_QA_CHROME.
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import { deflateSync } from "node:zlib";
import pg from "pg";
import { runMigrations } from "./migration-runner-fixture.js";
import { withTimedOfferBrowser } from "./timed-offer-browser.js";
import { socialFlags } from "../services/social/flags.js";

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = buffer => { let c = 0xffffffff; for (const byte of buffer) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data = Buffer.alloc(0)) => {
  const head = Buffer.alloc(4); head.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const tail = Buffer.alloc(4); tail.writeUInt32BE(crc32(body));
  return Buffer.concat([head, body, tail]);
};
function png(size, [r, g, b]) {
  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4);
    for (let x = 0; x < size; x++) row.set((x - size / 2) ** 2 + (y - size / 2) ** 2 < (size / 4) ** 2 ? [255, 255, 255, 255] : [r, g, b, 255], 1 + x * 4);
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.concat(rows))), chunk("IEND")]).toString("base64");
}

test("SOCIAL_AVATARS_ENABLED is independent of Camarades and of the production legal gate", () => {
  assert.equal(socialFlags({}).avatars, false, "off by default");
  const production = socialFlags({ NODE_ENV: "production", SOCIAL_AVATARS_ENABLED: "true", SOCIAL_ENABLED: "false" });
  assert.equal(production.avatars, true);
  assert.equal(production.social, false);
  const noAck = socialFlags({ NODE_ENV: "production", SOCIAL_AVATARS_ENABLED: "true", SOCIAL_ENABLED: "true" });
  assert.equal(noAck.avatars, true, "avatars on");
  assert.equal(noAck.social, false, "Camarades still blocked without SOCIAL_PRODUCTION_ACK");
  assert.equal(socialFlags({ SOCIAL_ENABLED: "true" }).avatars, false, "Camarades does not turn personal avatars on");
});

test("personal avatars: API, rules, privacy, admin usage and the profile dropdown", { skip: !process.env.BUGI_QA_POSTGRES_PORT, timeout: 300000 }, async t => {
  const connection = { host: "127.0.0.1", port: Number(process.env.BUGI_QA_POSTGRES_PORT), user: "bugi_qa", password: "bugi-synthetic-local-only", ssl: false };
  const maintenance = new pg.Pool({ ...connection, database: "postgres" });
  const name = "personal_avatars_" + randomUUID().replaceAll("-", "");
  const root = new URL("../../database/", import.meta.url);
  const storageDir = await mkdtemp(path.join(tmpdir(), "synta-personal-avatars-"));
  await maintenance.query(`CREATE DATABASE "${name}"`);
  let db; let server;
  try {
    db = new pg.Pool({ ...connection, database: name });
    await db.query(await readFile(new URL("schema_postgres.sql", root), "utf8"));
    const files = new Map();
    // Everything except the avatar migration first, to check the 503 state of a deploy where it is not applied yet.
    const AVATAR_MIGRATION = "202611300001_student_avatar_choices.sql";
    for (const file of (await readdir(new URL("migrations/", root))).sort()) if (file.endsWith(".sql")) files.set(file, await readFile(new URL("migrations/" + file, root), "utf8"));
    assert.ok(files.has(AVATAR_MIGRATION), "avatar migration promoted to database/migrations");
    const avatarSql = files.get(AVATAR_MIGRATION);
    files.delete(AVATAR_MIGRATION);
    assert.equal((await runMigrations(db, files)).code, 0);
    Object.assign(process.env, {
      DATABASE_URL: `postgresql://${connection.user}:${connection.password}@127.0.0.1:${connection.port}/${name}`, DB_SSL: "false",
      JWT_SECRET: process.env.JWT_SECRET || "personal-avatars-secret-" + randomUUID(),
      SOCIAL_AVATAR_STORAGE: "local", SOCIAL_AVATAR_LOCAL_DIR: storageDir, SOCIAL_AVATAR_ADMIN_ENABLED: "true",
      CLOUDFLARE_ACCOUNT_ID: "0".repeat(32), R2_ACCESS_KEY: "synthetic-key", R2_SECRET_KEY: "synthetic-secret", R2_BUCKET: "synthetic-avatars-test",
    });
    for (const key of ["SOCIAL_ENABLED", "SOCIAL_PILOT_USER_IDS", "SOCIAL_AVATARS_ENABLED", "SOCIAL_PRODUCTION_ACK"]) delete process.env[key];

    const express = (await import("express")).default;
    const cookieParser = (await import("cookie-parser")).default;
    const jwt = (await import("jsonwebtoken")).default;
    const { configureAccountChecks } = await import("../middleware/requireAuth.js");
    const { createAvatarRouter } = await import("../routes/avatar-api.js");
    const { createSocialRouter } = await import("../routes/social-api.js");
    const { resetSocialSchemaCache } = await import("../services/social/flags.js");
    const avatars = await import("../services/social/avatars.js");

    const user = async (label, fullName, role = "user") => (await db.query(
      "INSERT INTO users(email,password_hash,name,phone,class,branch,role,email_verified) VALUES($1,'x',$2,'22000000','bac','informatique',$3,false) RETURNING id",
      [`${label}@example.invalid`, fullName, role])).rows[0].id;
    const adminId = await user("owner", "Owner", "admin");
    const amira = await user("amira", "Amira Ben Salah");
    const bilel = await user("bilel", "Bilel Trabelsi");
    const sami = await user("sami", "Sami Gharbi");

    const astro = (await avatars.upsertAvatarBySlug(db, adminId, "astro", { name: "Astronaute", category: "espace", isActive: true, data: png(160, [37, 99, 235]) })).avatar.id;
    const chat = (await avatars.upsertAvatarBySlug(db, adminId, "chat", { name: "Chat", category: "normal", isActive: true, data: png(160, [22, 163, 74]) })).avatar.id;
    const legend = (await avatars.upsertAvatarBySlug(db, adminId, "dragon", { name: "Dragon", category: "legendes", isActive: true, availability: "unlockable", rarity: "legendary", data: png(160, [217, 119, 6]) })).avatar.id;
    const hidden = (await avatars.upsertAvatarBySlug(db, adminId, "ancien", { name: "Ancien", category: "normal", isActive: false, data: png(160, [100, 100, 100]) })).avatar.id;

    const app = express();
    app.use(cookieParser(), express.json({ limit: "2mb" }));
    configureAccountChecks(db);
    app.set("view engine", "ejs");
    app.set("views", fileURLToPath(new URL("../views", import.meta.url)));
    const socialCalls = [];
    app.use((req, res, next) => { if (req.path.startsWith("/api/social")) socialCalls.push(req.method + " " + req.path); next(); });
    app.use(express.static(fileURLToPath(new URL("../public", import.meta.url))));
    app.get("/api/live/upcoming", (req, res) => res.json({ sessions: [] }));
    app.use((await import("../routes/user-api.js")).default);
    app.use(createSocialRouter(db));
    app.use(createAvatarRouter(db));
    app.use((await import("../routes/pages.js")).default);
    app.use((req, res) => res.status(404).json({ error: "Route not found" }));
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = `http://127.0.0.1:${server.address().port}`;
    const token = (id, role = "user") => jwt.sign({ id, role, email: "x@example.invalid" }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "1h" });
    const call = async (who, method, pathName, body, role) => {
      const headers = { ...(who ? { cookie: "synta_access=" + token(who, role) } : {}), ...(body ? { "content-type": "application/json" } : {}) };
      const response = await fetch(origin + pathName, { method, headers, body: body ? JSON.stringify(body) : undefined, redirect: "manual" });
      const type = response.headers.get("content-type") || "";
      const raw = Buffer.from(await response.arrayBuffer());
      return { status: response.status, type, raw, body: type.includes("json") && raw.length ? JSON.parse(raw) : null, cache: response.headers.get("cache-control") };
    };
    const page = async (who, url) => (await call(who, "GET", url)).raw.toString("utf8");

    await t.test("flag off: /api/avatars is absent and the dropdown has no « Mes avatars »", async () => {
      assert.equal((await call(null, "GET", "/api/avatars")).status, 404);
      assert.equal((await call(amira, "GET", "/api/avatars")).status, 404);
      const html = await page(amira, "/dashboard");
      assert.doesNotMatch(html, /Mes avatars/);
      assert.doesNotMatch(html, /avatar-picker\.js/);
    });

    process.env.SOCIAL_AVATARS_ENABLED = "true";
    await t.test("flag on before migration 202611300001: 503, pages unaffected", async () => {
      resetSocialSchemaCache();
      const result = await call(amira, "GET", "/api/avatars");
      assert.equal(result.status, 503);
      assert.equal(result.body.code, "AVATARS_NOT_READY");
      const html = await page(amira, "/dashboard");
      assert.match(html, /Amira Ben Salah/);
      assert.doesNotMatch(html, /Mes avatars/);
    });

    // Applied through the real migration runner, as the deploy does (ledger + transaction).
    assert.equal((await runMigrations(db, new Map([...files, [AVATAR_MIGRATION, avatarSql]]))).code, 0);
    assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM schema_migrations WHERE filename = $1", [AVATAR_MIGRATION])).rows[0].n, 1);
    resetSocialSchemaCache();

    await t.test("gates: anonymous 401, staff 404, student 200 with the selectable catalog only", async () => {
      assert.equal((await call(null, "GET", "/api/avatars")).status, 401);
      assert.equal((await call(adminId, "GET", "/api/avatars", null, "admin")).status, 404);
      const result = await call(amira, "GET", "/api/avatars");
      assert.equal(result.status, 200);
      assert.equal(result.cache, "private, no-store");
      assert.deepEqual(result.body.current, { avatarId: null, avatar: result.body.current.avatar });
      assert.equal(result.body.current.avatar.kind, "initials");
      assert.equal(result.body.current.avatar.initials, "AB");
      assert.deepEqual(result.body.avatars.map(a => a.id).sort(), [astro, chat].sort(), "locked Légendes and inactive avatars are not offered");
      for (const avatar of result.body.avatars) assert.match(avatar.url, /^\/api\/avatars\/[0-9a-f-]{36}\/image\?v=[0-9a-f]{12}$/);
      assert.doesNotMatch(result.raw.toString(), /storage_key|social-avatars\/|example\.invalid|22000000/);
    });

    await t.test("selection: rules enforced server-side, identity from the JWT, no Camarades profile", async () => {
      assert.equal((await call(amira, "PUT", "/api/avatars/me", { avatarId: legend })).body.code, "AVATAR_UNAVAILABLE");
      assert.equal((await call(amira, "PUT", "/api/avatars/me", { avatarId: hidden })).body.code, "AVATAR_UNAVAILABLE");
      assert.equal((await call(amira, "PUT", "/api/avatars/me", { avatarId: "not-a-uuid" })).body.code, "AVATAR_INVALID");
      assert.equal((await call(amira, "PUT", "/api/avatars/me", {})).body.code, "AVATAR_INVALID");
      assert.equal((await call(adminId, "PUT", "/api/avatars/me", { avatarId: astro }, "admin")).status, 404);
      const saved = await call(amira, "PUT", "/api/avatars/me", { avatarId: astro, userId: bilel });
      assert.equal(saved.status, 200);
      assert.equal(saved.body.avatarId, astro);
      assert.equal(saved.body.avatar.kind, "image");
      assert.match(saved.body.avatar.url, new RegExp(`^/api/avatars/${astro}/image\\?v=`));
      const rows = (await db.query("SELECT user_id, avatar_id FROM student_avatar_choices")).rows;
      assert.deepEqual(rows, [{ user_id: amira, avatar_id: astro }], "body userId ignored");
      assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM student_profiles")).rows[0].n, 0, "no Camarades profile or username");
      assert.equal((await call(amira, "GET", "/api/social/me")).status, 404, "Camarades stays off");
    });

    await t.test("images: catalog + own choice only, private cache, locked avatars never served", async () => {
      const own = await call(amira, "GET", `/api/avatars/${astro}/image`);
      assert.equal(own.status, 200);
      assert.equal(own.type, "image/png");
      assert.equal(own.cache, "private, max-age=1800");
      assert.equal((await call(bilel, "GET", `/api/avatars/${legend}/image`)).status, 404);
      assert.equal((await call(bilel, "GET", `/api/avatars/${hidden}/image`)).status, 404);
      assert.equal((await call(null, "GET", `/api/avatars/${astro}/image`)).status, 401);
      // A chosen avatar the owner later deactivates stays visible to its owner only.
      await avatars.updateAvatar(db, adminId, astro, { isActive: false });
      assert.equal((await call(amira, "GET", `/api/avatars/${astro}/image`)).status, 200);
      assert.equal((await call(bilel, "GET", `/api/avatars/${astro}/image`)).status, 404);
      assert.equal((await call(bilel, "PUT", "/api/avatars/me", { avatarId: astro })).body.code, "AVATAR_UNAVAILABLE");
      assert.equal((await call(amira, "PUT", "/api/avatars/me", { avatarId: astro })).status, 200, "keeping the current avatar is allowed");
      await avatars.updateAvatar(db, adminId, astro, { isActive: true });
    });

    await t.test("admin: usage counts personal choices and delete is refused while in use", async () => {
      const list = await avatars.listAvatarsForAdmin(db, { status: "in_use" });
      assert.deepEqual(list.avatars.map(a => [a.id, a.usage_count]), [[astro, 1]]);
      await assert.rejects(avatars.deleteAvatar(db, adminId, astro), error => error.code === "AVATAR_IN_USE");
      await avatars.deleteAvatar(db, adminId, hidden);
    });

    await t.test("server render: dropdown « Mes avatars » and header image without Camarades", async () => {
      const html = await page(amira, "/dashboard");
      assert.match(html, /href="\/app\/profile#mon-avatar" data-menu="avatars"/);
      assert.equal((await call(amira, "GET", "/dashboard")).cache, "private, no-store", "personalized HTML is never cached");
      assert.match(html, new RegExp(`class="profile-picture has-avatar"[\\s\\S]{0,600}src="/api/avatars/${astro}/image\\?v=`));
      assert.doesNotMatch(html, /Mes camarades|Confidentialité|\/app\/camarades/);
      const profile = await page(amira, "/app/profile");
      assert.match(profile, /id="mon-avatar"/);
      assert.match(profile, /my-avatar\.js/);
      assert.doesNotMatch(profile, /id="camarades-profile"|social-profile\.js/);
      const fresh = await page(sami, "/dashboard");
      assert.match(fresh, /Mes avatars/);
      assert.match(fresh, /<i class="fas fa-user" aria-hidden="true"><\/i>/, "no choice yet: account icon kept in the header");
    });

    await t.test("reset to initials removes the private choice", async () => {
      const reset = await call(amira, "PUT", "/api/avatars/me", { avatarId: null });
      assert.equal(reset.status, 200);
      assert.equal(reset.body.avatar.kind, "initials");
      assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM student_avatar_choices")).rows[0].n, 0);
    });

    await t.test("deactivated account cannot change its avatar", async () => {
      await db.query("UPDATE users SET deactivated_at = now() WHERE id = $1", [bilel]);
      const result = await call(bilel, "PUT", "/api/avatars/me", { avatarId: chat });
      assert.notEqual(result.status, 200);
      assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM student_avatar_choices WHERE user_id = $1", [bilel])).rows[0].n, 0);
    });

    await t.test("browser: « Mes avatars » → picker → save → header avatar (Chrome)", { skip: !process.env.TIMED_QA_CHROME }, async () => {
      socialCalls.length = 0;
      // Optional PROFILE_QA_SCREENSHOTS=<file prefix> saves the redesigned profile page (Informations / Avatar tabs).
      await withTimedOfferBrowser(process.env.TIMED_QA_CHROME, origin, async ({ open, evaluate, until, errors, command, screenshot }) => {
        const shot = async label => { if (process.env.PROFILE_QA_SCREENSHOTS) await screenshot(process.env.PROFILE_QA_SCREENSHOTS + "-" + label + ".png"); };
        const baseline = errors.length;
        await open("/dashboard", token(sami), 390);
        await evaluate("document.querySelector('#app-header-top .profile-picture').click()");
        await until(() => evaluate("document.getElementById('profileDropdown').classList.contains('active')"), "menu open");
        assert.deepEqual(await evaluate("[...document.querySelectorAll('#profileDropdown .dropdown-item')].map(i => i.textContent.trim().replace(/\\s+/g, ' '))"),
          ["Mon profil", "Mes avatars", "Paramètres", "Déconnexion"]);
        assert.equal(await evaluate("document.querySelector('#profileDropdown [data-menu=\"avatars\"]').getBoundingClientRect().height >= 44"), true, "touch target");
        // Real click on « Mes avatars » (Turbo visit → full reload: the profile page asks for it), not a direct navigation.
        await evaluate("document.querySelector('#profileDropdown [data-menu=\"avatars\"]').click()");
        await until(() => evaluate("location.pathname === '/app/profile' && location.hash === '#mon-avatar' && !!document.getElementById('mon-avatar')"), "« Mes avatars » opens the picker");
        await until(() => evaluate("document.querySelectorAll('#mon-avatar .social-avatar-option').length === 3"), "picker loaded (initials + 2 avatars)");
        assert.deepEqual(await evaluate("[...document.querySelectorAll('#mon-avatar .social-chip')].map(c => c.textContent)"), ["Tous", "Espace", "Normal"]);
        assert.equal(await evaluate("document.querySelector('#mon-avatar [data-avatar-save]').disabled"), true);
        // Mobile: identity card, then tabs with « Avatar » selected (deep link), the avatar panel open and the
        // information panel hidden; no horizontal scroll, full-width save, 44px tabs.
        assert.deepEqual(await evaluate(`(() => { const card = document.querySelector('.pf-id').getBoundingClientRect(), tabs = document.querySelector('.pf-tabs').getBoundingClientRect(),
          save = document.querySelector('#mon-avatar [data-avatar-save]').getBoundingClientRect(), picker = document.querySelector('#mon-avatar [data-picker]').getBoundingClientRect();
          return [tabs.top >= card.bottom, document.querySelector('#pf-tab-avatar').getAttribute('aria-selected'), document.getElementById('pf-panel-informations').hidden,
            document.documentElement.scrollWidth <= innerWidth, Math.round(save.width) === Math.round(picker.width),
            [...document.querySelectorAll('.pf-tab')].every(t => t.getBoundingClientRect().height >= 44), !document.getElementById('profile-picture')]; })()`),
          [true, "true", true, true, true, true, true]);
        await evaluate("scrollTo(0, 0)");
        await shot("avatar-390");
        await evaluate(`document.querySelector('#mon-avatar input[value="${chat}"]').click()`);
        assert.equal(await evaluate("document.querySelector('#mon-avatar [data-avatar-save]').disabled"), false);
        await evaluate("document.querySelector('#mon-avatar [data-avatar-save]').click()");
        await until(() => evaluate("document.querySelector('#app-header-top .profile-picture img')?.naturalWidth > 0"), "header avatar image");
        assert.equal(await evaluate("document.querySelector('#app-header-top .profile-picture').classList.contains('has-avatar')"), true);
        assert.equal((await db.query("SELECT avatar_id FROM student_avatar_choices WHERE user_id = $1", [sami])).rows[0].avatar_id, chat);
        await open("/app/calendar", token(sami), 1024);
        await until(() => evaluate(`document.querySelector('#app-header-top .profile-picture img')?.getAttribute('src')?.startsWith('/api/avatars/${chat}/image')`), "persisted after navigation");
        // Desktop: identity card (with the saved avatar and « Bac Informatique ») on the left, sections on the right.
        // « Informations » opens first; the « Avatar » tab adds a history entry and Back returns to « Informations ».
        await open("/app/profile", token(sami), 1280);
        await until(() => evaluate("document.querySelectorAll('#mon-avatar .social-avatar-option').length === 3"), "desktop picker loaded");
        assert.deepEqual(await evaluate(`(() => { const aside = document.querySelector('.pf-aside').getBoundingClientRect(), main = document.querySelector('.pf-main').getBoundingClientRect();
          return [main.left > aside.right, Math.abs(main.top - aside.top) < 2, Math.round(aside.width) === 300, document.getElementById('pf-panel-avatar').hidden,
            !!document.querySelector('.pf-id .sa-avatar img'), document.querySelector('.pf-chip')?.textContent.trim() ?? null]; })()`),
          [true, true, true, true, true, "Bac Informatique"]);
        await shot("informations-1280");
        await evaluate("document.getElementById('pf-tab-avatar').click()");
        await evaluate("new Promise(r => setTimeout(r, 250))");
        await shot("avatar-1280");
        assert.deepEqual(await evaluate(`[location.hash, document.getElementById('pf-panel-avatar').hidden, document.getElementById('pf-panel-informations').hidden,
          document.querySelector('#mon-avatar .social-picker__preview .sa-avatar').getBoundingClientRect().width >= 120]`), ["#mon-avatar", false, true, true]);
        await evaluate("history.back()");
        await until(() => evaluate("location.hash === '' && !document.getElementById('pf-panel-informations').hidden && document.getElementById('pf-panel-avatar').hidden"), "Back returns to « Informations »");
        // Phone: « Changer d’avatar » on the identity card opens the avatar tab and focuses the picker on the first tap.
        await open("/app/profile", token(sami), 390);
        await until(() => evaluate("document.querySelectorAll('#mon-avatar .social-avatar-option').length === 3"), "phone picker loaded");
        await evaluate("window.__noReload = 1; document.querySelector('.pf-id__action').click()");
        await until(() => evaluate("location.hash === '#mon-avatar' && !document.getElementById('pf-panel-avatar').hidden && !!document.activeElement?.closest('#mon-avatar')"), "avatar tab opened on the first tap");
        assert.equal(await evaluate("window.__noReload"), 1, "no reload");
        assert.ok(await evaluate("(() => { const r = document.getElementById('mon-avatar').getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; })()"), "picker in view");
        assert.deepEqual(socialCalls, [], "no Camarades request");
        assert.deepEqual(errors.slice(baseline), []);
      });
    });
  } finally {
    server?.close();
    await db?.end();
    await maintenance.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => {});
    await maintenance.end();
    await rm(storageDir, { recursive: true, force: true });
  }
});
