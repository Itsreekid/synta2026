// Security audit 2026-12-04, quick wins 1–3:
// 1. the unused public offer endpoints are gone; 2. new passwords need 8 characters;
// 3. request bodies are limited to 1 MB except deposit receipts and admin uploads.
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import express from "express";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";

const SECRET = "quick-wins-test-secret-not-used-anywhere-else";
process.env.JWT_SECRET = SECRET;
// Route modules import the shared pool; it never connects here (removed routes answer 404 before any query).
process.env.DATABASE_URL ??= "postgres://unused:unused@127.0.0.1:1/unused";
const { passwordProblem, PASSWORD_MIN_LENGTH } = await import("../utils/passwordPolicy.js");
const { isUploadRequest, JSON_BODY_LIMIT, UPLOAD_JSON_BODY_LIMIT } = await import("../middleware/bodyLimits.js");

const source = path => readFile(new URL("../" + path, import.meta.url), "utf8");

test("the public offer endpoints are removed and no page calls them", async () => {
  const offers = await source("routes/offers.js");
  const enrollment = await source("routes/enrollment.js");
  assert.doesNotMatch(offers, /router\.get\(\s*["']\/:offerId["']/);
  assert.doesNotMatch(enrollment, /router\.get\(\s*["']\/offers["']/);
  // The remaining offers list still requires a session-aware middleware.
  assert.match(offers, /router\.get\("\/", authMiddleware,/);
  const { default: offersRouter } = await import("../routes/offers.js");
  const { default: enrollmentRouter } = await import("../routes/enrollment.js");
  const app = express().use("/api/offers", offersRouter).use("/api/enrollment", enrollmentRouter);
  const server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  try {
    const base = "http://127.0.0.1:" + server.address().port;
    for (const path of ["/api/offers/10000000-0000-4000-8000-000000000001", "/api/enrollment/offers"]) {
      assert.equal((await fetch(base + path)).status, 404, path);
    }
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test("new passwords need at least 8 characters and at most 72 bytes, everywhere one is chosen", async () => {
  assert.equal(PASSWORD_MIN_LENGTH, 8);
  assert.match(passwordProblem("1234567"), /au moins 8 caractères/);
  assert.match(passwordProblem(undefined), /au moins 8 caractères/);
  assert.equal(passwordProblem("12345678"), null);
  assert.equal(passwordProblem("é".repeat(36)), null); // 72 bytes
  assert.match(passwordProblem("é".repeat(37)), /trop long/);
  // Registration, reset, free-session account and admin reset all use the shared rule.
  for (const file of ["routes/auth-api.js", "routes/session.js", "routes/admin-api.js"]) {
    const code = await source(file);
    assert.match(code, /from "\.\.\/utils\/passwordPolicy\.js"/, file);
    assert.doesNotMatch(code, /length < 6/, file);
  }
  // The forms say the same thing as the server.
  assert.match(await source("views/pages/auth/register.ejs"), /minlength="8"[^>]*>.*8 caractères minimum/s);
  assert.match(await source("views/pages/auth/password-reset.ejs"), /Au moins 8 caractères/);
  assert.equal((await source("views/pages/session/index.ejs")).match(/minlength="8"/g)?.length, 2);
  assert.match(await source("public/js/auth-entry.js"), /value\.length < 8/);
  assert.match(await source("public/js/password-reset.js"), /length < 8/);
});

test("request bodies: 1 MB by default, larger only for deposit receipts and admin sessions", async () => {
  assert.equal(JSON_BODY_LIMIT, "1mb");
  assert.equal(UPLOAD_JSON_BODY_LIMIT, "28mb");
  const server = await source("server.js");
  assert.doesNotMatch(server, /50mb/);
  // Parsed after session renewal, so a just-renewed admin token is recognized.
  assert.ok(server.indexOf("app.use(renewSession);") < server.indexOf("isUploadRequest(req) ?"));

  const admin = jwt.sign({ id: "admin-1", role: "admin", email: "admin@example.invalid" }, SECRET, { algorithm: "HS256", expiresIn: 600 });
  const student = jwt.sign({ id: "student-1", role: "user", email: "student@example.invalid" }, SECRET, { algorithm: "HS256", expiresIn: 600 });
  const forged = jwt.sign({ id: "admin-1", role: "admin" }, "wrong-secret", { algorithm: "HS256" });

  const app = express();
  app.use(cookieParser());
  const small = express.json({ limit: JSON_BODY_LIMIT }), large = express.json({ limit: UPLOAD_JSON_BODY_LIMIT });
  app.use((req, res, next) => (isUploadRequest(req) ? large : small)(req, res, next));
  app.use((req, res) => res.json({ size: JSON.stringify(req.body).length }));
  app.use((error, req, res, next) => res.status(error.status || 500).json({ type: error.type }));
  const listening = app.listen(0, "127.0.0.1");
  await new Promise(resolve => listening.once("listening", resolve));
  try {
    const base = "http://127.0.0.1:" + listening.address().port;
    const post = (path, megabytes, cookie) => fetch(base + path, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(cookie ? { cookie: "synta_access=" + cookie } : {}) },
      body: JSON.stringify({ data: "a".repeat(Math.round(megabytes * 1024 * 1024)) }),
    });

    assert.equal((await post("/api/user/me", 0.5)).status, 200, "normal requests still work");
    assert.equal((await post("/api/user/me", 2)).status, 413, "2 MB to an ordinary route is refused");
    assert.equal((await post("/api/auth/login", 2)).status, 413, "public routes are limited too");
    assert.equal((await post("/api/user/transactions", 15, student)).status, 200, "a 15 MB receipt still goes through");
    assert.equal((await post("/api/user/transactions", 30, student)).status, 413, "over the receipt limit");
    assert.equal((await post("/api/admin/course-images", 6, admin)).status, 200, "admin uploads keep working");
    assert.equal((await post("/api/admin/course-images", 2)).status, 413, "no token: small limit");
    assert.equal((await post("/api/admin/course-images", 2, student)).status, 413, "student token: small limit");
    assert.equal((await post("/api/admin/course-images", 2, forged)).status, 413, "forged admin token: small limit");
  } finally {
    await new Promise(resolve => listening.close(resolve));
  }
});
