// Student social infrastructure (Phase 1A): pure unit tests always run; the PostgreSQL
// integration suite runs only with the project's disposable QA database (BUGI_QA_POSTGRES_PORT).
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { once } from "node:events";
import express from "express";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";
import pg from "pg";
import { runMigrations } from "./migration-runner-fixture.js";

process.env.JWT_SECRET ||= "social-test-secret-" + randomUUID();
process.env.DATABASE_URL ||= "postgresql://invalid:invalid@127.0.0.1:1/invalid";
process.env.SOCIAL_REQUESTS_PER_DAY = "3";
delete process.env.SOCIAL_ENABLED;

const names = await import("../services/social/name-policy.js");
const eligibility = await import("../services/social/eligibility.js");
const { validateAvatarImage } = await import("../services/social/avatar-image.js");
const { socialFlags } = await import("../services/social/flags.js");
const { requireAdminPage } = await import("../middleware/requireAdmin.js");
const { createSocialRouter } = await import("../routes/social-api.js");
const { createAdminSocialRouter } = await import("../routes/admin-social-api.js");
const { configureAvatarStorage } = await import("../services/social/avatars.js");
const { runSocialMaintenance } = await import("../services/social/maintenance.js");
const { configureAccountChecks } = await import("../middleware/requireAuth.js");
const { resetAccountStatusCache } = await import("../services/account-status.js");
const { resetSocialSchemaCache } = await import("../services/social/flags.js");
const { recordAdminAction } = await import("../services/audit-log.js");
const { listUserNotifications, resetNotificationColumnCache } = await import("../services/notify.js");
const { createAdminPageGuard } = await import("../middleware/requireAdmin.js");
const { createLocalAvatarStorage } = await import("../services/social/avatar-storage.js");
const { prepareAvatarImage } = await import("../services/social/avatar-image.js");

const SECRET = process.env.JWT_SECRET;
const token = (id, role = "user", email = `${id}@example.invalid`) => jwt.sign({ id, role, email }, SECRET, { algorithm: "HS256", expiresIn: "1h" });

// ── Image fixtures ──────────────────────────────────────────────────────────
function chunk(type, data = Buffer.alloc(0)) {
  const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
  return Buffer.concat([length, Buffer.from(type, "ascii"), data, Buffer.alloc(4)]);
}
function png(width, height, { animated = false } = {}) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", ihdr),
    ...(animated ? [chunk("acTL", Buffer.alloc(8))] : []), chunk("IDAT", Buffer.alloc(4)), chunk("IEND")]).toString("base64");
}
function webpVp8x(width, height, flags = 0) {
  const b = Buffer.alloc(40);
  b.write("RIFF", 0, "ascii"); b.writeUInt32LE(32, 4); b.write("WEBP", 8, "ascii"); b.write("VP8X", 12, "ascii"); b.writeUInt32LE(10, 16);
  b[20] = flags; b.writeUIntLE(width - 1, 24, 3); b.writeUIntLE(height - 1, 27, 3);
  return b.toString("base64");
}
function jpeg(width, height) {
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 255, width >> 8, width & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0, 0]), sof, Buffer.from([0xff, 0xd9])]).toString("base64");
}

// ── Unit: name policy ───────────────────────────────────────────────────────
test("usernames: format, reserved words and confusables", () => {
  for (const ok of ["amine.b", "sarra_22", "abc", "ya.ssine9"]) assert.equal(names.validateUsername(ok), null, ok);
  for (const bad of ["ab", "a..b", "_abc", "abc.", "123456", "a".repeat(21), "Ab C", "élève1"]) {
    assert.equal(names.validateUsername(bad), "USERNAME_FORMAT", bad);
  }
  for (const reserved of ["synta", "synta.officiel", "5ynta_fan", "adm1n", "the.admin", "moderateur", "prof", "bugi", "support"]) {
    assert.equal(names.validateUsername(reserved), "USERNAME_RESERVED", reserved);
  }
  assert.equal(names.validateUsername("  Amine.B "), null, "trimmed and lowercased before checks");
  assert.equal(names.normalizeUsername("  Amine.B "), "amine.b");
});

test("display names: Arabic accepted, invisible/bidi/mixed-script/offensive rejected, real names not over-blocked", () => {
  for (const ok of ["Amine B.", "سارة", "Yassine Ben Ali", "Monique D.", "Nazih", "Éloïse", "Ahmed-Amine", "سارة B."]) {
    assert.equal(names.validateDisplayName(ok), null, ok);
  }
  assert.equal(names.validateDisplayName("A"), "DISPLAY_NAME_LENGTH");
  assert.equal(names.validateDisplayName("x".repeat(31)), "DISPLAY_NAME_LENGTH");
  assert.equal(names.validateDisplayName("Amine‮evil"), "DISPLAY_NAME_CHARACTERS");
  assert.equal(names.validateDisplayName("Am​ine"), "DISPLAY_NAME_CHARACTERS");
  assert.equal(names.validateDisplayName("😀😀"), "DISPLAY_NAME_CHARACTERS");
  assert.equal(names.validateDisplayName("<b>Ami</b>"), "DISPLAY_NAME_CHARACTERS");
  assert.equal(names.validateDisplayName("Sуnta"), "DISPLAY_NAME_CHARACTERS", "Cyrillic у mixed with Latin");
  assert.equal(names.validateDisplayName("Synta Officiel"), "DISPLAY_NAME_RESERVED");
  assert.equal(names.validateDisplayName("Prof"), "DISPLAY_NAME_RESERVED");
  assert.equal(names.validateDisplayName("Ami Connard"), "DISPLAY_NAME_RESERVED");
  assert.equal(names.normalizeDisplayName("  Amine   B. "), "Amine B.");
});

test("suggestions never expose the full real name", () => {
  assert.equal(names.suggestDisplayName("Amine Ben Salah"), "Amine S.");
  assert.equal(names.suggestDisplayName(""), "Élève");
  const usernames = names.suggestUsernames("Amine Ben Salah", 3);
  assert.equal(usernames[0], "amine.s");
  for (const u of usernames) assert.equal(names.validateUsername(u), null, u);
  for (const u of names.suggestUsernames("سارة بن علي", 3)) assert.equal(names.validateUsername(u), null, u);
  assert.equal(names.searchForm("Éloïse  BÉN"), "eloise ben");
  assert.equal(names.searchForm("أحمد"), "احمد");
});

// ── Unit: eligibility decisions ─────────────────────────────────────────────
const V = "00000000-0000-4000-8000-000000000001";
const T = "00000000-0000-4000-8000-000000000002";
function ctx(overrides = {}, now = new Date()) {
  const row = {
    v_id: V, v_role: "user", v_deactivated: null, v_verified: true, v_class: "bac", v_has_profile: true, v_status: "active",
    t_id: T, t_role: "user", t_deactivated: null, t_verified: true, t_class: "bac", t_has_profile: true, t_status: "active",
    t_discoverability: "classmates", t_request_permission: "classmates", t_presence_visibility: "connections",
    t_invitation_permission: "connections", blocked_by_viewer: false, blocked_by_target: false, classmates: true, c_id: null,
    ...overrides,
  };
  return eligibility.toContext(row, V, T, now);
}
const pending = (requester, ageDays = 0) => ({ c_id: randomUUID(), c_status: "pending", c_requester: requester, c_requested_at: new Date(Date.now() - ageDays * 86400000) });

test("decide(): discovery and request eligibility", () => {
  assert.equal(eligibility.decide("view_profile", ctx()).allowed, true);
  assert.equal(eligibility.decide("request", ctx()).allowed, true);
  assert.equal(eligibility.decide("view_profile", ctx({ classmates: false })).code, "NOT_FOUND");
  assert.equal(eligibility.decide("view_profile", ctx({ t_discoverability: "nobody" })).code, "NOT_FOUND");
  assert.equal(eligibility.decide("request", ctx({ t_request_permission: "nobody" })).code, "REQUEST_NOT_ALLOWED");
  for (const hidden of [{ t_deactivated: new Date() }, { t_role: "admin" }, { t_verified: false }, { t_class: "other" }, { t_status: "hidden" },
    { t_has_profile: false }, { blocked_by_viewer: true }, { blocked_by_target: true }]) {
    assert.equal(eligibility.decide("view_profile", ctx(hidden)).code, "NOT_FOUND", JSON.stringify(hidden));
    assert.equal(eligibility.decide("request", ctx(hidden)).allowed, false, JSON.stringify(hidden));
  }
  assert.equal(eligibility.decide("request", ctx({ v_class: "other" })).code, "CLASS_NOT_ELIGIBLE");
  assert.equal(eligibility.decide("request", ctx({ v_verified: false })).code, "EMAIL_NOT_VERIFIED");
  assert.equal(eligibility.decide("request", ctx({ v_status: "restricted" })).code, "SOCIAL_RESTRICTED");
  assert.equal(eligibility.decide("request", ctx({ v_status: "restricted", v_restricted_until: new Date(Date.now() - 1000) })).allowed, true, "expired restriction");
  assert.equal(eligibility.decide("request", { ...ctx(), self: true }).code, "SELF_ACTION");
});

test("decide(): existing relationships survive classmate loss; safety actions always allowed", () => {
  const connected = { c_id: randomUUID(), c_status: "accepted", c_requester: V, c_requested_at: new Date(), c_responded_at: new Date() };
  assert.equal(eligibility.decide("view_profile", ctx({ ...connected, classmates: false, t_discoverability: "nobody" })).allowed, true);
  assert.equal(eligibility.decide("see_presence", ctx(connected)).allowed, true);
  assert.equal(eligibility.decide("see_presence", ctx({ ...connected, t_presence_visibility: "nobody" })).allowed, false);
  assert.equal(eligibility.decide("see_presence", ctx()).allowed, false, "non-connections never see presence");
  assert.equal(eligibility.decide("invite", ctx(connected)).allowed, true);
  assert.equal(eligibility.decide("invite", ctx({ ...connected, t_invitation_permission: "nobody" })).allowed, false);
  assert.equal(eligibility.decide("invite", ctx()).code, "NOT_CONNECTED");
  // Dormant: target no longer participates → hidden, but the row is not touched by decide().
  assert.equal(eligibility.decide("view_profile", ctx({ ...connected, t_class: "other" })).code, "NOT_FOUND");
  // Safety actions with a deactivated, hidden, blocked or ineligible other side.
  assert.equal(eligibility.decide("remove", ctx({ ...connected, t_deactivated: new Date(), blocked_by_target: true })).allowed, true);
  assert.equal(eligibility.decide("block", ctx({ t_status: "hidden", v_class: "other" })).allowed, true);
  assert.equal(eligibility.decide("report", ctx({ v_status: "restricted" })).allowed, true);
  assert.equal(eligibility.decide("block", ctx({ v_has_profile: false })).code, "PROFILE_NOT_ACTIVATED");
});

