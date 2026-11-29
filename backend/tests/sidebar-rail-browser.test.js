// Global collapsible sidebar (SyntaRail) in real headless Chrome: expanded ↔ icon rail on desktop student pages,
// preference persistence across navigation and refresh, tooltips, active state, CodeMirror 5 resize without losing
// code, temporary cinema collapse with restoration, and untouched tablet rail / mobile drawer.
// Runs only with BUGI_QA_POSTGRES_PORT and TIMED_QA_CHROME. Optional SIDEBAR_QA_SCREENSHOTS=<directory>.
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { readFile, readdir, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import pg from "pg";
import { runMigrations } from "./migration-runner-fixture.js";
// Code Pratique loads CodeMirror 5 / Skulpt from their CDNs: like collaboration/phase4c.test.mjs, this suite reuses the
// shared browser helper without the « block every external host » rule.
const helperSource = (await readFile(new URL("./timed-offer-browser.js", import.meta.url), "utf8")).replace(/^\s*"--host-resolver-rules=.*\r?\n/m, "");
const { withTimedOfferBrowser } = await import("data:text/javascript;base64," + Buffer.from(helperSource).toString("base64"));

const ready = process.env.BUGI_QA_POSTGRES_PORT && process.env.TIMED_QA_CHROME;
const PAGES = ["/dashboard", "/app/courses", "/app/calendar", "/app/paiement", "/app/offers", "/app/code-pratique", "/app/profile"];

test("global collapsible sidebar on desktop student pages (Chrome)", { skip: !ready, timeout: 300000 }, async t => {
  const connection = { host: "127.0.0.1", port: Number(process.env.BUGI_QA_POSTGRES_PORT), user: "bugi_qa", password: "bugi-synthetic-local-only", ssl: false };
  const maintenance = new pg.Pool({ ...connection, database: "postgres" });
  const name = "sidebar_rail_" + randomUUID().replaceAll("-", "");
  const root = new URL("../../database/", import.meta.url);
  const shots = process.env.SIDEBAR_QA_SCREENSHOTS || null;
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
      JWT_SECRET: process.env.JWT_SECRET || "sidebar-secret-" + randomUUID(),
      CLOUDFLARE_ACCOUNT_ID: "0".repeat(32), R2_ACCESS_KEY: "synthetic-key", R2_SECRET_KEY: "synthetic-secret", R2_BUCKET: "synthetic-sidebar-test",
    });
    delete process.env.SOCIAL_ENABLED; delete process.env.PRACTICE_ENSEMBLE_ENABLED;
    const express = (await import("express")).default;
    const cookieParser = (await import("cookie-parser")).default;
    const jwt = (await import("jsonwebtoken")).default;
    const { configureAccountChecks } = await import("../middleware/requireAuth.js");
    const student = (await db.query("INSERT INTO users(email,password_hash,name,class,branch,email_verified) VALUES('rail@example.invalid','x','Rania Ben Ali','bac','informatique',true) RETURNING id")).rows[0].id;
    const app = express();
    app.use(cookieParser(), express.json());
    configureAccountChecks(db);
    app.set("view engine", "ejs");
    app.set("views", fileURLToPath(new URL("../views", import.meta.url)));
    app.use(express.static(fileURLToPath(new URL("../public", import.meta.url))));
    app.get("/api/live/upcoming", (req, res) => res.json({ sessions: [] }));
    app.use((await import("../routes/auth-api.js")).default);
    app.use((await import("../routes/user-api.js")).default);
    app.use((await import("../routes/pages.js")).default);
    app.use((req, res) => res.status(404).send("404"));
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = `http://127.0.0.1:${server.address().port}`;
    const token = jwt.sign({ id: student, role: "user", email: "rail@example.invalid" }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "1h" });

    await withTimedOfferBrowser(process.env.TIMED_QA_CHROME, origin, async ({ open, evaluate, until, errors, screenshot, command }) => {
      const shot = async label => { if (shots) await screenshot(path.join(shots, label + ".png")); };
      // Waits for the width transition to finish (sidebar width stable and matching the rail state), not a fixed delay.
      const settle = async () => {
        await until(() => evaluate(`new Promise(resolve => requestAnimationFrame(() => { const s = document.getElementById('app-sidebar'), w = s.getBoundingClientRect().width;
          const wide = innerWidth >= 1025, rail = document.documentElement.classList.contains('sa-rail'), mobileOpen = innerWidth <= 768;
          const target = mobileOpen ? null : wide ? (rail ? 64 : 280) : 80;
          setTimeout(() => resolve((target === null || Math.round(w) === target) && Math.round(s.getBoundingClientRect().width) === Math.round(w)), 60); }))`), "sidebar transition settled");
        await new Promise(resolve => setTimeout(resolve, 280)); // CodeMirror re-measures on the resize event fired 230 ms after the change
      };
      const layout = () => evaluate(`(() => { const s = document.getElementById('app-sidebar').getBoundingClientRect(), m = document.querySelector('.main-section');
        const b = document.getElementById('sidebar-rail-toggle'), r = b.getBoundingClientRect();
        return { sidebar: Math.round(s.width), margin: parseFloat(getComputedStyle(m).marginLeft), rail: document.documentElement.classList.contains('sa-rail'),
          stored: localStorage.getItem('synta:sidebar-collapsed'), expanded: b.getAttribute('aria-expanded'), label: b.getAttribute('aria-label'),
          button: r.width > 0 && r.bottom <= innerHeight && r.left >= s.left && r.right <= s.right + 1, overflow: document.documentElement.scrollWidth > innerWidth + 1 }; })()`);

      await t.test("expanded by default, collapses to an icon rail and back on every desktop page", async () => {
        await open("/dashboard", token, 1280);
        await evaluate("localStorage.removeItem('synta:sidebar-collapsed'); location.reload()");
        await until(() => evaluate("document.readyState === 'complete' && !!document.getElementById('sidebar-rail-toggle')"), "reload");
        let state = await layout();
        assert.deepEqual([state.sidebar, state.margin, state.rail, state.expanded, state.label, state.button], [280, 280, false, "true", "Réduire le menu", true]);
        await shot("sidebar-expanded-1280");
        await evaluate("document.getElementById('sidebar-rail-toggle').click()");
        await settle();
        state = await layout();
        assert.deepEqual([state.sidebar, state.margin, state.rail, state.stored, state.expanded, state.label, state.button, state.overflow], [64, 64, true, "1", "false", "Agrandir le menu", true, false]);
        assert.equal(await evaluate("getComputedStyle(document.querySelector('#app-sidebar .nav-links a.active')).backgroundColor"), "rgb(246, 133, 31)", "orange active state kept");
        assert.equal(await evaluate("getComputedStyle(document.querySelector('#app-sidebar .logo-icon img')).display") !== "none", true, "logo kept");
        const target = await evaluate("(() => { const r = document.querySelector('#app-sidebar .nav-links a[href=\"/app/courses\"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()");
        await command("Input.dispatchMouseEvent", { type: "mouseMoved", x: target.x, y: target.y });
        await settle();
        assert.equal(await evaluate("getComputedStyle(document.querySelector('#app-sidebar .nav-links a[href=\"/app/courses\"] .nav-text')).opacity"), "1", "tooltip on hover");
        assert.equal(await evaluate("document.querySelector('#app-sidebar .nav-links a[href=\"/app/courses\"]').textContent.trim()"), "Cours", "label kept as the accessible name");
        await shot("sidebar-collapsed-tooltip-1280");
        await command("Input.dispatchMouseEvent", { type: "mouseMoved", x: 700, y: 400 });
        await shot("sidebar-collapsed-1280");
        for (const page of PAGES) {
          await open(page, token, 1440);
          state = await layout();
          assert.deepEqual([state.sidebar, state.margin, state.rail, state.button, state.overflow], [64, 64, true, true, false], "preference kept on " + page);
        }
        await evaluate("document.getElementById('sidebar-rail-toggle').click()");
        await settle();
        state = await layout();
        assert.deepEqual([state.sidebar, state.margin, state.rail, state.stored], [280, 280, false, "0"]);
        await evaluate("location.reload()");
        await until(() => evaluate("document.readyState === 'complete'"), "refresh");
        assert.equal((await layout()).rail, false, "expanded preference survives refresh");
      });

      await t.test("Code Pratique Solo: CodeMirror 5 resizes without losing code; run still works", async () => {
        await open("/app/code-pratique", token, 1280);
        await until(() => evaluate("typeof pyEditor !== 'undefined' && !!pyEditor && !!document.querySelector('.CodeMirror')"), "Solo editor");
        await evaluate("pyEditor.setValue('rail_value = 7\\nprint(rail_value * 6)')");
        const width = () => evaluate("Math.round(document.querySelector('.CodeMirror').getBoundingClientRect().width)");
        const before = await width();
        await evaluate("document.getElementById('sidebar-rail-toggle').click()");
        await settle();
        const after = await width();
        assert.ok(after > before + 150, `editor grew with the content area (${before} → ${after})`);
        // CodeMirror re-measured after the resize event: its own coordinates fall inside the resized wrapper.
        assert.equal(await evaluate("(() => { const w = document.querySelector('.CodeMirror').getBoundingClientRect(), c = pyEditor.charCoords({ line: 1, ch: 12 }, 'window'); return c.left > w.left && c.right < w.right && c.top >= w.top; })()"), true, "CodeMirror coordinates follow the new width");
        assert.equal(await evaluate("pyEditor.getValue()"), "rail_value = 7\nprint(rail_value * 6)");
        await evaluate("document.getElementById('run-btn').click()");
        await until(() => evaluate("document.getElementById('py-console').textContent.includes('42')"), "Solo execution after resize");
        await shot("sidebar-collapsed-code-1280");
        await evaluate("document.getElementById('sidebar-rail-toggle').click()");
        await settle();
        assert.equal(await evaluate("pyEditor.getValue()"), "rail_value = 7\nprint(rail_value * 6)", "code kept after expanding");
      });

      await t.test("cinema mode collapses temporarily and restores the saved preference", async () => {
        await open("/dashboard", token, 1280);
        await evaluate("SyntaRail.set(false); SyntaRail.cinema(true)");
        let state = await layout();
        assert.deepEqual([state.rail, state.stored], [true, "0"], "temporary collapse is not saved");
        await evaluate("SyntaRail.cinema(false)");
        assert.equal((await layout()).rail, false, "restored to expanded");
        await evaluate("SyntaRail.set(true); SyntaRail.cinema(true); SyntaRail.cinema(false)");
        state = await layout();
        assert.deepEqual([state.rail, state.stored], [true, "1"], "a collapsed preference stays collapsed after cinema");
        const source = await readFile(new URL("../public/js/course-details.js", import.meta.url), "utf8");
        assert.match(source, /function setCourseRail\(on\) \{\s*window\.SyntaRail\?\.cinema\(on\);/, "lesson cinema mode uses the global rail");
        await evaluate("SyntaRail.set(false)");
      });

      await t.test("tablet rail and mobile drawer are unchanged; the toggle is desktop-only", async () => {
        await open("/dashboard", token, 900);
        await evaluate("SyntaRail.set(true)");
        let state = await layout();
        assert.equal(state.sidebar, 80, "existing 769–1024 px icon rail");
        assert.equal(await evaluate("getComputedStyle(document.getElementById('sidebar-rail-toggle')).display"), "none");
        await open("/dashboard", token, 390);
        assert.equal(await evaluate("getComputedStyle(document.getElementById('sidebar-rail-toggle')).display"), "none");
        await evaluate("toggleMobileMenu()");
        await settle();
        const drawer = await evaluate("(() => { const r = document.getElementById('app-sidebar').getBoundingClientRect(); return { left: Math.round(r.left), width: Math.round(r.width), text: getComputedStyle(document.querySelector('#app-sidebar .nav-text')).position }; })()");
        assert.deepEqual(drawer, { left: 0, width: 280, text: "static" }, "drawer shows full labels even with a collapsed desktop preference");
        await shot("sidebar-mobile-drawer-390");
        await evaluate("SyntaRail.set(false)");
        assert.deepEqual(errors.filter(text => /SyntaRail|sidebar/i.test(String(text))), []);
      });
    });
  } finally {
    server?.close();
    await db?.end();
    await maintenance.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await maintenance.end();
  }
});
