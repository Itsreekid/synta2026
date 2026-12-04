// Content-Security-Policy, report-only phase (security audit 2026-12-04).
import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import cookieParser from "cookie-parser";
import ejs from "ejs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CSP_HEADER, CSP_NONCE_COOKIE, buildContentSecurityPolicy, pathAllowsEval,
  contentSecurityPolicyHeader, contentSecurityPolicyNonce,
} from "../middleware/contentSecurityPolicy.js";
import { createCspReportRouter, normalizeCspReports, cleanReportUrl } from "../routes/csp-report.js";

const views = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "views");
const directive = (policy, name) => policy.split("; ").find(part => part.startsWith(name + " "));

async function serve(app, run) {
  const server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  try { return await run(`http://127.0.0.1:${server.address().port}`); } finally { server.close(); }
}

test("policy is report-only and covers the site's sources without eval by default", () => {
  assert.equal(CSP_HEADER, "Content-Security-Policy-Report-Only");
  const policy = buildContentSecurityPolicy({ env: {} });
  for (const source of ["https://cdn.jsdelivr.net", "https://cdnjs.cloudflare.com", "https://accounts.google.com", "https://skulpt.org"]) {
    assert.ok(directive(policy, "script-src").includes(source), source);
  }
  assert.doesNotMatch(policy, /unsafe-eval/);
  assert.doesNotMatch(directive(policy, "script-src"), /unsafe-inline|nonce-/);
  assert.match(policy, /object-src 'none'/);
  assert.match(policy, /frame-ancestors 'self'/);
  assert.match(policy, /report-uri \/api\/csp-report$/);
  assert.match(directive(policy, "font-src"), /fonts\.gstatic\.com/);
  assert.match(directive(policy, "frame-src"), /youtube-nocookie\.com.*player\.vimeo\.com.*drive\.google\.com/);
});

test("nonce, eval and collaborative origins are added only when valid", () => {
  const nonce = "abcdefghijklmnopqrstuv";
  const policy = buildContentSecurityPolicy({ nonce, allowEval: true, env: { PRACTICE_RELAY_ORIGIN: "wss://relay.example.test/", PRACTICE_RUNNER_ORIGIN: "https://runner.example.test" } });
  assert.match(directive(policy, "script-src"), new RegExp(`'nonce-${nonce}'.*'unsafe-eval' 'wasm-unsafe-eval'`));
  assert.match(directive(policy, "connect-src"), /wss:\/\/relay\.example\.test/);
  assert.match(directive(policy, "frame-src"), /https:\/\/runner\.example\.test/);
  const unsafe = buildContentSecurityPolicy({ nonce: "x' 'unsafe-inline", env: { PRACTICE_RELAY_ORIGIN: "javascript:alert(1)" } });
  assert.doesNotMatch(unsafe, /nonce-|javascript/);
  assert.doesNotMatch(directive(unsafe, "script-src"), /unsafe-inline/);
  assert.equal(pathAllowsEval("/app/code-pratique"), true);
  assert.equal(pathAllowsEval("/app/code-pratique/"), true);
  assert.equal(pathAllowsEval("/pyodide-runner.html"), true);
  assert.equal(pathAllowsEval("/dashboard"), false);
});

test("every response gets the header; pages get a stable per-browser nonce cookie", async () => {
  const app = express();
  app.use(contentSecurityPolicyHeader({ env: {} }));
  app.use(cookieParser());
  app.get("/static.html", (req, res) => res.send("static"));
  app.use(contentSecurityPolicyNonce({ env: {} }));
  app.get("/page", (req, res) => res.send(String(res.locals.cspNonce)));
  app.get("/app/code-pratique", (req, res) => res.send("code"));
  app.get("/api/data", (req, res) => res.json({ nonce: res.locals.cspNonce ?? null }));

  await serve(app, async base => {
    const staticResponse = await fetch(base + "/static.html");
    assert.ok(staticResponse.headers.get(CSP_HEADER));
    assert.doesNotMatch(staticResponse.headers.get(CSP_HEADER), /nonce-/);
    assert.equal(staticResponse.headers.get("set-cookie"), null, "no cookie on static files");

    const first = await fetch(base + "/page");
    const nonce = await first.text();
    assert.match(nonce, /^[A-Za-z0-9_-]{22}$/);
    assert.match(first.headers.get(CSP_HEADER), new RegExp(`'nonce-${nonce}'`));
    const cookie = first.headers.get("set-cookie");
    assert.match(cookie, new RegExp(`^${CSP_NONCE_COOKIE}=${nonce};`));
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);

    const again = await fetch(base + "/page", { headers: { cookie: `${CSP_NONCE_COOKIE}=${nonce}` } });
    assert.equal(await again.text(), nonce, "same nonce across Turbo page changes");
    assert.equal(again.headers.get("set-cookie"), null);

    const forged = await fetch(base + "/page", { headers: { cookie: `${CSP_NONCE_COOKIE}=bad'value` } });
    assert.notEqual(await forged.text(), "bad'value");

    const code = await fetch(base + "/app/code-pratique");
    assert.match(code.headers.get(CSP_HEADER), /'unsafe-eval' 'wasm-unsafe-eval'/);

    const api = await fetch(base + "/api/data");
    assert.deepEqual(await api.json(), { nonce: null });
    assert.equal(api.headers.get("set-cookie"), null);
  });
});

