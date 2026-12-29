// Code Pratique workspace (Phase 3C UX polish) in real headless Chrome, with the held code_challenge migration applied
// locally. CODE_WS_PHASE=before only captures screenshots of the previous layout (no assertions on the new one).
// Default phase: split challenge workspace, dock tabs (Console / Tests / Variables), resizing, collapsing, focus mode,
// expanded console, layout persistence and reset, catalogue drawer, drafts across challenges, normal Code Pratique,
// long programs and outputs, interactive input(), mobile Énoncé / Code / Résultats at 320, 375 and 390 px.
// Needs BUGI_QA_POSTGRES_PORT and TIMED_QA_CHROME (network for the CodeMirror and Skulpt CDNs). Optional
// CODE_WS_SCREENSHOTS=<directory>.
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import pg from "pg";
import { runMigrations } from "./migration-runner-fixture.js";

const helperSource = (await readFile(new URL("./timed-offer-browser.js", import.meta.url), "utf8")).replace(/^\s*"--host-resolver-rules=.*\r?\n/m, "");
const { withTimedOfferBrowser } = await import("data:text/javascript;base64," + Buffer.from(helperSource).toString("base64"));
const ready = process.env.BUGI_QA_POSTGRES_PORT && process.env.TIMED_QA_CHROME;
const before = process.env.CODE_WS_PHASE === "before";

// A 70-line school-style program: functions, lists, a matrix, sorting, and long multi-line output.
const LONG_PROGRAM = `# Programme long : tableaux, matrices et fonctions
def creer_matrice(n, m):
    mat = []
    for i in range(n):
        ligne = []
        for j in range(m):
            ligne.append((i + 1) * (j + 1))
        mat.append(ligne)
    return mat

def afficher(mat):
    for ligne in mat:
        texte = ""
        for v in ligne:
            texte = texte + str(v).rjust(4)
        print(texte)

def transposer(mat):
    t = []
    for j in range(len(mat[0])):
        col = []
        for i in range(len(mat)):
            col.append(mat[i][j])
        t.append(col)
    return t

def somme_lignes(mat):
    sommes = []
    for ligne in mat:
        s = 0
        for v in ligne:
            s = s + v
        sommes.append(s)
    return sommes

def tri_bulles(t):
    t = list(t)
    n = len(t)
    for i in range(n - 1):
        for j in range(n - 1 - i):
            if t[j] > t[j + 1]:
                t[j], t[j + 1] = t[j + 1], t[j]
    return t

def recherche(t, x):
    for i in range(len(t)):
        if t[i] == x:
            return i
    return -1

def maximum(t):
    m = t[0]
    for v in t:
        if v > m:
            m = v
    return m

mat = creer_matrice(10, 10)
print("Table de Pythagore 10 x 10 :")
afficher(mat)
print("Transposée identique :", transposer(mat) == mat)
sommes = somme_lignes(mat)
print("Sommes des lignes :", sommes)
valeurs = [37, 5, 88, 12, 64, 3, 91, 27, 45, 70, 18, 59, 2, 76, 33]
print("Tableau trié :", tri_bulles(valeurs))
print("Position de 64 :", recherche(valeurs, 64))
print("Maximum :", maximum(valeurs))
carres = [i * i for i in range(1, 41)]
print("Carrés :", carres)
for k in range(1, 6):
    print("Ligne", k, ":", "*" * (k * 9))
print("Fin du programme.")
`;

test("Code Pratique workspace in Chrome", { skip: !ready, timeout: 600000 }, async t => {
  const connection = { host: "127.0.0.1", port: Number(process.env.BUGI_QA_POSTGRES_PORT), user: "bugi_qa", password: "bugi-synthetic-local-only", ssl: false };
  const maintenance = new pg.Pool({ ...connection, database: "postgres" });
  const name = "code_ws_" + randomUUID().replaceAll("-", "");
  const root = new URL("../../database/", import.meta.url);
  const envKeys = ["DATABASE_URL", "DB_SSL", "JWT_SECRET", "CLOUDFLARE_ACCOUNT_ID", "R2_ACCESS_KEY", "R2_SECRET_KEY", "R2_BUCKET",
    "LEARNING_STUDIO_ENABLED", "LEARNING_PRACTICE_ENABLED", "LEARNING_PILOT_USER_IDS", "LEARNING_XP_ENABLED", "LEARNING_PRACTICE_XP_ENABLED",
    "LEARNING_XP_ALL_STUDENTS", "SOCIAL_ENABLED", "PRACTICE_ENSEMBLE_ENABLED"];
  const previous = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
  const shots = process.env.CODE_WS_SCREENSHOTS || null;
  if (shots) await mkdir(shots, { recursive: true });
  await maintenance.query(`CREATE DATABASE "${name}"`);
  let db; let server; let routePool;
  try {
    db = new pg.Pool({ ...connection, database: name });
    await db.query(await readFile(new URL("schema_postgres.sql", root), "utf8"));
    const files = new Map();
    for (const file of (await readdir(new URL("migrations/", root))).sort()) if (file.endsWith(".sql")) files.set(file, await readFile(new URL("migrations/" + file, root), "utf8"));
    assert.equal((await runMigrations(db, files)).code, 0); // includes 202612080001_learning_code_challenge.sql (promoted 2026-12-08)
    Object.assign(process.env, {
      DATABASE_URL: `postgresql://${connection.user}:${connection.password}@127.0.0.1:${connection.port}/${name}`, DB_SSL: "false",
      JWT_SECRET: "code-ws-" + randomUUID(), CLOUDFLARE_ACCOUNT_ID: "0".repeat(32),
      R2_ACCESS_KEY: "synthetic", R2_SECRET_KEY: "synthetic", R2_BUCKET: "synthetic-code-ws",
      LEARNING_STUDIO_ENABLED: "true", LEARNING_PRACTICE_ENABLED: "true", LEARNING_PILOT_USER_IDS: "",
      LEARNING_XP_ENABLED: "false", LEARNING_PRACTICE_XP_ENABLED: "false", LEARNING_XP_ALL_STUDENTS: "true",
    });
    delete process.env.SOCIAL_ENABLED; delete process.env.PRACTICE_ENSEMBLE_ENABLED;
    const express = (await import("express")).default;
    const cookieParser = (await import("cookie-parser")).default;
    const jwt = (await import("jsonwebtoken")).default;
    const { configureAccountChecks } = await import("../middleware/requireAuth.js");
    (await import("../services/learning/flags.js")).resetLearningCache();
    routePool = (await import("../config/db.js")).default;
    configureAccountChecks(db);
    const user = async (label, role = "user") => (await db.query(
      "INSERT INTO users(email,password_hash,name,phone,class,branch,role,email_verified) VALUES($1,'x',$2,'22000000',$3,$4,$5,true) RETURNING id",
      [`${label}@example.invalid`, label, role === "user" ? "3eme" : null, role === "user" ? "sciences" : null, role])).rows[0].id;
    const adminId = await user("admin", "admin");
    const amira = await user("amira");

    const app = express();
    app.use(cookieParser(), express.json({ limit: "3mb" }));
    app.use(express.static(fileURLToPath(new URL("../public", import.meta.url))));
    app.set("view engine", "ejs");
    app.set("views", fileURLToPath(new URL("../views", import.meta.url)));
    app.get("/api/live/upcoming", (req, res) => res.json({ sessions: [] }));
    app.use((await import("../routes/learning-api.js")).createLearningRouter(db));
    app.use((await import("../routes/admin-learning-api.js")).createAdminLearningRouter(db));
    app.use((await import("../routes/auth-api.js")).default);
    app.use((await import("../routes/user-api.js")).default);
    // The Ensemble page shell (the real template with ensemble on). The live editor module and its WebSocket are not
    // served here: this checks that the workspace leaves Ensemble's layout and DOM alone and that Focus Mode works.
    {
      const { requireAuth } = await import("../middleware/requireAuth.js");
      const { attachUserProfile } = await import("../middleware/attachUserProfile.js");
      const { BUGI_MESSAGES } = await import("../services/bugi-character.js");
      app.get("/qa/ensemble-shell", requireAuth, attachUserProfile, (req, res) => res.render("pages/code/index", {
        user: req.user, profile: req.userProfile, bugiMessages: BUGI_MESSAGES, embed: false, ensembleAvailable: true, ensemble: true, codeChallenges: false }));
    }
    app.use((await import("../routes/pages.js")).default);
    app.use((req, res) => res.status(404).json({ error: "Route not found" }));
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = `http://127.0.0.1:${server.address().port}`;
    const token = (id, role = "user") => jwt.sign({ id, role, email: "x@example.invalid" }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "1h" });
  // « C » is offered to faculty students only (not lycée, not the admin); never inside a lesson.
  const fac = (await db.query(`INSERT INTO users(email,password_hash,name,phone,class,branch,role,email_verified,faculty_program_code)
    VALUES('fac@example.invalid','x','Fac','22000000','other','other','user',true,(SELECT code FROM faculty_programs WHERE active LIMIT 1)) RETURNING id`)).rows[0].id;
  const hasC = async (id, role, query = "") => { const r = await fetch(origin + "/app/code-pratique" + query, { headers: { cookie: "synta_access=" + token(id, role) } }); assert.equal(r.status, 200); return /data-lang="c"/.test(await r.text()); };
  assert.deepEqual([await hasC(amira, "user"), await hasC(fac, "user"), await hasC(adminId, "admin"), await hasC(fac, "user", "?embed=1")], [false, true, false, false]);
    const api = async (method, path, body) => {
      const response = await fetch(origin + path, { method, headers: { cookie: "synta_access=" + token(adminId, "admin"), "content-type": "application/json" }, body: JSON.stringify(body) });
      assert.ok(response.ok, path + " " + response.status);
      return response.json();
    };
    const info = (await db.query("INSERT INTO course_categories(kind,label,sort_order) VALUES('subject','Informatique',10) RETURNING id")).rows[0].id;
    const programme = (await api("POST", "/api/admin/learning/programmes", { slug: "3eme-sciences-info-pilote", title: "Informatique — 3ème Sciences (pilote)",
      kind: "academic", status: "published", subjectId: info, audiences: [{ class: "3eme", branch: "sciences" }], levels: [] })).id;
    const challengeFile = JSON.parse(await readFile(new URL("../../docs/learning-pilot/code-challenges-pilote.json", import.meta.url), "utf8"));
    await api("POST", "/api/admin/learning/import?dryRun=0", challengeFile);
    for (const { id } of (await db.query("SELECT id FROM learning_activities")).rows) await api("POST", `/api/admin/learning/activities/${id}/publish`, {});
    const ids = Object.fromEntries((await db.query("SELECT external_id, id FROM learning_activities")).rows.map(r => [r.external_id, r.id]));
    const reference = externalId => challengeFile.activities.find(a => a.externalId === externalId).solution.referenceCode;
    const challengeUrl = externalId => `/app/code-pratique?defi=${ids[externalId]}&programme=${programme}`;

    await withTimedOfferBrowser(process.env.TIMED_QA_CHROME, origin, async ({ evaluate, errors, screenshot, command }) => {
      const prefix = before ? "before-" : "after-";
      const shot = async file => { if (shots) { await evaluate("new Promise(r => setTimeout(r, 400))"); await screenshot(shots + prefix + file); } };
      const waitFor = async (expression, label, ms = 20000) => {
        const end = Date.now() + ms;
        while (Date.now() < end) { if (await evaluate(expression)) return; await new Promise(r => setTimeout(r, 100)); }
        assert.fail("Browser timeout: " + label);
      };
      let width = 1280;
      const visit = async (path, w = 1280) => {
        width = w;
        await command("Network.setCookie", { name: "synta_access", value: token(amira), url: origin, httpOnly: true });
        await command("Emulation.setDeviceMetricsOverride", { width: w, height: w < 500 ? (w === 320 ? 640 : 844) : 900, deviceScaleFactor: 1, mobile: w < 500 });
        await command("Page.navigate", { url: origin + path });
        await waitFor("document.readyState === 'complete' && typeof pyEditor !== 'undefined' && !!pyEditor && !!document.querySelector('.CodeMirror')", path);
      };
      const setCode = code => evaluate(`pyEditor.setValue(${JSON.stringify(code)})`);
      const run = async (label, expected) => {
        await evaluate("clearConsole(); document.getElementById('run-btn').click()");
        await waitFor(`document.getElementById('py-console').textContent.includes(${JSON.stringify(expected)})`, label, 30000);
      };
      const openChallenge = async (externalId, w = width) => {
        await visit(challengeUrl(externalId), w);
        await waitFor("!!document.querySelector('.cc-title') && !document.getElementById('cc-verify-btn').hidden", externalId);
      };
      const verify = async label => {
        await evaluate("document.getElementById('cc-verify-btn').click()");
        await waitFor("!document.getElementById('cc-verify-btn').disabled && !!document.querySelector('.cc-test-list, .cc-blocked')", label, 45000);
      };
      const wrongTable = "n = int(input())\nfor i in range(1, 10):\n    print(n, 'x', i, '=', n * i)";

      if (before) {
        // Previous layout, same scenarios, for the before/after comparison.
        await visit("/app/code-pratique");
        await setCode("nombres = [3, 1, 4, 1, 5]\nprint(sorted(nombres))");
        await run("short", "[1, 1, 3, 4, 5]");
        await shot("01-normal_1280.png");
        await openChallenge("pilote-3sc-defi-004");
        await shot("02-challenge_1280.png");
        await setCode(LONG_PROGRAM);
        await shot("03-long-program_1280.png");
        await run("long", "Fin du programme.");
        await shot("04-console-output_1280.png");
        await setCode(reference("pilote-3sc-defi-004"));
        await verify("success");
        await shot("05-success_1280.png");
        await setCode(wrongTable);
        await verify("failure");
        await shot("06-failed_1280.png");
        await openChallenge("pilote-3sc-defi-004", 375);
        await shot("07-mobile-statement_375.png");
        await evaluate("document.querySelector('[data-mobile-pane=editor]').scrollIntoView({ block: 'start' })");
        await shot("08-mobile-editor_375.png");
        await verify("mobile failure");
        await shot("09-mobile-results_375.png");
        return;
      }

      // ── Helpers for the new workspace ──────────────────────────────────────────────────────────────────────
      const center = selector => evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      const trustedClick = async selector => {
        const { x, y } = await center(selector);
        await command("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
        await command("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
        await command("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
      };
      const drag = async (selector, dx, dy) => {
        const { x, y } = await center(selector);
        await command("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
        await command("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
        for (let i = 1; i <= 5; i++) await command("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + dx * i / 5, y: y + dy * i / 5, button: "left", buttons: 1 });
        await command("Input.dispatchMouseEvent", { type: "mouseReleased", x: x + dx, y: y + dy, button: "left", clickCount: 1 });
      };
      const key = async (k, code, vk) => {
        await command("Input.dispatchKeyEvent", { type: "rawKeyDown", key: k, code, windowsVirtualKeyCode: vk });
        await command("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk });
      };
      const state = () => evaluate("window.syntaWorkspace.state()");
      const rect = selector => evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, b: r.bottom, r: r.right, display: getComputedStyle(e).display }; })()`);
      const visible = async selector => { const r = await rect(selector); return Boolean(r && r.display !== "none" && r.w > 0 && r.h > 0); };
      const editorFits = () => evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))).then(() => Math.abs(pyEditor.getScrollInfo().clientHeight - pyEditor.getWrapperElement().clientHeight) < 3 && pyEditor.getWrapperElement().clientHeight > 80)");
      const noOverflow = () => evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1");
      const editorMark = () => evaluate("({ value: pyEditor.getValue(), cursor: pyEditor.getCursor(), undo: pyEditor.historySize().undo, top: pyEditor.getScrollInfo().top, wrapper: pyEditor.getWrapperElement() === document.querySelector('#py-editor-body .CodeMirror') })");
      const answerInput = async text => {
        await waitFor("document.getElementById('input-modal-overlay').classList.contains('show')", "input() prompt");
        await evaluate(`document.getElementById('input-modal-field').value = ${JSON.stringify(text)}; document.getElementById('input-modal-ok').click()`);
      };
      const showsChrome = () => evaluate("({ header: getComputedStyle(document.getElementById('app-header-top')).display !== 'none', sidebar: !!document.getElementById('app-sidebar') && getComputedStyle(document.getElementById('app-sidebar')).display !== 'none' })");

      // ── 1. Normal Code Pratique: full-width editor over the dock, no brief, no Tests tab ────────────────────
      await evaluate("localStorage.removeItem('synta:cp-workspace')").catch(() => {});
      await visit("/app/code-pratique");
      await evaluate("localStorage.removeItem('synta:cp-workspace')");
      await visit("/app/code-pratique");
      assert.equal(await evaluate("document.querySelector('.cp-workspace').classList.contains('ws-on') && !document.querySelector('.cp-workspace').classList.contains('ws-challenge')"), true, "workspace on, normal mode");
      assert.equal(await visible("#cp-brief"), false, "no empty brief in normal mode");
      assert.equal(await evaluate("document.getElementById('ws-tab-tests').hidden"), true, "no Tests tab in normal mode");
      const normalEditor = await rect(".ws-main > [data-mobile-pane=editor]");
      const ribbon = await rect(".ide-ribbon");
      assert.ok(normalEditor.w >= ribbon.w - 2, "editor uses the full workspace width");
      assert.equal(await editorFits(), true, "CodeMirror sized to its panel");
      await setCode("nombres = [3, 1, 4, 1, 5]\nprint(sorted(nombres))");
      await run("short", "[1, 1, 3, 4, 5]");
      assert.equal((await state()).tab, "console", "Exécuter shows the console");
      await evaluate("document.getElementById('ws-tab-vars').click()");
      await waitFor("document.querySelector('#py-visualizer .vis-card') && getComputedStyle(document.getElementById('ws-panel-vars')).display !== 'none' && getComputedStyle(document.getElementById('ws-panel-console')).display === 'none'", "variables tab");
      await evaluate("document.getElementById('ws-tab-console').click()");
      await shot("01-normal_1280.png");

      // The sidebar rail toggle resizes the workspace; CodeMirror follows (both directions).
      const railBefore = (await rect(".CodeMirror")).w;
      await evaluate("document.getElementById('sidebar-rail-toggle').click()");
      await evaluate("new Promise(r => setTimeout(r, 500))");
      const railAfter = (await rect(".CodeMirror")).w;
      assert.ok(Math.abs(railAfter - railBefore) > 150, `editor follows the sidebar (${railBefore} → ${railAfter})`);
      assert.equal(await editorFits(), true);
      await evaluate("document.getElementById('sidebar-rail-toggle').click()");
      await evaluate("new Promise(r => setTimeout(r, 500))");
      assert.ok(Math.abs((await rect(".CodeMirror")).w - railBefore) < 3, "editor back to its width");
      // Console actions kept: Bugi explanation and clear output live in the dock bar.
      assert.equal(await evaluate("!!document.querySelector('.ws-dock-actions .cp-ai-btn') && !!document.querySelector('.ws-dock-actions .cp-clear-btn')"), true, "Bugi + clear in the dock");

      // ── 2. Long program, multi-line matrix output, expanded console, resizing ────────────────────────────────
      await setCode(LONG_PROGRAM);
      assert.ok(await evaluate("pyEditor.lineCount() >= 70"), "70-line program");
      await shot("03-long-program_1280.png");
      await run("long", "Fin du programme.");
      assert.ok(await evaluate("document.getElementById('py-console').textContent.includes('  10  20  30  40  50  60  70  80  90 100')"), "matrix row printed intact");
      assert.ok(await evaluate("document.getElementById('py-console').scrollHeight > document.getElementById('py-console').clientHeight"), "long output scrolls inside the console");
      const dockBefore = await rect(".ws-dock");
      await evaluate("document.querySelector('.ws-expand').click()");
      await waitFor("document.querySelector('.cp-workspace').classList.contains('ws-dock-max')", "dock max");
      const dockMax = await rect(".ws-dock");
      assert.ok(dockMax.h > dockBefore.h * 1.8, "console expanded");
      assert.equal(await visible("#run-btn"), true, "Exécuter stays reachable with the console expanded");
      assert.equal(await editorFits(), true, "editor refreshed after console expansion");
      await shot("04-console-expanded_1280.png");
      await evaluate("document.querySelector('.ws-expand').click()");
      const editorH0 = (await rect(".ws-main > [data-mobile-pane=editor]")).h;
      await drag(".ws-gutter--h", 0, -150);
      await waitFor(`document.querySelector('.ws-main > [data-mobile-pane=editor]').getBoundingClientRect().height < ${editorH0 - 100}`, "drag editor divider");
      assert.equal(await editorFits(), true, "editor refreshed after drag");
      assert.ok(JSON.parse(await evaluate("localStorage.getItem('synta:cp-workspace')")).editor < 68, "editor height saved");
      await evaluate("document.querySelector('.ws-gutter--h').focus()");
      await key("ArrowDown", "ArrowDown", 40);
      assert.ok((await evaluate("Number(document.querySelector('.ws-gutter--h').getAttribute('aria-valuenow'))")) > 0, "keyboard separator");
      await evaluate("document.querySelector('.ws-max-editor').click()");
      await waitFor("document.querySelector('.cp-workspace').classList.contains('ws-editor-max') && getComputedStyle(document.querySelector('.ws-dock-body')).display === 'none'", "editor max");
      assert.equal(await editorFits(), true, "editor refreshed when maximized");
      await evaluate("document.querySelector('.ws-reset').click()");
      await waitFor("!document.querySelector('.cp-workspace').classList.contains('ws-editor-max') && localStorage.getItem('synta:cp-workspace') === null", "reset layout");

      // ── 3. Focus Mode (normal): native fullscreen when allowed, otherwise immersive; state preserved ─────────
      await setCode("# brouillon normal\nx = 41\nprint(x + 1)");
      await evaluate("pyEditor.replaceRange('y = 2\\n', { line: 1, ch: 0 }); pyEditor.setCursor({ line: 2, ch: 3 })");
      await run("before focus", "42");
      const markBefore = await editorMark();
      const consoleBefore = await evaluate("document.getElementById('py-console').innerHTML");
      assert.deepEqual(await showsChrome(), { header: true, sidebar: true });
      await trustedClick(".cp-focus-btn");
      await waitFor("document.documentElement.classList.contains('cp-focus')", "focus on");
      assert.deepEqual(await showsChrome(), { header: false, sidebar: false }, "site navigation hidden in focus");
      const page = await rect(".content-wrapper");
      assert.ok(page.x === 0 && page.y === 0 && page.w >= 1279, "workspace takes the viewport");
      assert.equal(await evaluate("document.querySelector('.cp-focus-btn').getAttribute('aria-label')"), "Quitter le mode focus");
      await evaluate("new Promise(r => setTimeout(r, 250))");
      assert.equal(await editorFits(), true, "editor refreshed on entering focus");
      const markIn = await editorMark();
      assert.deepEqual({ ...markIn, top: 0 }, { ...markBefore, top: 0 }, "code, cursor, undo history and editor instance kept");
      assert.equal(await evaluate("document.getElementById('py-console').innerHTML"), consoleBefore, "console output kept");
      const native = (await state()).nativeFocus && await evaluate("!!document.fullscreenElement");
      t.diagnostic("native fullscreen in headless Chrome: " + native);
      await shot("10-focus-normal_1280.png");
      // Exiting through the browser (fullscreenchange) or Escape restores the layout.
      if (native) await evaluate("document.exitFullscreen()"); else await key("Escape", "Escape", 27);
      await waitFor("!document.documentElement.classList.contains('cp-focus')", "focus off");
      assert.deepEqual(await showsChrome(), { header: true, sidebar: true }, "navigation back");
      assert.equal(await evaluate("document.querySelector('.cp-focus-btn').getAttribute('aria-label')"), "Mode focus");
      await evaluate("new Promise(r => setTimeout(r, 200))");
      assert.equal(await editorFits(), true, "editor refreshed on leaving focus");
      assert.deepEqual({ ...(await editorMark()), top: 0 }, { ...markBefore, top: 0 }, "editor state after focus");
      assert.equal(await evaluate("pyEditor.undo(), pyEditor.getValue()"), "# brouillon normal\nx = 41\nprint(x + 1)", "undo history works after focus");
      // Immersive fallback (no Fullscreen API) and the same button to exit.
      await evaluate("window.syntaWorkspace.enterFocus()"); // untrusted call: the browser refuses fullscreen
      await waitFor("document.documentElement.classList.contains('cp-focus')", "fallback focus");
      await evaluate("new Promise(r => setTimeout(r, 150))");
      assert.equal(await evaluate("!!document.fullscreenElement"), false);
      assert.deepEqual(await showsChrome(), { header: false, sidebar: false }, "immersive mode hides navigation");
      // input() while in focus: Escape belongs to the prompt, execution continues.
      await setCode("nom = input('Ton nom ? ')\nprint('Bonjour', nom)");
      await evaluate("clearConsole(); document.getElementById('run-btn').click()");
      await waitFor("document.getElementById('input-modal-overlay').classList.contains('show')", "input in focus");
      await key("Escape", "Escape", 27);
      assert.equal(await evaluate("document.documentElement.classList.contains('cp-focus')"), true, "Escape in the input() prompt keeps focus");
      await answerInput("Amira");
      await waitFor("document.getElementById('py-console').textContent.includes('Bonjour Amira')", "input answered");
      await evaluate("document.querySelector('.cp-focus-btn').click()");
      await waitFor("!document.documentElement.classList.contains('cp-focus')", "fallback exit by button");
      // Native path, with a Fullscreen API stand-in (headless Chrome refuses real fullscreen): leaving fullscreen
      // through the browser fires fullscreenchange and restores the layout; the button exits fullscreen too.
      await evaluate(`(() => {
        let current = null;
        Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => current });
        window.__fs = { requests: 0, exits: 0, leave() { current = null; document.dispatchEvent(new Event('fullscreenchange')); } };
        document.documentElement.requestFullscreen = function () { __fs.requests++; current = this; setTimeout(() => document.dispatchEvent(new Event('fullscreenchange'))); return Promise.resolve(); };
        document.exitFullscreen = function () { __fs.exits++; __fs.leave(); return Promise.resolve(); };
      })()`);
      await evaluate("document.querySelector('.cp-focus-btn').click()");
      await waitFor("document.documentElement.classList.contains('cp-focus') && window.syntaWorkspace.state().nativeFocus && __fs.requests === 1", "native focus");
      await evaluate("__fs.leave()");
      await waitFor("!document.documentElement.classList.contains('cp-focus')", "browser exit restores layout");
      assert.deepEqual(await showsChrome(), { header: true, sidebar: true });
      await evaluate("document.querySelector('.cp-focus-btn').click()");
      await waitFor("window.syntaWorkspace.state().nativeFocus", "native focus again");
      await evaluate("document.querySelector('.cp-focus-btn').click()");
      await waitFor("!document.documentElement.classList.contains('cp-focus') && __fs.exits === 1 && document.fullscreenElement === null", "button exits fullscreen");
      await evaluate("delete document.fullscreenElement; delete document.documentElement.requestFullscreen; delete document.exitFullscreen");

      // ── 4. Challenge: brief | editor over dock, Tests tab, resizing, collapsing ───────────────────────────────
      await openChallenge("pilote-3sc-defi-004");
      assert.equal(await evaluate("document.querySelector('.cp-workspace').classList.contains('ws-challenge')"), true);
      const briefRect = await rect("#cp-brief");
      const mainRect = await rect(".ws-main");
      const share = briefRect.w / (briefRect.w + mainRect.w + 14);
      assert.ok(share > 0.27 && share < 0.37, "brief ≈ 30–35% of the width (" + share.toFixed(2) + ")");
      assert.ok(briefRect.h > 500 && mainRect.h > 500, "brief and editor use the viewport height");
      assert.equal(await evaluate("document.getElementById('ws-tab-tests').hidden"), false, "Tests tab in a challenge");
      assert.equal(await evaluate("!!document.querySelector('#ws-tests .cc-results') && document.querySelector('#ws-tab-tests .ws-tab-badge').textContent"), "4");
      assert.equal(await evaluate("getComputedStyle(document.querySelector('#cp-brief .cc-panel')).overflowY"), "auto", "brief scrolls on its own");
      await shot("02-challenge_1280.png");
      await drag(".ws-gutter--v", 120, 0);
      const wider = await rect("#cp-brief");
      assert.ok(wider.w > briefRect.w + 80, "brief resized by dragging");
      assert.equal(await editorFits(), true);
      await evaluate("document.querySelector('.ws-brief-toggle').click()");
      await waitFor("getComputedStyle(document.getElementById('cp-brief')).display === 'none'", "brief collapsed");
      assert.ok((await rect(".ws-main")).w > mainRect.w + 300, "editor takes the width when the brief is collapsed");
      assert.equal(await evaluate("document.querySelector('.ws-brief-toggle').getAttribute('aria-expanded')"), "false");
      // Preferences survive a reload.
      await openChallenge("pilote-3sc-defi-004");
      assert.equal(await visible("#cp-brief"), false, "collapsed state persisted");
      await evaluate("document.querySelector('.ws-brief-toggle').click()");
      assert.ok(Math.abs((await rect("#cp-brief")).w - wider.w) < 4, "brief width persisted");
      await evaluate("document.querySelector('.ws-reset').click()");

      // Success → Tests tab with every test passing.
      await setCode(reference("pilote-3sc-defi-004"));
      await evaluate("document.getElementById('ws-tab-console').click()");
      await verify("success");
      assert.equal((await state()).tab, "tests", "Vérifier shows the Tests tab");
      assert.deepEqual(await evaluate("({ badge: document.querySelector('#ws-tab-tests .ws-tab-badge').textContent, ok: document.querySelector('#ws-tab-tests .ws-tab-badge').classList.contains('is-pass'), pass: document.querySelectorAll('#ws-tests .cc-test.is-pass').length, correction: !!document.querySelector('#ws-tests .cc-correction') })"),
        { badge: "4/4", ok: true, pass: 4, correction: true });
      await shot("05-tests-success_1280.png");
      // Failure → details with expected vs obtained and an explanation.
      await setCode(wrongTable);
      await verify("failure");
      const failed = await evaluate("({ badge: document.querySelector('#ws-tab-tests .ws-tab-badge').className, open: document.querySelectorAll('#ws-tests .cc-test.is-fail details[open]').length, labels: [...document.querySelectorAll('#ws-tests details[open] .cc-io-label')].map(e => e.textContent), why: !!document.querySelector('#ws-tests details[open] .cc-test-why') })");
      assert.ok(failed.badge.includes("is-fail") && failed.open === 1 && failed.why, "failed test opened with its explanation");
      assert.deepEqual(failed.labels, ["Entrée", "Attendu", "Obtenu"]);
      await evaluate("document.querySelector('#ws-tests .cc-test.is-fail details[open]').scrollIntoView({ block: 'start' })");
      await shot("06-tests-failed_1280.png");

      // ── 5. Drafts across challenges and the catalogue drawer ──────────────────────────────────────────────
      await setCode("# brouillon défi 4\nn = int(input())");
      const draftKey4 = await evaluate(`Object.keys(localStorage).find(k => k.startsWith('synta:code-pratique:challenge:') && localStorage.getItem(k) === '# brouillon défi 4\\nn = int(input())')`);
      assert.ok(draftKey4, "challenge draft saved under its own key");
      await evaluate("document.getElementById('cc-entry').click()");
      await waitFor("document.querySelector('.cp-workspace').classList.contains('ws-drawer') && document.querySelectorAll('.cc-item').length >= 4", "catalogue drawer");
      const drawer = await rect("#cp-brief");
      assert.equal(await evaluate("getComputedStyle(document.getElementById('cp-brief')).position"), "absolute", "catalogue is a drawer");
      assert.ok((await rect(".ws-main")).y < drawer.y + 5, "the catalogue no longer pushes the editor down");
      await shot("11-catalogue-drawer_1280.png");
      await key("Escape", "Escape", 27);
      await waitFor("!document.querySelector('.cp-workspace').classList.contains('ws-drawer')", "Escape closes the drawer");
      assert.equal(await evaluate("pyEditor.getValue()"), "nom = input('Ton nom ? ')\nprint('Bonjour', nom)", "normal draft back after leaving the challenge");
      await openChallenge("pilote-3sc-defi-001");
      await setCode("# brouillon défi 1");
      await openChallenge("pilote-3sc-defi-004");
      assert.equal(await evaluate("pyEditor.getValue()"), "# brouillon défi 4\nn = int(input())", "draft of challenge 4 restored");
      await openChallenge("pilote-3sc-defi-001");
      assert.equal(await evaluate("pyEditor.getValue()"), "# brouillon défi 1", "draft of challenge 1 restored");

      // ── 6. Focus Mode in a challenge ──────────────────────────────────────────────────────────────────────────
      await openChallenge("pilote-3sc-defi-004");
      await trustedClick(".cp-focus-btn");
      await waitFor("document.documentElement.classList.contains('cp-focus')", "challenge focus");
      await evaluate("new Promise(r => setTimeout(r, 250))");
      assert.equal(await visible("#cp-brief"), true, "statement kept in focus");
      assert.equal(await visible("#cc-verify-btn") && await visible("#run-btn"), true, "Exécuter and Vérifier reachable in focus");
      const verifyBtn = await rect("#cc-verify-btn");
      assert.ok(verifyBtn.b <= 900, "Vérifier inside the viewport");
      await setCode(reference("pilote-3sc-defi-004"));
      await verify("focus success");
      assert.equal(await evaluate("document.querySelector('#ws-tab-tests .ws-tab-badge').textContent"), "4/4");
      assert.equal(await editorFits(), true);
      await shot("12-focus-challenge_1280.png");
      const testsHtml = await evaluate("document.getElementById('ws-tests').innerHTML");
      if ((await state()).nativeFocus) await evaluate("document.exitFullscreen()"); else await evaluate("document.querySelector('.cp-focus-btn').click()");
      await waitFor("!document.documentElement.classList.contains('cp-focus')", "challenge focus off");
      assert.equal(await evaluate("document.getElementById('ws-tests').innerHTML"), testsHtml, "challenge results kept after focus");

      // ── 7. 1440 desktop ────────────────────────────────────────────────────────────────────────────────────────
      await openChallenge("pilote-3sc-defi-004", 1440);
      await setCode(LONG_PROGRAM);
      await run("long 1440", "Fin du programme.");
      assert.equal(await noOverflow(), true);
      await shot("13-challenge-long_1440.png");

      // ── 8. Phones: Énoncé / Code / Résultats ───────────────────────────────────────────────────────────────────
      for (const w of [375, 320, 390]) {
        await openChallenge("pilote-3sc-defi-004", w);
        assert.equal(await noOverflow(), true, "no horizontal overflow at " + w);
        assert.deepEqual(await evaluate("[...document.querySelectorAll('.ws-view')].filter(b => !b.hidden).map(b => b.textContent.trim())"), ["Énoncé", "Code", "Résultats"]);
        assert.equal((await state()).view, "brief", "a challenge opens on its statement");
        const views = await evaluate("[...document.querySelectorAll('.ws-view:not([hidden]), #run-btn, #cc-verify-btn')].map(b => Math.round(b.getBoundingClientRect().height))");
        assert.ok(views.every(h => h >= 44), "touch targets ≥ 44px at " + w + ": " + views);
        const fab = await rect(".ai-fab");
        for (const id of ["#run-btn", "#cc-verify-btn"]) {
          const b = await rect(id);
          assert.ok(b && b.b <= (w === 320 ? 640 : 844) + 1, id + " visible at " + w);
          assert.ok(!fab || b.r <= fab.x || b.x >= fab.r || b.b <= fab.y || b.y >= fab.b, id + " not under Bugi at " + w);
        }
        if (w === 375) await shot("07-mobile-statement_375.png");
        await evaluate("document.querySelector('.ws-view[data-view=code]').click()");
        await waitFor("getComputedStyle(document.querySelector('.ws-dock')).display === 'none' && getComputedStyle(document.getElementById('cp-brief')).display === 'none'", "code view " + w);
        assert.equal(await editorFits(), true, "editor fills the code view at " + w);
        await setCode(LONG_PROGRAM);
        assert.equal(await noOverflow(), true, "long code wraps inside the editor at " + w);
        assert.ok(await evaluate("pyEditor.getScrollInfo().height > pyEditor.getScrollInfo().clientHeight"), "code scrolls inside the editor");
        if (w === 375) await shot("08-mobile-editor_375.png");
        await setCode(wrongTable);
        await verify("mobile failure " + w);
        assert.deepEqual({ view: (await state()).view, tab: (await state()).tab }, { view: "results", tab: "tests" }, "Vérifier opens Résultats › Tests");
        assert.equal(await visible("#cc-verify-btn"), true, "actions reachable from Résultats");
        const tabs = await evaluate("[...document.querySelectorAll('.ws-tab:not([hidden])')].map(b => Math.round(b.getBoundingClientRect().height))");
        assert.ok(tabs.length === 3 && tabs.every(h => h >= 44), "result tabs ≥ 44px at " + w + ": " + tabs);
        assert.equal(await noOverflow(), true, "results without horizontal overflow at " + w);
        if (w === 375) await shot("09-mobile-results_375.png");
        await evaluate("document.querySelector('.ws-view[data-view=code]').click()");
        await setCode("for i in range(3):\n    print('ligne', i)");
        await evaluate("clearConsole(); document.getElementById('run-btn').click()");
        await waitFor("document.getElementById('py-console').textContent.includes('ligne 2')", "mobile run " + w);
        await waitFor("window.syntaWorkspace.state().view === 'results' && window.syntaWorkspace.state().tab === 'console'", "Exécuter opens Résultats › Console " + w);
      }
      // Normal mode on a phone: Code / Résultats only, interactive input().
      await visit("/app/code-pratique", 320);
      assert.deepEqual(await evaluate("[...document.querySelectorAll('.ws-view')].filter(b => !b.hidden).map(b => b.textContent.trim())"), ["Code", "Résultats"]);
      await setCode("age = int(input('Ton âge ? '))\nprint('Dans 5 ans :', age + 5)");
      await evaluate("clearConsole(); document.getElementById('run-btn').click()");
      await answerInput("16");
      await waitFor("document.getElementById('py-console').textContent.includes('Dans 5 ans : 21')", "mobile input()");
      assert.equal((await state()).view, "results");
      assert.equal(await noOverflow(), true);
      // Focus on a phone (no fullscreen permission here: immersive mode), keyboard-height variable kept in sync.
      await visit("/app/code-pratique", 390);
      await evaluate("window.syntaWorkspace.enterFocus()");
      await waitFor("document.documentElement.classList.contains('cp-focus')", "mobile focus");
      assert.deepEqual(await showsChrome(), { header: false, sidebar: false });
      assert.equal(await evaluate("getComputedStyle(document.documentElement).getPropertyValue('--cp-focus-vh').trim()"), "844px");
      assert.equal(await noOverflow(), true);
      await shot("14-mobile-focus_390.png");
      await evaluate("document.querySelector('.cp-focus-btn').click()");
      await waitFor("!document.documentElement.classList.contains('cp-focus')", "mobile focus off");

      assert.deepEqual(errors.filter(e => !/favicon|ERR_|net::|Failed to load resource/i.test(String(e))), [], "no page errors");

      // ── 9. Ensemble keeps its own layout; Focus Mode works there too ──────────────────────────────────────────
      for (const w of [1280, 375]) {
        await command("Emulation.setDeviceMetricsOverride", { width: w, height: w < 500 ? 844 : 900, deviceScaleFactor: 1, mobile: w < 500 });
        await command("Page.navigate", { url: origin + "/qa/ensemble-shell" });
        await waitFor("document.readyState === 'complete' && !!window.syntaWorkspace && !!document.querySelector('.cp-focus-btn')", "ensemble shell " + w);
        assert.deepEqual(await evaluate(`({
          ws: document.querySelector('.cp-workspace').classList.contains('ws-on'),
          brief: !!document.getElementById('cp-brief'),
          panes: [...document.querySelectorAll('#mode-python > .cp-panel[data-mobile-pane]')].map(p => p.dataset.mobilePane),
          ids: ['cp-room-editor', 'cp-stop-room-run', 'cp-stop-console-run', 'cp-team-tab', 'cp-vars-tab', 'cp-participants', 'py-visualizer'].every(id => !!document.getElementById(id)),
          oldTabs: getComputedStyle(document.querySelector('.mobile-workspace-tabs')).display !== 'none',
        })`), { ws: false, brief: false, panes: ["editor", "console", "visualizer"], ids: true, oldTabs: w < 500 }, "Ensemble DOM untouched at " + w);
        if (w < 500) {
          await evaluate("switchMobilePane('console')");
          assert.equal(await evaluate("document.querySelector('[data-mobile-pane=editor]').classList.contains('mobile-hidden') && !document.querySelector('[data-mobile-pane=console]').classList.contains('mobile-hidden')"), true, "Ensemble phone tabs unchanged");
        }
        await evaluate("document.querySelector('.cp-focus-btn').click()");
        await waitFor("document.documentElement.classList.contains('cp-focus')", "ensemble focus " + w);
        assert.deepEqual(await showsChrome(), { header: false, sidebar: false });
        assert.equal(await evaluate("!!document.getElementById('cp-room-editor') && getComputedStyle(document.getElementById('cp-room-editor')).display !== 'none'"), true, "Ensemble editor kept in focus");
        if (w === 1280) await shot("15-ensemble-focus_1280.png");
        await key("Escape", "Escape", 27);
        await waitFor("!document.documentElement.classList.contains('cp-focus')", "ensemble focus off " + w);
      }
    });
  } finally {
    await new Promise(resolve => server ? server.close(resolve) : resolve());
    await routePool?.end().catch(() => {});
    await db?.end().catch(() => {});
    await maintenance.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => {});
    await maintenance.end();
    for (const [key, value] of Object.entries(previous)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
});
