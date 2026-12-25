import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import test from "node:test";
import express from "express";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";
import pg from "pg";
import { adminOfferOptions } from "../services/admin-offer-options.js";
import { withTimedOfferBrowser } from "./timed-offer-browser.js";

const base = { title: "Offre", fixed_price: "90.00", access_mode: null, installment_max: null, upgrades_enabled: false,
  minimum_initial_payment: null, target_classes: [], target_branches: [], has_linked_courses: true, upcoming: false, ended: false };

test("every active offer is either selectable or explained", () => {
  const student = { class: "bac", branch: "informatique" };
  const on = { timedSales: true, upgrades: true };
  const one = (change, owned = [], settings = on, profile = student) => {
    const { eligible, unavailable } = adminOfferOptions([{ ...base, id: "x", ...change }], profile, new Set(owned), settings);
    assert.equal(eligible.length + unavailable.length, 1, "an offer never disappears");
    return eligible[0]?.flow ?? unavailable[0].reason;
  };
  // Editing an offer stores « 1 paiement »; it used to vanish from the popup.
  assert.equal(one({ installment_max: 1 }), "legacy");
  assert.equal(one({ access_mode: "academic_year", installment_max: 1 }), "scheduled");
  assert.equal(one({ access_mode: "monthly", installment_max: 1 }), "timed");
  assert.equal(one({ access_mode: "academic_year" }), "timed");
  assert.equal(one({ access_mode: "academic_year", installment_max: 3 }), "scheduled");
  assert.equal(one({ access_mode: "academic_year", installment_max: 3 }, ["x"]), "L’élève a déjà accès");
  assert.equal(one({ access_mode: "monthly" }, ["x"]), "timed");
  assert.match(one({ target_classes: ["3eme"] }), /Réservée à : 3eme/);
  assert.match(one({ target_classes: ["bac"] }, [], on, {}), /non renseignée/);
  assert.match(one({ has_linked_courses: false }), /Aucun cours/);
  assert.match(one({ upcoming: true }), /pas encore ouverte/);
  assert.match(one({ ended: true }), /terminée/);
  assert.match(one({ access_mode: "academic_year", installment_max: 3 }, [], { timedSales: true, upgrades: false }), /désactivé/);
});

