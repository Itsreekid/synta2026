// =====================================================
// CONTENT-SECURITY-POLICY (security audit 2026-12-04, report-only phase)
// =====================================================
// The browser checks every page against this list of allowed sources and reports what would have
// been blocked to POST /api/csp-report (routes/csp-report.js). In this phase NOTHING is blocked:
// the header is Content-Security-Policy-Report-Only. Enforce it only after the reports have been
// reviewed and the remaining inline event handlers (onclick="…") are moved into script files.
import { randomBytes } from "node:crypto";

export const CSP_HEADER = "Content-Security-Policy-Report-Only";
export const CSP_REPORT_PATH = "/api/csp-report";
export const CSP_NONCE_COOKIE = "synta_csp";
const NONCE_PATTERN = /^[A-Za-z0-9_-]{22,64}$/;
const NONCE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

// Skulpt compiles Python to JavaScript with eval, and Pyodide compiles WebAssembly. Only the Code
// Pratique page (also embedded in lessons with ?embed=1), its Pyodide sandbox and the « Défis de code »
// verification worker (a dedicated worker takes the policy of its own script response) need that. So does the C worker.
const EVAL_PATHS = new Set(["/app/code-pratique", "/pyodide-runner.html", "/js/code-challenge-worker.js", "/js/c-worker.js"]);

function originOf(value) {
  try {
    const url = new URL(String(value || ""));
    return /^(https?|wss?):$/.test(url.protocol) ? url.origin : null;
  } catch {
    return null;
  }
}

export function pathAllowsEval(path) {
  return EVAL_PATHS.has(String(path || "").replace(/\/+$/, "") || "/");
}

/** Builds the policy string. `nonce` allows the site's own inline <script nonce="…"> blocks. */
export function buildContentSecurityPolicy({ nonce = null, allowEval = false, env = process.env } = {}) {
  const validNonce = NONCE_PATTERN.test(String(nonce || "")) ? nonce : null;
  // Collaborative Code Pratique (flagged): its WebSocket relay and code runner live on their own origins.
  const relay = originOf(env.PRACTICE_RELAY_ORIGIN);
  const runner = originOf(env.PRACTICE_RUNNER_ORIGIN);
  const directives = [
    ["default-src", "'self'"],
    ["script-src", "'self'", validNonce && `'nonce-${validNonce}'`,
      "https://cdn.jsdelivr.net",      // Turbo, Pyodide
      "https://cdnjs.cloudflare.com",  // CodeMirror
      "https://unpkg.com",             // legacy admin pages
      "https://accounts.google.com",   // Google sign-in
      "https://skulpt.org",            // Code Pratique Python
      allowEval && "'unsafe-eval'", allowEval && "'wasm-unsafe-eval'"],
    ["style-src", "'self'", "'unsafe-inline'", "https://fonts.googleapis.com", "https://cdnjs.cloudflare.com", "https://accounts.google.com"],
    ["font-src", "'self'", "data:", "https://fonts.gstatic.com", "https://cdnjs.cloudflare.com"],
    // Course pictures, R2 signed links, avatars, receipt previews.
    ["img-src", "'self'", "data:", "blob:", "https:"],
    ["media-src", "'self'", "blob:", "https:"],
    ["connect-src", "'self'", "https://cdn.jsdelivr.net", "https://accounts.google.com", "https://*.r2.cloudflarestorage.com", relay],
    ["frame-src", "'self'", "https://accounts.google.com", "https://www.youtube-nocookie.com", "https://player.vimeo.com",
      "https://drive.google.com", "https://*.r2.cloudflarestorage.com", runner],
    ["worker-src", "'self'", "blob:"],
    ["object-src", "'none'"],
    ["base-uri", "'self'"],
    ["form-action", "'self'", "https://accounts.google.com"],
    ["frame-ancestors", "'self'"],
    ["report-uri", CSP_REPORT_PATH],
  ];
  return directives.map(values => values.filter(Boolean).join(" ")).join("; ");
}

/**
 * Sends the policy (without a nonce) on every response, static files included.
 * Mounted first, so the landing page and the admin panel are covered too.
 */
export function contentSecurityPolicyHeader({ env = process.env } = {}) {
  return (req, res, next) => {
    res.setHeader(CSP_HEADER, buildContentSecurityPolicy({ allowEval: pathAllowsEval(req.path), env }));
    next();
  };
}

/**
 * Gives server-rendered pages a nonce (res.locals.cspNonce, used as <script nonce="…">) and
 * re-sends the policy with it. The nonce is kept per browser in an httpOnly cookie, not per
 * response: Turbo swaps pages without a full load, so the document keeps its first policy and the
 * next page's inline scripts must carry the same nonce. Mounted after the static files, so cached
 * static responses never carry a Set-Cookie.
 */
export function contentSecurityPolicyNonce({ env = process.env } = {}) {
  return (req, res, next) => {
    if (!["GET", "HEAD"].includes(req.method) || req.path.startsWith("/api/")) return next();
    let nonce = req.cookies?.[CSP_NONCE_COOKIE];
    if (!NONCE_PATTERN.test(String(nonce || ""))) {
      nonce = randomBytes(16).toString("base64url");
      res.cookie(CSP_NONCE_COOKIE, nonce, { httpOnly: true, sameSite: "lax", secure: req.secure, path: "/", maxAge: NONCE_MAX_AGE_MS });
    }
    res.locals.cspNonce = nonce;
    res.setHeader(CSP_HEADER, buildContentSecurityPolicy({ nonce, allowEval: pathAllowsEval(req.path), env }));
    next();
  };
}
