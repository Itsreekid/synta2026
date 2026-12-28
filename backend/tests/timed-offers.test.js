import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import test from "node:test";
import { once } from "node:events";
import express from "express";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";
import { withTimedOfferBrowser } from "./timed-offer-browser.js";
import { customInstallmentPlans, installmentDates, installmentBreakdown, saveUpgradePolicy, quoteOfferUpgrade, confirmOfferUpgrade, correctUpgradeClaim } from "../services/offer-upgrades.js";
import pg from "pg";
import {
  amount, nextMonthlyDate, offerTerms, createOfferQuote, buyTimedOffer, createInstallment,
  confirmInstallment, collectInstallment, changeInstallmentDeadline, reverseInstallmentPayment, revokeInstallmentAccess
} from "../services/timed-offers.js";
import { enrollmentAccess, offerEntitlement } from "../utils/offerAccess.js";
import { sendOfferExpiryReminders, setRenewalEmailSender } from "../services/offer-reminders.js";
import { calendarSuggestions } from "../services/offer-calendar.js";

test("removing installment access is scoped to its grant, auditable and safe to retry", async () => {
  const userId = randomUUID();
  const adminId = randomUUID();
  const grantId = randomUUID();
  const arrangementId = randomUUID();
  const operations = [];
  let revokedAt = null;
  const query = async (sql, args) => {
    operations.push(sql);
    if (sql.includes("FOR UPDATE OF a")) {
      assert.deepEqual(args, [userId, arrangementId]);
      return { rows: [{ grant_id: grantId, revoked_at: revokedAt }] };
    }
    if (sql.startsWith("UPDATE offer_access_grants")) {
      assert.deepEqual(args, [grantId, userId]);
      if (revokedAt) return { rows: [] };
      revokedAt = new Date();
      return { rows: [{ id: grantId }] };
    }
    if (sql.includes("INSERT INTO admin_audit_log")) {
      assert.deepEqual(args.slice(0, 5), [adminId, "offer_access.revoke", userId, "offer_access_grant", grantId]);
    }
    return { rows: [] };
  };
  const db = { connect: async () => ({ query, release() {} }) };
  assert.deepEqual(await revokeInstallmentAccess(db, userId, arrangementId, adminId), { revoked: true });
  assert.deepEqual(await revokeInstallmentAccess(db, userId, arrangementId, adminId), { alreadyRevoked: true });
  assert.equal(operations.filter(sql => sql.includes("INSERT INTO admin_audit_log")).length, 1);
});

test("calendar suggestions isolate credentials and accept only grounded dates", async t => {
  const settings = ["GEMINI_API_KEY", "LEARNING_GEMINI_API_KEY", "LEARNING_GEMINI_ENABLED"];
  const original = settings.map(key => process.env[key]);
  t.after(() => settings.forEach((key, index) => {
    if (original[index] === undefined) delete process.env[key];
    else process.env[key] = original[index];
  }));
  process.env.GEMINI_API_KEY = "synthetic-bugi-key";
  process.env.LEARNING_GEMINI_ENABLED = "true";
  delete process.env.LEARNING_GEMINI_API_KEY;
  let stored;
  const db = { async query(sql, params) {
    if (sql.startsWith("SELECT")) return { rows: stored ? [{ suggestions: stored }] : [] };
    assert.match(sql, /^INSERT INTO offer_academic_calendars/);
    stored = params[1];
    return { rows: [] };
  } };
  const source = "https://example.com/school-calendar";
  const remote = t.mock.method(globalThis, "fetch", async (_url, request) => {
    assert.equal(request.headers["x-goog-api-key"], "synthetic-learning-key");
    assert.deepEqual(JSON.parse(request.body).tools, [{ url_context: {} }]);
    assert.match(JSON.parse(request.body).contents[0].parts[0].text, /2026\/2027/);
    return { ok: true, async json() { return { candidates: [{
      content: { parts: [{ thought: true }, { text: "bac_main=2027-06-09\nclasses_end=2028-06-30" }] },
      urlContextMetadata: { urlMetadata: [{
        retrievedUrl: source, urlRetrievalStatus: "URL_RETRIEVAL_STATUS_SUCCESS"
      }] }
    }] }; } };
  });
  await assert.rejects(calendarSuggestions(db, 2026, false, source), { status: 503 });
  process.env.LEARNING_GEMINI_API_KEY = process.env.GEMINI_API_KEY;
  await assert.rejects(calendarSuggestions(db, 2026, false, source), { status: 503 });
  assert.equal(remote.mock.callCount(), 0);
  process.env.LEARNING_GEMINI_API_KEY = "synthetic-learning-key";
  assert.deepEqual((await calendarSuggestions(db, 2026, false, source)).dates, { bac_main: "2027-06-09" });
  assert.equal(stored.sources.length, 1);
  assert.equal((await calendarSuggestions(db, 2026, false, source)).cached, true);
  remote.mock.mockImplementation(async () => ({ status: 429 }));
  const fallback = await calendarSuggestions(db, 2026, true, source);
  assert.equal(fallback.refresh_limited, true);
  assert.deepEqual(fallback.dates, stored.dates);
  stored = undefined;
  await assert.rejects(calendarSuggestions(db, 2026, false, source), { status: 429 });
  process.env.LEARNING_GEMINI_ENABLED = "false";
  await assert.rejects(calendarSuggestions(db, 2026, true, source), { status: 503 });
  assert.equal(remote.mock.callCount(), 3);
});

test("monthly boundaries include short-month final days and preserve the nominal anchor", () => {
  for (const day of [29, 30, 31]) {
    assert.equal(nextMonthlyDate(`2027-01-${day}`, day), "2027-03-01");
    assert.equal(nextMonthlyDate("2027-02-01", day), `2027-03-${day}`);
    assert.equal(nextMonthlyDate(`2028-01-${day}`, day), day === 29 ? "2028-02-29" : "2028-03-01");
  }
  assert.equal(nextMonthlyDate("2026-12-31", 31), "2027-01-31");
  assert.equal(amount("10.1"), "10.10");
  assert.throws(() => amount("0.001"), { status: 400 });
  assert.throws(() => amount(0.1 + 0.2), { status: 400 });
  assert.throws(() => offerTerms({ access_mode: "academic_year", academic_year_start: 2026,
    access_cutoff_date: "2027-09-01", fixed_price: "10" }), { status: 400 });
});

test("upgrade cent allocation and initial minimum follow the agreed examples", () => {
  const examples = [
    ["100.00", "46.67", ["0.00", "146.67", "146.66"]],
    ["180.00", "0.00", ["0.00", "113.34", "146.66"]],
    ["300.00", "0.00", ["0.00", "0.00", "140.00"]]
  ];
  for (const [credit, due, remaining] of examples) {
    const result = installmentBreakdown("440.00", 3, null, credit);
    assert.equal(result.dueNow, due);
    assert.deepEqual(result.schedule.map(row => row.amount), ["146.67", "146.67", "146.66"]);
    assert.deepEqual(result.schedule.map(row => row.remaining), remaining);
  }
  assert.equal(installmentBreakdown("440.00", 3, "160.00", "100.00").dueNow, "60.00");
  assert.equal(installmentBreakdown("440.00", 1, null, "180.00").dueNow, "260.00");
  assert.equal(installmentBreakdown("440.00", 2, null, "180.00").dueNow, "40.00");
  assert.throws(() => installmentBreakdown("440.00", 3, null, "440.01"), { status: 409 });
});

test('custom amounts validate exact totals, minimums and independent payment counts',()=>{
 const plans={'2':['150.00','240.00'],'3':['100.00','100.00','190.00']};
 assert.deepEqual(customInstallmentPlans(plans,'390.00','100.00',3),plans);
 for(const plan of [['100','100','180'],['0','100','290'],['-1','100','291'],['90','100','200']])assert.throws(()=>customInstallmentPlans({'3':plan},'390','100',3),{status:400});
 assert.throws(()=>customInstallmentPlans({'4':['390']},'390',null,3),{status:400});
 // Editing a non-timed offer sends its price as a number and an empty plan: must not fail with « Montant invalide ».
 assert.equal(customInstallmentPlans({},120.5,null,1),null);
 assert.throws(()=>customInstallmentPlans(plans,'390',null,2),{status:400});
 assert.deepEqual(installmentBreakdown('390',3,'100','0',plans['3']).schedule.map(r=>r.amount),plans['3']);
 assert.deepEqual(installmentBreakdown('390',3,'100','180',plans['3']).schedule.map(r=>r.remaining),['0.00','20.00','190.00']);
 assert.equal(installmentBreakdown('390',3,'100','100',plans['3']).dueNow,'0.00');
 assert.deepEqual(installmentBreakdown('390',3,'100','300',plans['3']).schedule.map(r=>r.remaining),['0.00','0.00','90.00']);
 assert.equal(installmentBreakdown('390',2,'100','0',plans['2']).dueNow,'150.00');
 assert.equal(installmentBreakdown('390',1,'100','180').dueNow,'210.00');
});
test('automatic and manual dates respect anchored months and the one-month buffer',()=>{
 assert.deepEqual(installmentDates('2026-12-01','2027-05-31',3),['2026-12-01','2027-02-01','2027-04-01']);
 assert.deepEqual(installmentDates('2026-12-01','2027-05-31',2),['2026-12-01','2027-03-01']);
 assert.deepEqual(installmentDates('2027-01-31','2027-04-30',3),['2027-01-31','2027-03-01','2027-03-30']);
 assert.deepEqual(installmentDates('2028-01-31','2028-03-31',2),['2028-01-31','2028-02-29']);
 assert.deepEqual(installmentDates('2027-04-29','2027-05-31',2),['2027-04-29','2027-04-30']);
 for(const start of ['2027-04-30','2027-05-01','2027-05-31'])assert.throws(()=>installmentDates(start,'2027-05-31',2),{code:'FULL_PAYMENT_REQUIRED'});
 assert.deepEqual(installmentDates('2026-12-01','2027-05-31',3,'manual',[60,150]),['2026-12-01','2027-01-30','2027-04-30']);
 for(const offsets of [[null,null],[60,60],[60,151],[100,90]])assert.throws(()=>installmentDates('2026-12-01','2027-05-31',3,'manual',offsets),{status:409});
 assert.deepEqual(installmentDates('2027-05-31','2027-05-31',1),['2027-05-31']);
});