test("report URLs lose query strings and fragments", () => {
  assert.equal(cleanReportUrl("https://synta.test/api/auth/magic-login?token=secret#x"), "https://synta.test/api/auth/magic-login");
  assert.equal(cleanReportUrl("inline"), "inline");
  assert.equal(cleanReportUrl("eval"), "eval");
  assert.equal(cleanReportUrl(""), "");
  assert.equal(cleanReportUrl(undefined), "");
});

test("both report formats are understood", () => {
  const legacy = normalizeCspReports({ "csp-report": { "document-uri": "https://s.test/dashboard?x=1", "violated-directive": "script-src-elem", "effective-directive": "script-src-elem", "blocked-uri": "https://evil.test/a.js?k=1", "source-file": "https://s.test/js/a.js", "line-number": 12 } });
  assert.deepEqual(legacy, [{ directive: "script-src-elem", blocked: "https://evil.test/a.js", page: "https://s.test/dashboard", source: "https://s.test/js/a.js", line: 12 }]);
  const modern = normalizeCspReports([{ type: "csp-violation", body: { documentURL: "https://s.test/app/profile", effectiveDirective: "script-src-attr", blockedURL: "inline", lineNumber: 3 } }, { type: "deprecation", body: {} }]);
  assert.deepEqual(modern, [{ directive: "script-src-attr", blocked: "inline", page: "https://s.test/app/profile", source: "", line: 3 }]);
  assert.deepEqual(normalizeCspReports(null), []);
  assert.deepEqual(normalizeCspReports("text"), []);
});

test("report endpoint answers 204, logs each distinct violation once and rejects big bodies", async () => {
  const logged = [];
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  app.use(createCspReportRouter({ log: entry => logged.push(entry) }));
  app.use((error, req, res, next) => res.status(error.status || 500).end());
  const report = { "csp-report": { "document-uri": "https://s.test/dashboard", "effective-directive": "script-src-attr", "blocked-uri": "inline", "line-number": 40 } };

  await serve(app, async base => {
    for (const type of ["application/csp-report", "application/csp-report", "application/json"]) {
      const response = await fetch(base + "/api/csp-report", { method: "POST", headers: { "content-type": type }, body: JSON.stringify(report) });
      assert.equal(response.status, 204);
      assert.equal(await response.text(), "");
    }
    assert.equal(logged.length, 1, "duplicates are not logged again");
    assert.equal(logged[0].service, "csp");
    assert.equal(logged[0].directive, "script-src-attr");

    const modern = await fetch(base + "/api/csp-report", { method: "POST", headers: { "content-type": "application/reports+json" },
      body: JSON.stringify([{ type: "csp-violation", body: { documentURL: "https://s.test/app/courses", effectiveDirective: "img-src", blockedURL: "http://x.test/i.png" } }]) });
    assert.equal(modern.status, 204);
    assert.equal(logged.length, 2);

    const big = await fetch(base + "/api/csp-report", { method: "POST", headers: { "content-type": "application/csp-report" }, body: JSON.stringify({ "csp-report": { pad: "x".repeat(20000) } }) });
    assert.equal(big.status, 413);

    const get = await fetch(base + "/api/csp-report");
    assert.equal(get.status, 404);
  });
});

test("the shared head and sidebar carry the nonce on every inline script", async () => {
  const nonce = "Nonce_For_Test_123456789";
  const head = await ejs.renderFile(path.join(views, "partials", "head.ejs"), { title: "T", cspNonce: nonce, profile: { id: "1" } });
  const sidebar = await ejs.renderFile(path.join(views, "partials", "sidebar.ejs"), { cspNonce: nonce, active: "dashboard", profile: null });
  for (const html of [head, sidebar]) {
    const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>/g)];
    assert.ok(inline.length > 0);
    for (const [, attributes] of inline) assert.match(attributes, new RegExp(`nonce="${nonce}"`));
  }
  assert.match(head, new RegExp(`<meta name="csp-nonce" content="${nonce}">`));
  const withoutNonce = await ejs.renderFile(path.join(views, "partials", "head.ejs"), { title: "T" });
  assert.match(withoutNonce, /<script nonce="">/, "renders when no nonce is available (tests, mail previews)");
});
