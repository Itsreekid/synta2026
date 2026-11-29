// Phase 2 « Camarades » page, connection workflow, notifications, presence and admin moderation in real
// headless Chrome (disposable PostgreSQL, isolated local avatar storage, synthetic accounts only).
// Runs only with BUGI_QA_POSTGRES_PORT and TIMED_QA_CHROME. Optional CAMARADES_QA_SCREENSHOTS=<directory>.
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

test("Camarades page, connection workflow, notifications and moderation (Chrome)", { skip: !ready, timeout: 400000 }, async t => {
  const connection = { host: "127.0.0.1", port: Number(process.env.BUGI_QA_POSTGRES_PORT), user: "bugi_qa", password: "bugi-synthetic-local-only", ssl: false };
  const maintenance = new pg.Pool({ ...connection, database: "postgres" });
  const name = "camarades_ui_" + randomUUID().replaceAll("-", "");
  const root = new URL("../../database/", import.meta.url);
  const storageDir = await mkdtemp(path.join(tmpdir(), "synta-camarades-ui-"));
  const shots = process.env.CAMARADES_QA_SCREENSHOTS || null;
  if (shots) await mkdir(shots, { recursive: true });
  await maintenance.query(`CREATE DATABASE "${name}"`);
  let db; let server;
  try {
    db = new pg.Pool({ ...connection, database: name });
    await db.query(await readFile(new URL("schema_postgres.sql", root), "utf8"));
    const files = new Map();
    for (const file of (await readdir(new URL("migrations/", root))).sort()) if (file.endsWith(".sql")) files.set(file, await readFile(new URL("migrations/" + file, root), "utf8"));
    assert.equal((await runMigrations(db, files)).code, 0, "promoted social migrations apply with every other migration");

    Object.assign(process.env, {
      DATABASE_URL: `postgresql://${connection.user}:${connection.password}@127.0.0.1:${connection.port}/${name}`, DB_SSL: "false",
      JWT_SECRET: process.env.JWT_SECRET || "camarades-ui-secret-" + randomUUID(),
      SOCIAL_AVATAR_STORAGE: "local", SOCIAL_AVATAR_LOCAL_DIR: storageDir,
      CLOUDFLARE_ACCOUNT_ID: "0".repeat(32), R2_ACCESS_KEY: "synthetic-key", R2_SECRET_KEY: "synthetic-secret", R2_BUCKET: "synthetic-camarades-test",
    });
    delete process.env.SOCIAL_ENABLED; delete process.env.SOCIAL_PILOT_USER_IDS; delete process.env.SOCIAL_MODERATION_ENABLED;
    const express = (await import("express")).default;
    const cookieParser = (await import("cookie-parser")).default;
    const jwt = (await import("jsonwebtoken")).default;
    const { configureAccountChecks } = await import("../middleware/requireAuth.js");
    const { createAdminPageGuard } = await import("../middleware/requireAdmin.js");
    const { socialFlags } = await import("../services/social/flags.js");
    const { createSocialRouter } = await import("../routes/social-api.js");
    const { createAdminSocialRouter } = await import("../routes/admin-social-api.js");
    const avatars = await import("../services/social/avatars.js");

    const course = async (title, free = false) => (await db.query("INSERT INTO courses(title,is_free,is_published) VALUES($1,$2,true) RETURNING id", [title, free])).rows[0].id;
    const paid = await course("Bac Informatique"); const freeCourse = await course("Découverte", true);
    const user = async (label, fullName, { cls = "bac", courseId = paid, role = "user" } = {}) => {
      const id = (await db.query("INSERT INTO users(email,password_hash,name,phone,class,branch,role,email_verified) VALUES($1,'x',$2,'22000000',$3,'informatique',$4,true) RETURNING id",
        [`${label}@example.invalid`, fullName, cls, role])).rows[0].id;
      if (courseId) await db.query("INSERT INTO enrollments(user_id,course_id) VALUES($1,$2)", [id, courseId]);
      return id;
    };
    const adminId = await user("owner", "Owner Admin", { role: "admin", courseId: null });
    const amira = await user("amira", "Amira Ben Salah");
    const bilel = await user("bilel", "Bilel Trabelsi");
    const chaima = await user("chaima", "Chaima Kefi");
    const dali = await user("dali", "Dali Jaziri", { cls: "2eme" });
    const emna = await user("emna", "Emna Free", { courseId: freeCourse });
    const hela = await user("hela", "Hela Private");
    const unopted = await user("unopted", "Unopted Student");
    const fillers = [];
    for (let i = 1; i <= 22; i++) fillers.push(await user(`filler${i}`, `Eleve Numero${String(i).padStart(2, "0")}`));

    const app = express();
    app.use(cookieParser(), express.json({ limit: "2mb" }));
    configureAccountChecks(db);
    app.set("view engine", "ejs");
    app.set("views", fileURLToPath(new URL("../views", import.meta.url)));
    const apiLog = [];
    app.use((req, res, next) => { if (req.path.startsWith("/api/social")) apiLog.push(req.method + " " + req.path); next(); });
    app.use("/admin", createAdminPageGuard({ featureGates: {
      "/pages/avatars.html": () => socialFlags().avatarAdmin, "/js/avatar-admin.js": () => socialFlags().avatarAdmin,
      "/pages/moderation.html": () => socialFlags().moderation, "/js/moderation-admin.js": () => socialFlags().moderation } }));
    app.use(express.static(fileURLToPath(new URL("../public", import.meta.url))));
    app.get("/api/live/upcoming", (req, res) => res.json({ sessions: [] }));
    app.use((await import("../routes/auth-api.js")).default);
    app.use((await import("../routes/user-api.js")).default);
    app.use(createSocialRouter(db), createAdminSocialRouter(db));
    app.use((await import("../routes/pages.js")).default);
    app.use((req, res) => res.status(404).type("text/html").send("<h1>404 – Page introuvable</h1>"));
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = `http://127.0.0.1:${server.address().port}`;
    const token = (id, role = "user") => jwt.sign({ id, role, email: "x@example.invalid" }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "1h" });
    const api = async (who, method, pathName, body, role) => {
      const response = await fetch(origin + pathName, { method, redirect: "manual",
        headers: { cookie: "synta_access=" + token(who, role), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
      const text = await response.text();
      let parsed = null; try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
      return { status: response.status, body: parsed };
    };
    const activate = (who, username, displayName, extra = {}) => api(who, "POST", "/api/social/me/activate",
      { username, displayName, acceptRules: true, rulesVersion: "2026-11-28", ...extra });
    const row = async (a, b) => (await db.query("SELECT status, requester_id FROM student_connections WHERE user_low = LEAST($1::uuid,$2::uuid) AND user_high = GREATEST($1::uuid,$2::uuid)", [a, b])).rows[0] || null;

    await withTimedOfferBrowser(process.env.TIMED_QA_CHROME, origin, async ({ open, evaluate, until, errors, screenshot, command }) => {
      const shot = async (label, target = null) => {
        if (!shots) return;
        if (target) await evaluate(`document.querySelector(${JSON.stringify(target)})?.scrollIntoView({ block: "start" })`);
        await screenshot(path.join(shots, label + ".png"));
      };
      const go = (who, url, width = 390, role = "user") => open(url.split("?")[0], token(who, role), width).then(async () => {
        if (url.includes("?")) { await command("Page.navigate", { url: origin + url }); await until(() => evaluate("document.readyState === 'complete'"), url); }
      });
      const pageText = () => evaluate("document.body.innerText");
      const cards = list => evaluate(`[...document.querySelectorAll('[data-list="${list}"] .cam-card:not(.cam-card--skeleton)')].map(c => c.querySelector('.cam-card__name').textContent)`);
      const waitList = (list, label) => until(() => evaluate(`!document.querySelector('[data-list="${list}"]').hasAttribute('aria-busy') && !!document.querySelector('[data-list="${list}"] .cam-grid, [data-list="${list}"] .cam-empty, [data-list="${list}"] .cam-error-box')`), label || list);
      const clickIn = (selector, text) => evaluate(`(() => { const node = [...document.querySelectorAll(${JSON.stringify(selector)})].find(n => n.textContent.includes(${JSON.stringify(text)})); if (!node) return false; node.click(); return true; })()`);
      const cardAction = (list, person, action) => evaluate(`(() => { const card = [...document.querySelectorAll('[data-list="${list}"] .cam-card')].find(c => c.textContent.includes(${JSON.stringify(person)}));
        const button = card && card.querySelector('[data-action="${action}"]'); if (!button) return false; button.click(); return true; })()`);
      const search = value => evaluate(`{ const input = document.getElementById("cam-search-input"); input.value = ${JSON.stringify(value)}; input.dispatchEvent(new Event("input")); }`);
      const toastText = () => evaluate("document.querySelector('[data-toast]:not([hidden])')?.textContent || ''");
      const layoutOk = scope => evaluate(`(() => {
        const width = innerWidth;
        if (document.documentElement.scrollWidth > width + 1 || document.body.scrollWidth > width + 1) return 'page overflow ' + document.documentElement.scrollWidth;
        for (const element of document.querySelectorAll(${JSON.stringify(scope)} + ' *')) {
          const box = element.getBoundingClientRect();
          if (!box.width || getComputedStyle(element).visibility === 'hidden' || element.closest('dialog:not([open])')) continue;
          if (box.right > width + 1 || box.left < -1) return 'overflow: ' + element.className + ' ' + Math.round(box.left) + '-' + Math.round(box.right);
        }
        return true; })()`);
      const PRIVATE = /@example\.invalid|22000000|Ben Salah|Trabelsi|Kefi|Jaziri/;

      await t.test("feature off: no page, no navigation entry, no requests", async () => {
        assert.equal((await api(amira, "GET", "/app/camarades")).status, 404);
        await go(amira, "/dashboard", 1280);
        assert.equal(await evaluate("!!document.querySelector('a[href=\"/app/camarades\"]')"), false, "no Camarades entry anywhere while disabled");
        assert.equal(await evaluate("!!document.querySelector('#profileDropdown [data-menu]')"), false, "no social entries in the profile menu");
        assert.equal(apiLog.length, 0);
      });

      process.env.SOCIAL_ENABLED = "true";
      const errorBaseline = errors.length;

      await t.test("pilot gating applies to the page and its navigation entry", async () => {
        process.env.SOCIAL_PILOT_USER_IDS = bilel;
        assert.equal((await api(amira, "GET", "/app/camarades")).status, 404, "outside the pilot");
        process.env.SOCIAL_PILOT_USER_IDS = [amira, bilel].join(",");
        assert.equal((await api(amira, "GET", "/app/camarades")).status, 200);
        delete process.env.SOCIAL_PILOT_USER_IDS;
        assert.equal((await api(adminId, "GET", "/app/camarades", null, "admin")).status, 404, "staff never get the student page");
      });

      // Classmates for the scenarios (opt-in through the real API).
      for (const [who, username, display] of [[bilel, "bilel.t", "Bilel T."], [chaima, "chaima.k", "Chaima K."], [dali, "dali.j", "Dali J."], [emna, "emna.f", "Emna F."]]) {
        assert.equal((await activate(who, username, display)).status, 201);
      }
      assert.equal((await activate(hela, "hela.p", "Hela P.", { settings: { discoverability: "nobody" } })).status, 201);
      for (const [index, who] of fillers.entries()) assert.equal((await activate(who, `eleve.n${index + 1}`, `Eleve N${String(index + 1).padStart(2, "0")}`)).status, 201);

      await t.test("existing student without a social profile: optional activation on the page, then the full page", async () => {
        await go(amira, "/app/camarades", 390);
        await until(() => evaluate("!!document.querySelector('#camarades-profile [data-view=\"intro\"]:not([hidden])')"), "onboarding intro");
        assert.equal(await evaluate("!!document.querySelector('#app-sidebar a[href=\"/app/camarades\"]')"), false, "not in the sidebar (profile menu only)");
        assert.equal(await evaluate("!!document.querySelector('#profileDropdown a[href=\"/app/camarades\"]')"), true, "profile menu entry while enabled");
        assert.equal(await evaluate("!!document.querySelector('.cam-tabs')"), false, "no lists before opting in");
        await shot("camarades-onboarding-390");
        await evaluate("document.querySelector('[data-action=\"start\"]').click()");
        await until(() => evaluate("document.querySelector('[data-username-status]').textContent.includes('disponible')"), "username suggestion");
        await evaluate("document.getElementById('social-username').value = 'amira.bs'; document.getElementById('social-username').dispatchEvent(new Event('input'))");
        await until(() => evaluate("document.querySelector('[data-username-status]').textContent.includes('@amira.bs est disponible')"), "username available");
        await evaluate("document.querySelector('[data-action=\"next\"]').click()");
        await until(() => evaluate("!document.querySelector('[data-step=\"2\"]').hidden"), "avatar step");
        assert.match(await evaluate("document.querySelector('.social-empty')?.textContent || ''"), /arrivent bientôt/, "empty avatar catalog → initials");
        await evaluate("document.querySelector('[data-action=\"next\"]').click(); document.querySelector('[data-accept-rules]').click(); document.querySelector('[data-action=\"activate\"]').click()");
        await until(() => evaluate("location.search === '?tab=decouvrir' && !!document.querySelector('.cam-tabs')"), "reloaded into the Camarades page");
        assert.equal(await evaluate("document.querySelector('.cam-tab.is-active').dataset.tab"), "decouvrir");
      });

      await t.test("discovery is scoped, paginated, deduplicated and private", async () => {
        await waitList("decouvrir");
        const first = await cards("decouvrir");
        assert.equal(first.length, 20, "first page of 20");
        for (const hidden of ["Dali J.", "Emna F.", "Hela P.", "Unopted"]) assert.ok(!first.includes(hidden), hidden + " must not be discoverable");
        assert.equal(await evaluate("!!document.querySelector('[data-list=\"decouvrir\"] [data-action=\"more\"]')"), true);
        await evaluate("document.querySelector('[data-list=\"decouvrir\"] [data-action=\"more\"]').click()");
        await until(async () => (await cards("decouvrir")).length === 24, "second page");
        const all = await cards("decouvrir");
        assert.equal(new Set(all).size, 24, "no duplicates");
        assert.ok(all.includes("Bilel T.") && all.includes("Chaima K."));
        assert.doesNotMatch(await pageText(), PRIVATE, "no private account information");
        assert.equal(await evaluate("[...document.querySelectorAll('[data-list=\"decouvrir\"] .sa-avatar__initials')].length"), 24, "initials avatars while the catalog is empty");
        await shot("camarades-discover-390", ".cam-tabs");
      });

      await t.test("search is bounded and matches names and @usernames", async () => {
        const before = apiLog.filter(entry => entry.includes("/discover")).length;
        await search("b");
        await new Promise(resolve => setTimeout(resolve, 700));
        assert.equal(apiLog.filter(entry => entry.includes("/discover")).length, before, "1 character sends nothing");
        await search("bil");
        await until(async () => JSON.stringify(await cards("decouvrir")) === JSON.stringify(["Bilel T."]), "search by name");
        await search("@chaima");
        await until(async () => JSON.stringify(await cards("decouvrir")) === JSON.stringify(["Chaima K."]), "search by @username");
        await search("dali");
        await until(() => evaluate("document.querySelector('[data-list=\"decouvrir\"] .cam-empty')?.textContent.includes('Aucun résultat pour « dali »')"), "other years are never found");
        await search("");
        await until(async () => (await cards("decouvrir")).length === 20, "suggestions again");
      });

      await t.test("send request: duplicate clicks create one request and one notification", async () => {
        await evaluate(`(() => { const card = [...document.querySelectorAll('[data-list="decouvrir"] .cam-card')].find(c => c.textContent.includes('Bilel T.'));
          const button = card.querySelector('[data-action="send"]'); button.click(); button.click(); button.click(); })()`);
        await until(() => evaluate("[...document.querySelectorAll('[data-list=\"decouvrir\"] .cam-card')].find(c => c.textContent.includes('Bilel T.'))?.textContent.includes('Demande envoyée')"), "pending state from the server");
        assert.match(await toastText(), /Demande envoyée à Bilel T\./);
        assert.deepEqual(await row(amira, bilel), { status: "pending", requester_id: amira });
        assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM notifications WHERE user_id = $1 AND type = 'social_request'", [bilel])).rows[0].n, 1);
        assert.equal(apiLog.filter(entry => entry === "POST /api/social/connections").length, 1, "one request for three clicks");
        await evaluate("document.querySelector('[data-tab=\"envoyees\"]').click()");
        await waitList("envoyees");
        assert.deepEqual(await cards("envoyees"), ["Bilel T."]);
        await shot("camarades-sent-390", ".cam-tabs");
      });

      await t.test("notification bell leads to the received tab; accepting syncs lists and unread count", async () => {
        await go(bilel, "/dashboard", 390);
        await until(() => evaluate("document.getElementById('notificationCount').textContent === '1'"), "unread count");
        await evaluate("toggleNotifications()");
        await until(() => evaluate("[...document.querySelectorAll('.notification-event-item')].some(i => i.textContent.includes('Nouvelle demande de camarade'))"), "request notification");
        assert.equal(await evaluate("!!document.querySelector('.notification-kind--avatar .sa-avatar')"), true, "shared avatar in the bell");
        await shot("bell-request-390");
        await evaluate("[...document.querySelectorAll('.notification-event-item')].find(i => i.textContent.includes('Nouvelle demande')).click()");
        await until(() => evaluate("location.pathname === '/app/camarades' && location.search === '?tab=recues' && document.readyState === 'complete'"), "navigated to received requests");
        await waitList("recues");
        assert.deepEqual(await cards("recues"), ["Amira S."]);
        assert.equal(await evaluate("document.querySelector('[data-count=\"recues\"]').textContent"), "1");
        await shot("camarades-received-390", ".cam-tabs");
        await cardAction("recues", "Amira S.", "accept");
        await until(async () => (await toastText()).includes("êtes maintenant camarades"), "accepted");
        assert.deepEqual(await row(amira, bilel), { status: "accepted", requester_id: amira });
        await until(() => evaluate("document.querySelector('[data-count=\"recues\"]').hidden"), "badge cleared");
        await until(() => evaluate("document.getElementById('notificationCount').style.display === 'none'"), "bell unread count resynced (request notification removed)");
        await evaluate("document.querySelector('[data-tab=\"mes\"]').click()");
        await waitList("mes");
        assert.deepEqual(await cards("mes"), ["Amira S."]);
      });

      await t.test("connections show approximate presence only where allowed; requester is notified", async () => {
        assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM student_presence WHERE user_id = $1", [bilel])).rows[0].n, 1, "page ping recorded presence");
        await go(amira, "/app/camarades?tab=mes", 1280);
        await waitList("mes");
        assert.deepEqual(await cards("mes"), ["Bilel T."]);
        assert.match(await evaluate("document.querySelector('[data-list=\"mes\"] .cam-presence')?.textContent || ''"), /Actif récemment/);
        assert.match(await evaluate("document.querySelector('[data-list=\"mes\"] .cam-presence').title"), /approximative/);
        await api(bilel, "PATCH", "/api/social/me", { presenceVisibility: "nobody" });
        await go(amira, "/app/camarades?tab=mes", 1280);
        await waitList("mes");
        assert.equal(await evaluate("!!document.querySelector('[data-list=\"mes\"] .cam-presence')"), false, "presence hidden when the student opts out");
        assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM notifications WHERE user_id = $1 AND type = 'social_accepted' AND link = '/app/camarades?tab=mes'", [amira])).rows[0].n, 1);
        await shot("camarades-mine-1280");
      });

      await t.test("decline is silent, cancel removes, expired requests disappear", async () => {
        await api(chaima, "POST", "/api/social/connections", { targetId: amira });
        await api(amira, "POST", "/api/social/connections", { targetId: fillers[0] });
        await db.query("INSERT INTO student_connections(user_low,user_high,requester_id,status,requested_at) VALUES(LEAST($1::uuid,$2::uuid),GREATEST($1::uuid,$2::uuid),$2,'pending',NOW() - interval '31 days')", [amira, fillers[2]]);
        await go(amira, "/app/camarades?tab=recues", 390);
        await waitList("recues");
        assert.deepEqual(await cards("recues"), ["Chaima K."], "the 31-day-old request has expired");
        await cardAction("recues", "Chaima K.", "decline");
        await until(async () => (await cards("recues")).length === 0, "declined");
        assert.match(await toastText(), /pas prévenu/);
        const outgoing = (await api(chaima, "GET", "/api/social/requests/outgoing")).body.items.map(item => item.username);
        assert.deepEqual(outgoing, ["amira.bs"], "the requester still sees « pending » (silent decline)");
        await evaluate("document.querySelector('[data-tab=\"envoyees\"]').click()");
        await waitList("envoyees");
        await cardAction("envoyees", "Eleve N01", "cancel");
        await until(async () => (await cards("envoyees")).length === 0, "cancelled");
        assert.equal(await row(amira, fillers[0]), null);
        await evaluate("document.querySelector('[data-tab=\"decouvrir\"]').click()");
        await waitList("decouvrir");
        assert.match(await evaluate("[...document.querySelectorAll('[data-list=\"decouvrir\"] .cam-card')].find(c => c.textContent.includes('Eleve N03')).textContent"), /Ajouter/, "expired request → can add again");
      });

      await t.test("simultaneous changes: a stale action is refused and the page resynchronizes", async () => {
        await api(fillers[1], "POST", "/api/social/connections", { targetId: amira });
        await go(amira, "/app/camarades?tab=recues", 390);
        await waitList("recues");
        assert.deepEqual(await cards("recues"), ["Eleve N02"]);
        await api(fillers[1], "DELETE", `/api/social/connections/${amira}`); // withdrawn while the page is open
        await cardAction("recues", "Eleve N02", "accept");
        await until(async () => (await toastText()).length > 0 && (await evaluate("!!document.querySelector('[data-toast].is-error')")), "error toast");
        await until(async () => (await cards("recues")).length === 0, "list resynced from the server");
        assert.equal(await row(amira, fillers[1]), null, "nothing was created");
        // Eligibility change: a classmate who changes year leaves discovery at the next load.
        await db.query("UPDATE users SET class = '2eme' WHERE id = $1", [fillers[3]]);
        await evaluate("document.querySelector('[data-tab=\"decouvrir\"]').click()");
        await waitList("decouvrir");
        await evaluate("document.querySelector('[data-list=\"decouvrir\"] [data-action=\"more\"]')?.click()");
        await new Promise(resolve => setTimeout(resolve, 400));
        assert.ok(!(await cards("decouvrir")).includes("Eleve N04"));
      });

      await t.test("profile sheet, reporting with block, and blocking from the card menu", async () => {
        await go(amira, "/app/camarades?tab=decouvrir", 390);
        await waitList("decouvrir");
        await evaluate("[...document.querySelectorAll('[data-list=\"decouvrir\"] .cam-card')].find(c => c.textContent.includes('Chaima K.')).querySelector('[data-action=\"profile\"]').click()");
        await until(() => evaluate("document.querySelector('[data-sheet]').open && document.querySelector('.cam-sheet__name')?.textContent === 'Chaima K.'"), "profile sheet");
        await until(() => evaluate("performance.getEntriesByType('resource').some(e => e.name.includes('/api/social/profiles/chaima.k'))"), "sheet refreshed from the server");
        const sheet = await evaluate("document.querySelector('[data-sheet]').innerText");
        assert.match(sheet, /@chaima\.k/);
        assert.match(sheet, /Bac/);
        assert.doesNotMatch(sheet, PRIVATE);
        assert.equal(await layoutOk("[data-sheet]"), true);
        await shot("camarades-sheet-390");
        await evaluate("document.querySelector('[data-sheet] [data-action=\"report\"]').click()");
        await until(() => evaluate("document.querySelector('[data-report]').open"), "report dialog");
        await evaluate("document.querySelector('[data-report-submit]').click()");
        assert.match(await evaluate("document.querySelector('[data-report-error]').textContent"), /Choisis un motif/);
        await evaluate(`document.querySelector('[data-report] input[value="harassment"]').click();
          document.getElementById('cam-report-details').value = 'Moqueries répétées.'; document.querySelector('[data-report] input[name="block"]').click()`);
        await shot("camarades-report-390");
        await evaluate("document.querySelector('[data-report-submit]').click()");
        await until(async () => (await toastText()).includes("signalement"), "report sent");
        const report = (await db.query("SELECT reason, details, status FROM student_reports WHERE reporter_id = $1 AND target_user_id = $2", [amira, chaima])).rows[0];
        assert.deepEqual(report, { reason: "harassment", details: "Moqueries répétées.", status: "open" });
        assert.equal((await db.query("SELECT 1 FROM student_blocks WHERE blocker_id = $1 AND blocked_id = $2", [amira, chaima])).rowCount, 1);
        assert.ok(!(await cards("decouvrir")).includes("Chaima K."), "blocked student removed");
        await evaluate("[...document.querySelectorAll('[data-list=\"decouvrir\"] .cam-card')].find(c => c.textContent.includes('Eleve N05')).querySelector('[data-action=\"menu\"]').click()");
        await until(() => evaluate("!!document.querySelector('.cam-menu')"), "card menu");
        await shot("camarades-menu-390");
        await evaluate("[...document.querySelectorAll('.cam-menu__item')].find(i => i.textContent === 'Bloquer').click()");
        await until(() => evaluate("document.querySelector('[data-confirm]').open"), "confirm block");
        await evaluate("document.querySelector('[data-confirm] button[value=\"confirm\"]').click()");
        await until(async () => !(await cards("decouvrir")).includes("Eleve N05"), "blocked from the menu");
        assert.equal((await db.query("SELECT 1 FROM student_blocks WHERE blocker_id = $1 AND blocked_id = $2", [amira, fillers[4]])).rowCount, 1);
      });

      await t.test("removing a classmate asks for confirmation and is server-confirmed", async () => {
        await go(amira, "/app/camarades?tab=mes", 390);
        await waitList("mes");
        await cardAction("mes", "Bilel T.", "remove");
        await until(() => evaluate("document.querySelector('[data-confirm]').open"), "confirm remove");
        await evaluate("document.querySelector('[data-confirm] button[value=\"cancel\"]').click()");
        assert.deepEqual(await row(amira, bilel), { status: "accepted", requester_id: amira }, "cancel keeps the connection");
        await cardAction("mes", "Bilel T.", "remove");
        await until(() => evaluate("document.querySelector('[data-confirm]').open"), "confirm remove again");
        await evaluate("document.querySelector('[data-confirm] button[value=\"confirm\"]').click()");
        await until(async () => (await cards("mes")).length === 0, "removed");
        assert.equal(await row(amira, bilel), null);
        assert.match(await evaluate("document.querySelector('[data-list=\"mes\"] .cam-empty').textContent"), /Pas encore de camarades/);
      });

      await t.test("avatars render through the shared component with missing-image fallback", async () => {
        const fox = (await avatars.upsertAvatarBySlug(db, adminId, "renard", { name: "Renard", category: "gaming", isActive: true, data: realPng(160, [246, 133, 31]) })).avatar.id;
        const ghost = (await avatars.upsertAvatarBySlug(db, adminId, "fantome", { name: "Fantôme", category: "gaming", isActive: true, data: realPng(160, [80, 80, 160]) })).avatar.id;
        await api(bilel, "PATCH", "/api/social/me", { avatarId: fox });
        await api(fillers[5], "PATCH", "/api/social/me", { avatarId: ghost });
        const key = (await db.query("SELECT storage_key FROM avatar_catalog WHERE id = $1", [ghost])).rows[0].storage_key;
        await rm(path.join(storageDir, ...key.split("/")));
        await command("Network.clearBrowserCache");
        await go(amira, "/app/camarades?tab=decouvrir", 390);
        await waitList("decouvrir");
        await until(() => evaluate("[...document.querySelectorAll('[data-list=\"decouvrir\"] .cam-card')].find(c => c.textContent.includes('Bilel T.'))?.querySelector('img')?.naturalWidth === 160"), "image avatar decoded");
        await until(() => evaluate("[...document.querySelectorAll('[data-list=\"decouvrir\"] .cam-card')].find(c => c.textContent.includes('Eleve N06'))?.querySelector('.sa-avatar').classList.contains('is-fallback')"), "missing image falls back to initials");
        await shot("camarades-avatars-390", ".cam-tabs");
      });

      await t.test("restricted students see why and cannot act; actions are refused server-side", async () => {
        await db.query("UPDATE student_profiles SET social_status = 'restricted', social_restricted_until = NOW() + interval '1 day' WHERE user_id = $1", [amira]);
        await go(amira, "/app/camarades?tab=decouvrir", 390);
        await waitList("decouvrir");
        assert.match(await evaluate("document.querySelector('.cam-banner').textContent"), /temporairement restreint/);
        await cardAction("decouvrir", "Eleve N07", "send");
        await until(() => evaluate("!!document.querySelector('[data-toast].is-error')"), "refused");
        assert.match(await toastText(), /Tu ne peux pas envoyer de demande pour le moment/);
        assert.equal(await row(amira, fillers[6]), null);
        await db.query("UPDATE student_profiles SET social_status = 'active', social_restricted_until = NULL WHERE user_id = $1", [amira]);
      });

      await t.test("admin moderation: queue, filters, confirmed sanction, removal, audit; reporter never revealed", async () => {
        await api(bilel, "POST", "/api/social/reports", { targetId: chaima, reason: "spam" });
        const adminToken = token(adminId, "admin");
        await open("/admin/pages/moderation.html", adminToken, 1280);
        await until(() => evaluate("document.querySelectorAll('.report').length === 2"), "open reports");
        await evaluate("const s = document.getElementById('filter-reason'); s.value = 'harassment'; s.dispatchEvent(new Event('change'))");
        await until(() => evaluate("document.querySelectorAll('.report').length === 1 && document.querySelector('.report').textContent.includes('Harcèlement')"), "reason filter");
        assert.doesNotMatch(await evaluate("document.body.innerText"), /@example\.invalid|22000000|Kefi|Ben Salah/, "no contact data or full names");
        await evaluate("document.querySelector('[data-act=\"review\"]').click()");
        await until(() => evaluate("document.querySelectorAll('.report').length === 0"), "moved to « En cours »");
        await evaluate("document.querySelector('.tab[data-status=\"reviewing\"]').click()");
        await until(() => evaluate("document.querySelectorAll('.report').length === 1"), "reviewing list");
        await evaluate("document.querySelector('[data-act=\"action\"]').click()");
        await until(() => evaluate("document.getElementById('action-dialog').open && document.querySelector('#student-body dl')?.textContent.includes('@chaima.k')"), "action dialog and student panel");
        await shot("moderation-action-1280");
        await evaluate("document.getElementById('action-submit').click()");
        assert.match(await evaluate("document.getElementById('action-error').textContent"), /confirmation/, "explicit confirmation required");
        await evaluate("document.getElementById('action-note').value = 'Premier avertissement'; document.getElementById('action-confirm').click(); document.getElementById('action-submit').click()");
        await until(() => evaluate("!document.getElementById('action-dialog').open && document.getElementById('page-notice').textContent.includes('Sanction appliquée')"), "sanction applied");
        const profile = (await db.query("SELECT social_status, social_restricted_until > NOW() + interval '6 days' AS week FROM student_profiles WHERE user_id = $1", [chaima])).rows[0];
        assert.deepEqual(profile, { social_status: "restricted", week: true });
        assert.equal((await db.query("SELECT status, resolution_note FROM student_reports WHERE reporter_id = $1 AND target_user_id = $2", [amira, chaima])).rows[0].status, "actioned");
        await until(() => evaluate("document.getElementById('audit').textContent.includes('Restriction')"), "audit history");
        await shot("moderation-audit-1280", "#audit-title");
        await until(() => evaluate("[...document.querySelectorAll('#student-body button')].some(b => b.textContent === 'Lever la restriction')"), "restore offered");
        await evaluate("[...document.querySelectorAll('#student-body button')].find(b => b.textContent === 'Lever la restriction').click()");
        await evaluate("document.getElementById('action-confirm').click(); document.getElementById('action-submit').click()");
        await until(async () => (await db.query("SELECT social_status FROM student_profiles WHERE user_id = $1", [chaima])).rows[0].social_status === "active", "restriction removed");
        const actions = (await db.query("SELECT action FROM admin_audit_log WHERE target_user_id = $1 ORDER BY id", [chaima])).rows.map(r => r.action);
        assert.deepEqual(actions, ["social.report.status", "social.profile.restrict", "social.report.status", "social.profile.restore"]);
        // The reported student only sees a neutral notice, never the reporter.
        const seen = JSON.stringify((await api(chaima, "GET", "/api/user/notifications")).body);
        assert.match(seen, /Profil Camarades modifié/);
        assert.doesNotMatch(seen, /amira|Amira|bilel|Bilel/);
        await open("/admin/pages/moderation.html", adminToken, 390);
        await until(() => evaluate("document.querySelectorAll('.report').length >= 1"), "mobile queue");
        assert.equal(await layoutOk("body"), true);
        await shot("moderation-queue-390");
        // Revocation: a demoted administrator loses moderation at once.
        await db.query("UPDATE users SET role = 'user' WHERE id = $1", [adminId]);
        assert.equal((await api(adminId, "GET", "/api/admin/social/reports", null, "admin")).status, 403);
        assert.equal((await api(adminId, "POST", `/api/admin/social/students/${chaima}/moderation`, { action: "hide" }, "admin")).status, 403);
        await db.query("UPDATE users SET role = 'admin' WHERE id = $1", [adminId]);
      });

      await t.test("responsive layouts from 320 to 1440 px", async () => {
        await api(fillers[7], "POST", "/api/social/connections", { targetId: amira });
        for (const width of [320, 360, 390, 768, 1024, 1440]) {
          for (const tab of ["decouvrir", "recues", "mes"]) {
            await go(amira, `/app/camarades?tab=${tab}`, width);
            await waitList(tab, tab + " at " + width);
            assert.equal(await layoutOk("#camarades-app"), true, tab + " at " + width);
          }
          await go(amira, "/app/camarades?tab=decouvrir", width);
          await waitList("decouvrir");
          assert.ok(await evaluate("[...document.querySelectorAll('#camarades-app .cam-card button')].filter(b => b.offsetParent).every(b => b.getBoundingClientRect().height >= 40)"), "touch targets at " + width);
          await shot(`camarades-discover-${width}`, ".cam-tabs");
          await evaluate("document.querySelector('[data-list=\"decouvrir\"] [data-action=\"profile\"]').click()");
          await until(() => evaluate("document.querySelector('[data-sheet]').open"), "sheet at " + width);
          assert.equal(await layoutOk("[data-sheet]"), true, "sheet at " + width);
          await open("/admin/pages/moderation.html", token(adminId, "admin"), width);
          await until(() => evaluate("!document.getElementById('reports').hasAttribute('aria-busy')"), "moderation at " + width);
          assert.equal(await layoutOk("body"), true, "moderation at " + width);
        }
      });

      await t.test("opt-out returns the page to the optional activation; no social script errors", async () => {
        assert.equal((await api(amira, "DELETE", "/api/social/me", { confirm: "DESACTIVER" })).status, 200);
        await go(amira, "/app/camarades", 390);
        await until(() => evaluate("!!document.querySelector('#camarades-profile [data-view=\"intro\"]:not([hidden])')"), "back to activation");
        assert.equal(await evaluate("!!document.querySelector('.cam-tabs')"), false);
        assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM student_blocks WHERE blocker_id = $1", [amira])).rows[0].n, 2, "blocks kept");
        process.env.SOCIAL_ENABLED = "false";
        assert.equal((await api(amira, "GET", "/app/camarades")).status, 404, "disabled again → 404");
        assert.deepEqual(errors.slice(errorBaseline).filter(text => /camarades|social|avatar|moderation/i.test(String(text))), []);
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