test("timed offers on disposable PostgreSQL", { skip: !process.env.BUGI_QA_POSTGRES_PORT, timeout: 60000 }, async t => {
  const connection = { host: "127.0.0.1", port: Number(process.env.BUGI_QA_POSTGRES_PORT),
    user: "bugi_qa", password: "bugi-synthetic-local-only", ssl: false, connectionTimeoutMillis: 5000 };
  const name = "timed_qa_" + randomUUID().replaceAll("-", "");
  const maintenance = new pg.Pool({ ...connection, database: "postgres" });
  let db;
  let routePool;
  const settingNames = ["JWT_SECRET", "TIMED_OFFER_SALES_ENABLED", "TIMED_OFFER_UPGRADES_ENABLED", "DATABASE_URL", "DB_SSL",
    "CLOUDFLARE_ACCOUNT_ID", "R2_ACCESS_KEY", "R2_SECRET_KEY", "R2_BUCKET", "SIGNED_URL_EXPIRY"];
  const settings = Object.fromEntries(settingNames.map(key => [key, process.env[key]]));
  try {
    await maintenance.query('CREATE DATABASE "' + name + '"');
    db = new pg.Pool({ ...connection, database: name });
    await db.query(await readFile(new URL("../../database/schema_postgres.sql", import.meta.url), "utf8"));
    // Production-shaped: live databases got email_verified from the legacy add_email_verification.sql before the
    // migration runner existed (202611100002 re-adds it with IF NOT EXISTS). The base schema file lacks it.
    await db.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT false");
    const user = async (label, role = "user") => (await db.query(
      "INSERT INTO users(email,password_hash,name,role,balance,email_verified,phone,class,branch) VALUES($1,'synthetic',$2,$3,300,true,'22334455','bac','sciences') RETURNING id",
      [label + "@example.invalid", label, role])).rows[0].id;
    const learner = await user("student");
    const second = await user("second");
    const admin = await user("admin", "admin");
    const course = (await db.query("INSERT INTO courses(title) VALUES('Synthetic') RETURNING id")).rows[0].id;
    const legacy = (await db.query("INSERT INTO offers(title,fixed_price) VALUES('Legacy',10) RETURNING id")).rows[0].id;
    await db.query("INSERT INTO offer_courses(offer_id,course_id) VALUES($1,$2)", [legacy,course]);
    await db.query("INSERT INTO enrollments(user_id,course_id,offer_id,progress) VALUES($1,$2,$3,42)", [second, course, legacy]);
    await db.query("INSERT INTO payments(user_id,amount,status) VALUES($1,10,'pending')", [second]);
    const databaseUrl = `postgresql://${connection.user}:${connection.password}@127.0.0.1:${connection.port}/${name}`;
    const run = () => promisify(execFile)(process.execPath, [fileURLToPath(new URL("../scripts/migrate.js", import.meta.url))], {
      env: { ...process.env, DATABASE_URL: databaseUrl, DB_SSL: "false" }, timeout: 15000
    });
    assert.match((await run()).stdout, /applied: 202611110004_add_timed_offer_access/);
    const repeatedMigration = (await run()).stdout;
    assert.match(repeatedMigration, /already applied: 202611110004_add_timed_offer_access/);
    assert.match(repeatedMigration, /already applied: 202611120001_reconcile_timed_offer_terms/);
    assert.match(repeatedMigration, /already applied: 202611120002_offer_upgrade_credit/);
    assert.match(repeatedMigration, /already applied: 202611250003_custom_installment_amounts/);
    assert.equal((await db.query("SELECT progress FROM enrollments WHERE user_id=$1", [second])).rows[0].progress, "42.00");
    assert.equal((await db.query("SELECT offer_id FROM payments WHERE user_id=$1", [second])).rows[0].offer_id, null);
    process.env.JWT_SECRET = "disposable-test-only";
    process.env.TIMED_OFFER_SALES_ENABLED = "true";

    const makeOffer = async (mode, minimum = null) => {
      const { rows: [offer] } = await db.query(`WITH term AS (
          SELECT (NOW() AT TIME ZONE 'Africa/Tunis')::date + 10 AS cutoff)
        INSERT INTO offers(title,fixed_price,access_mode,academic_year_start,access_cutoff_date,minimum_initial_payment)
        SELECT 'Synthetic timed', '30.10', $1,
          CASE WHEN $1='academic_year' THEN EXTRACT(YEAR FROM cutoff)::int-(EXTRACT(MONTH FROM cutoff)<9)::int END,
          CASE WHEN $1='academic_year' THEN cutoff END, $2 FROM term RETURNING id`, [mode, minimum]);
      await db.query("INSERT INTO offer_courses(offer_id,course_id) VALUES($1,$2)", [offer.id, course]);
      return offer.id;
    };
    const extendOffer = async id => db.query(
      "WITH term AS (SELECT (now() AT TIME ZONE 'Africa/Tunis')::date+180 AS cutoff) UPDATE offers SET access_cutoff_date=term.cutoff,academic_year_start=EXTRACT(YEAR FROM term.cutoff)::int-(EXTRACT(MONTH FROM term.cutoff)<9)::int FROM term WHERE id=$1",[id]);
    const monthly = await makeOffer("monthly");
    const annual = await makeOffer("academic_year", "10.10");
    const requestFor = (id, quote) => ({ offerId: id, quote: quote.quote, requestId: quote.requestId });
    const count = async (sql, args) => Number((await db.query(sql, args)).rows[0].count);
    const balance = async id => (await db.query("SELECT balance FROM users WHERE id=$1", [id])).rows[0].balance;
    const access = async id => (await db.query(
      `SELECT ${enrollmentAccess("e")} AS allowed FROM enrollments e WHERE user_id=$1 AND course_id=$2`, [id, course])).rows[0].allowed;

    await t.test("concurrent checkout, renewal and duplicate requests charge once", async () => {
      const quote = await createOfferQuote(db, learner, monthly);
      await assert.rejects(buyTimedOffer(db, second, requestFor(monthly, quote)), { status: 400 });
      const competing = await createOfferQuote(db, learner, monthly);
      const results = await Promise.all([
        buyTimedOffer(db, learner, requestFor(monthly, quote)),
        buyTimedOffer(db, learner, requestFor(monthly, quote))
      ]);
      assert.equal(results[0].grantId, results[1].grantId);
      await assert.rejects(buyTimedOffer(db, learner, requestFor(monthly, competing)), { status: 409 });
      assert.equal(await balance(learner), "269.90");
      const renewal = await createOfferQuote(db, learner, monthly);
      await Promise.all([1, 2].map(() => buyTimedOffer(db, learner, requestFor(monthly, renewal))));
      assert.equal(await balance(learner), "239.80");
      await assert.rejects(createOfferQuote(db, learner, monthly), { status: 409 });
      assert.equal(await count("SELECT COUNT(*) FROM offer_access_grants WHERE user_id=$1", [learner]), 2);
    });

    await t.test("drafts, initial payment, collections and overlapping access", async () => {
      const draft = await createInstallment(db, learner, annual, admin);
      assert.equal(await count("SELECT COUNT(*) FROM offer_access_grants WHERE offer_id=$1", [annual]), 0);
      assert.equal(await balance(learner), "239.80");
      const initial = { amount: "10.10", source: "external", externalConfirmed: true, requestId: randomUUID() };
      await assert.rejects(confirmInstallment(db, second, draft.id, admin, initial), { status: 404 });
      for (const amount of ["0.00", "9999.00"]) await assert.rejects(confirmInstallment(db, learner, draft.id, admin, { ...initial, amount }), { status: 400 });
      const confirmed = await Promise.all([1, 2].map(() => confirmInstallment(db, learner, draft.id, admin, initial)));
      assert.equal(confirmed[0].grantId, confirmed[1].grantId);
      const saved = (await db.query(`SELECT g.granted_by,g.granted_at,
        (g.expires_at AT TIME ZONE 'Africa/Tunis')::text AS local_expiry,
        a.next_due_date,a.quoted_price-a.paid_total AS remaining
        FROM offer_access_grants g JOIN offer_installment_arrangements a ON a.grant_id=g.id
        WHERE g.id=$1`, [confirmed[0].grantId])).rows[0];
      assert.equal(saved.granted_by, admin);
      assert.ok(saved.granted_at);
      assert.match(saved.local_expiry, /00:00:00$/);
      assert.equal(saved.next_due_date, null);
      assert.equal(saved.remaining, "20.00");
      await changeInstallmentDeadline(db, learner, draft.id, admin, { nextDueDate: "2020-01-01", reason: "Synthetic overdue", requestId: randomUUID() });
      assert.equal(await access(learner), true);
      await db.query("UPDATE offers SET is_active=false WHERE id=$1", [annual]);
      assert.equal(await access(learner), true);
      await db.query("UPDATE offer_access_grants SET starts_at=NOW()-interval '2 days',expires_at=NOW()-interval '1 day' WHERE id=$1", [confirmed[0].grantId]);
      const extra = { amount: "20.00", source: "external", externalConfirmed: true, requestId: randomUUID() };
      await Promise.all([1, 2].map(() => collectInstallment(db, learner, draft.id, admin, extra)));
      assert.equal(await count("SELECT COUNT(*) FROM offer_installment_payments WHERE arrangement_id=$1", [draft.id]), 2);
      assert.equal(await access(learner), true);
      const { rows: [scoped] } = await db.query(`SELECT ${offerEntitlement("$1","$2","$3")} AS allowed`, [learner, annual, course]);
      assert.equal(scoped.allowed, false);
      await db.query("UPDATE offer_access_grants SET revoked_at=NOW() WHERE user_id=$1 AND offer_id=$2", [learner, monthly]);
      assert.equal(await access(learner), false);
      assert.equal(await access(second), true);
    });

    await t.test("historical receipt deduplication and reversal preserve wallet and coverage", async () => {
      const offer = await makeOffer("monthly", "10.10");
      const draft = await createInstallment(db, learner, offer, admin);
      const competing = await createInstallment(db, second, offer, admin);
      const old = { amount: "10.10", source: "external", externalConfirmed: true, requestId: randomUUID(),
        paidOn: "2024-01-30", coverageStart: "2024-01-31", receiptReference: "BANK-SYNTHETIC-1" };
      const before = [await balance(learner), await balance(second)];
      const results = await Promise.allSettled([
        confirmInstallment(db, learner, draft.id, admin, old),
        confirmInstallment(db, second, competing.id, admin, { ...old, receiptReference: "bank-synthetic-1", requestId: randomUUID() })
      ]);
      assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
      assert.equal(results.find(result => result.status === "rejected").reason.status, 409);
      const winner = results[0].status === "fulfilled" ? { user: learner, draft } : { user: second, draft: competing };
      const { rows: [entry] } = await db.query(`SELECT p.id,p.external_paid_on::text,p.recorded_by,
         (g.expires_at AT TIME ZONE 'Africa/Tunis')::text AS expiry,g.monthly_boundary_month::text AS nominal
         FROM offer_installment_payments p JOIN offer_installment_arrangements a ON a.id=p.arrangement_id
         JOIN offer_access_grants g ON g.id=a.grant_id WHERE a.id=$1`, [winner.draft.id]);
      assert.equal(entry.external_paid_on, old.paidOn);
      assert.equal(entry.recorded_by, admin);
      assert.equal(entry.expiry, "2024-03-01 00:00:00");
      assert.equal(entry.nominal, "2024-02-01");
      const reversal = { requestId: randomUUID(), reason: "Synthetic incorrect receipt" };
      const [first, replay] = await Promise.all([1, 2].map(() =>
        reverseInstallmentPayment(db, winner.user, winner.draft.id, entry.id, admin, reversal)));
      assert.equal(first.reversalId, replay.reversalId);
      await assert.rejects(reverseInstallmentPayment(db, winner.user, winner.draft.id, entry.id, admin,
        { ...reversal, reason: "Conflicting reason" }), { status: 409 });
      const { rows: [state] } = await db.query(`SELECT a.paid_total,p.amount,(g.expires_at AT TIME ZONE 'Africa/Tunis')::text AS expiry
        FROM offer_installment_arrangements a JOIN offer_installment_payments p ON p.arrangement_id=a.id
        JOIN offer_access_grants g ON g.id=a.grant_id WHERE a.id=$1`, [winner.draft.id]);
      assert.deepEqual(state, { paid_total: "0.00", amount: "10.10", expiry: entry.expiry });
      assert.deepEqual([await balance(learner), await balance(second)], before);
    });

    await t.test("HTTP checkout, history isolation and admin offer settings", async httpTest => {
      process.env.DATABASE_URL = databaseUrl;
      process.env.DB_SSL = "false";
      Object.assign(process.env, { CLOUDFLARE_ACCOUNT_ID: "0".repeat(32),
        R2_ACCESS_KEY: "synthetic-key", R2_SECRET_KEY: "synthetic-secret",
        R2_BUCKET: "synthetic-video-test", SIGNED_URL_EXPIRY: "300" });
      routePool = (await import("../config/db.js")).default;
      const app = express();
      app.use(express.json(), cookieParser());
      app.use("/api/offers", (await import("../routes/offers.js")).default);
      if (process.env.TIMED_QA_CHROME) {
        app.set("view engine", "ejs");
        app.set("views", fileURLToPath(new URL("../views", import.meta.url)));
        app.use(express.static(fileURLToPath(new URL("../public", import.meta.url))));
        app.use((await import("../routes/user-api.js")).default);
        app.use("/api/enrollment", (await import("../routes/enrollment.js")).default);
        app.use("/api/courses", (await import("../routes/courses.js")).default);
        app.use("/api/live", (await import("../routes/live.js")).default);
        app.use((await import("../routes/pages.js")).default);
      }
      app.use((await import("../routes/timed-offers.js")).default);
      app.use((await import("../routes/admin-api.js")).default);
      app.use("/api/content", (await import("../routes/content.js")).default);
      app.post("/api/purchase/offer", (_req, res) => res.sendStatus(204));
      const server = app.listen(0, "127.0.0.1");
      await once(server, "listening");
      const call = (path, { id, role = "user", body } = {}) => fetch(
        `http://127.0.0.1:${server.address().port}${path}`, {
          method: body === undefined ? "GET" : "POST",
          headers: {
            "Content-Type": "application/json",
            ...(id && { Cookie: "synta_access=" + jwt.sign({ id, role, email: "synthetic@example.invalid" }, process.env.JWT_SECRET) })
          },
          body: JSON.stringify(body)
        });
      const paymentEmails = await import("../services/payment-emails.js");
      const mails = [];
      try {
        const offerId = await makeOffer("monthly");
        const quotePath = "/api/purchase/offer/quote";
        assert.equal((await call(quotePath, { body: { offerId } })).status, 401);
        const edit = { id: offerId, title: "Edited monthly", fixed_price: "30.10", is_active: true, access_mode: "monthly" };
        assert.equal((await call("/api/admin/offers", { id: learner, body: edit })).status, 403);
        const saved = await call("/api/admin/offers", { id: admin, role: "admin", body: edit });
        assert.equal(saved.status, 200, await saved.text());
        const invalidMinimum = await call("/api/admin/offers", { id: admin, role: "admin",
          body: { ...edit, minimum_initial_payment: "149.00" } });
        assert.equal(invalidMinimum.status, 400);
        assert.match((await invalidMinimum.json()).error, /inférieure ou égale au prix/);
        const quoted = await call(quotePath, { id: learner, body: { offerId } });
        assert.equal(quoted.status, 200);
        const quote = await quoted.json();
        const stats = async () => (await call("/api/admin/overview-stats", { id: admin, role: "admin" })).json();
        await db.query("INSERT INTO purchases(user_id,course_id,amount,payment_status) VALUES($1,$2,12.25,'completed')", [second, course]);
        const initialFinance = await stats();
        assert.equal(initialFinance.success, true);
        assert.equal(initialFinance.sales_collected, "90.30");
        assert.equal(initialFinance.installment_outstanding, "30.10");
        assert.equal(initialFinance.legacy_purchases, "12.25");
        await db.query("INSERT INTO transactions(user_id,amount,type,status) VALUES($1,7.50,'deposit','completed')", [second]);
        const funded = await stats();
        assert.equal(funded.wallet_funding, "7.50");
        assert.equal(funded.sales_collected, initialFinance.sales_collected);
        assert.equal((await call("/api/purchase/offer", { id: learner, body: requestFor(offerId, quote) })).status, 200);
        const purchased = await stats();
        assert.equal(Math.round(Number(purchased.sales_collected) * 100) - Math.round(Number(funded.sales_collected) * 100), 3010);
        assert.equal(purchased.wallet_funding, funded.wallet_funding);
        assert.equal(purchased.installment_outstanding, funded.installment_outstanding);
        const history = "/api/purchase/offer/history";
        assert.ok((await (await call(history, { id: learner })).json()).purchases.some(p => p.title === edit.title && p.expires_at));
        assert.ok((await (await call(history, { id: second })).json()).purchases.every(p => p.title !== edit.title));
        assert.equal((await call("/api/purchase/offer", { id: second, body: { offerId: legacy } })).status, 204);
        await httpTest.test("sales are confirmed by e-mail once, only to a confirmed address, and never block the payment", async () => {
          assert.equal(mails.length, 0, "nothing is e-mailed outside production");
          let broken = false;
          paymentEmails.setPaymentEmailSender(async (mail, key) => { mails.push({ ...mail, key }); if (broken) throw new Error("synthetic outage"); });
          const settle = () => new Promise(resolve => setTimeout(resolve, 250));
          const buyer = await user("mail-buyer");
          await db.query("UPDATE users SET balance=100, email_verified=true, name='Amira <b>Test</b>' WHERE id=$1", [buyer]);
          const monthlyId = await makeOffer("monthly");
          const buy = requestFor(monthlyId, await createOfferQuote(db, buyer, monthlyId));
          for (let i = 0; i < 2; i++) assert.equal((await call("/api/purchase/offer", { id: buyer, body: buy })).status, 200);
          await settle();
          assert.equal(mails.length, 1, "a repeated request sends no second e-mail");
          assert.match(mails[0].subject, /Ton accès est ouvert : Synthetic timed/);
          assert.match(mails[0].text, /Montant reçu : 30,10 DT\nReste à payer : Rien/);
          assert.match(mails[0].text, /Accès jusqu’au : .+ inclus/);
          assert.match(mails[0].html, /Coucou Amira,/);

          const annualId = await makeOffer("academic_year", "10.10");
          const base = `/api/admin/student/${buyer}/installment-arrangements`;
          const asAdmin = body => ({ id: admin, role: "admin", body });
          const draft = await createInstallment(db, buyer, annualId, admin);
          const pay = amount => ({ amount, source: "external", externalConfirmed: true, requestId: randomUUID() });
          assert.equal((await call(`${base}/${draft.id}/confirm`, asAdmin(pay("10.10")))).status, 200);
          await settle();
          assert.match(mails[1].text, /Montant reçu : 10,10 DT\nReste à payer : 20 DT/);
          assert.equal((await call(`${base}/${draft.id}/payments`, asAdmin(pay("15.00")))).status, 200);
          await settle();
          assert.match(mails[2].subject, /Paiement reçu : 15 DT/); assert.match(mails[2].text, /Reste à payer : 5 DT/);
          const old = { ...pay("1.00"), paidOn: "2024-01-05", receiptReference: "old-mail-test" };
          assert.equal((await call(`${base}/${draft.id}/payments`, asAdmin(old))).status, 200);
          await settle();
          assert.equal(mails.length, 3, "an old payment recorded later sends nothing");
          broken = true;
          assert.equal((await call(`${base}/${draft.id}/payments`, asAdmin(pay("1.00")))).status, 200, "an e-mail outage does not affect the payment");
          await settle();
          broken = false;
          await db.query("UPDATE users SET email_verified=false WHERE id=$1", [buyer]);
          assert.equal((await call(`${base}/${draft.id}/payments`, asAdmin(pay("3.00")))).status, 200);
          await settle();
          assert.equal(mails.length, 4, "no e-mail to an unconfirmed address");
          assert.equal(new Set(mails.map(mail => mail.key)).size, 4);
          paymentEmails.setPaymentEmailSender(null);
        });
        await httpTest.test("a course added to a timed offer after purchase opens for existing buyers only", async () => {
          const added = await call("/api/admin/courses", { id: admin, role: "admin",
            body: { title: "Added after purchase", price: 0, is_published: true, offers_ids: [offerId] } });
          assert.equal(added.status, 200, await added.text());
          const { rows: [newCourse] } = await db.query("SELECT id FROM courses WHERE title='Added after purchase'");
          const opened = async id => (await db.query(
            `SELECT COALESCE(bool_or(${enrollmentAccess("e")}), false) AS allowed FROM enrollments e WHERE user_id=$1 AND course_id=$2`,
            [id, newCourse.id])).rows[0].allowed;
          assert.equal(await opened(learner), true, "existing monthly buyer gets the new course");
          assert.equal(await opened(second), false, "non-buyer stays locked");
          // Re-saving is idempotent: no duplicate links or enrollments.
          const resaved = await call("/api/admin/courses", { id: admin, role: "admin",
            body: { id: newCourse.id, title: "Added after purchase", price: 0, is_published: true, offers_ids: [offerId] } });
          assert.equal(resaved.status, 200);
          assert.equal(await count("SELECT count(*) FROM enrollments WHERE user_id=$1 AND course_id=$2", [learner, newCourse.id]), 1);
          // Revoked grants do not receive new courses.
          await db.query("UPDATE offer_access_grants SET revoked_at=NOW() WHERE user_id=$1 AND offer_id=$2", [learner, offerId]);
          assert.equal(await opened(learner), false);
          await db.query("UPDATE offer_access_grants SET revoked_at=NULL WHERE user_id=$1 AND offer_id=$2", [learner, offerId]);
        });
        await httpTest.test("protected video signing checks current access and disables response caching", async () => {
          const { rows: [lesson] } = await db.query(`
            WITH chapter AS (INSERT INTO modules(course_id,title) VALUES($1,'Protected fixture') RETURNING id),
              link AS (INSERT INTO course_modules(course_id,module_id) SELECT $1,id FROM chapter RETURNING module_id)
            INSERT INTO lessons(module_id,title,type,video_key,is_preview)
            SELECT module_id,'Protected recording','video','lesson-videos/fixture/test.mp4',false FROM link RETURNING id`, [course]);
          const path = "/api/content/lesson/" + lesson.id;
          const outsider = await user("video-outsider");
          const viewer = await user("video-viewer");
          assert.equal((await call(path)).status, 401);
          assert.equal((await call(path, { id: outsider })).status, 403);
          assert.equal((await call(path + "/resources")).status, 401);
          assert.equal((await call(path + "/resources", { id: outsider })).status, 403);
          const initial = await buyTimedOffer(db, viewer, requestFor(offerId, await createOfferQuote(db, viewer, offerId)));
          const media = await call(path, { id: viewer });
          assert.equal(media.status, 200);
          assert.equal(media.headers.get("cache-control"), "private, no-store");
          const url = new URL((await media.json()).videoUrl);
          assert.equal(url.searchParams.get("X-Amz-Expires"), "300");
          const alternative = await makeOffer("monthly");
          const replacementQuote = await createOfferQuote(db, viewer, alternative);
          const replacement = await buyTimedOffer(db, viewer, requestFor(alternative, replacementQuote));
          await db.query("UPDATE offer_access_grants SET starts_at=NOW()-interval '9 days', expires_at=NOW()-interval '6 days' WHERE id=$1", [initial.grantId]);
          assert.equal((await call(path, { id: viewer })).status, 200);
          await db.query("UPDATE offer_access_grants SET starts_at=NOW()-interval '9 days', expires_at=NOW()-interval '6 days' WHERE id=$1", [replacement.grantId]);
          assert.equal((await call(path, { id: viewer })).status, 403);
          assert.equal((await call(path, { id: second })).status, 200);
          await db.query("DELETE FROM offer_courses WHERE offer_id=$1 AND course_id=$2",[legacy,course]);
          assert.equal((await call(path, { id: second })).status, 403, "past buyer cannot obtain another playback URL after unlink");
          await db.query("INSERT INTO offer_courses(offer_id,course_id) VALUES($1,$2)",[legacy,course]);
          assert.equal((await call(path, { id: second })).status, 200);
        });
        await httpTest.test('price change on a non-timed offer saves with the payment rules panel open',async()=>{
          const plain=await makeOffer(null);
          // Same body the admin page sends for « Conditions existantes »: numeric price, empty custom plan.
          const policy={maximum:1,enabled:false,offsets:[],deadlineMode:'automatic',customAmounts:{},rules:[]};
          const response=await call('/api/admin/offers',{id:admin,role:'admin',body:{id:plain,title:'Plain price change',fixed_price:45.5,
            is_active:true,access_mode:null,academic_year_start:null,access_cutoff_date:null,minimum_initial_payment:null,payment_policy:policy}});
          assert.equal(response.status,200,await response.text());
          assert.equal((await db.query('SELECT fixed_price FROM offers WHERE id=$1',[plain])).rows[0].fixed_price,'45.50');
        });
        await httpTest.test('custom policy saves atomically, rejects invalid totals and snapshots confirmed schedules',async()=>{
          const target=await makeOffer('academic_year');await extendOffer(target);
          const policy={maximum:3,enabled:false,offsets:[null,null],deadlineMode:'automatic',customAmounts:{'2':['150.00','240.00'],'3':['100.00','100.00','190.00']},rules:[]};
          const data={id:target,title:'Custom annual',fixed_price:'390.00',is_active:true,minimum_initial_payment:'100.00',access_mode:'academic_year',
            academic_year_start:(await db.query('SELECT academic_year_start FROM offers WHERE id=$1',[target])).rows[0].academic_year_start,
            access_cutoff_date:(await db.query('SELECT access_cutoff_date::text AS cutoff FROM offers WHERE id=$1',[target])).rows[0].cutoff,payment_policy:policy};
          let response=await call('/api/admin/offers',{id:admin,role:'admin',body:data});assert.equal(response.status,200,await response.text());
          response=await call('/api/admin/offers',{id:admin,role:'admin',body:{...data,fixed_price:'400.00'}});assert.equal(response.status,400);
          assert.equal((await db.query('SELECT fixed_price FROM offers WHERE id=$1',[target])).rows[0].fixed_price,'390.00');
          response=await call('/api/admin/offers',{id:admin,role:'admin',body:{...data,title:'Must roll back',payment_policy:{...policy,unexpected:true}}});assert.equal(response.status,400);
          assert.equal((await db.query('SELECT title FROM offers WHERE id=$1',[target])).rows[0].title,'Custom annual');
          for(const value of [{'3':['100.00','100.00','180.00']},{'3':['90.00','100.00','200.00']},{'2':[150,240]},{'x':[]}])await assert.rejects(db.query('UPDATE offers SET installment_custom_amounts=$2::jsonb WHERE id=$1',[target,JSON.stringify(value)]),{code:'23514'});
          await assert.rejects(db.query('UPDATE offers SET fixed_price=400 WHERE id=$1',[target]),{code:'23514'});
          const buyer=await user('custom-schedule-buyer');process.env.TIMED_OFFER_UPGRADES_ENABLED='true';
          try{
            const quote=await quoteOfferUpgrade(db,buyer,{targetId:target,count:3});
            assert.equal(quote.dueNow,'100.00');assert.deepEqual(quote.schedule.map(r=>r.amount),['100.00','100.00','190.00']);
            const original=await quoteOfferUpgrade(db,buyer,{targetId:target,count:3});
            await saveUpgradePolicy(db,target,{...policy,customAmounts:{'3':['110.00','100.00','180.00']}});
            await assert.rejects(confirmOfferUpgrade(db,buyer,{quote:original.quote,requestId:original.requestId}),{status:409});
            await saveUpgradePolicy(db,target,policy);
            const current=await quoteOfferUpgrade(db,buyer,{targetId:target,count:3});
            const confirmed=await confirmOfferUpgrade(db,buyer,{quote:current.quote,requestId:current.requestId});
            const rows=()=>db.query('SELECT s.* FROM offer_installment_schedule s JOIN offer_installment_arrangements a ON a.id=s.arrangement_id WHERE a.grant_id=$1 ORDER BY s.position',[confirmed.grantId]);
            const before=(await rows()).rows;
            await saveUpgradePolicy(db,target,{...policy,customAmounts:{'3':['110.00','100.00','180.00']},deadlineMode:'manual',offsets:[1,2]});
            assert.deepEqual((await rows()).rows,before);
            assert.equal(await balance(buyer),'200.00');
          }finally{process.env.TIMED_OFFER_UPGRADES_ENABLED='false';}
        });
        if (process.env.TIMED_QA_CHROME) {
          await httpTest.test('custom installment editor and checkout at 390px and 1440px',async()=>{
            const target=await makeOffer('academic_year');await extendOffer(target);
            await db.query("UPDATE offers SET title='Browser custom',fixed_price=390,minimum_initial_payment=100 WHERE id=$1",[target]);
            const token=(id,role)=>jwt.sign({id,role},process.env.JWT_SECRET);
            process.env.TIMED_OFFER_UPGRADES_ENABLED='true';
            try{
              await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,'http://127.0.0.1:'+server.address().port,async({open,evaluate,until,errors,screenshot})=>{
                for(const width of [390,1440]){
                  await open('/admin/pages/offers.html',token(admin,'admin'),width);
                  await until(()=>evaluate("typeof allOffers!=='undefined' && allOffers.some(o=>o.id==='"+target+"')"),'admin offer list');
                  await evaluate("editOffer('"+target+"')");
                  await until(()=>evaluate("!document.querySelector('#upgrade-policy').hidden"),'custom policy editor');
                  await evaluate(`(()=>{const max=document.querySelector('#upgrade-max');max.value='3';max.dispatchEvent(new Event('change'));const plan=document.querySelectorAll('#upgrade-custom-amounts fieldset')[1];const toggle=plan.querySelector('[type=checkbox]');toggle.checked=true;toggle.dispatchEvent(new Event('change'));plan.querySelectorAll('[type=number]').forEach((input,i)=>{input.value=['100','100','190'][i];input.dispatchEvent(new Event('input'));});document.querySelector('#save-upgrade-policy').click();})()`);
                  await until(()=>evaluate("document.querySelector('#upgrade-policy-status').textContent.includes('Règles enregistrées')"),'custom amounts saved');
                  assert.equal(await evaluate("document.querySelector('#upgrade-deadline-mode').value"),'automatic');
                  assert.equal(await evaluate("document.querySelector('#upgrade-due-2').closest('label').hidden"),true);
                  assert.equal(await evaluate("document.querySelector('#upgrade-custom-amounts').scrollWidth>document.querySelector('#upgrade-custom-amounts').clientWidth+1"),false);
                  await evaluate("document.querySelector('#upgrade-custom-amounts').scrollIntoView({block:'start'})");
                  assert.equal(await evaluate("document.querySelectorAll('#upgrade-custom-amounts fieldset')[0].querySelector('[type=number]').getBoundingClientRect().height"),0);
                  if(process.env.TIMED_QA_SCREENSHOTS)await screenshot(process.env.TIMED_QA_SCREENSHOTS+'-custom-admin-'+width+'.png');
                  await evaluate("(()=>{const mode=document.querySelector('#upgrade-deadline-mode');mode.value='manual';mode.dispatchEvent(new Event('change'));})()");
                  assert.equal(await evaluate("document.querySelector('#upgrade-due-2').closest('label').hidden"),false);
                  await evaluate("(()=>{const mode=document.querySelector('#upgrade-deadline-mode');mode.value='automatic';mode.dispatchEvent(new Event('change'));})()");
                  const buyer=await user('custom-browser-'+width);
                  await open('/app/offers',token(buyer,'user'),width);
                  await until(()=>evaluate("typeof openScheduledOfferCheckout==='function'"),'student checkout loaded');
                  await evaluate("openScheduledOfferCheckout("+JSON.stringify({id:target,title:'Browser custom',installment_max:3})+")");
                  await evaluate("(()=>{const f=document.querySelector('.offer-checkout-dialog form');f.elements.count.value='3';f.requestSubmit();})()");
                  await until(()=>evaluate("document.querySelector('[data-quote]').textContent.includes('190.00 DT')"),'student exact amounts');
                  assert.match(await evaluate("document.querySelector('[data-quote]').textContent"),/100.00 DT.*100.00 DT.*190.00 DT/s);
                  assert.equal(await evaluate("document.querySelector('.offer-checkout-dialog').scrollWidth>document.querySelector('.offer-checkout-dialog').clientWidth+1"),false);
                  if(process.env.TIMED_QA_SCREENSHOTS)await screenshot(process.env.TIMED_QA_SCREENSHOTS+'-custom-student-'+width+'.png');
                  await evaluate("document.querySelector('.offer-checkout-dialog').close()");
                  await until(()=>evaluate("!document.querySelector('.offer-checkout-dialog')"),'closed checkout removed');
                  await db.query("UPDATE offers SET access_cutoff_date=(now() AT TIME ZONE 'Africa/Tunis')::date WHERE id=$1",[target]);
                  await evaluate("openScheduledOfferCheckout("+JSON.stringify({id:target,title:'Browser custom',installment_max:3})+")");
                  await evaluate("(()=>{const f=document.querySelector('.offer-checkout-dialog form');f.elements.count.value='3';f.requestSubmit();})()");
                  const lateMessage=await until(()=>evaluate("document.querySelector('.offer-checkout-status').textContent"),'late full payment message');
                  assert.match(lateMessage,/Paiement intégral requis/);
                  assert.equal(await evaluate("document.querySelector('.offer-checkout-dialog form').elements.count.value"),'1');
                  assert.equal(await balance(buyer),'300.00');
                  await extendOffer(target);
                }
                assert.deepEqual(errors,[]);
              });
            }finally{process.env.TIMED_OFFER_UPGRADES_ENABLED='false';}
          });
          await httpTest.test("desktop and mobile Chrome checkout, renewal, wallet and finance views", async () => {
            const annualId = await makeOffer("academic_year");
            await db.query("UPDATE offers SET title='Browser annual' WHERE id=$1", [annualId]);
            const historic = await makeOffer("monthly", "10.10");
            const duplicate = await makeOffer("monthly", "10.10");
            const testStudent = await user("browser-installment");
            const token = (id, role) => jwt.sign({ id, role, email: "synthetic@example.invalid" }, process.env.JWT_SECRET);
            await withTimedOfferBrowser(process.env.TIMED_QA_CHROME, "http://127.0.0.1:" + server.address().port,
              async ({ open, evaluate, until, errors, screenshot }) => {
                const studentToken = token(learner, "user");
                if (process.env.TIMED_QA_SCREENSHOTS) {
                  for (const width of [390, 768, 1440]) {
                    await open("/app/offers", studentToken, width);
                    await until(() => evaluate("document.querySelectorAll('.offer-card').length > 1"), "offers screenshot");
                    await screenshot(process.env.TIMED_QA_SCREENSHOTS + "-" + width + ".png");
                  }
                }
                for (const width of [320, 360, 375, 390, 430, 768, 1024, 1280, 1440, 1920]) {
                  await open("/app/offers", studentToken, width);
                  await until(() => evaluate("document.querySelector('.offer-card')"), "responsive catalog");
                  const layout = await evaluate(`(async () => {
                    const original = window.fetch;
                    const arabic = 'شرح تمارين طويلة في البرمجة والخوارزميات مع تصحيح الأمثلة خطوة بخطوة';
                    const cases = [
                      {id:'owned',title:'Offre déjà possédée',fixed_price:'180.00',access_mode:'monthly',
                       timed_sales_enabled:true,is_purchased:true,features:[{text:'Python',active:true}]},
                      {id:'featured',title:'عرض البرمجة المتقدم · Bac informatique',fixed_price:'440.25',
                       discount_percentage:'150.50',access_mode:'academic_year',timed_sales_enabled:true,
                       scheduled_checkout_enabled:true,upgrades_enabled:true,is_best_seller:true,installment_max:3,
                       academic_year_start:2026,access_cutoff_date:'2027-06-09',
                       features:Array.from({length:16},(_,i)=>({text:i===0?arabic:arabic+' · Révision Python '+i,active:i%2===0}))},
                      {id:'short',title:'Pro · Révision',fixed_price:'100.00',features:[{text:'Révision et exercices',active:false}]},
                      {id:'inactive',title:'Offre indisponible',fixed_price:'90.00',access_mode:'monthly',timed_sales_enabled:false},
                      {id:'purchase',title:'Offre disponible',fixed_price:'20.00',can_purchase:true,access_mode:'monthly',timed_sales_enabled:true},
                      {id:'renew',title:'Python mensuel',fixed_price:'60',can_purchase:true,can_renew:true,is_purchased:true,access_mode:'monthly',timed_sales_enabled:true},
                      {id:'annual-two',title:'Bac en deux paiements',fixed_price:'440',access_mode:'academic_year',timed_sales_enabled:true,scheduled_checkout_enabled:true,installment_max:2},
                      {id:'annual-one',title:'Bac paiement intégral',fixed_price:'440',access_mode:'academic_year',timed_sales_enabled:true,scheduled_checkout_enabled:true,installment_max:1,can_purchase:true}
                    ];
                    window.fetch = (url,...args) => url==='/api/offers' ?
                      Promise.resolve(new Response(JSON.stringify({offers:cases,userBalance:innerWidth===390?0:80}))) : original(url,...args);
                    try { await initOffers(); } finally { window.fetch=original; }
                    const cards=[...document.querySelectorAll('.offer-card')];
                    const features=cards[1].querySelector('.features-section');
                    const body=document.getElementById('main-section');
                    const action = cards.map(card=>card.querySelector('.acheter-btn').textContent.trim());
                    // Phones (carousel): the whole active offer and its purchase button must sit inside the
                    // viewport after every arrow step, without page scroll; only a long benefits list may
                    // scroll inside the card. Desktop: benefits are never clipped.
                    const phone = innerWidth <= 600;
                    const ctaInView = [];
                    for (let i = 0; i < cards.length; i++) {
                      if (phone && i > 0) {
                        document.getElementById('nav-next-btn').click();
                        await new Promise(resolve => setTimeout(resolve, 480));
                      }
                      const button = cards[i].querySelector('.acheter-btn').getBoundingClientRect();
                      const card = cards[i].getBoundingClientRect();
                      ctaInView.push(!phone || (button.top >= 0 && button.bottom <= innerHeight && button.height >= 44
                        && card.top >= 0 && card.bottom <= innerHeight && body.scrollTop === 0
                        && document.querySelector('[data-carousel-active]') === cards[i]));
                    }
                    return {
                      count:cards.length, allVisible:cards.every(card=>card.getBoundingClientRect().width>0),
                      horizontalOverflow:body.scrollWidth>body.clientWidth+1,
                      cardOverflow:cards.some(card=>card.scrollWidth>card.clientWidth+1),
                      featureCount:features.children.length,
                      featureScroll: phone ? getComputedStyle(features).overflowY === 'auto' : getComputedStyle(features).overflowY,
                      featureClipped: phone ? false : features.scrollHeight>features.clientHeight+1,
                      ctaInView: ctaInView.every(Boolean),
                      rtl:getComputedStyle(features.querySelector('.feature-text')).direction,
                      featured:cards.filter(card=>card.classList.contains('featured')).length,
                      badges:document.querySelectorAll('.discount-badge').length,
                      labels:action, disabled:cards.map(card=>card.querySelector('.acheter-btn').disabled),
                      terms: cards[1].querySelector('.annual-access-title').textContent === 'Abonnement annuel 2026/2027',
                      namesHidden: cards.every((card,index)=>!card.textContent.includes(cases[index].title)),
                      monthlyTerms: cards[4].textContent.includes('DT / mois') && cards[5].textContent.toLowerCase().includes('renouvellement manuel')
                    };
                  })()`);
                  assert.deepEqual(layout, {
                    count: 8, allVisible: true, horizontalOverflow: false, cardOverflow: false,
                    featureCount: 16, featureScroll: width <= 600 ? true : "visible", featureClipped: false, ctaInView: true, rtl: "rtl",
                    featured: 1, badges: 1,
                    labels: ["Déjà possédé", "Passer à cette offre", "Acheter", "Indisponible", "Acheter", "Renouvellement", "Choisir mon paiement", "Acheter"],
                    disabled: [true, false, false, true, false, false, false, false],
                    terms: true, namesHidden: true, monthlyTerms: true
                  }, "layout at " + width + "px");
                  await evaluate("document.querySelector('[data-offer-id=short] .acheter-btn').click()");
                  assert.equal(await evaluate("document.querySelector('[data-missing]').textContent"), width===390?"100.00 DT":"20.00 DT");
                  assert.equal(await evaluate(`(() => {
                    const d=document.querySelector('.deposit-checkout'), methods=d.querySelectorAll('[name=method]');
                    return [0,1,2].every(i=>{
                      methods[i].click();
                      return d.querySelectorAll('.account-card:not([hidden])').length===1 && d.scrollWidth<=d.clientWidth;
                    });
                  })()`), true);
                  if(width===390){
                    if(process.env.THEME_SHOTS)await screenshot(process.env.THEME_SHOTS+'-checkout.png');
                    const sent=await evaluate(`(async()=>{
                      const original=window.fetch, form=document.querySelector('.deposit-checkout form');
                      let sent;
                      window.fetch=async(url,options)=>{sent={url,...JSON.parse(options.body)};return new Response('{}')};
                      try {
                        const files=new DataTransfer();
                        files.items.add(new File(['test'],'proof.png',{type:'image/png'}));
                        form.querySelector('[type=file]').files=files.files;
                        await form.onsubmit(new Event('submit'));
                        return sent;
                      } finally {window.fetch=original}
                    })()`);
                    assert.equal(sent.url,'/api/user/transactions');
                    assert.equal(sent.amount,'100.00');
                    assert.equal(sent.payment_method,'Virement bancaire');
                    assert.match(sent.receipt_url,/^data:image\/png/);
                  }
                  await evaluate("document.querySelector('.deposit-checkout').close()");
                  if (process.env.TIMED_QA_SCREENSHOTS && [390, 1440].includes(width)) {
                    for (const [index, type] of [[4, 'monthly'], [1, 'annual'], [2, 'legacy']]) {
                      await evaluate(`document.querySelectorAll('.offer-card')[${index}].scrollIntoView({block:'start',behavior:'instant'})`);
                      await screenshot(process.env.TIMED_QA_SCREENSHOTS + '-' + type + '-' + width + '.png');
                    }
                  }
                }
                for (const [width, title, label] of [[1280, edit.title, "Renouvellement"], [390, "Browser annual", "Acheter"]]) {
                  const selectedId = width < 500 ? annualId : offerId;
                  const expected = await createOfferQuote(db, learner, selectedId);
                  await open("/app/offers", studentToken, width);
                  assert.equal(await evaluate("innerWidth"), width);
                  try {
                    await until(() => evaluate(`[...document.querySelectorAll('.offer-card')].some(c => c.dataset.offerId === ${JSON.stringify(selectedId)})`), title);
                  } catch (error) {
                    throw new Error(error.message + " | " + JSON.stringify(await evaluate(
                      "({text:document.querySelector('#offers-list')?.textContent.slice(0,250), js:typeof initOffers, urls:[...document.scripts].map(x=>x.src).filter(Boolean)})")) + " | " + errors.join(" | "));
                  }
                  const clicked = await evaluate(`(() => {
                    const cards = [...document.querySelectorAll('.offer-card')];
                    const index = cards.findIndex(c => c.dataset.offerId === ${JSON.stringify(selectedId)});
                    if (${width} < 500) for (let i=0; i<index; i++) document.getElementById('nav-next-btn').click();
                    const button = cards[index].querySelector('.acheter-btn');
                    if (button.disabled || !button.textContent.includes(${JSON.stringify(label)})) return false;
                    button.click();
                    return true;
                  })()`);
                  assert.equal(clicked, true);
                  if (width >= 500) {
                    await until(() => evaluate("document.querySelector('dialog [data-price]')?.textContent"), "renewal amount");
                    assert.equal(await evaluate("document.querySelector('dialog [data-price]').textContent"), expected.price + ' DT');
                    await evaluate("document.querySelector('dialog [data-wallet]').click()");
                  }
                  const confirmation = await until(() => evaluate("window.lastConfirmation || ''"), "checkout confirmation");
                  assert.match(confirmation, /Fin d’accès/);
                  assert.doesNotMatch(confirmation, /heure de Tunis/);
                  const formattedExpiry = new Intl.DateTimeFormat("fr-FR", {
                    timeZone: "Africa/Tunis", dateStyle: "long", timeStyle: "short"
                  }).format(new Date(expected.expires_at));
                  assert.ok(confirmation.includes(formattedExpiry));
                  assert.match(confirmation, width < 500 ? /Année scolaire.*jour\(s\).*inclus/s : /accès inclut son dernier jour/);
                  await until(async () => Number((await db.query(
                    "SELECT count(*) FROM offer_access_grants WHERE user_id=$1 AND offer_id=$2",
                    [learner, width < 500 ? annualId : offerId])).rows[0].count) === (width < 500 ? 1 : 2), "committed purchase");
                }
                const expiredId = await makeOffer("monthly");
                await db.query("UPDATE offers SET title='Browser expired' WHERE id=$1", [expiredId]);
                const old = await buyTimedOffer(db, learner, requestFor(expiredId, await createOfferQuote(db, learner, expiredId)));
                await db.query("UPDATE offer_access_grants SET starts_at=NOW()-interval '2 months', expires_at=NOW()-interval '1 month' WHERE id=$1", [old.grantId]);
                await open("/app/offers", studentToken, 390);
                const expiredButton = `[...document.querySelectorAll('.offer-card')].find(c=>c.dataset.offerId===${JSON.stringify(expiredId)})?.querySelector('button.acheter-btn')`;
                await until(() => evaluate(`Boolean(${expiredButton})`), "expired offer available");
                assert.match(await evaluate(`${expiredButton}.textContent`), /Acheter/);
                await evaluate(`${expiredButton}.click()`);
                await until(async () => await count("SELECT count(*) FROM offer_access_grants WHERE user_id=$1 AND offer_id=$2", [learner, expiredId]) === 2, "purchase after expiry");
                await db.query("UPDATE offer_access_grants SET expires_at=NOW()+interval '2 days' WHERE user_id=$1 AND offer_id=$2", [learner, annualId]);
                await Promise.all([sendOfferExpiryReminders(db), sendOfferExpiryReminders(db)]);
                await open("/app/paiement", studentToken, 390);
                await until(() => evaluate("document.querySelector('#offer-purchases-list')?.textContent.includes('Browser annual')"), "mobile wallet history");
                await evaluate("document.querySelector('.notification-icon').click()");
                await until(() => evaluate("document.querySelector('#notificationEventsList')?.textContent.includes('Browser annual')"), "expiry reminder in student UI");
                assert.equal(await evaluate("[...document.querySelectorAll('[data-notification-title]')].filter(e=>e.textContent.includes('Browser annual')).length"), 1);
                for (const width of [1280, 390]) {
                  await open("/admin/pages/overview.html", token(admin, "admin"), width);
                  // The planning dashboard now shows monthly forecasts. Wallet funding remains in overview-stats.
                  await until(() => evaluate("document.querySelectorAll('#planning-months .planning-month').length === 2"), "admin finance");
                  assert.match(await evaluate("document.querySelector('#planning-months').textContent"), /Renouvellements estimés/);
                  const stats = await evaluate("fetch('/api/admin/overview-stats').then(r=>r.json())");
                  assert.equal(stats.wallet_funding, '7.50');
                  assert.match(stats.installment_outstanding, /^\d+\.\d{2}$/);
                }
                await open("/admin/pages/students.html", token(admin, "admin"), 390);
                await evaluate(`void openStudentDetailsModal(${JSON.stringify(testStudent)})`);
                const picker = "document.querySelector('[data-offer-picker]')";
                const paymentForm = "document.querySelector('#studentDetailsContent .sd-offer-form form')";
                async function chooseOffer(id) {
                  await until(() => evaluate("Boolean(" + picker + ")"), "offer picker");
                  await evaluate(`(() => { const p=${picker}; p.value=${JSON.stringify(id)}; p.dispatchEvent(new Event('change')); })()`);
                  await until(() => evaluate("Boolean(" + paymentForm + ")"), "offer payment form");
                }
                await chooseOffer(historic);
                assert.equal(await count("SELECT count(*) FROM offer_installment_arrangements WHERE user_id=$1", [testStudent]), 0, "choosing an offer saves nothing");
                assert.equal(await count("SELECT count(*) FROM offer_access_grants WHERE user_id=$1", [testStudent]), 0);
                async function enterPayment() {
                  await evaluate(`(() => {
                    const f=${paymentForm};
                    Object.assign(f.elements.amount,{value:'10.10'});
                    f.elements.source.value='external';
                    f.elements.externalConfirmed.checked=true;
                    f.elements.paidOn.value='2024-01-30';
                    f.elements.coverageStart.value='2024-01-31';
                    f.elements.receiptReference.value='browser-fixture-receipt';
                    f.elements.nextDueDate.value='2024-02-15';
                    f.requestSubmit();
                  })()`);
                }
                await enterPayment();
                await until(() => evaluate("document.querySelector('#studentDetailsContent').textContent.includes('browser-fixture-receipt')"), "historical receipt");
                assert.match(await evaluate("document.querySelector('#studentDetailsContent').textContent"), /En retard/);
                await chooseOffer(duplicate);
                await enterPayment();
                await until(() => evaluate("document.querySelector('#studentDetailsStatus').textContent.includes('référence de paiement a déjà été enregistrée')"), "duplicate receipt validation");
                await evaluate(`openStudentDetailsModal(${JSON.stringify(testStudent)}).then(() => true)`);
                assert.equal(await evaluate("document.querySelectorAll('[data-arrangement]').length"), 1, "an unfinished draft is never listed");
                const reversal = "document.querySelector('[data-reversal]')";
                assert.equal(await evaluate(`(() => { const f=${reversal}; f.hidden=false; f.elements.reason.value='150'; f.elements.reason.dispatchEvent(new Event('input')); return f.checkValidity(); })()`), false, "an amount is not a reason");
                await evaluate(`(() => { const f=${reversal}; f.elements.reason.value='Synthetic reversal'; f.elements.reason.dispatchEvent(new Event('input')); f.requestSubmit(); })()`);
                await until(() => evaluate("document.querySelector('#studentDetailsContent').textContent.includes('Paiement annulé : Synthetic reversal')"), "audited reversal");
                assert.equal(await balance(testStudent), "300.00");
                await open("/admin/pages/students.html", token(admin, "admin"), 1280);
                await evaluate(`void openStudentDetailsModal(${JSON.stringify(testStudent)})`);
                await until(() => evaluate("document.querySelector('#studentDetailsContent').textContent.includes('Paiement annulé')"), "desktop reversal history");
                process.env.TIMED_OFFER_SALES_ENABLED = "false";
                try {
                  await open("/app/offers", studentToken, 390);
                  await until(() => evaluate(`Boolean(${expiredButton})`), "disabled sale card");
                  assert.equal(await evaluate(`${expiredButton}.disabled`), true);
                  assert.match(await evaluate(`${expiredButton}.textContent`), /Indisponible/);
                } finally {
                  process.env.TIMED_OFFER_SALES_ENABLED = "true";
                }
                assert.deepEqual(errors, []);
                await evaluate(`(() => {
                  const original = window.fetch;
                  window.fetch = (url, ...args) => url === '/api/offers' ? new Promise(resolve => {
                    window.finishOfferFailure = () => {
                      window.fetch = original;
                      resolve(new Response('{}', {status:503}));
                    };
                  }) : original(url, ...args);
                  void initOffers();
                })()`);
                assert.match(await evaluate("document.querySelector('#offers-list').textContent"), /Chargement/);
                await evaluate("window.finishOfferFailure()");
                await until(() => evaluate("document.querySelector('#offers-list .error-message')?.textContent.includes('Réessayer')"), "catalog retry");
                await evaluate("document.querySelector('#offers-list .error-message button').click()");
                await until(() => evaluate(`Boolean(${expiredButton})`), "offer catalog recovered");
                assert.equal(errors.length, 1);
                assert.match(errors[0], /Error loading offers.*HTTP 503/);

                const upgradeTarget = await makeOffer("academic_year");
                await extendOffer(upgradeTarget);
                const upgradeStudent = await user("browser-upgrade-student");
                const ordinaryStudent = await user("browser-ordinary-student");
                await db.query(`WITH clock AS (SELECT (now() AT TIME ZONE 'Africa/Tunis')::date AS today)
                  UPDATE offers SET title='Browser upgrade target',fixed_price=440,features=$2,
                    access_cutoff_date=clock.today+180,academic_year_start=
                      EXTRACT(YEAR FROM clock.today+180)::int-(EXTRACT(MONTH FROM clock.today+180)<9)::int
                  FROM clock WHERE id=$1`, [upgradeTarget, JSON.stringify(["<b>Libellé synthétique</b>"])]);
                await db.query("INSERT INTO payments(user_id,offer_id,amount,status) VALUES($1,$2,180,'wallet_completed')", [upgradeStudent, legacy]);
                process.env.TIMED_OFFER_UPGRADES_ENABLED = "true";
                try {
                  await open("/admin/pages/offers.html", token(admin, "admin"), 1280);
                  await until(() => evaluate(`typeof allOffers !== 'undefined' && allOffers.some(offer=>offer.id===${JSON.stringify(upgradeTarget)})`), "offer editor list");
                  await evaluate(`editOffer(${JSON.stringify(upgradeTarget)})`);
                  await until(() => evaluate("document.querySelector('#upgrade-policy')?.hidden === false"), "upgrade configuration");
                  await evaluate(`(() => {
                    const max=document.querySelector('#upgrade-max');
                    max.value='3';max.dispatchEvent(new Event('change'));
                    const enabled=document.querySelector('#upgrade-enabled');
                    enabled.checked=true;enabled.dispatchEvent(new Event('change'));
                    const legacy=[...document.querySelectorAll('#upgrade-source-rules label')].find(e=>e.textContent.trim()==='Legacy');
                    legacy.querySelector('input').checked=true;
                    document.querySelector('#save-upgrade-policy').click();
                  })()`);
                  await until(() => evaluate("document.querySelector('#upgrade-policy-status').textContent.includes('Règles enregistrées')"), "saved upgrade configuration");
                  for (const [id, width, useCredit] of [[upgradeStudent, 390, true], [ordinaryStudent, 1280, false]]) {
                    await open("/app/offers", token(id, "user"), width);
                    const selector = `[...document.querySelectorAll('.offer-card')].find(c=>c.dataset.offerId===${JSON.stringify(upgradeTarget)})?.querySelector('[data-scheduled-index]')`;
                    await until(() => evaluate(`Boolean(${selector})`), "scheduled checkout button");
                    assert.equal(await evaluate(`${selector}.closest('.purchase-section').querySelectorAll('button').length`), 1);
                    assert.equal(await evaluate(`${selector}.closest('.offer-card').querySelector('.feature-text').textContent`), "<b>Libellé synthétique</b>");
                    await evaluate(`${selector}.click()`);
                    assert.equal(await evaluate(`(() => {
                      const box = document.querySelector('.offer-checkout-dialog').getBoundingClientRect();
                      return box.left > 0 && box.top > 0 && Math.abs(box.left + box.width / 2 - innerWidth / 2) < 2;
                    })()`), true);
                    if (useCredit) await until(() => evaluate("document.querySelector('dialog [name=source]')?.options.length > 1"), "eligible credit option");
                    await evaluate(`(() => {
                      const f=document.querySelector('dialog form');
                      if (${useCredit}) f.elements.source.value=${JSON.stringify(legacy)};
                      f.elements.count.value='3';f.requestSubmit();
                    })()`);
                    const quote = await until(() => evaluate("document.querySelector('dialog [data-quote]')?.textContent"), "upgrade quote");
                    assert.match(quote, useCredit ? /Crédit : 180.00 DT.*À payer maintenant : 0.00 DT.*113.34 DT/s : /Crédit : 0.00 DT.*146.67 DT/s);
                    const expectedPlan=await quoteOfferUpgrade(db,id,{targetId:upgradeTarget,sourceId:useCredit?legacy:null,count:3});
                    const formatDay=new Intl.DateTimeFormat('fr-FR',{timeZone:'UTC',dateStyle:'long'});
                    for(const row of expectedPlan.schedule){if(row.remaining!=='0.00')assert.ok(quote.includes(formatDay.format(new Date(row.dueDate+'T00:00:00Z'))));}
                    assert.match(quote,/Dernier jour inclus.*Fin d’accès.*00:00.*Accès restant/s);
                    assert.ok(quote.includes('Accès restant : environ '+Math.floor(expectedPlan.remainingMinutes/1440)+' j'));
                    assert.doesNotMatch(quote,/heure de Tunis/);
                    assert.equal(await count("SELECT count(*) FROM offer_access_grants WHERE user_id=$1", [id]), 0);
                    await evaluate("document.querySelector('dialog form').requestSubmit()");
                    await until(async () => await count("SELECT count(*) FROM offer_access_grants WHERE user_id=$1", [id]) === 1, "confirmed scheduled grant");
                    assert.equal(await balance(id), useCredit ? "300.00" : "153.33");
                    if (!useCredit) {
                      await open("/app/paiement", token(id, "user"), width);
                      const pay = "[...document.querySelectorAll('#offer-purchases-list button')].find(b=>b.textContent.includes('146.67 DT'))";
                      await until(() => evaluate(`Boolean(${pay})`), "next wallet installment");
                      await evaluate(`${pay}.click()`);
                      assert.equal(await balance(id), "153.33", "nothing is paid before confirming");
                      await evaluate("document.querySelector('[data-confirm-pay]').click()");
                      await until(async () => (await balance(id)) === "6.66", "wallet installment debit");
                    }
                  }
                  assert.equal(errors.length, 1, errors.join("\n"));
                } finally {
                  process.env.TIMED_OFFER_UPGRADES_ENABLED = "false";
                }
              });
          });
        }
        await httpTest.test("receipt approval buys the selected offer once and rolls back changed terms", async () => {
          const { insertDepositRequest } = await import("../services/deposit-requests.js");
          const buyer = await user("receipt-buyer");
          const target = await makeOffer("monthly");
          await db.query("UPDATE users SET balance=5 WHERE id=$1",[buyer]);
          const quote = await createOfferQuote(db,buyer,target);
          const request = (checkout, amount) => insertDepositRequest(db,buyer,{
            amount, reference:randomUUID(), method:"D17", description:"Receipt test", checkout
          },"synthetic-receipt");
          const approve = tx => call("/api/admin/payments/"+tx.id+"/confirm",{id:admin,role:"admin",body:{}});
          await assert.rejects(request({offerId:target,due:quote.price,quote:quote.quote},"20.10"),{status:409});
          const tx = await request({offerId:target,due:quote.price,quote:quote.quote},"25.10");
          const card = async () => (await (await call("/api/offers",{id:buyer})).json()).offers.find(item=>item.id===target);
          assert.equal((await card()).receipt_pending,true);
          const planning = await call("/api/admin/overview-planning",{id:admin,role:"admin"});
          assert.equal(planning.status,200);
          const listing = await call("/api/admin/payments",{id:admin,role:"admin"});
          assert.equal(listing.status,200);
          assert.match(await listing.text(),/Synthetic timed/);
          const mismatch = await call("/api/admin/payments/"+tx.id+"/confirm",{id:admin,role:"admin",body:{amount:"25.00"}});
          assert.equal(mismatch.status,409);
          assert.equal(await balance(buyer),"5.00");
          await db.query("UPDATE offers SET fixed_price=35 WHERE id=$1",[target]);
          const refused = await approve(tx);
          assert.equal(refused.status,409);
          assert.match((await refused.json()).error,/prix.*30\.10 DT.*35\.00 DT.*toujours en attente/);
          assert.equal(await balance(buyer),"5.00");
          await db.query("UPDATE offers SET fixed_price=30.10 WHERE id=$1",[target]);
          const responses = await Promise.all([approve(tx),approve(tx)]);
          assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
          assert.equal(await balance(buyer),"0.00");
          assert.equal(await count("SELECT count(*) FROM offer_access_grants WHERE user_id=$1 AND offer_id=$2",[buyer,target]),1);
          assert.equal((await card()).receipt_pending,false);
          assert.equal((await card()).is_purchased,true);
          const renewal = await createOfferQuote(db,buyer,target);
          const another = await request({offerId:target,due:renewal.price,quote:renewal.quote,renew:true,start:renewal.starts_at.toISOString()},"30.10");
          assert.equal((await approve(another)).status,200);
          assert.equal(await count("SELECT count(*) FROM offer_access_grants WHERE user_id=$1 AND offer_id=$2",[buyer,target]),2);
          process.env.TIMED_OFFER_UPGRADES_ENABLED = "true";
          try {
            const plan = await makeOffer("academic_year", "10.10");
            await extendOffer(plan);
            await db.query("UPDATE offers SET installment_max=2,installment_due_offsets=ARRAY[30]::integer[] WHERE id=$1",[plan]);
            const scheduled = await quoteOfferUpgrade(db,buyer,{targetId:plan,count:2});
            const deposit = await request({offerId:plan,due:scheduled.dueNow,quote:scheduled.quote},scheduled.dueNow);
            assert.equal((await approve(deposit)).status,200);
            assert.equal(await count("SELECT count(*) FROM offer_installment_arrangements WHERE user_id=$1 AND offer_id=$2",[buyer,plan]),1);
            assert.equal(await balance(buyer),"0.00");
            // Receipt sent yesterday, approved today: only the database clock is moved, the code under test is untouched.
            const late = await user("receipt-late");
            const oneDayAgo = sql => typeof sql === "string" ? sql.replace(/clock_timestamp\(\)|\bNOW\(\)/g, "($&-interval '1 day')") : sql;
            const yesterday = { connect: async () => {
              const client = await db.connect();
              return { query: (sql, values) => client.query(oneDayAgo(sql), values), release: () => client.release() };
            } };
            await db.query("UPDATE users SET balance=0 WHERE id=$1",[late]);
            for (const parts of [1,2]) {
              const later = await makeOffer("academic_year", "10.10");
              await extendOffer(later);
              await db.query("UPDATE offers SET installment_max=2,installment_due_offsets=ARRAY[30]::integer[] WHERE id=$1",[later]);
              const old = await quoteOfferUpgrade(yesterday,late,{targetId:later,count:parts});
              const sent = await insertDepositRequest(yesterday,late,{ amount:old.dueNow, reference:randomUUID(), method:"D17", description:"Receipt test",
                checkout:{offerId:later,due:old.dueNow,quote:old.quote} },"synthetic-receipt");
              // A real change is still refused, with nothing charged.
              await db.query("UPDATE offers SET fixed_price=40 WHERE id=$1",[later]);
              assert.equal((await approve(sent)).status,409);
              assert.equal(await balance(late),"0.00");
              await db.query("UPDATE offers SET fixed_price=$2 WHERE id=$1",[later,old.price]);
              const approved = await approve(sent);
              assert.equal(approved.status,200,parts+" payment(s): "+JSON.stringify(await approved.clone().json()));
              assert.equal(await balance(late),"0.00");
              const { rows: dates } = await db.query(`SELECT s.due_date::text FROM offer_installment_schedule s JOIN offer_installment_arrangements a ON a.id=s.arrangement_id
                WHERE a.user_id=$1 AND a.offer_id=$2 ORDER BY s.position`,[late,later]);
              assert.deepEqual(dates.map(row=>row.due_date),old.schedule.map(row=>row.dueDate),"the dates the student agreed to");
              assert.equal((await approve(sent)).status,409,"never twice");
            }
          } finally { process.env.TIMED_OFFER_UPGRADES_ENABLED = "false"; }
          // A month starts when the admin confirms, not when the receipt was sent (database clock moved back three days for the student).
          {
            const { nextMonthlyDate } = await import("../services/timed-offers.js");
            const student = await user("receipt-month");
            await db.query("UPDATE users SET balance=0 WHERE id=$1",[student]);
            const monthly = await makeOffer("monthly");
            const back = sql => typeof sql === "string" ? sql.replace(/clock_timestamp\(\)|\bNOW\(\)/g, "($&-interval '3 days')") : sql;
            const earlier = { connect: async () => {
              const client = await db.connect();
              return { query: (sql, values) => client.query(back(sql), values), release: () => client.release() };
            } };
            const send = async renew => {
              const q = await createOfferQuote(earlier,student,monthly);
              return insertDepositRequest(earlier,student,{ amount:"30.10", reference:randomUUID(), method:"D17", description:"Receipt test",
                checkout:{offerId:monthly,due:"30.10",quote:q.quote,...(renew&&{renew:true,start:q.starts_at.toISOString()})} },"synthetic-receipt");
            };
            const latest = async () => (await db.query(`SELECT id,starts_at>now()-interval '1 minute' AND starts_at<=now() AS starts_now,
              (now() AT TIME ZONE 'Africa/Tunis')::date::text AS today,(expires_at AT TIME ZONE 'Africa/Tunis')::date::text AS ends
              FROM offer_access_grants WHERE user_id=$1 AND offer_id=$2 ORDER BY granted_at DESC,starts_at DESC LIMIT 1`,[student,monthly])).rows[0];
            assert.equal((await approve(await send(false))).status,200);
            const first = await latest();
            assert.equal(first.starts_now,true,"starts at confirmation");
            assert.equal(first.ends,nextMonthlyDate(first.today,Number(first.today.slice(-2))),"a full month from confirmation");
            // Renewal asked during the 5 extra days, confirmed after they ended.
            await db.query("UPDATE offer_access_grants SET starts_at=now()-interval '36 days',expires_at=now()-interval '6 days' WHERE id=$1",[first.id]);
            const renewal = await approve(await send(true));
            assert.equal(renewal.status,200,JSON.stringify(await renewal.clone().json()));
            const second = await latest();
            assert.notEqual(second.id,first.id);
            assert.equal(second.starts_now,true,"a late renewal starts at confirmation");
            assert.equal(second.ends,first.ends);
            assert.equal(await balance(student),"0.00");
          }
          // End of a monthly offer: 5 extra days, three reminders, and a renewal that continues from the old end date.
          {
            const { nextMonthlyDate } = await import("../services/timed-offers.js");
            const student = await user("renewal-grace");
            const monthly = await makeOffer("monthly");
            await db.query("UPDATE offers SET title='معاك في الانفورماتيك' WHERE id=$1",[monthly]);
            const mails = [];
            setRenewalEmailSender(async (mail, key) => { mails.push({ ...mail, key }); });
            const first = await buyTimedOffer(db,student,requestFor(monthly,await createOfferQuote(db,student,monthly)));
            // The month ended `days` days ago, at midnight in Tunis (negative: still running).
            const endedSince = days => db.query(`UPDATE offer_access_grants SET monthly_boundary_month=NULL,
              starts_at=((now() AT TIME ZONE 'Africa/Tunis')::date-$2::int-30)::timestamp AT TIME ZONE 'Africa/Tunis',
              expires_at=((now() AT TIME ZONE 'Africa/Tunis')::date-$2::int)::timestamp AT TIME ZONE 'Africa/Tunis' WHERE id=$1`,[first.grantId,days]);
            const popup = async () => (await (await call("/api/offers/renewal",{id:student})).json()).renewal;
            const listed = async () => (await (await call("/api/offers",{id:student})).json()).offers.find(item=>item.id===monthly);
            const mine = () => mails.filter(mail=>mail.to==="renewal-grace@example.invalid");
            const notified = () => count("SELECT count(*) FROM notifications WHERE user_id=$1",[student]);
            const run = () => Promise.all([sendOfferExpiryReminders(db),sendOfferExpiryReminders(db)]);
            assert.equal((await call("/api/offers/renewal")).status,401);
            await run();
            assert.equal(mine().length,0,"nothing in the middle of the month");
            await endedSince(-2); await run(); await run();
            assert.match(mine()[0].subject,/^Ton offre se termine bientôt : معاك/);
            assert.equal(await popup(),null,"no pop-up before the end");
            await endedSince(0); await run(); await run();
            assert.match(mine()[1].subject,/^Ton offre est terminée/);
            assert.ok(mine()[1].html.includes("/app/offers?offer="+monthly+"&amp;renew=1"));
            assert.equal(await access(student),true,"first extra day");
            assert.equal((await popup()).daysLeft,5);
            assert.equal((await listed()).can_renew,true);
            await endedSince(4); await run(); await run();
            assert.match(mine()[2].subject,/^Dernier jour pour renouveler/);
            assert.equal(await access(student),true,"last extra day");
            assert.equal((await popup()).daysLeft,1);
            assert.equal(mine().length,3,"one e-mail per step");
            assert.equal(new Set(mine().map(mail=>mail.key)).size,3);
            assert.equal(await notified(),3,"one notification per step");
            await endedSince(5);
            assert.equal(await access(student),false,"closed after 5 days");
            assert.equal(await popup(),null);
            assert.equal((await listed()).is_purchased,false,"can still buy again");
            // A failed e-mail is sent again by the next run.
            await endedSince(2);
            await db.query("DELETE FROM offer_renewal_reminders WHERE grant_id=$1",[first.grantId]);
            setRenewalEmailSender(async () => { throw new Error("synthetic"); });
            await sendOfferExpiryReminders(db);
            setRenewalEmailSender(async (mail, key) => { mails.push({ ...mail, key }); });
            await sendOfferExpiryReminders(db); await sendOfferExpiryReminders(db);
            assert.equal(mine().length,4);
            if (process.env.TIMED_QA_CHROME) {
              const shots = process.env.RENEWAL_SHOTS;
              const token = jwt.sign({id:student,role:"user",email:"synthetic@example.invalid"},process.env.JWT_SECRET);
              await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,"http://127.0.0.1:"+server.address().port,async({open,evaluate,until,screenshot})=>{
                const shown = "Boolean(document.querySelector('.offer-renewal[open]'))";
                for (const [days,left,width] of [[2,3,390],[4,1,1280]]) {
                  await endedSince(days);
                  await open("/dashboard",token,width);
                  await evaluate("document.querySelectorAll('dialog[open]:not(.offer-renewal)').forEach(d=>d.close());localStorage.clear()");
                  await open("/dashboard",token,width);
                  await evaluate("document.querySelectorAll('dialog[open]:not(.offer-renewal)').forEach(d=>d.close())");
                  await until(()=>evaluate(shown),"renewal pop-up "+left);
                  assert.equal(await evaluate("document.querySelectorAll('.offer-renewal__days i:not(.is-past)').length"),left);
                  assert.equal(await evaluate("document.querySelector('.offer-renewal').scrollWidth<=document.querySelector('.offer-renewal').clientWidth"),true);
                  if (shots) await screenshot(shots+"/renewal-"+width+".png");
                }
                assert.equal(await evaluate("document.querySelector('[data-renew]').getAttribute('href')"),"/app/offers?offer="+monthly+"&renew=1");
                await evaluate("document.querySelector('.offer-renewal__later').click()");
                assert.equal(await evaluate(shown),false);
                await open("/dashboard",token,1280);
                await new Promise(resolve=>setTimeout(resolve,2000));
                assert.equal(await evaluate(shown),false,"once a day");
                await evaluate("void(location.href='/app/offers?offer="+monthly+"&renew=1')");
                await until(()=>evaluate("document.querySelector('.deposit-checkout[open] [data-price]')?.textContent==='30.10 DT'"),"payment window opened directly");
                assert.match(await evaluate("document.querySelector('.deposit-checkout').textContent"),/Renouvellement mensuel/);
                assert.equal(await evaluate("location.search.includes('renew')"),false,"a refresh does not reopen it");
                if (shots) await screenshot(shots+"/renewal-payment.png");
              });
            }
            // Receipt waiting: no more reminders, and the pop-up says so. Confirmed on extra day 3: counts from the old end date.
            await endedSince(2);
            await db.query("UPDATE users SET balance=0 WHERE id=$1",[student]);
            const q = await createOfferQuote(db,student,monthly);
            const sent = await insertDepositRequest(db,student,{ amount:"30.10", reference:randomUUID(), method:"D17", description:"Receipt test",
              checkout:{offerId:monthly,due:"30.10",quote:q.quote,renew:true,start:q.starts_at.toISOString()} },"synthetic-receipt");
            await db.query("DELETE FROM offer_renewal_reminders WHERE grant_id=$1",[first.grantId]);
            await run();
            assert.equal(mine().length,4,"no reminder while the receipt waits");
            assert.equal((await popup()).receiptPending,true);
            assert.equal((await approve(sent)).status,200);
            const { rows: periods } = await db.query(`SELECT id,starts_at,expires_at,(starts_at AT TIME ZONE 'Africa/Tunis')::date::text AS first_day,
              (expires_at AT TIME ZONE 'Africa/Tunis')::date::text AS ends FROM offer_access_grants WHERE user_id=$1 AND offer_id=$2 ORDER BY starts_at`,[student,monthly]);
            assert.equal(periods.length,2);
            assert.equal(periods[1].starts_at.getTime(),periods[0].expires_at.getTime(),"no gap and no free day");
            assert.equal(periods[1].ends,nextMonthlyDate(periods[1].first_day,Number((await db.query("SELECT monthly_anchor_day AS d FROM offer_access_grants WHERE id=$1",[first.grantId])).rows[0].d)));
            assert.equal(await popup(),null,"renewed: finished");
            await run();
            assert.equal(mine().length,4);
            // A revoked renewal does not reopen the extra days of the month before.
            await db.query("UPDATE offer_access_grants SET revoked_at=now() WHERE id=$1",[periods[1].id]);
            assert.equal(await access(student),false);
            setRenewalEmailSender(null);
          }
          // Same price, but a course was added since the request: the admin accepts exactly the content shown.
          const added = (await db.query("INSERT INTO courses(title) VALUES('Cours ajouté') RETURNING id")).rows[0].id;
          const extra = (await db.query("INSERT INTO courses(title) VALUES('Autre cours') RETURNING id")).rows[0].id;
          for (const kind of ["monthly","legacy"]) {
            const student = await user("receipt-content-"+kind);
            await db.query("UPDATE users SET balance=0 WHERE id=$1",[student]);
            const changing = kind === "monthly" ? await makeOffer("monthly")
              : (await db.query("INSERT INTO offers(title,fixed_price) VALUES('Classic content',30.10) RETURNING id")).rows[0].id;
            if (kind === "legacy") await db.query("INSERT INTO offer_courses(offer_id,course_id) VALUES($1,$2)",[changing,course]);
            const q = kind === "monthly" ? (await createOfferQuote(db,student,changing)).quote : undefined;
            const sent = await insertDepositRequest(db,student,{ amount:"30.10", reference:randomUUID(), method:"D17", description:"Receipt test",
              checkout:{offerId:changing,due:"30.10",quote:q} },"synthetic-receipt");
            const confirmWith = async body => { const r = await call("/api/admin/payments/"+sent.id+"/confirm",{id:admin,role:"admin",body}); return { status:r.status, ...await r.json() }; };
            await db.query("INSERT INTO offer_courses(offer_id,course_id) VALUES($1,$2)",[changing,added]);
            const asked = await confirmWith({});
            assert.equal(asked.status,409);
            assert.deepEqual(asked.offerChange.courses,["Cours ajouté","Synthetic"]);
            assert.equal((await confirmWith({acceptedContent:"true"})).status,409,"only the exact version shown");
            await db.query("INSERT INTO offer_courses(offer_id,course_id) VALUES($1,$2)",[changing,extra]);
            const moved = await confirmWith({acceptedContent:asked.offerChange.version});
            assert.equal(moved.status,409,"changed again after the question");
            await db.query("UPDATE offers SET fixed_price=35 WHERE id=$1",[changing]);
            const dearer = await confirmWith({acceptedContent:moved.offerChange.version});
            assert.equal(dearer.status,409); assert.equal(dearer.offerChange,undefined,"never for another price");
            assert.equal(await balance(student),"0.00");
            assert.equal(await count("SELECT count(*) FROM payments WHERE user_id=$1",[student]),0);
            await db.query("UPDATE offers SET fixed_price=30.10 WHERE id=$1",[changing]);
            if (kind === "monthly" && process.env.TIMED_QA_CHROME) {
              await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,"http://127.0.0.1:"+server.address().port,async({open,evaluate,until,errors})=>{
                await open("/admin/pages/payments.html",jwt.sign({id:admin,role:"admin",email:"synthetic@example.invalid"},process.env.JWT_SECRET),1280);
                await until(()=>evaluate("typeof currentPayments!=='undefined'&&currentPayments.length>0"),"payments");
                await evaluate("window.asked=[];window.told=[];window.confirm=t=>{asked.push(t);return asked.length!==2};window.alert=t=>told.push(t)");
                await evaluate("confirmPayment("+JSON.stringify(sent.id)+")");
                assert.deepEqual(await evaluate("told"),[],"cancelling the question confirms nothing");
                assert.equal(await balance(student),"0.00");
                await evaluate("confirmPayment("+JSON.stringify(sent.id)+")");
                const texts = await evaluate("asked");
                assert.equal(texts.length,4);
                assert.match(texts[3],/prix est le même \(30\.10 DT\)[\s\S]*• Autre cours\n• Cours ajouté\n• Synthetic\nAccès : 1 mois/);
                assert.match((await evaluate("told"))[0],/Offre activée/);
                assert.deepEqual(errors,[]);
              });
            } else assert.equal((await confirmWith({acceptedContent:moved.offerChange.version})).status,200);
            assert.equal(await balance(student),"0.00","exactly the amount of the receipt");
            assert.equal(await count("SELECT count(*) FROM payments WHERE user_id=$1 AND amount=30.10",[student]),1);
            assert.equal(await count("SELECT count(*) FROM enrollments WHERE user_id=$1",[student]),3,"current courses");
            assert.equal(await count("SELECT count(*) FROM admin_audit_log WHERE target_user_id=$1 AND action='receipt.accept_changed_offer'",[student]),1);
            assert.equal((await confirmWith({acceptedContent:moved.offerChange.version})).status,409,"never twice");
          }
          const normal = await request(null,"3.00");
          assert.equal((await approve(normal)).status,200);
          assert.equal(await balance(buyer),"3.00");
          const classic = await request({offerId:legacy,due:"10.00"},"7.00");
          assert.equal((await approve(classic)).status,200);
          assert.equal(await balance(buyer),"0.00");
          assert.equal(await count("SELECT count(*) FROM payments WHERE user_id=$1 AND offer_id=$2",[buyer,legacy]),1);
        });
      } finally {
        const closed = once(server, "close");
        server.close();
        server.closeAllConnections();
        await closed;
      }
    });

    await t.test("upgrades preserve provenance, debt, access and cash accounting", async () => {
      const buyer = await user("upgrade-student");
      const partialBuyer = await user("partial-upgrade-student");
      const historicalBuyer = await user("expired-source-student");
      const competingBuyer = await user("concurrent-credit-student");
      const target = await makeOffer("academic_year");
      const otherTarget = await makeOffer("academic_year");
      await extendOffer(target);await extendOffer(otherTarget);
      const partial = await makeOffer("academic_year", "10.10");
      const historic = await makeOffer("academic_year");
      const monthlySource = await makeOffer("monthly");
      await db.query("UPDATE offers SET fixed_price=440 WHERE id=ANY($1::uuid[])", [[target, otherTarget]]);
      await db.query("UPDATE offers SET fixed_price=180 WHERE id=$1", [partial]);
      await db.query("UPDATE offers SET fixed_price=300 WHERE id=$1", [historic]);
      const settings = { maximum: 3, offsets: [null, null], enabled: true,
        rules: [{ sourceId: legacy, allowPartial: false }, { sourceId: partial, allowPartial: true },
          { sourceId: historic, allowPartial: false }] };
      await saveUpgradePolicy(db, target, settings);
      await saveUpgradePolicy(db, otherTarget, settings);
      await assert.rejects(saveUpgradePolicy(db, target, { ...settings, rules: [{ sourceId: monthlySource, allowPartial: true }] }), { status: 400 });
      await assert.rejects(db.query("INSERT INTO offer_upgrade_rules(source_offer_id,target_offer_id) VALUES($1,$2)", [monthlySource, target]), { code: "23514" });
      await db.query("INSERT INTO payments(user_id,offer_id,amount,status) VALUES($1,$2,180,'wallet_completed')", [buyer, legacy]);
      const request = (q, accepted = false) => ({ quote: q.quote, requestId: q.requestId, acceptSourceDebt: accepted });
      process.env.TIMED_OFFER_UPGRADES_ENABLED = "false";
      await assert.rejects(quoteOfferUpgrade(db, buyer, { sourceId: legacy, targetId: target, count: 3 }), { status: 503 });
      process.env.TIMED_OFFER_UPGRADES_ENABLED = "true";
      try {
        await assert.rejects(quoteOfferUpgrade(db, admin, { sourceId: legacy, targetId: target, count: 3 }),
          { status: 403, message: /compte étudiant/ });
        await assert.rejects(quoteOfferUpgrade(db, randomUUID(), { sourceId: legacy, targetId: target, count: 3 }),
          { status: 404, message: /Compte étudiant introuvable/ });
        await db.query("INSERT INTO payments(user_id,offer_id,amount,status) VALUES($1,$2,180,'wallet_completed')", [competingBuyer, legacy]);
        const competingQuotes = await Promise.all([target, otherTarget].map(targetId =>
          quoteOfferUpgrade(db, competingBuyer, { sourceId: legacy, targetId, count: 3 })));
        const contenders = await Promise.allSettled(competingQuotes.map(q => confirmOfferUpgrade(db, competingBuyer, request(q))));
        assert.equal(contenders.filter(result => result.status === "fulfilled").length, 1);
        assert.equal(contenders.find(result => result.status === "rejected").reason.status, 409);
        assert.equal(await count("SELECT count(*) FROM offer_access_grants WHERE user_id=$1", [competingBuyer]), 1);
        assert.equal(await count("SELECT count(*) FROM transactions WHERE user_id=$1", [competingBuyer]), 0);

        const q180 = await quoteOfferUpgrade(db, buyer, { sourceId: legacy, targetId: target, count: 3 });
        const competing = await quoteOfferUpgrade(db, buyer, { sourceId: legacy, targetId: target, count: 3 });
        assert.equal(q180.dueNow, "0.00");
        const duplicates = await Promise.all([1, 2].map(() => confirmOfferUpgrade(db, buyer, request(q180))));
        assert.equal(duplicates[0].grantId, duplicates[1].grantId);
        await assert.rejects(confirmOfferUpgrade(db, buyer, request(competing)), { status: 409 });
        await assert.rejects(confirmOfferUpgrade(db, buyer, request(q180, true)), { status: 409 });
        assert.equal(await count("SELECT count(*) FROM transactions WHERE user_id=$1", [buyer]), 0);
        assert.equal(await balance(buyer), "300.00");
        assert.equal(await access(buyer), true);
        const { rows: [targetArrangement] } = await db.query("SELECT id FROM offer_installment_arrangements WHERE grant_id=$1", [duplicates[0].grantId]);
        const next = { amount: "113.34", position: 2, source: "wallet", requestId: randomUUID() };
        const collections = await Promise.all([1, 2].map(() => collectInstallment(db, buyer, targetArrangement.id, buyer, next, true)));
        assert.equal(collections[0].paymentId, collections[1].paymentId);
        assert.equal(collections[0].remaining, "146.66");
        assert.equal(await balance(buyer), "186.66");
        await assert.rejects(collectInstallment(db, buyer, targetArrangement.id, buyer, { ...next, requestId: randomUUID() }, true), { status: 409 });

        const sourceDraft = await createInstallment(db, partialBuyer, partial, admin);
        await confirmInstallment(db, partialBuyer, sourceDraft.id, admin, {
          requestId: randomUUID(), amount: "100.00", source: "external", externalConfirmed: true
        });
        const q100 = await quoteOfferUpgrade(db, partialBuyer, { sourceId: partial, targetId: target, count: 3 });
        assert.equal(q100.sourceDebt, "80.00");
        assert.equal(q100.dueNow, "46.67");
        await assert.rejects(confirmOfferUpgrade(db, partialBuyer, request(q100)), { status: 400 });
        const upgraded = await confirmOfferUpgrade(db, partialBuyer, request(q100, true));
        assert.equal(await balance(partialBuyer), "253.33");
        const { rows: [linked] } = await db.query(`
          SELECT a.id AS target,p.id AS payment,c.id AS claim,a.next_due_date,a.quoted_price-a.paid_total-a.credit_total AS remaining
          FROM offer_access_grants g JOIN offer_installment_arrangements a ON a.grant_id=g.id
          JOIN offer_upgrade_claims c ON c.confirmation_id=g.upgrade_confirmation_id
          JOIN offer_installment_payments p ON p.id=c.installment_payment_id WHERE g.id=$1`, [upgraded.grantId]);
        assert.equal(linked.remaining, "293.33");
        assert.ok(linked.next_due_date instanceof Date);
        await assert.rejects(reverseInstallmentPayment(db, partialBuyer, sourceDraft.id, linked.payment, admin, {
          requestId: randomUUID(), reason: "Synthetic reversal"
        }), { status: 409 });
        const correction = { requestId: randomUUID(), reason: "Synthetic correction" };
        await correctUpgradeClaim(db, partialBuyer, linked.claim, admin, correction);
        assert.equal((await correctUpgradeClaim(db, partialBuyer, linked.claim, admin, correction)).alreadyRecorded, true);
        assert.equal(await balance(partialBuyer), "253.33");
        assert.equal(await access(partialBuyer), true);
        assert.equal((await db.query("SELECT quoted_price-paid_total-credit_total AS remaining FROM offer_installment_arrangements WHERE id=$1", [linked.target])).rows[0].remaining, "393.33");
        assert.equal((await db.query("SELECT quoted_price-paid_total AS remaining FROM offer_installment_arrangements WHERE id=$1", [sourceDraft.id])).rows[0].remaining, "80.00");
        assert.equal((await db.query("SELECT expires_at FROM offer_access_grants WHERE id=$1", [upgraded.grantId])).rows[0].expires_at.toISOString(), upgraded.expires_at.toISOString());
        await reverseInstallmentPayment(db, partialBuyer, sourceDraft.id, linked.payment, admin, {
          requestId: randomUUID(), reason: "Synthetic reversal after credit correction"
        });
        assert.equal(await balance(partialBuyer), "253.33");
        const { rows: [reconciled] } = await db.query(`
          SELECT a.quoted_price-a.paid_total AS source_debt,p.amount AS original_payment,
            (SELECT sum(t.amount) FROM transactions t WHERE t.user_id=a.user_id AND t.type='purchase'
              AND NOT EXISTS (SELECT 1 FROM offer_installment_payments ip JOIN offer_installment_reversals r ON r.payment_id=ip.id
                              WHERE ip.transaction_id=t.id)) AS net_sales
          FROM offer_installment_arrangements a JOIN offer_installment_payments p ON p.arrangement_id=a.id
          WHERE a.id=$1`, [sourceDraft.id]);
        assert.deepEqual(reconciled, { source_debt: "180.00", original_payment: "100.00", net_sales: "46.67" });
        await assert.rejects(quoteOfferUpgrade(db, partialBuyer, { sourceId: partial, targetId: otherTarget, count: 3 }), { status: 409 });

        const origin = await buyTimedOffer(db, historicalBuyer, requestFor(historic, await createOfferQuote(db, historicalBuyer, historic)));
        await db.query("UPDATE offer_access_grants SET starts_at=now()-interval '2 days',expires_at=now()-interval '1 day' WHERE id=$1", [origin.grantId]);
        const q300 = await quoteOfferUpgrade(db, historicalBuyer, { sourceId: historic, targetId: target, count: 3 });
        assert.equal(q300.remaining, "140.00");
        await confirmOfferUpgrade(db, historicalBuyer, request(q300));
        assert.equal(await balance(historicalBuyer), "0.00");
        assert.equal(await count("SELECT count(*) FROM transactions WHERE user_id=$1", [historicalBuyer]), 1);

        const onlyMonthly = await user("monthly-credit-excluded");
        const monthlyGrant = await buyTimedOffer(db, onlyMonthly, requestFor(monthlySource, await createOfferQuote(db, onlyMonthly, monthlySource)));
        await assert.rejects(quoteOfferUpgrade(db, onlyMonthly, { sourceId: monthlySource, targetId: target, count: 3 }), { status: 403 });
        await db.query("UPDATE offers SET access_mode=NULL WHERE id=$1", [monthlySource]);
        await saveUpgradePolicy(db, target, { ...settings, rules: [...settings.rules, { sourceId: monthlySource, allowPartial: false }] });
        await assert.rejects(quoteOfferUpgrade(db, onlyMonthly, { sourceId: monthlySource, targetId: target, count: 3 }), { status: 409 });
        await assert.rejects(db.query("UPDATE offer_access_grants SET access_mode='academic_year',monthly_anchor_day=NULL WHERE id=$1", [monthlyGrant.grantId]), { code: "23514" });
        const { rows: [forged] } = await db.query(`INSERT INTO offer_upgrade_confirmations
          (user_id,source_offer_id,target_offer_id,request_id,fingerprint,original_credit,source_debt,immediate_paid)
          VALUES($1,$2,$3,$4,'synthetic',30.10,0,0) RETURNING id`, [onlyMonthly, monthlySource, target, randomUUID()]);
        await assert.rejects(db.query(`INSERT INTO offer_upgrade_claims(confirmation_id,source_grant_id,payment_id,amount)
          SELECT $1,id,payment_id,30.10 FROM offer_access_grants WHERE id=$2`, [forged.id, monthlyGrant.grantId]),
        { code: "23514", message: "Invalid credit evidence" });
        await db.query("DELETE FROM offer_upgrade_confirmations WHERE id=$1", [forged.id]);
        await saveUpgradePolicy(db, target, { ...settings, offsets: [1, 2] });
        const ordinary = await quoteOfferUpgrade(db, onlyMonthly, { targetId: target, count: 3 });
        assert.equal(ordinary.dueNow, "146.67");
        assert.ok(ordinary.schedule.every(row => row.dueDate && row.dueDate <= ordinary.cutoff));
        await confirmOfferUpgrade(db, onlyMonthly, request(ordinary));
        assert.equal(await access(onlyMonthly), true);
        const externalStudent = await user("external-upgrade-payment");
        const externalQuote = await quoteOfferUpgrade(db, externalStudent, { targetId: target, count: 3 });
        const external = { ...request(externalQuote), source: "external", paidOn: "2024-01-30", receiptReference: "upgrade-test-receipt" };
        await assert.rejects(confirmOfferUpgrade(db, externalStudent, external, admin), { status: 400 });
        await confirmOfferUpgrade(db, externalStudent, { ...external, externalConfirmed: true }, admin);
        assert.equal(await balance(externalStudent), "300.00");
      } finally { process.env.TIMED_OFFER_UPGRADES_ENABLED = "false"; }
    });

    await t.test("upgrade quotes resist tampering, stale terms and post-debit failure near the cutoff", async () => {
      const buyer = await user("upgrade-audit-buyer");
      const outsider = await user("upgrade-audit-outsider");
      const source = await makeOffer("academic_year");
      const target = await makeOffer("academic_year");
      await extendOffer(target);
      await db.query("UPDATE offers SET fixed_price=100 WHERE id=$1", [source]);
      await db.query("UPDATE offers SET fixed_price=440 WHERE id=$1", [target]);
      const rules = [{ sourceId: source, allowPartial: false }];
      const policy = { maximum: 3, offsets: [null, null], enabled: true, rules };
      await saveUpgradePolicy(db, target, policy);
      const origin = await buyTimedOffer(db, buyer, requestFor(source, await createOfferQuote(db, buyer, source)));
      const requested = { targetId: target, sourceId: source, count: 3 };
      const input = q => ({ quote: q.quote, requestId: q.requestId });
      process.env.TIMED_OFFER_UPGRADES_ENABLED = "true";
      try {
        await assert.rejects(quoteOfferUpgrade(db, buyer, { ...requested, sourceId: "" }), { status: 400 });
        const original = await quoteOfferUpgrade(db, buyer, requested);
        await assert.rejects(confirmOfferUpgrade(db, outsider, input(original)), { status: 400 });
        await assert.rejects(confirmOfferUpgrade(db, buyer, { ...input(original), source: "external" }), { status: 400 });
        const [payload, signature] = original.quote.split(".");
        const changed = { ...JSON.parse(Buffer.from(payload, "base64url")), targetId: source, count: 1 };
        const tampered = Buffer.from(JSON.stringify(changed)).toString("base64url") + "." + signature;
        await assert.rejects(confirmOfferUpgrade(db, buyer, { ...input(original), quote: tampered }), { status: 400 });
        await db.query("UPDATE offers SET fixed_price=441 WHERE id=$1", [target]);
        await assert.rejects(confirmOfferUpgrade(db, buyer, input(original)), { status: 409 });
        await db.query("UPDATE offers SET fixed_price=440 WHERE id=$1", [target]);
        await saveUpgradePolicy(db, target, { ...policy, rules: [] });
        await assert.rejects(confirmOfferUpgrade(db, buyer, input(original)), { status: 403 });
        await saveUpgradePolicy(db, target, policy);
        await db.query("UPDATE offer_access_grants SET revoked_at=now() WHERE id=$1", [origin.grantId]);
        await assert.rejects(quoteOfferUpgrade(db, buyer, requested), { status: 409 });
        await db.query("UPDATE offer_access_grants SET revoked_at=NULL WHERE id=$1", [origin.grantId]);

        await db.query(`WITH clock AS (SELECT (now() AT TIME ZONE 'Africa/Tunis')::date AS today)
          UPDATE offers SET access_cutoff_date=clock.today,academic_year_start=
            EXTRACT(YEAR FROM clock.today)::int-(EXTRACT(MONTH FROM clock.today)<9)::int
          FROM clock WHERE id=$1`, [target]);
        await saveUpgradePolicy(db, target, { ...policy, offsets: [1, null] });
        await assert.rejects(quoteOfferUpgrade(db, buyer, requested), { status: 409 });
        await saveUpgradePolicy(db, target, policy);
        await assert.rejects(quoteOfferUpgrade(db,buyer,requested),{code:"FULL_PAYMENT_REQUIRED"});
        await extendOffer(target);
        const short = await quoteOfferUpgrade(db, buyer, requested);
        assert.ok(short.remainingMinutes > 1440);
        const before = await balance(buyer);
        const priorTransactions = await count("SELECT count(*) FROM transactions WHERE user_id=$1", [buyer]);
        await db.query("ALTER TABLE offer_installment_payments ADD CONSTRAINT audit_forced_failure CHECK (false) NOT VALID");
        try {
          await assert.rejects(confirmOfferUpgrade(db, buyer, input(short)), { code: "23514" });
          assert.equal(await balance(buyer), before);
          assert.equal(await count("SELECT count(*) FROM transactions WHERE user_id=$1", [buyer]), priorTransactions);
          assert.equal(await count("SELECT count(*) FROM offer_upgrade_confirmations WHERE user_id=$1", [buyer]), 0);
          assert.equal(await count("SELECT count(*) FROM offer_upgrade_claims WHERE source_grant_id=$1", [origin.grantId]), 0);
          assert.equal(await count("SELECT count(*) FROM offer_access_grants WHERE user_id=$1 AND offer_id=$2", [buyer, target]), 0);
        } finally { await db.query("ALTER TABLE offer_installment_payments DROP CONSTRAINT audit_forced_failure"); }
        const confirmed = await confirmOfferUpgrade(db, buyer, {
          ...input(short), credit: "440.00", amount: "0.00", expires_at: "2099-12-31"
        });
        assert.equal(confirmed.expires_at.toISOString(), short.expires_at);
        assert.equal(await balance(buyer), "153.33");
        const { rows: [ledger] } = await db.query(`
          SELECT u.original_credit,u.immediate_paid,a.quoted_price-a.paid_total-a.credit_total AS debt,
            (SELECT sum(amount) FROM transactions WHERE user_id=u.user_id AND type='purchase') AS sales,
            (g.expires_at AT TIME ZONE 'Africa/Tunis')::text AS expiry
          FROM offer_upgrade_confirmations u JOIN offer_access_grants g ON g.upgrade_confirmation_id=u.id
          JOIN offer_installment_arrangements a ON a.grant_id=g.id WHERE g.id=$1`, [confirmed.grantId]);
        assert.deepEqual(ledger, { original_credit: "100.00", immediate_paid: "46.67", debt: "293.33",
          sales: "146.67", expiry: new Date(Date.parse(short.cutoff + "T00:00:00Z") + 86400000).toISOString().slice(0, 10) + " 00:00:00" });
        for (const [count, due, remaining] of [[1, "440.00", "0.00"], [2, "220.00", "220.00"]]) {
          const ordinary = await user("upgrade-audit-plan-" + count);
          await db.query("UPDATE users SET balance=500 WHERE id=$1", [ordinary]);
          const quote = await quoteOfferUpgrade(db, ordinary, { targetId: target, count });
          assert.equal(quote.dueNow, due);
          assert.equal((await confirmOfferUpgrade(db, ordinary, input(quote))).remaining, remaining);
        }
        await db.query(`WITH clock AS (SELECT (now() AT TIME ZONE 'Africa/Tunis')::date-1 AS yesterday)
          UPDATE offers SET access_cutoff_date=clock.yesterday,academic_year_start=
            EXTRACT(YEAR FROM clock.yesterday)::int-(EXTRACT(MONTH FROM clock.yesterday)<9)::int
          FROM clock WHERE id=$1`, [target]);
        await assert.rejects(quoteOfferUpgrade(db, outsider, { targetId: target, count: 3 }), { status: 409 });
      } finally { process.env.TIMED_OFFER_UPGRADES_ENABLED = "false"; }
    });

    await t.test("rollback after debit and one reminder under concurrent workers", async () => {
      const offer = await makeOffer("academic_year");
      const quote = await createOfferQuote(db, learner, offer);
      const request = requestFor(offer, quote);
      const before = await balance(learner);
      await db.query("ALTER TABLE offer_access_grants ADD CONSTRAINT synthetic_failure CHECK (false) NOT VALID");
      await assert.rejects(buyTimedOffer(db, learner, request), { code: "23514" });
      assert.equal(await balance(learner), before);
      assert.equal(await count("SELECT COUNT(*) FROM payments WHERE offer_id=$1", [offer]), 0);
      await db.query("ALTER TABLE offer_access_grants DROP CONSTRAINT synthetic_failure");
      const grant = await buyTimedOffer(db, learner, request);
      await db.query("UPDATE offer_access_grants SET expires_at=NOW()+interval '2 days' WHERE id=$1", [grant.grantId]);
      await Promise.all([sendOfferExpiryReminders(db), sendOfferExpiryReminders(db)]);
      assert.equal(await count("SELECT COUNT(*) FROM notifications WHERE offer_access_grant_id=$1", [grant.grantId]), 1);
      process.env.TIMED_OFFER_SALES_ENABLED = "false";
      await assert.rejects(createOfferQuote(db, learner, offer), { status: 503 });
      assert.equal(await access(learner), true);
    });
  } finally {
    if (routePool) await routePool.end();
    for (const key of settingNames) {
      if (settings[key] === undefined) delete process.env[key];
      else process.env[key] = settings[key];
    }
    if (db) {
      await db.end();
      await maintenance.query('DROP DATABASE "' + name + '"');
    }
    await maintenance.end();
  }
});