test("decide(): pending, stale, declined and reciprocal states", () => {
  assert.equal(eligibility.relationshipState(ctx(pending(T))), "incoming");
  assert.equal(eligibility.relationshipState(ctx(pending(V))), "outgoing");
  assert.equal(eligibility.decide("accept", ctx(pending(T))).allowed, true);
  assert.equal(eligibility.decide("accept", ctx(pending(V))).code, "INVALID_STATE");
  // Owner decision 2026-11-28: acceptance revalidates the current connection policy.
  assert.equal(eligibility.decide("accept", ctx({ ...pending(T), classmates: false })).code, "CONNECTION_NOT_ALLOWED");
  assert.equal(eligibility.decide("accept", ctx({ ...pending(T), t_status: "restricted" })).code, "SOCIAL_RESTRICTED");
  assert.equal(eligibility.decide("accept", ctx({ ...pending(T), v_status: "restricted" })).code, "SOCIAL_RESTRICTED");
  assert.equal(eligibility.decide("accept", ctx({ ...pending(T), blocked_by_target: true })).code, "NOT_FOUND");
  assert.equal(eligibility.decide("accept", ctx({ ...pending(T), t_deactivated: new Date() })).code, "NOT_FOUND");
  assert.equal(eligibility.decide("accept", ctx({ ...pending(T), v_verified: false })).code, "EMAIL_NOT_VERIFIED");
  assert.equal(eligibility.decide("request", ctx({ ...pending(T), classmates: false })).code, "CONNECTION_NOT_ALLOWED", "auto-accept uses accept rules");
  assert.equal(eligibility.decide("decline", ctx({ ...pending(T), classmates: false, t_deactivated: new Date() })).allowed, true, "decline always possible");
  assert.equal(eligibility.relationshipState(ctx(pending(T, 31))), "none", "stale after TTL");
  assert.equal(eligibility.decide("accept", ctx(pending(T, 31))).code, "INVALID_STATE");
  assert.equal(eligibility.decide("decline", ctx(pending(T, 31))).allowed, true, "stale requests can still be declined");
  assert.equal(eligibility.decide("request", ctx(pending(T))).allowed, true, "reciprocal → auto-accept path");
  const declinedByTarget = { c_id: randomUUID(), c_status: "declined", c_requester: V, c_requested_at: new Date(), c_responded_at: new Date() };
  assert.equal(eligibility.relationshipState(ctx(declinedByTarget)), "outgoing", "silent decline");
  assert.equal(eligibility.relationshipState(ctx({ ...declinedByTarget, c_withdrawn_at: new Date() })), "none");
  assert.equal(eligibility.relationshipState(ctx({ ...declinedByTarget, c_responded_at: new Date(Date.now() - 31 * 86400000) })), "none");
  assert.equal(eligibility.relationshipState(ctx({ ...declinedByTarget, c_requester: T })), "none", "the decliner sees nothing");
});

