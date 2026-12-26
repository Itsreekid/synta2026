// « Cadeau du Nouvel An » on disposable PostgreSQL through the real routes and pages: nothing before the migration, off by
// default, dates, one opening per student (also concurrent), XP outside every cap, permanent badge, paying / free content,
// admin validation and results. With TIMED_QA_CHROME: the pop-up, its return button and the admin page.
// Optional GIFT_SHOTS=<dir>.
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import pg from "pg";
import { runMigrations } from "./migration-runner-fixture.js";

const MIGRATION = "202612260001_new_year_gift.sql";

test("cadeau du Nouvel An", { skip: !process.env.BUGI_QA_POSTGRES_PORT, timeout: 240000 }, async t => {
  const connection = { host: "127.0.0.1", port: Number(process.env.BUGI_QA_POSTGRES_PORT), user: "bugi_qa", password: "bugi-synthetic-local-only", ssl: false };
  const maintenance = new pg.Pool({ ...connection, database: "postgres" });
  const name = "new_year_gift_" + randomUUID().replaceAll("-", "");
  const root = new URL("../../database/", import.meta.url);
  const shots = process.env.GIFT_SHOTS || null;
  if (shots) await mkdir(shots, { recursive: true });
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
      JWT_SECRET: "gift-" + randomUUID(), CLOUDFLARE_ACCOUNT_ID: "0".repeat(32), R2_ACCESS_KEY: "synthetic", R2_SECRET_KEY: "synthetic", R2_BUCKET: "synthetic-gift",
      LEARNING_XP_ENABLED: "true", LEARNING_XP_ALL_STUDENTS: "true", LEARNING_PILOT_USER_IDS: "",
    });
    const express = (await import("express")).default;
    const cookieParser = (await import("cookie-parser")).default;
    const jwt = (await import("jsonwebtoken")).default;
    const { configureAccountChecks } = await import("../middleware/requireAuth.js");
    const { seasonOf } = await import("../services/new-year-gift.js");
    routePool = (await import("../config/db.js")).default;
    configureAccountChecks(db);

    const user = async (label, klass = "bac", role = "user") => (await db.query(
      `INSERT INTO users(email,password_hash,name,phone,class,branch,role,email_verified,created_at)
       VALUES($1,'x',$2,'22000000',$3,'informatique',$4,true,NOW() - INTERVAL '60 days') RETURNING id`,
      [`${label}@example.invalid`, label[0].toUpperCase() + label.slice(1) + " Test", klass, role])).rows[0].id;
    const admin = await user("admin", "bac", "admin");
    const [yasmine, omar, racer, browser] = [await user("yasmine"), await user("omar", "3eme"), await user("racer"), await user("sarra", "2eme")];
    const course = (await db.query("INSERT INTO courses(title,description,price) VALUES('Cours','x',50) RETURNING id")).rows[0].id;
    await db.query("INSERT INTO enrollments(user_id,course_id,amount_paid) VALUES($1,$2,50)", [omar, course]);

    const app = express();
    app.use(cookieParser(), express.json(), express.static(fileURLToPath(new URL("../public", import.meta.url))));
    app.set("view engine", "ejs"); app.set("views", fileURLToPath(new URL("../views", import.meta.url)));
    app.use((await import("../routes/new-year-gift.js")).createNewYearGiftRouter(db));
    app.use((await import("../routes/learning-xp-api.js")).createLearningXpRouter(db));
    app.use((await import("../routes/pages.js")).default);
    app.use((req, res) => res.status(404).json({ error: "Route not found" }));
    server = app.listen(0, "127.0.0.1"); await once(server, "listening");
    const origin = `http://127.0.0.1:${server.address().port}`;
    const token = who => jwt.sign({ id: who, role: who === admin ? "admin" : "user", email: "x@example.invalid" }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "1h" });
    const api = async (who, method, path, body) => {
      const response = await fetch(origin + path, { method, redirect: "manual", headers: { ...(who ? { cookie: "synta_access=" + token(who) } : {}), "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await response.text();
      let data; try { data = JSON.parse(text); } catch { data = text; }
      return { status: response.status, body: data };
    };
    const open = who => api(who, "POST", "/api/new-year-gift/open", {});
    const home = async who => (await api(who, "GET", "/dashboard")).body;
    const total = async who => Number((await db.query("SELECT total FROM user_xp_totals WHERE user_id = $1", [who])).rows[0]?.total ?? 0);
    const day = offset => new Date(Date.now() + 3600000 + offset * 86400000).toISOString().slice(0, 10);

    await t.test("nothing before the migration, which is repeatable", async () => {
      assert.doesNotMatch(await home(yasmine), /new-year-gift/);
      assert.equal((await open(yasmine)).status, 503);
      files.set(MIGRATION, sql);
      const run = await runMigrations(db, files);
      assert.equal(run.code, 0, run.logs.join("\n"));
      await db.query(sql);
    });

    let settings;
    await t.test("off by default; admin only", async () => {
      const first = await api(admin, "GET", "/api/admin/new-year-gift");
      assert.equal(first.status, 200, JSON.stringify(first.body));
      assert.deepEqual([first.body.state, first.body.season, first.body.audience], ["off", 2027, "all"]);
      assert.equal(first.body.settings.contents.bac.free.xp, 100);
      settings = first.body.settings;
      assert.doesNotMatch(await home(yasmine), /new-year-gift/);
      assert.equal((await open(yasmine)).status, 409);
      for (const method of ["GET", "PUT"]) {
        assert.equal((await api(yasmine, method, "/api/admin/new-year-gift", method === "PUT" ? settings : undefined)).status, 403);
        assert.ok([401, 403].includes((await api(null, method, "/api/admin/new-year-gift", method === "PUT" ? settings : undefined)).status));
      }
      assert.equal((await api(null, "POST", "/api/new-year-gift/open", {})).status, 401);
    });

    const save = patch => api(admin, "PUT", "/api/admin/new-year-gift", { ...settings, enabled: true, startsOn: day(0), endsOn: day(0), ...patch });
    // The code accepts dates around one New Year only; outside that season the test moves the stored dates instead.
    await t.test("admin validation and dates", async () => {
      assert.equal(seasonOf("2026-12-31"), 2027); assert.equal(seasonOf("2027-01-02"), 2027); assert.equal(seasonOf("2027-12-01"), 2028);
      for (const bad of [{ enabled: "yes" }, { startsOn: "2026-02-31" }, { startsOn: "2026-12-31", endsOn: "2026-12-01" }, { startsOn: "2026-06-20", endsOn: "2026-07-05" },
        { startsOn: "2026-09-01", endsOn: "2026-12-31" }, { contents: { ...settings.contents, bac: { ...settings.contents.bac, free: { xp: 5000, message: "x" } } } },
        { contents: { ...settings.contents, bac: { ...settings.contents.bac, free: { xp: 10, message: " " } } } }, { contents: null }]) {
        assert.equal((await save(bad)).status, 400, JSON.stringify(bad).slice(0, 80));
      }
      const contents = structuredClone(settings.contents);
      contents.bac.free = { xp: 90, message: "Bravo <b>toi</b>" };
      const saved = await save({ contents, startsOn: "2026-12-01", endsOn: "2026-12-31" });
      assert.equal(saved.status, 200, JSON.stringify(saved.body));
      const dates = (from, to) => db.query("UPDATE new_year_gift_settings SET starts_on = $1, ends_on = $2", [from, to]);
      await dates(day(1), day(2)); assert.equal((await open(yasmine)).status, 409, "not started");
      await dates(day(-2), day(-1)); assert.equal((await open(yasmine)).status, 409, "over");
      assert.doesNotMatch(await home(yasmine), /new-year-gift/);
      await dates(day(0), day(0)); assert.match(await home(yasmine), /id="new-year-gift"/, "the last day is included");
      assert.doesNotMatch(await home(admin), /id="new-year-gift"/);
    });

    const season = seasonOf(day(0)), badge = `new_year_${season}`;
    await t.test("one opening: XP outside the caps, permanent badge", async () => {
      assert.match(await home(yasmine), /&#34;seen&#34;:false/);
      await api(yasmine, "POST", "/api/new-year-gift/seen", {});
      assert.match(await home(yasmine), /&#34;seen&#34;:true/, "it does not open by itself twice, but stays available");
      const first = await open(yasmine);
      assert.equal(first.status, 200, JSON.stringify(first.body));
      assert.deepEqual([first.body.gift.amount, first.body.gift.message, first.body.gift.offers, first.body.xp.awarded], [90, "Bravo <b>toi</b>", true, 90]);
      assert.ok(first.body.xp.levelUp);
      const again = await open(yasmine);
      assert.deepEqual([again.status, again.body.xp, again.body.gift.amount], [200, null, 90]);
      assert.equal(await total(yasmine), 90);
      assert.doesNotMatch(await home(yasmine), /new-year-gift/);
      const summary = (await api(yasmine, "GET", "/api/learning/xp/summary")).body;
      assert.equal(summary.today.earned, 0, "the daily objective is untouched");
      assert.deepEqual([summary.achievements.earned, summary.achievements.total, summary.achievements.celebrate.length], [1, 8, 0]);
      assert.equal((await api(yasmine, "GET", "/api/learning/xp/history")).body.entries[0].label, `Cadeau du Nouvel An ${season}`);
      assert.match((await api(yasmine, "GET", "/app/succes")).body, new RegExp(`Nouvel An ${season}`));
      assert.doesNotMatch((await api(racer, "GET", "/app/succes")).body, /Nouvel An/, "never shown as a badge to unlock");
      const { rows: [bonus] } = await db.query("SELECT COALESCE(SUM(amount),0)::int AS n FROM xp_ledger WHERE user_id = $1 AND kind = 'bonus'", [yasmine]);
      assert.equal(bonus.n, 0, "the discovery bonuses stay available");
      await assert.rejects(db.query("INSERT INTO xp_ledger(user_id,kind,amount,rule_event_type,dedupe_key) VALUES($1,'gift',5,'gift.other','gift.other')", [yasmine]), /gift_shape/);
    });

    await t.test("ten simultaneous openings credit once", async () => {
      const results = await Promise.all(Array.from({ length: 10 }, () => open(racer)));
      assert.ok(results.every(r => r.status === 200), JSON.stringify(results.map(r => r.status)));
      assert.equal(results.filter(r => r.body.xp).length, 1);
      assert.equal(await total(racer), 90);
      assert.equal((await db.query("SELECT 1 FROM user_achievements WHERE user_id = $1 AND achievement_key = $2", [racer, badge])).rowCount, 1);
    });

    await t.test("a paying student gets the thank-you, never an offer; results count later purchases", async () => {
      const gift = (await open(omar)).body.gift;
      assert.equal(gift.offers, false); assert.match(gift.message, /شكرا/);
      await db.query("INSERT INTO enrollments(user_id,course_id,amount_paid,enrolled_at) VALUES($1,$2,50,NOW() + INTERVAL '1 minute')", [yasmine, course]);
      const { stats, students } = (await api(admin, "GET", "/api/admin/new-year-gift")).body;
      assert.deepEqual(stats.find(s => s.class === "bac" && !s.paying), { class: "bac", paying: false, seen: 2, opened: 2, bought: 1 });
      assert.deepEqual(stats.find(s => s.class === "3eme"), { class: "3eme", paying: true, seen: 1, opened: 1, bought: 0 });
      assert.equal(students.length, 3);
    });

    await t.test("hidden while XP is off for the student", async () => {
      process.env.LEARNING_XP_ALL_STUDENTS = "false";
      assert.doesNotMatch(await home(browser), /new-year-gift/);
      assert.equal((await open(browser)).status, 409);
      assert.equal((await api(admin, "GET", "/api/admin/new-year-gift")).body.audience, "none");
      process.env.LEARNING_XP_ALL_STUDENTS = "true";
    });

    if (process.env.TIMED_QA_CHROME) await t.test("browser: pop-up, return button, admin page", async () => {
      const helper = (await readFile(new URL("./timed-offer-browser.js", import.meta.url), "utf8")).replace(/^\s*"--host-resolver-rules=.*\r?\n/m, "");
      const { withTimedOfferBrowser } = await import("data:text/javascript;base64," + Buffer.from(helper).toString("base64"));
      await withTimedOfferBrowser(process.env.TIMED_QA_CHROME, origin, async ({ evaluate, errors, screenshot, command }) => {
        const pause = ms => new Promise(r => setTimeout(r, ms));
        const shot = async file => { if (shots) await screenshot(shots + "/" + file); };
        const waitFor = async (expression, label) => {
          for (const end = Date.now() + 15000; Date.now() < end; await pause(100)) if (await evaluate(expression)) return;
          assert.fail("Browser timeout: " + label);
        };
        const visit = async (who, path, width, height) => {
          await command("Network.setCookie", { name: "synta_access", value: token(who), url: origin, httpOnly: true });
          await command("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 500 });
          await command("Page.navigate", { url: origin + path });
          await waitFor("document.readyState === 'complete' && location.pathname === " + JSON.stringify(path), path);
        };
        const gift = "document.querySelector('dialog.ny-gift[open]')";
        await visit(browser, "/dashboard", 1280, 900);
        await waitFor(gift, "opens by itself"); await pause(2600); await shot("1-ferme.png");
        await evaluate("document.querySelector('.ny-gift__close').click()");
        await waitFor(`!${gift} && !history.state?.syntaGift`, "closed");
        await shot("2-bouton.png");
        await visit(browser, "/dashboard", 375, 740); await pause(1300);
        assert.equal(await evaluate(`Boolean(${gift})`), false, "opens by itself only once");
        await evaluate("document.getElementById('new-year-gift').click()");
        await waitFor(gift, "reopened"); await pause(2600); await shot("3-mobile-ferme.png");
        await evaluate("history.back()"); await waitFor(`!${gift}`, "Android Back closes it");
        await evaluate("document.getElementById('new-year-gift').click()"); await waitFor(gift, "reopened again");
        await evaluate("window.__sounds = []; document.addEventListener('synta:sound', e => __sounds.push(e.detail.event)); const box = document.querySelector('.ny-gift__box'); box.click(); box.click();");
        await waitFor("document.querySelector('.ny-gift.is-open')", "opened"); await pause(3200); await shot("4-mobile-ouvert.png");
        assert.match(await evaluate("document.querySelector('.ny-gift__items').textContent"), /\+100 XP.*Badge Nouvel An/);
        assert.deepEqual(await evaluate("__sounds"), ["achievement-unlocked"], "one achievement sound");
        assert.match(await evaluate("document.querySelector('.ny-gift__words').textContent"), /هاذي هديّتك!.*مليان نجاحات/);
        assert.equal(await evaluate("document.querySelector('.ny-gift__foot a').getAttribute('href')"), "/app/offers");
        assert.equal(await evaluate("document.querySelector('.ny-gift').scrollWidth <= document.querySelector('.ny-gift').clientWidth"), true);
        const small = "[...document.querySelectorAll('.ny-gift button:not([disabled]), .ny-gift a')].filter(e => !e.closest('[inert]')).map(e => [e.className, e.getBoundingClientRect().height]).filter(([, h]) => h < 43.9)";
        assert.deepEqual(await evaluate(small), [], "touch targets");
        await evaluate("document.querySelector('.is-final .ny-gift__cta').click()");
        await waitFor(`!${gift} && document.getElementById('new-year-gift').hidden`, "finished");
        assert.equal(await total(browser), 100);
        await visit(browser, "/app/succes", 1280, 900); await pause(700); await shot("5-succes.png");
        await visit(admin, "/admin/pages/new-year-gift.html", 1280, 1100);
        await waitFor("document.querySelectorAll('#stats tr').length > 1", "admin results"); await pause(500); await shot("6-admin.png");
        assert.equal(await evaluate("document.getElementById('state').dataset.state"), "live");
        await evaluate("document.querySelectorAll('#cols .btn')[1].click()"); await waitFor(gift, "preview");
        await evaluate("document.querySelector('.ny-gift__cta').click()"); await waitFor("document.querySelector('.ny-gift.is-open')", "preview opened");
        await pause(3200); await shot("7-payant.png");
        assert.equal(await evaluate("document.querySelector('.ny-gift__foot a').getAttribute('href')"), "/app/succes");
        await evaluate("document.querySelector('.is-final .ny-gift__cta').click()");
        await visit(admin, "/admin/pages/new-year-gift.html", 375, 800); await pause(700);
        assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true, "admin page fits a phone");
        assert.deepEqual(errors.filter(e => /new-year|gift/i.test(String(e))), []);
      });
    });
  } finally {
    server?.closeAllConnections(); server?.close();
    await routePool?.end().catch(() => {}); await db?.end().catch(() => {});
    await maintenance.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`); await maintenance.end();
  }
});