test("student popup on disposable PostgreSQL", { skip: !process.env.BUGI_QA_POSTGRES_PORT, timeout: 90000 }, async t => {
  const connection = { host: "127.0.0.1", port: Number(process.env.BUGI_QA_POSTGRES_PORT),
    user: "bugi_qa", password: "bugi-synthetic-local-only", ssl: false };
  const name = "details_qa_" + randomUUID().replaceAll("-", "");
  const maintenance = new pg.Pool({ ...connection, database: "postgres" });
  const databaseUrl = `postgresql://${connection.user}:${connection.password}@127.0.0.1:${connection.port}/${name}`;
  Object.assign(process.env, { JWT_SECRET: "disposable-test-only", TIMED_OFFER_SALES_ENABLED: "true", TIMED_OFFER_UPGRADES_ENABLED: "true",
    DATABASE_URL: databaseUrl, DB_SSL: "false", CLOUDFLARE_ACCOUNT_ID: "0".repeat(32), R2_ACCESS_KEY: "synthetic-key",
    R2_SECRET_KEY: "synthetic-secret", R2_BUCKET: "synthetic", SIGNED_URL_EXPIRY: "300" });
  let db;
  let routePool;
  let server;
  try {
    await maintenance.query('CREATE DATABASE "' + name + '"');
    db = new pg.Pool({ ...connection, database: name });
    await db.query(await readFile(new URL("../../database/schema_postgres.sql", import.meta.url), "utf8"));
    await db.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT false");
    await promisify(execFile)(process.execPath, [fileURLToPath(new URL("../scripts/migrate.js", import.meta.url))], { env: process.env, timeout: 30000 });
    const user = async (label, role = "user", balance = 300) => (await db.query(
      "INSERT INTO users(email,password_hash,name,role,balance,email_verified,phone,class,branch) VALUES($1,'synthetic',$2,$3,$4,true,'22334455','bac','sciences') RETURNING id",
      [label.replaceAll(" ", "-") + "@example.invalid", label, role, balance])).rows[0].id;
    const admin = await user("admin", "admin");
    const learner = await user("Élève Test");
    const course = (await db.query("INSERT INTO courses(title) VALUES('Synthetic') RETURNING id")).rows[0].id;
    const makeOffer = async (title, mode, price, extra = {}) => {
      const { rows: [{ id }] } = await db.query(`WITH term AS (SELECT (NOW() AT TIME ZONE 'Africa/Tunis')::date+180 AS cutoff)
        INSERT INTO offers(title,fixed_price,access_mode,academic_year_start,access_cutoff_date,minimum_initial_payment,installment_max,installment_due_offsets,target_classes,is_active)
        SELECT $1,$2,$3,CASE WHEN $3='academic_year' THEN EXTRACT(YEAR FROM cutoff)::int-(EXTRACT(MONTH FROM cutoff)<9)::int END,
          CASE WHEN $3='academic_year' THEN cutoff END,$4,$5::smallint,CASE WHEN $5::int>1 THEN array_fill(NULL::int,ARRAY[$5::int-1]) ELSE '{}'::int[] END,$6,true
        FROM term RETURNING id`, [title, price, mode, extra.minimum ?? null, extra.max ?? null, extra.classes ?? []]);
      await db.query("INSERT INTO offer_courses(offer_id,course_id) VALUES($1,$2)", [id, course]);
      return id;
    };
    const annual = await makeOffer("ملخر و علخر في الانفورماتيك", "academic_year", 390, { max: 3 });
    const winter = await makeOffer("Winter boost", null, 55, { max: 1 });
    const monthly = await makeOffer("معاك في الانفورماتيك", "monthly", 55);
    await makeOffer("Réservée 3ème", null, 40, { classes: ["3eme"] });

    routePool = (await import("../config/db.js")).default;
    const app = express();
    app.use(express.json({ limit: "8mb" }), cookieParser());
    app.set("view engine", "ejs");
    app.set("views", fileURLToPath(new URL("../views", import.meta.url)));
    app.use(express.static(fileURLToPath(new URL("../public", import.meta.url))));
    for (const file of ["user-api", "timed-offers", "admin-api", "pages"]) app.use((await import(`../routes/${file}.js`)).default);
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = "http://127.0.0.1:" + server.address().port;
    const token = (id, role) => jwt.sign({ id, role, email: "synthetic@example.invalid" }, process.env.JWT_SECRET);
    const call = async (path, method = "GET", body, id = admin, role = "admin") => {
      const response = await fetch(origin + path, { method, body: body && JSON.stringify(body),
        headers: { "Content-Type": "application/json", Cookie: "synta_access=" + token(id, role) } });
      return { status: response.status, ...await response.json() };
    };
    const arrangements = id => `/api/admin/student/${id}/installment-arrangements`;
    const balance = async id => (await db.query("SELECT balance FROM users WHERE id=$1", [id])).rows[0].balance;

    await t.test("offers saved with one payment stay assignable, and the admin may accept less", async () => {
      const buyer = await user("Full Payment");
      const details = await call(`/api/admin/student/${buyer}`);
      assert.deepEqual(details.eligibleOffers.map(offer => offer.id).sort(), [annual, winter, monthly].sort());
      assert.deepEqual(details.unavailableOffers.map(offer => offer.reason), ["Réservée à : 3eme"]);
      const path = `/api/admin/student/${buyer}/enroll-partial`;
      const friend = await user("Friend Price");
      assert.equal((await call(`/api/admin/student/${friend}/enroll-partial`, "POST", { offerId: winter, amountPaid: 20, isExternal: true })).status, 200);
      assert.equal((await db.query("SELECT debt FROM users WHERE id=$1", [friend])).rows[0].debt, "35.00");
      assert.equal((await call(path, "POST", { offerId: winter, amountPaid: 55, isExternal: false })).status, 200);
      assert.equal(await balance(buyer), "245.00");
      assert.equal((await db.query("SELECT debt FROM users WHERE id=$1", [buyer])).rows[0].debt, "0.00");
      assert.equal((await call(path, "POST", { offerId: winter, amountPaid: 55, isExternal: false })).status, 409);
    });

    await t.test("an old draft takes the offer's current price instead of blocking forever", async () => {
      const buyer = await user("Old Draft");
      const first = await call(arrangements(buyer), "POST", { offerId: monthly });
      await db.query("UPDATE offers SET fixed_price=60 WHERE id=$1", [monthly]);
      const again = await call(arrangements(buyer), "POST", { offerId: monthly });
      assert.equal(again.id, first.id);
      assert.equal(again.quoted_price, "60.00");
      const input = { amount: "60.00", source: "wallet", requestId: randomUUID() };
      assert.equal((await call(`${arrangements(buyer)}/${again.id}/confirm`, "POST", input)).status, 200);
      assert.equal(await balance(buyer), "240.00");
      assert.equal((await call(`${arrangements(buyer)}/${again.id}/confirm`, "POST", input)).alreadyConfirmed, true);
      assert.equal(await balance(buyer), "240.00");
      await db.query("UPDATE offers SET fixed_price=55 WHERE id=$1", [monthly]);
    });

    await t.test("the admin agrees any first payment; a student cannot go below the minimum", async () => {
      const strict = await makeOffer("Annuelle minimum 100", "academic_year", 300, { max: 3, minimum: 100 });
      const single = await makeOffer("Annuelle en une fois", "academic_year", 300, { max: 1, minimum: 100 });
      const plain = await makeOffer("Annuelle simple", "academic_year", 300, { minimum: 100 });
      const quote = (id, body) => call(`/api/admin/student/${id}/offer-upgrade/quote`, "POST", body);
      const confirm = (id, q) => call(`/api/admin/student/${id}/offer-upgrade/confirm`, "POST", { quote: q.quote, requestId: q.requestId, source: "wallet" });
      const amounts = q => q.schedule.map(row => row.amount);
      const low = await user("Pays Eighty");
      const high = await user("Pays More");
      for (const [id, targetId, count, initialAmount, expected] of [
        [low, strict, 3, "80", ["80.00", "110.00", "110.00"]],
        [high, strict, 3, "120", ["120.00", "90.00", "90.00"]],
        [low, single, 2, "80", ["80.00", "220.00"]]
      ]) {
        const before = Number(await balance(id));
        const q = await quote(id, { targetId, count, initialAmount });
        assert.equal(q.status, 200, q.error);
        assert.deepEqual(amounts(q), expected);
        assert.ok(q.schedule.every(row => row.dueDate));
        assert.equal((await confirm(id, q)).status, 200);
        assert.equal(Number(await balance(id)), before - Number(initialAmount));
      }
      const full = await user("Pays All");
      const all = await quote(full, { targetId: strict, count: 3, initialAmount: "300" });
      assert.deepEqual([amounts(all), all.remaining], [["300.00"], "0.00"]);
      assert.equal((await confirm(full, all)).remaining, "0.00");
      for (const [count, initialAmount] of [[1, "80"], [2, "0"], [2, "301"], [4, "80"]]) {
        assert.equal((await quote(await user(`Bad ${count} ${initialAmount}`), { targetId: strict, count, initialAmount })).status, 400);
      }
      // Without an agreed amount the admin still gets the offer's own rule.
      const normal = await user("Normal Rule");
      assert.equal((await quote(normal, { targetId: strict, count: 3 })).dueNow, "100.00");

      // Student side: the amount is ignored, extra payments are refused, and an admin quote cannot be used.
      const student = await user("Strict Student");
      const own = body => call("/api/purchase/offer-upgrade/quote", "POST", body, student, "user");
      const mine = await own({ targetId: strict, count: 3, initialAmount: "10" });
      assert.equal(mine.dueNow, "100.00");
      assert.equal((await own({ targetId: single, count: 2, initialAmount: "10" })).status, 400);
      const leaked = await quote(student, { targetId: strict, count: 3, initialAmount: "10" });
      assert.equal((await call("/api/purchase/offer-upgrade/confirm", "POST", { quote: leaked.quote, requestId: leaked.requestId }, student, "user")).status, 403);
      const { saveCheckout } = await import("../services/receipt-checkout.js");
      await assert.rejects(saveCheckout(db, student, { id: randomUUID(), amount: "10.00" }, { offerId: strict, quote: leaked.quote, due: "10.00" }), { status: 409 });
      assert.equal(await balance(student), "300.00");

      // Annual offer without configured installments.
      const draft = await call(arrangements(student), "POST", { offerId: plain });
      assert.equal(draft.required_initial_payment, "100.00");
      assert.equal((await call(`${arrangements(student)}/${draft.id}/confirm`, "POST", { amount: "80.00", source: "wallet", requestId: randomUUID() })).status, 200);
      assert.equal(await balance(student), "220.00");
      await db.query("UPDATE offers SET is_active=false WHERE id=ANY($1::uuid[])", [[strict, single, plain]]);
    });

    if (process.env.TIMED_QA_CHROME) {
      await t.test("popup: pick an offer, collect tranches, copy the sign-in link; wallet shows every tranche", async () => {
        await withTimedOfferBrowser(process.env.TIMED_QA_CHROME, origin, async ({ open, evaluate, until, errors, screenshot, command }) => {
          const shot = async label => { if (process.env.DETAILS_SHOTS) await screenshot(`${process.env.DETAILS_SHOTS}-${label}.png`); };
          const text = selector => evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent || ''`);
          const show = async (id, width) => {
            await open("/admin/pages/students.html", token(admin, "admin"), width);
            await evaluate(`void openStudentDetailsModal(${JSON.stringify(id)})`);
            await until(() => evaluate("Boolean(document.querySelector('[data-offer-picker]'))"), "popup");
          };
          const pick = id => evaluate(`(() => { const p=document.querySelector('[data-offer-picker]'); p.value=${JSON.stringify(id)}; p.dispatchEvent(new Event('change')); return p.value; })()`);
          await call(arrangements(learner), "POST", { offerId: monthly });
          await show(learner, 1280);
          assert.equal(await evaluate("document.querySelectorAll('[data-arrangement]').length"), 0, "drafts stay hidden");
          assert.equal(await pick(winter), winter);
          assert.equal(await evaluate("document.querySelector('.sd-offer-form [name=amount]').value"), "55.00");
          await shot("add-offer");

          // One click copies the link, both with the clipboard API and with the fallback.
          await command("Browser.grantPermissions", { origin, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] });
          await command("Page.bringToFront");
          await evaluate("document.getElementById('generateTokenBtn').click()");
          await until(() => evaluate("document.querySelector('#studentDetailsStatus').textContent.includes('copié')"), "link copied");
          const copied = await evaluate("navigator.clipboard.readText()");
          assert.ok(copied.startsWith(origin + "/api/auth/magic-login?token="));
          assert.equal(jwt.verify(new URL(copied).searchParams.get("token"), process.env.JWT_SECRET).id, learner);
          await evaluate(`(() => { navigator.clipboard.write = async () => { throw new Error('blocked'); };
            window.copyCommand = 0; document.execCommand = command => { window.copyCommand += command === 'copy'; return true; };
            document.getElementById('studentDetailsStatus').textContent=''; document.getElementById('generateTokenBtn').click(); })()`);
          await until(() => evaluate("window.copyCommand === 1 && document.querySelector('#studentDetailsStatus').textContent.includes('copié')"), "fallback copy");

          // Annual offer in three tranches: first one paid outside the site.
          await pick(annual);
          await evaluate("document.querySelector('[data-scheduled]').click()");
          // An agreed 80 DT switches to two payments and shows the exact rest; clearing it restores the normal amount.
          const ready = "Boolean(document.querySelector('.offer-checkout-dialog [name=paidWith]'))";
          await evaluate("(() => { const f=document.querySelector('.offer-checkout-dialog form'); f.elements.initialAmount.value='80'; f.elements.initialAmount.dispatchEvent(new Event('input')); f.requestSubmit(); })()");
          await until(() => evaluate(ready), "agreed quote");
          assert.equal(await evaluate("document.querySelector('.offer-checkout-dialog form').elements.count.value"), "2");
          assert.match(await text("[data-quote]"), /80\.00 DT[\s\S]*310\.00 DT/);
          await shot("agreed");
          await evaluate("(() => { const f=document.querySelector('.offer-checkout-dialog form'); f.elements.initialAmount.value=''; f.elements.initialAmount.dispatchEvent(new Event('input')); f.elements.count.value='3'; f.requestSubmit(); })()");
          await until(() => evaluate(ready), "quote");
          await shot("dialog");
          await evaluate("(() => { const f=document.querySelector('.offer-checkout-dialog form'); f.elements.receipt.value='first-tranche'; f.elements.verified.checked=true; f.requestSubmit(); })()");
          await until(() => evaluate("document.querySelectorAll('[data-arrangement] .is-paid').length === 1"), "first tranche paid");
          assert.equal(await balance(learner), "300.00");
          assert.equal(await text("[data-remaining]"), "260.00 DT");
          assert.ok((await call(`/api/admin/student/${learner}`)).unavailableOffers.some(offer => offer.id === annual), "owned offer leaves the list");

          // Second tranche from the wallet, by its button.
          await evaluate("document.querySelector('[data-pay]').open = true");
          assert.deepEqual(await evaluate("[...document.querySelectorAll('.sd-choices button')].map(b => b.textContent)"), ["Tranche 2130.00 DT", "Tout le reste260.00 DT"]);
          await shot("pay-tranche");
          await evaluate(`(() => { const f=document.querySelector('[data-pay] form'); f.elements.source.value='wallet';
            f.elements.source.dispatchEvent(new Event('change')); f.requestSubmit(); })()`);
          await until(() => evaluate("document.querySelectorAll('[data-arrangement] .is-paid').length === 2"), "second tranche paid");
          assert.equal(await balance(learner), "170.00");
          assert.match(await text("#studentDetailsStatus"), /Paiement enregistré/);

          for (const width of [390, 1280]) {
            await show(learner, width);
            assert.equal(await evaluate("(() => { const c=document.getElementById('studentDetailsContent'); return c.scrollWidth <= c.clientWidth + 1; })()"), true, "no overflow at " + width);
            await shot("overview-" + width);
          }

          // The student sees all tranches; without enough money the top-up form opens with the missing amount.
          await db.query("UPDATE users SET balance=100 WHERE id=$1", [learner]);
          await open("/app/paiement", token(learner, "user"), 390);
          await until(() => evaluate("Boolean(document.querySelector('.offer-pay-button'))"), "wallet tranche");
          assert.equal(await evaluate("document.querySelectorAll('.offer-tranches li').length"), 3);
          assert.equal(await evaluate("document.querySelectorAll('.offer-tranches .is-paid').length"), 2);
          assert.equal(await text(".offer-pay-button"), "Ajouter 30.00 DT");
          assert.match(await text(".offer-progress"), /Il te reste 130\.00 DT.*260\.00 DT payés sur 390\.00 DT/);
          await evaluate("document.querySelector('.offer-pay-button').scrollIntoView({block:'center'})");
          await shot("wallet");
          await evaluate("document.querySelector('.offer-pay-button').click()");
          assert.equal(await evaluate("document.getElementById('transaction-amount').value"), "30.00");
          assert.equal(await balance(learner), "100.00");

          // With enough money: confirm inside the card, cancel changes nothing, then the last tranche is paid.
          await db.query("UPDATE users SET balance=200 WHERE id=$1", [learner]);
          for (const width of [1280, 320]) {
            await open("/app/paiement", token(learner, "user"), width);
            await until(() => evaluate("Boolean(document.querySelector('.offer-pay-button'))"), "wallet tranche");
            assert.equal(await text(".offer-pay-button"), "Payer la tranche 3 · 130.00 DT");
            assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), true, "no overflow at " + width);
            await evaluate("document.querySelector('.offer-pay-button').click()");
            assert.match(await text(".offer-pay-confirm"), /Il y restera 70\.00 DT/);
            assert.equal(await evaluate("(() => { const card=document.querySelector('.offer-pay-confirm').getBoundingClientRect(); return [...document.querySelectorAll('.offer-pay-actions button')].every(b => b.getBoundingClientRect().right <= card.right && b.getBoundingClientRect().height >= 44); })()"), true, "buttons stay inside the card at " + width);
            await evaluate("document.querySelector('.offer-purchase').scrollIntoView({block:'center'})");
            await shot("wallet-confirm-" + width);
            await evaluate("document.querySelector('.offer-pay-cancel').click()");
            assert.equal(await evaluate("document.querySelector('.offer-pay-confirm').hidden"), true);
          }
          assert.equal(await balance(learner), "200.00");
          await evaluate("document.querySelector('.offer-pay-button').click(); document.querySelector('[data-confirm-pay]').click()");
          await until(() => evaluate("document.querySelector('.offer-progress')?.textContent.includes('Tout est payé')"), "all paid");
          assert.equal(await balance(learner), "70.00");
          assert.equal(await evaluate("Boolean(document.querySelector('.offer-pay-button'))"), false);
          await evaluate("document.querySelector('.offer-purchase').scrollIntoView({block:'center'})");
          await shot("wallet-paid");
          assert.deepEqual(errors, []);
        });
      });
    }
  } finally {
    if (server) { server.close(); server.closeAllConnections(); }
    if (routePool) await routePool.end();
    if (db) await db.end();
    await maintenance.query('DROP DATABASE IF EXISTS "' + name + '" WITH (FORCE)');
    await maintenance.end();
  }
});