// ── Unit: avatar image validation ───────────────────────────────────────────
test("avatar images: format, dimensions, animation and size are verified", () => {
  assert.deepEqual((({ extension, width, height }) => ({ extension, width, height }))(validateAvatarImage(png(256, 256))), { extension: "png", width: 256, height: 256 });
  assert.equal(validateAvatarImage("data:image/png;base64," + png(128, 128)).width, 128);
  assert.equal(validateAvatarImage(webpVp8x(512, 512)).extension, "webp");
  assert.equal(validateAvatarImage(jpeg(300, 300)).height, 300);
  const code = fn => { try { fn(); return null; } catch (error) { return error.code; } };
  assert.equal(code(() => validateAvatarImage(png(256, 128))), "IMAGE_NOT_SQUARE");
  assert.equal(code(() => validateAvatarImage(png(64, 64))), "IMAGE_DIMENSIONS");
  assert.equal(code(() => validateAvatarImage(png(2048, 2048))), "IMAGE_DIMENSIONS");
  assert.equal(code(() => validateAvatarImage(png(256, 256, { animated: true }))), "IMAGE_ANIMATED");
  assert.equal(code(() => validateAvatarImage(webpVp8x(256, 256, 0x02))), "IMAGE_ANIMATED");
  assert.equal(code(() => validateAvatarImage(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>").toString("base64"))), "IMAGE_INVALID");
  assert.equal(code(() => validateAvatarImage(Buffer.from("GIF89a" + "x".repeat(40)).toString("base64"))), "IMAGE_FORMAT");
  assert.equal(code(() => validateAvatarImage(Buffer.alloc(600 * 1024, 1).toString("base64"))), "IMAGE_INVALID");
  assert.equal(code(() => validateAvatarImage("not base64!")), "IMAGE_INVALID");
});

// ── Unit: flags ─────────────────────────────────────────────────────────────
test("feature flags default off; production requires the legal-review acknowledgement", () => {
  assert.deepEqual({ ...socialFlags({}), pilotUserIds: null }, { social: false, pilotUserIds: null, avatarAdmin: false, avatars: false, moderation: false });
  assert.equal(socialFlags({ SOCIAL_ENABLED: "true" }).social, true);
  assert.equal(socialFlags({ SOCIAL_ENABLED: "true" }).moderation, true, "moderation follows SOCIAL_ENABLED by default");
  assert.equal(socialFlags({ SOCIAL_ENABLED: "true", SOCIAL_MODERATION_ENABLED: "false" }).moderation, false);
  assert.equal(socialFlags({ SOCIAL_ENABLED: "true", NODE_ENV: "production" }).social, false);
  assert.equal(socialFlags({ SOCIAL_ENABLED: "true", NODE_ENV: "production", SOCIAL_PRODUCTION_ACK: "yes" }).social, false);
  assert.equal(socialFlags({ SOCIAL_ENABLED: "true", NODE_ENV: "production", SOCIAL_PRODUCTION_ACK: "legal-review-complete" }).social, true);
  assert.deepEqual([...socialFlags({ SOCIAL_PILOT_USER_IDS: `${V}, not-a-uuid ,${T.toUpperCase()}` }).pilotUserIds], [V, T]);
});

async function listen(app) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

test("disabled social routes are indistinguishable from unknown routes (no auth needed to see 404)", async () => {
  const app = express();
  app.use(cookieParser(), express.json());
  const fakeDb = { query: async () => { throw new Error("database must not be touched while disabled"); } };
  app.use(createSocialRouter(fakeDb), createAdminSocialRouter(fakeDb));
  app.use((req, res) => res.status(404).json({ error: "Route not found" }));
  const { server, base } = await listen(app);
  try {
    for (const [method, path] of [["GET", "/api/social/me"], ["POST", "/api/social/connections"], ["GET", "/api/social/discover?q=ab"],
      ["GET", "/api/admin/social/avatars"], ["GET", "/api/admin/social/reports"], ["GET", "/api/admin/audit-log"]]) {
      const response = await fetch(base + path, { method, headers: { cookie: `synta_access=${token(V)}` } });
      assert.equal(response.status, 404, path);
      assert.deepEqual(await response.json(), { error: "Route not found" });
    }
  } finally { server.close(); }
});

test("BUG-008: admin pages require a server-verified admin session", async () => {
  const app = express();
  app.use(cookieParser());
  app.use("/admin", requireAdminPage);
  app.use("/admin", (req, res) => res.type("text/html").send("ADMIN CONTENT " + req.path));
  const { server, base } = await listen(app);
  const get = (path, headers = {}) => fetch(base + path, { redirect: "manual", headers });
  try {
    assert.equal((await get("/admin/login.html")).status, 200, "login stays public");
    assert.equal((await get("/admin/admin.css")).status, 200, "login stylesheet stays public");
    for (const path of ["/admin/dashboard.html", "/admin/pages/students.html", "/admin/pages/head.ejs", "/admin/js/admin-dashboard.js", "/admin/"]) {
      const nav = await get(path, { "sec-fetch-mode": "navigate", accept: "text/html" });
      assert.equal(nav.status, 302, path);
      assert.equal(nav.headers.get("location"), "/admin/login.html");
      const anonymous = await get(path);
      assert.equal(anonymous.status, 401, path);
      assert.doesNotMatch(await anonymous.text(), /ADMIN CONTENT/);
      const student = await get(path, { cookie: `synta_access=${token(V)}` });
      assert.equal(student.status, 403, path);
      const forged = await get(path, { cookie: `synta_access=${jwt.sign({ id: V, role: "admin" }, "wrong-secret")}` });
      assert.equal(forged.status, 401, path);
      const admin = await get(path, { cookie: `synta_access=${token(T, "admin")}` });
      assert.equal(admin.status, 200, path);
      assert.equal(admin.headers.get("cache-control"), "private, no-store");
    }
    const refresh = await get("/admin/dashboard.html", { cookie: `synta_access=${jwt.sign({ id: T, role: "admin", type: "refresh" }, SECRET)}` });
    assert.equal(refresh.status, 401, "refresh tokens never act as sessions");
  } finally { server.close(); }
});

test("audit log metadata never stores contact data or free text", async () => {
  const calls = [];
  await recordAdminAction({ query: async (sql, args) => calls.push(args) }, {
    adminId: V, action: "social.profile.hide", targetUserId: T,
    metadata: { email: "x@example.invalid", phone: "22123456", details: "free text", resolutionNote: "n", fields: ["social_status"], ok: true },
  });
  assert.deepEqual(JSON.parse(calls[0][5]), { fields: ["social_status"], ok: true });
  await assert.rejects(recordAdminAction({ query: async () => {} }, { adminId: V, action: "Bad Action" }));
});

// ── PostgreSQL integration ──────────────────────────────────────────────────
test("student social on disposable PostgreSQL", { skip: !process.env.BUGI_QA_POSTGRES_PORT, timeout: 240000 }, async t => {
  const connection = { host: "127.0.0.1", port: Number(process.env.BUGI_QA_POSTGRES_PORT), user: "bugi_qa", password: "bugi-synthetic-local-only", ssl: false };
  const maintenance = new pg.Pool({ ...connection, database: "postgres" });
  const root = new URL("../../database/", import.meta.url);
  const name = "social_qa_" + randomUUID().replaceAll("-", "");
  // The social migrations are promoted (database/migrations, 2026-11-29); "approved" here means every migration that
  // precedes them, so existing data can be created BEFORE they run, exactly like a production upgrade.
  const socialFiles = ["202611280001_admin_audit_log.sql", "202611280002_student_social_core.sql", "202611290001_username_skeleton_unique.sql"];
  const approved = new Map();
  const held = new Map();
  for (const file of (await readdir(new URL("migrations/", root))).sort()) {
    if (!file.endsWith(".sql")) continue;
    if (socialFiles.includes(file)) held.set(file, await readFile(new URL("migrations/" + file, root), "utf8"));
    // Later migrations (username index, practice Ensemble) build on the social schema and are not part of this rehearsal.
    else if (file < socialFiles[0]) approved.set(file, await readFile(new URL("migrations/" + file, root), "utf8"));
  }
  assert.deepEqual([...held.keys()], socialFiles, "all three social migrations are in dependency order");
  assert.ok([...approved.keys()].every(file => file < socialFiles[0]), "the social migrations sort after every existing migration");
  let db; let server;
  await maintenance.query(`CREATE DATABASE "${name}"`);
  try {
    db = new pg.Pool({ ...connection, database: name, max: 40 });
    await db.query(await readFile(new URL("schema_postgres.sql", root), "utf8"));

    await t.test("missing dependency fails closed and rolls back", async () => {
      const client = await db.connect();
      try {
        await client.query("BEGIN");
        await assert.rejects(client.query(held.get(socialFiles[1])), /requires users\.deactivated_at/);
        await client.query("ROLLBACK");
      } finally { client.release(); }
    });

    // Existing data created BEFORE the social migrations must be untouched by them.
    assert.equal((await runMigrations(db, approved)).code, 0);
    const legacy = (await db.query("INSERT INTO users(email,password_hash,name,phone,class,branch,balance) VALUES('legacy@example.invalid','x','Legacy Student','22123456','bac','informatique',42.5) RETURNING id")).rows[0].id;
    await db.query("INSERT INTO notifications(user_id,title,message) VALUES($1,'Ancienne','Notification existante')", [legacy]);
    const snapshot = async () => (await db.query(`SELECT (SELECT json_agg(u ORDER BY id) FROM users u) AS users,
      (SELECT json_agg(n ORDER BY id) FROM (SELECT id,user_id,title,message,type,is_read,link,created_at FROM notifications) n) AS notifications`)).rows[0];
    const before = await snapshot();
    const NOTIFICATION_KEYS = ["created_at", "id", "is_read", "link", "message", "offer_access_grant_id", "popup_acknowledged_at",
      "popup_scheduled_at", "popup_session_id", "title", "type", "user_id"];

    await t.test("notification API projection before the social migrations (production today)", async () => {
      resetSocialSchemaCache(); resetNotificationColumnCache();
      const rows = await listUserNotifications(db, legacy);
      assert.equal(rows.length, 1);
      assert.deepEqual(Object.keys(rows[0]).sort(), NOTIFICATION_KEYS, "explicit, previous columns only");
      assert.equal(rows[0].title, "Ancienne");
    });

    await t.test("promoted social migrations apply through the real runner, repeat as no-ops and preserve data", async () => {
      const all = new Map([...approved, ...held]);
      const first = await runMigrations(db, all);
      assert.equal(first.code, 0, first.logs.join("\n"));
      assert.ok(first.logs.some(line => line.includes("202611280002_student_social_core.sql")));
      const second = await runMigrations(db, all);
      assert.equal(second.code, 0);
      assert.ok(!second.logs.some(line => /\[migrate\] applied:/.test(line)), "second run applies nothing");
      for (const file of socialFiles) await db.query(held.get(file)); // raw SQL is also repeat-safe
      assert.deepEqual(await snapshot(), before, "existing users and notifications unchanged");
      const { rows } = await db.query("SELECT COUNT(*)::int AS n FROM student_profiles");
      assert.equal(rows[0].n, 0, "no backfill: nobody is opted in");
      resetSocialSchemaCache();
      const [after] = await listUserNotifications(db, legacy);
      assert.deepEqual(Object.keys(after).sort(), [...NOTIFICATION_KEYS, "social_actor_id"].sort());
      assert.equal(after.social_actor_id, null);
      assert.equal(after.message, "Notification existante", "existing notifications unchanged");
    });

    // Fixtures: bac students sharing a paid course, other years/classes, an admin, a free-course-only student.
    const user = async (label, { cls = "bac", verified = true, role = "user", fullName } = {}) =>
      (await db.query("INSERT INTO users(email,password_hash,name,phone,class,branch,role,email_verified) VALUES($1,'x',$2,'22000000',$3,'informatique',$4,$5) RETURNING id",
        [`${label}@example.invalid`, fullName || `${label} Student`, cls, role, verified])).rows[0].id;
    const course = async (title, free = false) => (await db.query("INSERT INTO courses(title,is_free,is_published) VALUES($1,$2,true) RETURNING id", [title, free])).rows[0].id;
    const enroll = (u, c, expires = null) => db.query("INSERT INTO enrollments(user_id,course_id,expires_at) VALUES($1,$2,$3)", [u, c, expires]);
    const paid = await course("Bac Info");
    const other = await course("2ème Info");
    const freeCourse = await course("Découverte", true);
    const A = await user("alice", { fullName: "Alice Martin" }), B = await user("bob"), C = await user("chris");
    const D = await user("dina", { cls: "2eme" }), E = await user("emna", { cls: "other" }), F = await user("farah", { verified: false });
    const G = await user("gael", { role: "admin" }), H = await user("hedi"), X = await user("xavier");
    const Y1 = await user("yara"), Y2 = await user("youssef");
    const R = await user("rami"), T1 = await user("t1"), T2 = await user("t2"), T3 = await user("t3"), T4 = await user("t4");
    for (const u of [A, B, C, E, F, G, X, Y1, Y2, R, T1, T2, T3, T4]) await enroll(u, paid);
    await enroll(D, other);
    await enroll(H, freeCourse); await enroll(A, freeCourse);

    const app = express();
    app.use(cookieParser(), express.json({ limit: "2mb" }));
    configureAccountChecks(db); resetAccountStatusCache(); resetSocialSchemaCache();
    const stored = new Map(); const removed = [];
    const storageFaults = { upload: false, remove: false };
    configureAvatarStorage({
      kind: "fake",
      upload: async (key, bytes) => { if (storageFaults.upload) throw new Error("synthetic upload outage"); stored.set(key, Buffer.from(bytes)); },
      remove: async key => { if (storageFaults.remove) throw new Error("synthetic delete outage"); removed.push(key); stored.delete(key); },
      signedUrl: async key => `https://r2.invalid/${encodeURIComponent(key)}?sig=test`,
      read: async () => null,
    });
    app.use("/admin", createAdminPageGuard({ featureGates: { "/pages/avatars.html": () => socialFlags().avatarAdmin } }),
      (req, res) => res.type("text/html").send("ADMIN " + req.path));
    app.use(createSocialRouter(db), createAdminSocialRouter(db));
    app.use((req, res) => res.status(404).json({ error: "Route not found" }));
    ({ server } = await listen(app));
    const base = `http://127.0.0.1:${server.address().port}`;
    process.env.SOCIAL_ENABLED = "true"; process.env.SOCIAL_AVATAR_ADMIN_ENABLED = "true";
    const call = async (who, method, path, body, role) => {
      const response = await fetch(base + path, { method, redirect: "manual",
        headers: { cookie: `synta_access=${token(who, role)}`, ...(body ? { "content-type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined });
      const text = await response.text();
      return { status: response.status, body: text ? (() => { try { return JSON.parse(text); } catch { return text; } })() : null, headers: response.headers };
    };
    const activate = (who, username, extra = {}) => call(who, "POST", "/api/social/me/activate",
      { username, displayName: `${username.split(/[._]/)[0]} Q.`, acceptRules: true, rulesVersion: "2026-11-28", ...extra });
    const PRIVATE = /@example\.invalid|22000000|"(?:email|phone|name|balance|role|password_hash|class|branch)"\s*:/;

    await t.test("activation gates, idempotency and concurrent username claims", async () => {
      const me = await call(A, "GET", "/api/social/me");
      assert.equal(me.status, 200);
      assert.equal(me.body.activated, false);
      assert.equal(me.body.eligible, true);
      assert.equal(me.body.suggestions.displayName, "Alice M.");
      assert.equal((await activate(F, "farah.q")).body.code, "EMAIL_NOT_VERIFIED");
      assert.equal((await activate(E, "emna.q")).body.code, "CLASS_NOT_ELIGIBLE");
      assert.equal((await activate(G, "gael.q")).body.code, "NOT_A_STUDENT");
      assert.equal((await activate(A, "alice.q", { acceptRules: false })).body.code, "RULES_NOT_ACCEPTED");
      assert.equal((await activate(A, "alice.q", { rulesVersion: "old" })).body.code, "RULES_NOT_ACCEPTED");
      const parallel = await Promise.all(Array.from({ length: 10 }, () => activate(A, "alice.q")));
      assert.deepEqual(parallel.map(r => r.status).sort(), [200, 200, 200, 200, 200, 200, 200, 200, 200, 201]);
      assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM student_profiles WHERE user_id = $1", [A])).rows[0].n, 1);
      const race = await Promise.all([activate(Y1, "same.name"), activate(Y2, "same.name")]);
      assert.deepEqual(race.map(r => r.status).sort(), [201, 409]);
      assert.equal(race.find(r => r.status === 409).body.code, "USERNAME_TAKEN");
      for (const [who, username] of [[B, "bob.q"], [C, "chris.q"], [D, "dina.q"], [H, "hedi.q"], [X, "xavier.q"], [R, "rami.q"], [T1, "tone.q"], [T2, "ttwo.q"], [T3, "tthree.q"], [T4, "tfour.q"]]) {
        const result = await activate(who, username);
        assert.ok([200, 201].includes(result.status), username + " " + JSON.stringify(result.body));
      }
      assert.equal((await activate(A, "ALICE.Q")).status, 200, "already activated → idempotent");
      assert.equal((await call(A, "GET", "/api/social/username-available?u=bob.q")).body.available, false);
      assert.equal((await call(A, "GET", "/api/social/username-available?u=free.name")).body.available, true);
    });

    await t.test("discovery is scoped, paginated, bounded and leaks no private fields", async () => {
      const page = await call(A, "GET", "/api/social/discover?limit=50");
      assert.equal(page.status, 200);
      const ids = page.body.items.map(item => item.id);
      for (const visible of [X, R, T1]) assert.ok(ids.includes(visible));
      for (const hidden of [A, D, E, F, G, H]) assert.ok(!ids.includes(hidden), "excluded " + hidden);
      assert.ok(!("total" in page.body));
      assert.doesNotMatch(JSON.stringify(page.body), PRIVATE);
      const seen = [];
      let cursor = null;
      do {
        const next = await call(A, "GET", `/api/social/discover?limit=2${cursor ? "&cursor=" + cursor : ""}`);
        assert.ok(next.body.items.length <= 2);
        seen.push(...next.body.items.map(item => item.id));
        cursor = next.body.nextCursor;
      } while (cursor);
      assert.deepEqual([...seen].sort(), [...ids].sort(), "keyset pages cover the set once");
      assert.deepEqual((await call(A, "GET", "/api/social/discover?q=xav")).body.items.map(i => i.id), [X]);
      assert.deepEqual((await call(A, "GET", "/api/social/discover?q=@xavier")).body.items.map(i => i.id), [X]);
      assert.equal((await call(A, "GET", "/api/social/discover?q=x")).status, 400);
      assert.equal((await call(A, "GET", "/api/social/discover?q=" + "a".repeat(31))).status, 400);
      assert.equal((await call(A, "GET", "/api/social/discover?q=%25")).status, 400, "lone wildcard is too short");
      assert.equal((await call(A, "GET", "/api/social/discover?q=%25%25")).body.items.length, 0, "LIKE wildcards are escaped");
      assert.equal((await call(A, "GET", "/api/social/discover?cursor=garbage")).status, 400);
      assert.equal((await call(H, "GET", "/api/social/discover")).body.items.length, 0, "free-course-only student discovers nobody");
    });

    await t.test("profile lookups: uniform 404 for every non-visible reason", async () => {
      const ok = await call(A, "GET", "/api/social/profiles/xavier.q");
      assert.equal(ok.status, 200);
      assert.deepEqual(Object.keys(ok.body).sort(), ["academic", "avatar", "displayName", "id", "relationship", "username"]);
      assert.equal(ok.body.avatar.kind, "initials");
      assert.doesNotMatch(JSON.stringify(ok.body), PRIVATE);
      const missing = await call(A, "GET", "/api/social/profiles/nobody.here");
      for (const username of ["dina.q", "hedi.q", "../etc", "x"]) {
        const result = await call(A, "GET", "/api/social/profiles/" + encodeURIComponent(username));
        assert.equal(result.status, 404, username);
        assert.deepEqual(result.body, missing.body);
      }
      assert.equal((await call(A, "POST", "/api/social/connections", { targetId: D })).status, 404, "other year cannot be requested");
      assert.equal((await call(A, "POST", "/api/social/connections", { targetId: G })).status, 404, "admins are never classmates");
      assert.equal((await call(A, "POST", "/api/social/connections", { targetId: "not-a-uuid" })).status, 400);
      assert.equal((await call(A, "POST", "/api/social/connections", { targetId: A })).status, 400);
    });

    const notifications = async (where, args) => (await db.query(`SELECT user_id, type, social_actor_id FROM notifications WHERE type LIKE 'social_%' AND ${where}`, args)).rows;

    await t.test("concurrent reciprocal requests auto-accept exactly once", async () => {
      const [first, second] = await Promise.all([call(A, "POST", "/api/social/connections", { targetId: B }), call(B, "POST", "/api/social/connections", { targetId: A })]);
      assert.equal(first.status, 200); assert.equal(second.status, 200);
      const rows = (await db.query("SELECT status FROM student_connections WHERE user_low = LEAST($1::uuid,$2::uuid) AND user_high = GREATEST($1::uuid,$2::uuid)", [A, B])).rows;
      assert.deepEqual(rows, [{ status: "accepted" }]);
      const pair = await notifications("user_id = ANY($1)", [[A, B]]);
      assert.equal(pair.filter(n => n.type === "social_request").length, 0, "request notice removed once accepted");
      assert.equal(pair.filter(n => n.type === "social_accepted").length, 1);
      assert.deepEqual((await call(A, "GET", "/api/social/connections")).body.items.map(i => i.id), [B]);
    });

    await t.test("duplicate concurrent requests create one row, one notification, one quota unit", async () => {
      const quota = async () => (await db.query("SELECT COALESCE(SUM(hits),0)::int AS hits FROM rate_limit_counters WHERE bucket = $1", [`social.request:${A}`])).rows[0].hits;
      const quotaBefore = await quota();
      const results = await Promise.all(Array.from({ length: 20 }, () => call(A, "POST", "/api/social/connections", { targetId: C })));
      assert.ok(results.every(r => r.status === 200), JSON.stringify(results.map(r => r.body)));
      assert.equal(results.filter(r => r.body.changed).length, 1);
      assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM student_connections WHERE status='pending' AND requester_id=$1", [A])).rows[0].n, 1);
      assert.equal((await notifications("user_id = $1 AND type = 'social_request'", [C])).length, 1);
      assert.equal(await quota() - quotaBefore, 1);
      assert.deepEqual((await call(C, "GET", "/api/social/requests/incoming")).body.items.map(i => i.id), [A]);
      assert.deepEqual((await call(A, "GET", "/api/social/requests/outgoing")).body.items.map(i => i.id), [C]);
    });

    await t.test("silent decline, cooldown, cancel and idempotent repeats", async () => {
      assert.equal((await call(C, "POST", `/api/social/connections/${A}/decline`)).body.changed, true);
      assert.equal((await call(C, "POST", `/api/social/connections/${A}/decline`)).body.changed, false, "idempotent");
      assert.equal((await notifications("user_id = $1 AND type = 'social_request'", [C])).length, 0);
      assert.deepEqual((await call(A, "GET", "/api/social/requests/outgoing")).body.items.map(i => i.id), [C], "requester still sees « sent »");
      assert.equal((await call(C, "GET", "/api/social/requests/incoming")).body.items.length, 0);
      const repeat = await call(A, "POST", "/api/social/connections", { targetId: C });
      assert.deepEqual([repeat.body.state, repeat.body.changed], ["outgoing", false]);
      assert.equal((await notifications("user_id = $1", [C])).length, 0, "no new notification during cooldown");
      assert.equal((await call(A, "DELETE", `/api/social/connections/${C}`)).body.changed, true);
      assert.equal((await call(A, "GET", "/api/social/requests/outgoing")).body.items.length, 0);
      assert.equal((await db.query("SELECT status FROM student_connections WHERE requester_id=$1 AND status='declined'", [A])).rowCount, 1, "cooldown row kept");
      const again = await call(A, "POST", "/api/social/connections", { targetId: C });
      assert.deepEqual([again.body.state, again.body.changed], ["outgoing", false]);
      assert.equal((await notifications("user_id = $1", [C])).length, 0);
      // The decliner may change their mind at any time.
      assert.equal((await call(C, "POST", "/api/social/connections", { targetId: A })).body.state, "outgoing");
      assert.equal((await call(A, "POST", `/api/social/connections/${C}/accept`)).body.state, "connected");
      assert.equal((await call(A, "POST", `/api/social/connections/${C}/accept`)).body.changed, false, "idempotent accept");
      assert.equal((await call(A, "DELETE", `/api/social/connections/${C}`)).body.changed, true, "remove");
      assert.equal((await call(A, "DELETE", `/api/social/connections/${C}`)).body.changed, false, "idempotent remove");
    });

    await t.test("durable daily cap cannot be bypassed by concurrent requests", async () => {
      const results = await Promise.all([T1, T2, T3, T4].map(id => call(R, "POST", "/api/social/connections", { targetId: id })));
      assert.equal(results.filter(r => r.status === 200).length, 3);
      const limited = results.find(r => r.status === 429);
      assert.equal(limited.body.code, "RATE_LIMITED");
      assert.ok(Number(limited.headers.get("retry-after")) > 0);
      assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM student_connections WHERE requester_id=$1", [R])).rows[0].n, 3);
    });

    await t.test("a failed notification rolls back the request and its quota (atomicity), and a retry succeeds", async () => {
      await db.query(`CREATE FUNCTION social_test_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected failure'; END $$`);
      await db.query(`CREATE TRIGGER social_test_fail BEFORE INSERT ON notifications FOR EACH ROW WHEN (NEW.type = 'social_request') EXECUTE FUNCTION social_test_fail()`);
      try {
        const failed = await call(T4, "POST", "/api/social/connections", { targetId: A });
        assert.equal(failed.status, 500);
        assert.doesNotMatch(JSON.stringify(failed.body), /injected|notifications|trigger/i, "no internals leaked");
        assert.equal((await db.query("SELECT 1 FROM student_connections WHERE requester_id = $1", [T4])).rowCount, 0);
        assert.equal((await db.query("SELECT 1 FROM rate_limit_counters WHERE bucket = $1", [`social.request:${T4}`])).rowCount, 0);
      } finally {
        await db.query("DROP TRIGGER social_test_fail ON notifications; DROP FUNCTION social_test_fail()");
      }
      const retried = await call(T4, "POST", "/api/social/connections", { targetId: A });
      assert.deepEqual([retried.status, retried.body.changed], [200, true]);
      assert.equal((await notifications("user_id = $1 AND social_actor_id = $2", [A, T4])).length, 1);
      assert.equal((await call(A, "POST", `/api/social/connections/${T4}/decline`)).status, 200);
    });

    await t.test("presence is approximate, coalesced and visible only to allowed connections", async () => {
      assert.equal((await call(A, "POST", "/api/social/presence/ping")).status, 204);
      const firstSeen = (await db.query("SELECT last_seen_at FROM student_presence WHERE user_id=$1", [A])).rows[0].last_seen_at;
      await call(A, "POST", "/api/social/presence/ping");
      assert.deepEqual((await db.query("SELECT last_seen_at FROM student_presence WHERE user_id=$1", [A])).rows[0].last_seen_at, firstSeen, "no second write within the interval");
      const listed = (await call(B, "GET", "/api/social/connections")).body.items[0];
      assert.deepEqual(listed.presence, { state: "online", approximate: true });
      assert.equal((await call(B, "GET", "/api/social/profiles/alice.q")).body.presence.state, "online");
      assert.equal((await call(X, "GET", "/api/social/profiles/alice.q")).body.presence, undefined, "classmates who are not connections never see it");
      assert.equal((await call(A, "PATCH", "/api/social/me", { presenceVisibility: "nobody" })).status, 200);
      assert.equal((await call(B, "GET", "/api/social/connections")).body.items[0].presence, undefined);
      await call(A, "PATCH", "/api/social/me", { presenceVisibility: "connections" });
      assert.equal((await call(F, "POST", "/api/social/presence/ping")).status, 204);
      assert.equal((await db.query("SELECT 1 FROM student_presence WHERE user_id=$1", [F])).rowCount, 0, "students without a profile are not tracked");
    });

    await t.test("privacy settings and course expiry change discovery but keep relationships", async () => {
      assert.equal((await call(A, "PATCH", "/api/social/me", { discoverability: "nobody" })).status, 200);
      assert.ok(!(await call(X, "GET", "/api/social/discover")).body.items.some(i => i.id === A));
      assert.equal((await call(B, "GET", "/api/social/profiles/alice.q")).status, 200, "connections still see the profile");
      assert.equal((await call(X, "GET", "/api/social/profiles/alice.q")).status, 404);
      await call(A, "PATCH", "/api/social/me", { discoverability: "classmates" });
      assert.equal((await call(A, "PATCH", "/api/social/me", { email: "x" })).status, 400, "unknown fields refused");
      assert.equal((await call(A, "PATCH", "/api/social/me", { presenceVisibility: "everyone" })).status, 400);
      await db.query("UPDATE enrollments SET expires_at = NOW() - interval '1 day' WHERE user_id = $1 AND course_id = $2", [B, paid]);
      assert.ok(!(await call(A, "GET", "/api/social/discover")).body.items.some(i => i.id === B), "expired course leaves discovery");
      assert.deepEqual((await call(A, "GET", "/api/social/connections")).body.items.map(i => i.id), [B], "connection kept");
      assert.equal((await call(B, "POST", "/api/social/connections", { targetId: X })).status, 404, "new requests need current classmates");
      await db.query("UPDATE enrollments SET expires_at = NULL WHERE user_id = $1 AND course_id = $2", [B, paid]);
    });

    await t.test("deactivated and ineligible accounts become dormant, not deleted", async () => {
      await db.query("UPDATE users SET deactivated_at = NOW() WHERE id = $1", [B]);
      assert.equal((await call(A, "GET", "/api/social/connections")).body.items.length, 0);
      assert.equal((await call(A, "GET", "/api/social/profiles/bob.q")).status, 404);
      assert.equal((await call(B, "GET", "/api/social/me")).status, 403, "the deactivated student loses API access");
      assert.equal((await db.query("SELECT 1 FROM student_connections WHERE status='accepted' AND $1 IN (user_low,user_high)", [B])).rowCount, 1);
      await db.query("UPDATE users SET deactivated_at = NULL, class = 'other' WHERE id = $1", [B]);
      assert.equal((await call(A, "GET", "/api/social/connections")).body.items.length, 0, "class « Autre » → dormant");
      assert.equal((await call(B, "GET", "/api/social/connections")).status, 200);
      assert.equal((await call(B, "POST", "/api/social/connections", { targetId: X })).body.code, "CLASS_NOT_ELIGIBLE");
      assert.equal((await call(B, "POST", "/api/social/blocks", { targetId: X })).status, 204, "safety actions stay available");
      await call(B, "DELETE", `/api/social/blocks/${X}`);
      await db.query("UPDATE users SET class = 'bac' WHERE id = $1", [B]);
      assert.deepEqual((await call(A, "GET", "/api/social/connections")).body.items.map(i => i.id), [B], "visible again");
    });

    await t.test("blocking overrides everything and unblocking does not reconnect", async () => {
      assert.equal((await call(B, "POST", "/api/social/connections", { targetId: X })).status, 200);
      assert.equal((await notifications("user_id = $1 AND social_actor_id = $2", [X, B])).length, 1);
      assert.equal((await call(X, "POST", "/api/social/blocks", { targetId: B })).status, 204);
      assert.equal((await call(X, "POST", "/api/social/blocks", { targetId: B })).status, 204, "idempotent");
      assert.equal((await notifications("user_id = $1 AND social_actor_id = $2", [X, B])).length, 0, "request notice removed");
      assert.equal((await db.query("SELECT 1 FROM student_connections WHERE user_low = LEAST($1::uuid,$2::uuid) AND user_high = GREATEST($1::uuid,$2::uuid)", [X, B])).rowCount, 0);
      assert.equal((await call(B, "GET", "/api/social/profiles/xavier.q")).status, 404);
      assert.equal((await call(X, "GET", "/api/social/profiles/bob.q")).status, 404);
      assert.ok(!(await call(B, "GET", "/api/social/discover")).body.items.some(i => i.id === X));
      assert.equal((await call(B, "POST", "/api/social/connections", { targetId: X })).status, 404);
      assert.deepEqual((await call(X, "GET", "/api/social/blocks")).body.items.map(i => i.id), [B]);
      assert.equal((await call(X, "POST", "/api/social/blocks", { targetId: randomUUID() })).status, 204, "unknown target: same answer");
      assert.equal((await call(X, "DELETE", `/api/social/blocks/${B}`)).status, 204);
      assert.equal((await call(B, "GET", "/api/social/profiles/xavier.q")).body.relationship.state, "none");
    });

    await t.test("reports, moderation and audit trail", async () => {
      assert.equal((await call(A, "POST", "/api/social/reports", { targetId: X, reason: "spam", details: "Message gênant" })).status, 202);
      assert.equal((await call(A, "POST", "/api/social/reports", { targetId: X, reason: "harassment" })).status, 202);
      assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM student_reports WHERE reporter_id=$1", [A])).rows[0].n, 1, "duplicate open report merged");
      assert.equal((await call(A, "POST", "/api/social/reports", { targetId: X, reason: "bad" })).status, 400);
      assert.equal((await call(A, "POST", "/api/social/reports", { targetId: randomUUID(), reason: "spam" })).status, 202, "no oracle");
      assert.equal((await call(A, "GET", "/api/admin/social/reports")).status, 403, "students cannot moderate");
      process.env.SOCIAL_MODERATION_ENABLED = "true";
      const queue = await call(G, "GET", "/api/admin/social/reports", null, "admin");
      assert.equal(queue.status, 200);
      const report = queue.body.reports.find(r => r.target_user_id === X);
      assert.equal(report.reason, "harassment");
      assert.equal(report.details, "Message gênant");
      assert.equal((await call(G, "PATCH", `/api/admin/social/reports/${report.id}`, { status: "actioned", resolutionNote: "Averti" }, "admin")).status, 200);
      assert.equal((await notifications("user_id = $1 AND type = 'social_report'", [A])).length, 1, "reporter told it was handled");
      assert.equal((await call(G, "POST", `/api/admin/social/students/${R}/moderation`, { action: "restrict" }, "admin")).status, 200);
      assert.equal((await call(R, "POST", "/api/social/connections", { targetId: X })).body.code, "SOCIAL_RESTRICTED");
      assert.equal((await call(R, "PATCH", "/api/social/me", { displayName: "Rami Nouveau" })).status, 403);
      assert.equal((await call(R, "PATCH", "/api/social/me", { discoverability: "nobody" })).status, 200, "privacy still editable");
      assert.equal((await call(R, "POST", "/api/social/blocks", { targetId: X })).status, 204, "can still block");
      await call(G, "POST", `/api/admin/social/students/${X}/moderation`, { action: "reset_name", reportId: report.id }, "admin");
      const renamed = (await db.query("SELECT username, display_name FROM student_profiles WHERE user_id=$1", [X])).rows[0];
      assert.match(renamed.username, /^eleve\d{6}$/); assert.equal(renamed.display_name, "Élève");
      await call(G, "POST", `/api/admin/social/students/${X}/moderation`, { action: "hide" }, "admin");
      assert.ok(!(await call(A, "GET", "/api/social/discover")).body.items.some(i => i.id === X));
      await call(G, "POST", `/api/admin/social/students/${X}/moderation`, { action: "restore" }, "admin");
      const audit = await call(G, "GET", "/api/admin/audit-log", null, "admin");
      const actions = audit.body.entries.map(e => e.action);
      for (const action of ["social.report.status", "social.profile.restrict", "social.profile.reset_name", "social.profile.hide", "social.profile.restore"]) assert.ok(actions.includes(action), action);
      assert.doesNotMatch(JSON.stringify(audit.body.entries.map(e => e.metadata)), /Averti|Message gênant|@example/);
      assert.equal((await call(A, "GET", "/api/admin/audit-log")).status, 403);
    });

    await t.test("admin avatar catalog: empty by default, validated uploads, safe deactivation and deletion", async () => {
      assert.deepEqual((await call(A, "GET", "/api/social/avatars")).body.avatars, []);
      assert.equal((await call(A, "GET", "/api/admin/social/avatars")).status, 403);
      const created = await call(G, "POST", "/api/admin/social/avatars", { slug: "astro-01", name: "Astronaute", category: "espace" }, "admin");
      assert.equal(created.status, 201);
      const id = created.body.avatar.id;
      assert.equal((await call(G, "POST", "/api/admin/social/avatars", { slug: "astro-01", name: "Dup" }, "admin")).status, 409);
      assert.equal((await call(G, "PATCH", `/api/admin/social/avatars/${id}`, { isActive: true }, "admin")).body.code, "IMAGE_REQUIRED");
      assert.equal((await call(G, "PUT", `/api/admin/social/avatars/${id}/image`, { data: png(256, 128) }, "admin")).body.code, "IMAGE_NOT_SQUARE");
      assert.equal(stored.size, 0, "invalid images never reach storage");
      assert.equal((await call(G, "PUT", `/api/admin/social/avatars/${id}/image`, { data: png(256, 256) }, "admin")).status, 200);
      const firstKey = [...stored.keys()][0];
      assert.match(firstKey, /^social-avatars\/astro-01\/[0-9a-f]{64}\.png$/, "content-addressed key");
      assert.equal((await call(G, "PATCH", `/api/admin/social/avatars/${id}`, { isActive: true, displayOrder: 2 }, "admin")).status, 200);
      assert.equal((await call(G, "PATCH", `/api/admin/social/avatars/${id}`, { slug: "other" }, "admin")).body.code, "SLUG_IMMUTABLE");
      const list = (await call(A, "GET", "/api/social/avatars")).body.avatars;
      assert.deepEqual(list.map(a => a.id), [id]);
      const image = await call(A, "GET", `/api/social/avatars/${id}/image`);
      assert.equal(image.status, 302);
      assert.match(image.headers.get("location"), /^https:\/\/r2\.invalid\//);
      assert.equal((await call(A, "PATCH", "/api/social/me", { avatarId: id })).body.profile.avatar.kind, "image");
      assert.equal((await call(G, "PUT", `/api/admin/social/avatars/${id}/image`, { data: webpVp8x(512, 512) }, "admin")).status, 200);
      assert.deepEqual(removed, [firstKey], "replaced object cleaned up");
      assert.equal((await call(G, "PATCH", `/api/admin/social/avatars/${id}`, { isActive: false }, "admin")).status, 200);
      assert.equal((await call(C, "PATCH", "/api/social/me", { avatarId: id })).body.code, "AVATAR_UNAVAILABLE", "no new selections");
      assert.equal((await call(B, "GET", "/api/social/profiles/alice.q")).body.avatar.kind, "image", "existing reference kept");
      assert.equal((await call(G, "DELETE", `/api/admin/social/avatars/${id}`, null, "admin")).body.code, "AVATAR_IN_USE");
      await call(A, "PATCH", "/api/social/me", { avatarId: null });
      assert.equal((await call(G, "DELETE", `/api/admin/social/avatars/${id}`, null, "admin")).status, 204);
      assert.equal(stored.size, 0, "storage cleaned after deletion");
      const audit = (await db.query("SELECT action FROM admin_audit_log WHERE subject_type = 'avatar' ORDER BY id")).rows.map(r => r.action);
      assert.deepEqual(audit, ["social.avatar.create", "social.avatar.image_upload", "social.avatar.activate", "social.avatar.image_replace", "social.avatar.deactivate", "social.avatar.delete"]);
    });

    const admin = (method, path, body) => call(G, method, path, body, "admin");
    const objectsFor = slug => [...stored.keys()].filter(key => key.startsWith(`social-avatars/${slug}/`));

    await t.test("bulk upsert by stable slug: idempotent retries, conflicts, replacement and concurrency", async () => {
      const item = (slug, data, extra = {}) => admin("PUT", `/api/admin/social/avatars/by-slug/${slug}`, { name: slug, category: "espace", data, ...extra });
      const first = await item("comet", png(256, 256));
      assert.deepEqual([first.status, first.body.status], [201, "created"]);
      assert.equal(first.body.avatar.is_active, false, "inactive unless requested");
      const hits = async () => (await db.query("SELECT COALESCE(SUM(hits),0)::int AS n FROM rate_limit_counters WHERE bucket = $1", [`social.avatar-upload:${G}`])).rows[0].n;
      const quota = await hits();
      const retry = await item("comet", png(256, 256));
      assert.deepEqual([retry.status, retry.body.status, retry.body.avatar.id], [200, "unchanged", first.body.avatar.id]);
      assert.equal(await hits(), quota, "identical retry is free");
      assert.equal(objectsFor("comet").length, 1);
      const conflict = await item("comet", png(512, 512));
      assert.deepEqual([conflict.status, conflict.body.code], [409, "AVATAR_EXISTS"]);
      assert.equal(objectsFor("comet").length, 1, "refused upload removed from storage");
      const replaced = await item("comet", png(512, 512), { replace: true });
      assert.equal(replaced.body.status, "replaced");
      assert.equal(objectsFor("comet").length, 1, "old object removed after replacement");
      assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM avatar_catalog WHERE slug = 'comet'")).rows[0].n, 1);
      // Five concurrent identical uploads of a new slug → one row, one object.
      const burst = await Promise.all(Array.from({ length: 5 }, () => item("nova", jpeg(300, 300), { isActive: true })));
      assert.deepEqual(burst.map(r => r.body.status).sort(), ["created", "unchanged", "unchanged", "unchanged", "unchanged"]);
      assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM avatar_catalog WHERE slug = 'nova' AND is_active")).rows[0].n, 1);
      assert.equal(objectsFor("nova").length, 1);
      // Validation happens before any storage write.
      for (const [slug, data, code] of [["bad", png(300, 200), "IMAGE_NOT_SQUARE"], ["bad", "AAAA", "IMAGE_INVALID"], ["Bad_Slug", png(256, 256), "INVALID_SLUG"]]) {
        assert.equal((await item(slug, data)).body.code, code);
      }
      assert.equal(objectsFor("bad").length, 0);
      assert.equal((await admin("PUT", "/api/admin/social/avatars/by-slug/x1", { name: "x", category: "Bad Cat", data: png(256, 256) })).body.code, "INVALID_CATEGORY");
    });

    await t.test("partial failures between storage and PostgreSQL never leave referenced objects deleted or rows without objects", async () => {
      storageFaults.upload = true;
      const outage = await admin("PUT", "/api/admin/social/avatars/by-slug/orbit", { name: "Orbit", data: png(256, 256) });
      storageFaults.upload = false;
      assert.equal(outage.status, 500);
      assert.equal((await db.query("SELECT 1 FROM avatar_catalog WHERE slug = 'orbit'")).rowCount, 0, "no row without an object");
      await db.query(`CREATE FUNCTION avatar_test_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected'; END $$`);
      await db.query(`CREATE TRIGGER avatar_test_fail BEFORE INSERT ON avatar_catalog FOR EACH ROW WHEN (NEW.slug = 'orbit') EXECUTE FUNCTION avatar_test_fail()`);
      try {
        assert.equal((await admin("PUT", "/api/admin/social/avatars/by-slug/orbit", { name: "Orbit", data: png(256, 256) })).status, 500);
        assert.equal(objectsFor("orbit").length, 0, "object uploaded before the failed commit was removed");
      } finally {
        await db.query("DROP TRIGGER avatar_test_fail ON avatar_catalog; DROP FUNCTION avatar_test_fail()");
      }
      assert.equal((await admin("PUT", "/api/admin/social/avatars/by-slug/orbit", { name: "Orbit", data: png(256, 256) })).body.status, "created", "retry succeeds");
      // A failed cleanup leaves an audited orphan, never a broken catalog row.
      storageFaults.remove = true;
      const swap = await admin("PUT", "/api/admin/social/avatars/by-slug/orbit", { name: "Orbit", data: png(384, 384), replace: true });
      storageFaults.remove = false;
      assert.equal(swap.body.status, "replaced");
      assert.equal(objectsFor("orbit").length, 2, "old object kept because deletion failed");
      assert.equal((await db.query("SELECT 1 FROM admin_audit_log WHERE action = 'social.avatar.orphaned_object'")).rowCount, 1);
      const row = (await db.query("SELECT storage_key FROM avatar_catalog WHERE slug = 'orbit'")).rows[0];
      assert.ok(stored.has(row.storage_key), "the referenced object is always present");
    });

    await t.test("metadata is stripped losslessly before storage", async () => {
      const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(256, 0); ihdr.writeUInt32BE(256, 4); ihdr[8] = 8; ihdr[9] = 6;
      const withText = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", ihdr), chunk("tEXt", Buffer.from("Author\0Secret GPS 36.8,10.1")),
        chunk("eXIf", Buffer.from("MM\0*exif")), chunk("IDAT", Buffer.alloc(4)), chunk("IEND")]);
      const prepared = prepareAvatarImage(withText.toString("base64"));
      assert.ok(prepared.strippedBytes > 0);
      assert.doesNotMatch(prepared.bytes.toString("latin1"), /Secret GPS|tEXt|eXIf/);
      const exif = Buffer.from([0xff, 0xe1, 0x00, 0x0a, ...Buffer.from("Exif\0\0GP")]);
      const jpg = Buffer.from(jpeg(300, 300), "base64");
      const withExif = Buffer.concat([jpg.subarray(0, 2), exif, jpg.subarray(2)]);
      const cleanJpg = prepareAvatarImage(withExif.toString("base64"));
      assert.equal(cleanJpg.bytes.length, jpg.length, "APP1 segment removed, everything else identical");
      assert.equal(prepareAvatarImage(png(256, 256)).sha256, prepareAvatarImage("data:image/png;base64," + png(256, 256)).sha256);
      const result = await admin("PUT", "/api/admin/social/avatars/by-slug/meta-test", { name: "Meta", data: withText.toString("base64") });
      assert.equal(result.body.status, "created");
      assert.doesNotMatch(stored.get(objectsFor("meta-test")[0]).toString("latin1"), /Secret GPS/);
    });

    await t.test("admin list: search, category and status filters with pagination", async () => {
      const page1 = await admin("GET", "/api/admin/social/avatars?limit=2&page=1");
      assert.equal(page1.body.avatars.length, 2);
      assert.ok(page1.body.total >= 4);
      const page2 = await admin("GET", "/api/admin/social/avatars?limit=2&page=2");
      assert.equal(page2.body.avatars.filter(a => page1.body.avatars.some(b => b.id === a.id)).length, 0);
      assert.deepEqual((await admin("GET", "/api/admin/social/avatars?q=nov")).body.avatars.map(a => a.slug), ["nova"]);
      assert.ok((await admin("GET", "/api/admin/social/avatars?category=espace")).body.avatars.every(a => a.category === "espace"));
      assert.deepEqual((await admin("GET", "/api/admin/social/avatars?status=active")).body.avatars.map(a => a.slug), ["nova"]);
      assert.ok((await admin("GET", "/api/admin/social/avatars")).body.categories.some(c => c.category === "espace"));
      assert.equal((await admin("GET", "/api/admin/social/avatars?status=weird")).status, 400);
      assert.equal((await admin("GET", "/api/admin/social/avatars?q=%25%25")).body.avatars.length, 0, "LIKE wildcards escaped");
      const nova = (await admin("GET", "/api/admin/social/avatars?q=nova")).body.avatars[0];
      assert.match(nova.image_url, /^\/api\/admin\/social\/avatars\/.+\/image\?v=[0-9a-f]{12}$/);
      assert.equal(nova.usage_count, 0);
      await call(A, "PATCH", "/api/social/me", { avatarId: nova.id });
      assert.equal((await admin("GET", "/api/admin/social/avatars?status=in_use")).body.avatars[0].usage_count, 1, "assignment count shown");
      assert.equal((await admin("DELETE", `/api/admin/social/avatars/${nova.id}`)).body.code, "AVATAR_IN_USE");
      assert.ok(objectsFor("nova").length === 1, "image of an assigned avatar is never deleted");
      await call(A, "PATCH", "/api/social/me", { avatarId: null });
    });

    await t.test("admin authorization follows the CURRENT database role and status", async () => {
      const paths = [["GET", "/api/admin/social/avatars"], ["GET", "/api/admin/social/reports"], ["GET", "/api/admin/audit-log"]];
      const page = (who, role) => fetch(base + "/admin/pages/students.html", { redirect: "manual", headers: { cookie: `synta_access=${token(who, role)}` } }).then(r => r.status);
      process.env.SOCIAL_MODERATION_ENABLED = "true";
      for (const [method, path] of paths) assert.equal((await admin(method, path)).status, 200, path);
      assert.equal(await page(G, "admin"), 200);
      // Demotion takes effect immediately although the token still claims "admin".
      await db.query("UPDATE users SET role = 'user' WHERE id = $1", [G]);
      for (const [method, path] of paths) assert.equal((await admin(method, path)).status, 403, "demoted " + path);
      assert.equal(await page(G, "admin"), 403);
      await db.query("UPDATE users SET role = 'admin', deactivated_at = NOW() WHERE id = $1", [G]);
      for (const [method, path] of paths) assert.equal((await admin(method, path)).status, 403, "suspended " + path);
      assert.equal(await page(G, "admin"), 403);
      await db.query("UPDATE users SET deactivated_at = NULL WHERE id = $1", [G]);
      assert.equal((await admin("GET", "/api/admin/social/avatars")).status, 200, "restored");
      // A student token forged with role "admin" is refused because the database says "user".
      assert.equal((await call(A, "GET", "/api/admin/social/avatars", null, "admin")).status, 403);
      assert.equal(await page(A, "admin"), 403);
      const anonymous = await fetch(base + "/api/admin/social/avatars");
      assert.equal(anonymous.status, 401);
      assert.equal((await fetch(base + "/admin/pages/students.html", { redirect: "manual", headers: { accept: "text/html" } })).status, 302);
      const ghost = randomUUID();
      assert.equal((await call(ghost, "GET", "/api/admin/social/avatars", null, "admin")).status, 403, "deleted account");
      // Feature page hidden while its flag is off, even for admins.
      assert.equal(await (await fetch(base + "/admin/pages/avatars.html", { headers: { cookie: `synta_access=${token(G, "admin")}` } })).status, 200);
      process.env.SOCIAL_AVATAR_ADMIN_ENABLED = "false";
      assert.equal(await (await fetch(base + "/admin/pages/avatars.html", { headers: { cookie: `synta_access=${token(G, "admin")}` } })).status, 404);
      assert.equal((await admin("GET", "/api/admin/social/avatars")).status, 404);
      process.env.SOCIAL_AVATAR_ADMIN_ENABLED = "true";
    });

    await t.test("acceptance revalidates current eligibility; concurrent accept/block/suspend/opt-out stay consistent", async () => {
      const pair = async label => {
        const a = await user(label + "-a"), b = await user(label + "-b");
        await enroll(a, paid); await enroll(b, paid);
        await activate(a, label + ".a"); await activate(b, label + ".b");
        assert.equal((await call(a, "POST", "/api/social/connections", { targetId: b })).body.state, "outgoing");
        return [a, b];
      };
      const connection = async (a, b) => (await db.query(
        "SELECT status FROM student_connections WHERE user_low = LEAST($1::uuid,$2::uuid) AND user_high = GREATEST($1::uuid,$2::uuid)", [a, b])).rows[0]?.status;
      // Course expired after the request: acceptance refused, request kept, accepted once access returns.
      const [p1, p2] = await pair("exp");
      await db.query("UPDATE enrollments SET expires_at = NOW() - interval '1 day' WHERE user_id = $1", [p1]);
      const refused = await call(p2, "POST", `/api/social/connections/${p1}/accept`);
      assert.deepEqual([refused.status, refused.body.code], [403, "CONNECTION_NOT_ALLOWED"]);
      assert.equal(await connection(p1, p2), "pending");
      await db.query("UPDATE enrollments SET expires_at = NULL WHERE user_id = $1", [p1]);
      assert.equal((await call(p2, "POST", `/api/social/connections/${p1}/accept`)).body.state, "connected");
      // Requester restricted by moderation after sending.
      const [r1, r2] = await pair("res");
      await admin("POST", `/api/admin/social/students/${r1}/moderation`, { action: "restrict" });
      assert.equal((await call(r2, "POST", `/api/social/connections/${r1}/accept`)).body.code, "SOCIAL_RESTRICTED");
      // Requester changed school year (admin edit) after sending.
      const [y1, y2] = await pair("year");
      await db.query("UPDATE users SET class = '3eme' WHERE id = $1", [y1]);
      assert.equal((await call(y2, "POST", `/api/social/connections/${y1}/accept`)).body.code, "CONNECTION_NOT_ALLOWED");
      // Races: every outcome must be consistent; no 500s.
      for (let round = 0; round < 6; round++) {
        const [b1, b2] = await pair("blk" + round);
        const [accept, block] = await Promise.all([call(b2, "POST", `/api/social/connections/${b1}/accept`), call(b1, "POST", "/api/social/blocks", { targetId: b2 })]);
        assert.ok([200, 404].includes(accept.status), "accept vs block " + accept.status);
        assert.equal(block.status, 204);
        assert.equal(await connection(b1, b2), undefined, "a block always wins: no relationship remains");
        const [d1, d2] = await pair("dea" + round);
        const [acceptD] = await Promise.all([call(d2, "POST", `/api/social/connections/${d1}/accept`),
          db.query("UPDATE users SET deactivated_at = NOW() WHERE id = $1", [d1])]);
        assert.ok([200, 404].includes(acceptD.status), "accept vs deactivation " + acceptD.status);
        const [o1, o2] = await pair("opt" + round);
        const [acceptO, optOut] = await Promise.all([call(o2, "POST", `/api/social/connections/${o1}/accept`),
          call(o1, "DELETE", "/api/social/me", { confirm: "DESACTIVER" })]);
        assert.ok([200, 404].includes(acceptO.status), "accept vs opt-out " + acceptO.status);
        assert.equal(optOut.status, 200);
        assert.equal(await connection(o1, o2), undefined, "opt-out always removes the relationship");
        const [h1, h2] = await pair("hid" + round);
        const [acceptH, hide] = await Promise.all([call(h2, "POST", `/api/social/connections/${h1}/accept`),
          admin("POST", `/api/admin/social/students/${h1}/moderation`, { action: "hide" })]);
        assert.ok([200, 404].includes(acceptH.status), "accept vs hide " + acceptH.status);
        assert.equal(hide.status, 200);
      }
      const orphans = await db.query(`SELECT 1 FROM student_connections c WHERE c.status = 'accepted'
        AND NOT EXISTS (SELECT 1 FROM student_profiles p WHERE p.user_id = c.user_low)`);
      assert.equal(orphans.rowCount, 0, "no accepted relationship with a missing profile");
    });

    await t.test("notification projection hides students who are no longer visible", async () => {
      const [n1, n2] = [await user("notif-a"), await user("notif-b")];
      await enroll(n1, paid); await enroll(n2, paid);
      await activate(n1, "notif.a"); await activate(n2, "notif.b");
      await call(n1, "POST", "/api/social/connections", { targetId: n2 });
      await db.query("INSERT INTO notifications(user_id,title,message,type) VALUES($1,'Séance','Rappel normal','info')", [n2]);
      const visible = await listUserNotifications(db, n2);
      const social = visible.find(n => n.type === "social_request");
      assert.equal(social.social_actor_id, n1);
      assert.match(social.message, /notif/);
      assert.equal(visible.find(n => n.type === "info").message, "Rappel normal");
      await db.query("UPDATE users SET deactivated_at = NOW() WHERE id = $1", [n1]);
      const redacted = (await listUserNotifications(db, n2)).find(n => n.type === "social_request");
      assert.deepEqual([redacted.title, redacted.message, redacted.link, redacted.social_actor_id],
        ["Camarades", "Cette notification n’est plus disponible.", null, null]);
      await db.query("UPDATE users SET deactivated_at = NULL WHERE id = $1", [n1]);
      assert.equal((await listUserNotifications(db, n2)).find(n => n.type === "social_request").social_actor_id, n1);
      process.env.SOCIAL_ENABLED = "false";
      assert.equal((await listUserNotifications(db, n2)).find(n => n.type === "social_request").social_actor_id, null, "feature off → redacted");
      process.env.SOCIAL_ENABLED = "true";
      await db.query("UPDATE student_profiles SET social_status = 'hidden' WHERE user_id = $1", [n1]);
      assert.equal((await listUserNotifications(db, n2)).find(n => n.type === "social_request").message, "Cette notification n’est plus disponible.");
      await db.query("UPDATE student_profiles SET social_status = 'active' WHERE user_id = $1", [n1]);
      await db.query("INSERT INTO student_blocks(blocker_id, blocked_id) VALUES($1,$2)", [n2, n1]);
      assert.equal((await listUserNotifications(db, n2)).find(n => n.type === "social_request").social_actor_id, null, "block → redacted");
      await db.query("DELETE FROM student_blocks WHERE blocker_id = $1", [n2]);
      await db.query("DELETE FROM student_profiles WHERE user_id = $1", [n1]);
      assert.equal((await listUserNotifications(db, n2)).find(n => n.type === "social_request").social_actor_id, null, "opted out → redacted");
      const route = await readFile(new URL("../routes/user-api.js", import.meta.url), "utf8");
      assert.doesNotMatch(route, /SELECT \* FROM notifications/);
      assert.match(route, /listUserNotifications\(pool, req\.user\.id\)/);
    });

    await t.test("isolated local storage: files written, streamed with safe headers, removed; path traversal refused", async () => {
      const dir = await (await import("node:fs/promises")).mkdtemp((await import("node:path")).join((await import("node:os")).tmpdir(), "avatar-local-"));
      const local = createLocalAvatarStorage(dir);
      configureAvatarStorage(local);
      try {
        const created = await admin("PUT", "/api/admin/social/avatars/by-slug/local-one", { name: "Local", data: png(256, 256), isActive: true });
        assert.equal(created.body.status, "created");
        const id = created.body.avatar.id;
        const image = await fetch(`${base}/api/admin/social/avatars/${id}/image`, { headers: { cookie: `synta_access=${token(G, "admin")}` } });
        assert.equal(image.status, 200);
        assert.equal(image.headers.get("content-type"), "image/png");
        assert.equal(image.headers.get("x-content-type-options"), "nosniff");
        assert.deepEqual(Buffer.from(await image.arrayBuffer()).subarray(0, 8), Buffer.from("89504e470d0a1a0a", "hex"));
        const studentImage = await fetch(`${base}/api/social/avatars/${id}/image`, { headers: { cookie: `synta_access=${token(A)}` } });
        assert.equal(studentImage.status, 200);
        await admin("PATCH", `/api/admin/social/avatars/${id}`, { isActive: false });
        assert.equal((await admin("DELETE", `/api/admin/social/avatars/${id}`)).status, 204);
        assert.equal((await fetch(`${base}/api/admin/social/avatars/${id}/image`, { headers: { cookie: `synta_access=${token(G, "admin")}` } })).status, 404);
        await assert.rejects(local.upload("social-avatars/../../evil/" + "a".repeat(64) + ".png", Buffer.from("x")), /Invalid avatar storage key/);
        await assert.rejects(local.read("../secrets.txt"), /Invalid avatar storage key/);
      } finally {
        configureAvatarStorage({ kind: "fake", upload: async (key, bytes) => { stored.set(key, Buffer.from(bytes)); },
          remove: async key => { removed.push(key); stored.delete(key); }, signedUrl: async key => `https://r2.invalid/${key}`, read: async () => null });
        await (await import("node:fs/promises")).rm(dir, { recursive: true, force: true });
      }
    });

    await t.test("feature flag matrix: every route group follows only its own flag", async () => {
      const groups = { student: () => call(A, "GET", "/api/social/me"), avatars: () => admin("GET", "/api/admin/social/avatars"),
        moderation: () => admin("GET", "/api/admin/social/reports"), audit: () => admin("GET", "/api/admin/audit-log") };
      const saved = { ...process.env };
      try {
        for (const social of ["true", "false"]) for (const avatars of ["true", "false"]) for (const moderation of ["true", "false", ""]) {
          Object.assign(process.env, { SOCIAL_ENABLED: social, SOCIAL_AVATAR_ADMIN_ENABLED: avatars, SOCIAL_MODERATION_ENABLED: moderation });
          const moderationOn = moderation === "" ? social === "true" : moderation === "true";
          const expected = { student: social === "true", avatars: avatars === "true", moderation: moderationOn,
            audit: social === "true" || avatars === "true" || moderationOn };
          for (const [name, run] of Object.entries(groups)) {
            const status = (await run()).status;
            assert.equal(status !== 404, expected[name], `${name} with social=${social} avatars=${avatars} moderation=${moderation || "(default)"} → ${status}`);
          }
        }
        Object.assign(process.env, { SOCIAL_ENABLED: "true", SOCIAL_AVATAR_ADMIN_ENABLED: "true", NODE_ENV: "production", SOCIAL_PRODUCTION_ACK: "" });
        assert.equal((await groups.student()).status, 404, "production without legal-review acknowledgement");
        assert.notEqual((await groups.avatars()).status, 404, "avatar admin is independent of the production student gate");
      } finally {
        for (const key of ["SOCIAL_ENABLED", "SOCIAL_AVATAR_ADMIN_ENABLED", "SOCIAL_MODERATION_ENABLED", "NODE_ENV", "SOCIAL_PRODUCTION_ACK"]) {
          if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
        }
        process.env.SOCIAL_ENABLED = "true"; process.env.SOCIAL_AVATAR_ADMIN_ENABLED = "true"; process.env.SOCIAL_MODERATION_ENABLED = "true";
      }
    });

    await t.test("stale requests expire and the sweep cleans them", async () => {
      await db.query("UPDATE student_connections SET requested_at = NOW() - interval '31 days' WHERE requester_id = $1 AND status = 'pending'", [R]);
      assert.equal((await call(T1, "GET", "/api/social/requests/incoming")).body.items.length, 0);
      assert.equal((await call(T1, "POST", `/api/social/connections/${R}/accept`)).status, 409);
      const swept = await runSocialMaintenance(db);
      assert.equal(swept.stalePending, 3);
    });

    await t.test("opt-out deletes relationships but keeps blocks and decline cooldowns", async () => {
      await call(C, "POST", `/api/social/connections/${A}/decline`).catch(() => {});
      await call(T2, "POST", "/api/social/connections", { targetId: C });
      await call(C, "POST", `/api/social/connections/${T2}/decline`);
      await call(C, "POST", "/api/social/blocks", { targetId: T3 });
      assert.equal((await call(C, "DELETE", "/api/social/me", {})).status, 400, "confirmation required");
      assert.equal((await call(C, "DELETE", "/api/social/me", { confirm: "DESACTIVER" })).body.deleted, true);
      assert.equal((await db.query("SELECT 1 FROM student_profiles WHERE user_id=$1", [C])).rowCount, 0);
      assert.equal((await db.query("SELECT 1 FROM student_blocks WHERE blocker_id=$1", [C])).rowCount, 1);
      assert.equal((await db.query("SELECT 1 FROM student_connections WHERE status='declined' AND $1 IN (user_low,user_high)", [C])).rowCount >= 1, true);
      assert.equal((await db.query("SELECT 1 FROM student_connections WHERE status IN ('pending','accepted') AND $1 IN (user_low,user_high)", [C])).rowCount, 0);
      assert.equal((await call(A, "GET", "/api/social/profiles/chris.q")).status, 404);
      assert.equal((await activate(C, "chris.back")).status, 201, "can come back later");
    });

    await t.test("pilot allowlist and disabling the flag hide the feature instantly", async () => {
      process.env.SOCIAL_PILOT_USER_IDS = A;
      assert.equal((await call(A, "GET", "/api/social/me")).status, 200);
      assert.equal((await call(B, "GET", "/api/social/me")).status, 404);
      delete process.env.SOCIAL_PILOT_USER_IDS;
      process.env.SOCIAL_ENABLED = "false";
      assert.equal((await call(A, "GET", "/api/social/me")).status, 404);
      assert.equal((await call(G, "GET", "/api/admin/social/reports", null, "admin")).status, 200, "moderation flag set explicitly");
      delete process.env.SOCIAL_MODERATION_ENABLED;
      assert.equal((await call(G, "GET", "/api/admin/social/reports", null, "admin")).status, 404);
      process.env.SOCIAL_ENABLED = "true";
    });

    await t.test("Phase 1C onboarding: privacy choices saved atomically, strict validation, self-only updates", async () => {
      const [p1, p2] = [await user("onb-one", { fullName: "Onb One" }), await user("onb-two")];
      await enroll(p1, paid); await enroll(p2, paid);
      const profiles = async who => (await db.query("SELECT COUNT(*)::int AS n FROM student_profiles WHERE user_id = $1", [who])).rows[0].n;
      const accountRow = async who => (await db.query("SELECT email, name, phone, class, branch, role, balance, email_verified FROM users WHERE id = $1", [who])).rows[0];
      const before = await accountRow(p1);
      for (const settings of [{ bogus: true }, { discoverability: "sometimes" }, { showAcademicInfo: "yes" }, ["nobody"], null]) {
        const refused = await activate(p1, "onb.one", { settings });
        assert.deepEqual([refused.status, refused.body.code], [400, "INVALID_SETTING"], JSON.stringify(settings));
      }
      assert.equal(await profiles(p1), 0, "invalid onboarding creates nothing");
      for (const [username, code] of [["synta.prof", "USERNAME_RESERVED"], ["adm1n.x", "USERNAME_RESERVED"], ["support", "USERNAME_RESERVED"], ["ab", "USERNAME_FORMAT"], ["a..b", "USERNAME_FORMAT"], ["12345", "USERNAME_FORMAT"]]) {
        assert.equal((await activate(p1, username)).body.code, code, username);
      }
      assert.equal((await activate(p1, "onb.one", { displayName: "Équipe Synta" })).body.code, "DISPLAY_NAME_RESERVED");
      assert.equal((await activate(p1, "onb.one", { displayName: "Admin" })).body.code, "DISPLAY_NAME_RESERVED");
      // Unauthorized avatars cannot be chosen through direct API calls, not even at activation.
      const make = async (slug, extra) => (await admin("PUT", `/api/admin/social/avatars/by-slug/${slug}`, { name: slug, category: "onb", data: png(256, 256), ...extra })).body.avatar.id;
      const free = await make("onb-free", { isActive: true });
      const inactive = await make("onb-inactive", {});
      const unlockable = await make("onb-locked", { isActive: true, availability: "unlockable" });
      const imageless = (await admin("POST", "/api/admin/social/avatars", { slug: "onb-empty", name: "Vide" })).body.avatar.id;
      for (const avatarId of [inactive, unlockable, imageless, randomUUID()]) {
        assert.equal((await activate(p1, "onb.one", { avatarId })).body.code, "AVATAR_UNAVAILABLE", avatarId);
      }
      assert.equal((await activate(p1, "onb.one", { avatarId: "../../etc" })).body.code, "AVATAR_INVALID");
      assert.equal(await profiles(p1), 0);
      const listed = (await call(p1, "GET", "/api/social/avatars")).body.avatars;
      assert.ok(listed.some(a => a.id === free) && !listed.some(a => [inactive, unlockable, imageless].includes(a.id)), "only free, active avatars with images are offered");

      const created = await activate(p1, "Onb.One", { avatarId: free, settings: { presenceVisibility: "nobody", showAcademicInfo: false, discoverability: "nobody" } });
      assert.equal(created.status, 201);
      assert.equal(created.body.profile.username, "onb.one", "normalized");
      assert.deepEqual(created.body.settings, { discoverability: "nobody", requestPermission: "classmates", invitationPermission: "connections", presenceVisibility: "nobody", showAcademicInfo: false });
      const view = created.body.profile.avatar;
      assert.equal(view.kind, "image");
      assert.equal(view.url, listed.find(a => a.id === free).url, "one cache key per image across the catalog and profiles");
      assert.equal(view.initials, "OQ");
      assert.ok(Number.isInteger(view.tone) && view.tone >= 0 && view.tone < 8);
      assert.doesNotMatch(JSON.stringify(created.body), /@example\.invalid|22000000/);
      assert.deepEqual(await accountRow(p1), before, "the account itself is untouched by activation");

      // Students can only ever change their own profile: identity comes from the session, never the body.
      for (const body of [{ userId: p1, displayName: "Pirate" }, { user_id: p1 }, { username: "pirate" }, { role: "admin" }]) {
        assert.equal((await call(p2, "PATCH", "/api/social/me", body)).body.code, "INVALID_FIELDS", JSON.stringify(body));
      }
      assert.equal((await call(p2, "PATCH", "/api/social/me", { displayName: "Pirate" })).body.code, "PROFILE_NOT_ACTIVATED");
      assert.equal((await call(p2, "PATCH", "/api/social/me/username", { username: "onb.one" })).body.code, "PROFILE_NOT_ACTIVATED");
      assert.equal((await activate(p2, "ONB.ONE")).body.code, "USERNAME_TAKEN", "uniqueness after normalization");
      assert.equal((await call(p2, "GET", "/api/social/username-available?u=ONB.ONE")).body.available, false);
      const mine = (await call(p1, "GET", "/api/social/me")).body;
      assert.equal(mine.profile.displayName, "Onb Q.");
      assert.equal(mine.profile.avatarId, free);
      assert.equal((await call(p1, "PATCH", "/api/social/me", { avatarId: inactive })).body.code, "AVATAR_UNAVAILABLE");
      assert.equal((await call(p1, "PATCH", "/api/social/me", { avatarId: null })).body.profile.avatar.kind, "initials");
      // Avatar images have their own read budget, separate from profile lookups (a picker loads a whole page).
      const images = await Promise.all(Array.from({ length: 70 }, () => call(p1, "GET", `/api/social/avatars/${free}/image`)));
      assert.ok(images.every(r => r.status === 302), "70 avatar images in a minute stay within the avatar budget");
    });

    await t.test("Phase 1C pages: header/profile summary follows flag, pilot, role and schema; notifications carry only the public actor view", async () => {
      const { attachUserProfile } = await import("../middleware/attachUserProfile.js");
      const s1 = await user("summary-one", { fullName: "Sara Kefi" });
      const run = async (who, role = "user") => {
        const req = { user: { id: who, role } }; const res = { clearCookie() {}, redirect() {}, set() {} };
        await attachUserProfile(req, res, () => {});
        return req.userProfile.social;
      };
      // attachUserProfile uses the shared pool; point it at this disposable database only for this check.
      const { default: sharedPool } = await import("../config/db.js");
      const originalQuery = sharedPool.query.bind(sharedPool);
      sharedPool.query = (...args) => db.query(...args);
      try {
        assert.deepEqual(await run(s1), { enabled: true, me: null }, "enabled, not activated");
        await enroll(s1, paid);
        await activate(s1, "sara.k");
        const summary = await run(s1);
        assert.equal(summary.me.displayName, "sara Q.");
        assert.equal(summary.me.avatar.kind, "initials");
        assert.deepEqual(Object.keys(summary.me).sort(), ["avatar", "displayName", "status", "username"]);
        assert.equal(summary.me.status, "active");
        assert.equal(await run(G, "admin"), null, "staff never get the student social UI");
        process.env.SOCIAL_PILOT_USER_IDS = A;
        assert.equal(await run(s1), null, "outside the pilot list");
        process.env.SOCIAL_PILOT_USER_IDS = s1;
        assert.equal((await run(s1)).enabled, true);
        delete process.env.SOCIAL_PILOT_USER_IDS;
        process.env.SOCIAL_ENABLED = "false";
        assert.equal(await run(s1), null, "flag off → nothing rendered, no social query");
        process.env.SOCIAL_ENABLED = "true";
      } finally {
        sharedPool.query = originalQuery;
        process.env.SOCIAL_ENABLED = "true";
        delete process.env.SOCIAL_PILOT_USER_IDS;
      }
      const s2 = await user("summary-two");
      await enroll(s2, paid);
      await activate(s2, "summary.two");
      await call(s1, "POST", "/api/social/connections", { targetId: s2 });
      const social = (await listUserNotifications(db, s2)).find(n => n.type === "social_request");
      assert.deepEqual(Object.keys(social.social_actor).sort(), ["avatar", "displayName"]);
      assert.equal(social.social_actor.displayName, "sara Q.");
      assert.equal(social.social_actor.avatar.kind, "initials");
      assert.doesNotMatch(JSON.stringify(social), /@example\.invalid|22000000|Sara Kefi|"(?:email|phone|balance|role)"/);
      await db.query("UPDATE student_profiles SET social_status = 'hidden' WHERE user_id = $1", [s1]);
      const redacted = (await listUserNotifications(db, s2)).find(n => n.type === "social_request");
      assert.equal("social_actor" in redacted, false, "no actor view once the actor is no longer visible");
      await db.query("UPDATE student_profiles SET social_status = 'active' WHERE user_id = $1", [s1]);
      await call(s2, "POST", "/api/social/blocks", { targetId: s1 });
      assert.ok((await listUserNotifications(db, s2)).every(n => !n.social_actor), "blocking removes or redacts the actor");
      const plain = (await listUserNotifications(db, s2)).filter(n => !n.social_actor_id);
      assert.ok(plain.every(n => !("social_actor" in n)), "other notifications keep their shape");
    });

    await t.test("Phase 2: look-alike usernames are refused consistently (JS, SQL, races, promoted unique index)", async () => {
      const { usernameSkeleton, usernameSkeletonSql } = names;
      assert.equal((await db.query("SELECT to_regclass('student_profiles_username_skeleton_key') IS NOT NULL AS installed")).rows[0].installed, true);
      await db.query("DROP INDEX student_profiles_username_skeleton_key"); // rehearse pre-index compatibility in this disposable database
      const samples = ["amira.bs", "amlra_bs", "AMIRA.BS", "arnira", "amira", "vvalid", "w4lid", "s0ul1", "soull", "rnrn.m", "a.b_c", "x1i0o"];
      for (const sample of samples) {
        const sql = (await db.query(`SELECT ${usernameSkeletonSql("$1::text")} AS s`, [sample])).rows[0].s;
        assert.equal(sql, usernameSkeleton(sample), "JS and SQL skeletons agree for " + sample);
      }
      assert.equal(usernameSkeleton("amira.bs"), usernameSkeleton("amlrabs"));
      assert.equal(usernameSkeleton("arnira"), usernameSkeleton("amira"));
      assert.notEqual(usernameSkeleton("amira.bs"), usernameSkeleton("amina.bs"));
      const [l1, l2, l3, l4] = [await user("look-1"), await user("look-2"), await user("look-3"), await user("look-4")];
      for (const who of [l1, l2, l3, l4]) await enroll(who, paid);
      assert.equal((await activate(l1, "nour.ka")).status, 201);
      const similar = await activate(l2, "n0ur_ka");
      assert.deepEqual([similar.status, similar.body.code], [409, "USERNAME_SIMILAR"]);
      assert.deepEqual((await call(l2, "GET", "/api/social/username-available?u=nour.ka")).body, { available: false });
      assert.deepEqual((await call(l2, "GET", "/api/social/username-available?u=noUr.kA")).body, { available: false });
      assert.deepEqual((await call(l2, "GET", "/api/social/username-available?u=n0urka")).body, { available: false, code: "USERNAME_SIMILAR" });
      assert.equal((await activate(l2, "nour.kb")).status, 201, "a genuinely different name is fine");
      assert.equal((await call(l2, "PATCH", "/api/social/me/username", { username: "nour.k4" })).body.code, "USERNAME_SIMILAR", "changes are checked too");
      // Concurrent claims of two look-alikes: exactly one wins, even before the held unique index exists.
      const race = await Promise.all([activate(l3, "yassine.x"), activate(l4, "yass1ne_x")]);
      assert.deepEqual(race.map(r => r.status).sort(), [201, 409]);
      // Held migration: same expression, refuses existing duplicates, indexes the lookup.
      const held = await readFile(new URL("migrations/202611290001_username_skeleton_unique.sql", root), "utf8");
      assert.ok(held.includes(`ON student_profiles ((${usernameSkeletonSql("username")}))`), "index expression identical to the application's");
      const client = await db.connect();
      try {
        await client.query("BEGIN");
        await client.query("UPDATE student_profiles SET username = 'n0ur.ka' WHERE user_id = $1", [l2]);
        await assert.rejects(client.query(held), /look-alike username group/);
        await client.query("ROLLBACK");
      } finally { client.release(); }
      await db.query(held);
      await db.query(held); // idempotent
      const client2 = await db.connect();
      try {
        await client2.query("SET enable_seqscan = off");
        const indexed = (await client2.query(`EXPLAIN SELECT username FROM student_profiles WHERE ${usernameSkeletonSql("username")} = 'nourka'`)).rows.map(r => r["QUERY PLAN"]).join("\n");
        assert.match(indexed, /student_profiles_username_skeleton_key/);
      } finally { client2.release(); }
      const blocked = await db.query("UPDATE student_profiles SET username = 'nour_ka' WHERE user_id = $1", [l2]).catch(error => error);
      assert.equal(blocked.constraint, "student_profiles_username_skeleton_key", "the database itself refuses look-alikes");
      // With the index in place the application check and the index agree: the error is still a clean 409.
      assert.equal((await call(l2, "GET", "/api/social/username-available?u=yass1ne.x")).body.code, "USERNAME_SIMILAR");
    });

    await t.test("Phase 2: moderation queue filters by reason and status, paginates, and never reaches students", async () => {
      const [r1, r2, target] = [await user("mod-r1"), await user("mod-r2"), await user("mod-target")];
      for (const who of [r1, r2, target]) await enroll(who, paid);
      await activate(r1, "mod.rone"); await activate(r2, "mod.rtwo"); await activate(target, "mod.target");
      assert.equal((await call(r1, "POST", "/api/social/reports", { targetId: target, reason: "spam" })).status, 202);
      assert.equal((await call(r2, "POST", "/api/social/reports", { targetId: target, reason: "harassment", details: "Messages blessants" })).status, 202);
      const spam = (await call(G, "GET", "/api/admin/social/reports?status=open&reason=spam", null, "admin")).body.reports;
      assert.ok(spam.length >= 1 && spam.every(r => r.reason === "spam"));
      assert.equal((await call(G, "GET", "/api/admin/social/reports?reason=bogus", null, "admin")).body.code, "INVALID_REASON");
      const page1 = (await call(G, "GET", "/api/admin/social/reports?status=open&limit=1", null, "admin")).body;
      assert.equal(page1.reports.length, 1);
      assert.ok(page1.nextAfter);
      const page2 = (await call(G, "GET", `/api/admin/social/reports?status=open&limit=50&after=${encodeURIComponent(page1.nextAfter)}`, null, "admin")).body;
      assert.ok(!page2.reports.some(r => r.id === page1.reports[0].id), "no duplicates across pages");
      const allReports = JSON.stringify((await call(G, "GET", "/api/admin/social/reports?status=open&limit=100", null, "admin")).body);
      assert.doesNotMatch(allReports, /@example\.invalid|22000000|"(?:email|phone|password_hash|balance)"/, "admin queue carries no contact data");
      // Students never reach moderation data, and the reported student never learns who reported.
      assert.equal((await call(target, "GET", "/api/admin/social/reports")).status, 403);
      const restrict = await call(G, "POST", `/api/admin/social/students/${target}/moderation`, { action: "restrict", until: new Date(Date.now() + 86400000).toISOString() }, "admin");
      assert.equal(restrict.status, 200);
      const seen = JSON.stringify(await listUserNotifications(db, target)) + JSON.stringify((await call(target, "GET", "/api/social/me")).body);
      assert.doesNotMatch(seen, /mod\.rone|mod\.rtwo|mod-r1|mod-r2/);
      assert.equal((await call(target, "POST", "/api/social/connections", { targetId: r1 })).body.code, "SOCIAL_RESTRICTED");
      assert.equal((await call(G, "POST", `/api/admin/social/students/${target}/moderation`, { action: "restore" }, "admin")).status, 200);
      const audit = (await call(G, "GET", `/api/admin/audit-log?targetUserId=${target}`, null, "admin")).body.entries.map(e => e.action);
      assert.deepEqual(audit.slice(0, 2), ["social.profile.restore", "social.profile.restrict"]);
    });

    await t.test("account deletion cascades social rows and keeps report snapshots", async () => {
      await db.query("DELETE FROM users WHERE id = $1", [X]);
      const report = (await db.query("SELECT target_user_id, target_snapshot FROM student_reports WHERE reporter_id = $1", [A])).rows[0];
      assert.equal(report.target_user_id, null);
      assert.equal(typeof report.target_snapshot.username, "string");
      assert.equal((await db.query("SELECT 1 FROM student_profiles WHERE user_id = $1", [X])).rowCount, 0);
    });
  } finally {
    delete process.env.SOCIAL_ENABLED; delete process.env.SOCIAL_AVATAR_ADMIN_ENABLED; delete process.env.SOCIAL_MODERATION_ENABLED;
    configureAccountChecks(null);
    server?.close();
    await db?.end();
    await maintenance.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await maintenance.end();
  }
});
