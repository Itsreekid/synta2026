// =====================================================
// REQUIRE ADMIN MIDDLEWARE
// The JWT only proves WHO is calling. Whether that account is CURRENTLY an active administrator is
// read from the database on every admin request (role = 'admin' or email in ADMIN_EMAILS, and not
// deactivated), so a demotion or suspension takes effect immediately instead of after the ≤ 1 h
// access-token lifetime. One rule (adminDecision) serves both the API guard and the admin page guard.
// No Supabase dependency.
// =====================================================
import jwt from "jsonwebtoken";
import { currentAccount, isAccessPayload } from "./requireAuth.js";

const JWT_SECRET = process.env.JWT_SECRET;
const adminEmails = (process.env.ADMIN_EMAILS || "")
  .split(",")
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

const isAdminIdentity = (role, email) =>
  role === "admin" || (adminEmails.length > 0 && adminEmails.includes(String(email || "").toLowerCase()));

/** Verified access-token payload from the cookie (or Bearer header when allowed), or null. */
function sessionPayload(req, { allowBearer }) {
  let token = req.cookies?.synta_access;
  if (!token && allowBearer && req.headers.authorization?.startsWith("Bearer ")) token = req.headers.authorization.substring(7);
  if (!token) return null;
  try {
    const payload = jwt.verify(token, JWT_SECRET, { algorithms: ["HS256"] });
    return isAccessPayload(payload) ? payload : null;
  } catch {
    return null;
  }
}

/**
 * Current authorization for a verified payload: { isAdmin, reason }.
 * Uses the database whenever server.js configured it (configureAccountChecks); unit tests without a
 * database fall back to the token claims. Throws when the database cannot answer (callers fail closed).
 */
export async function adminDecision(payload) {
  const current = await currentAccount(payload.id);
  if (current === null) return { isAdmin: isAdminIdentity(payload.role, payload.email), reason: "token" };
  if (current.missing) return { isAdmin: false, reason: "unknown_account" };
  if (!current.active) return { isAdmin: false, reason: "deactivated" };
  return { isAdmin: isAdminIdentity(current.role, current.email), reason: "database" };
}

/** True when this verified payload belongs to a CURRENT, active teacher account (database role, never the token alone). */
export async function teacherAccount(payload) {
  const current = await currentAccount(payload.id);
  return current?.role === "teacher" && current.active === true;
}

// Requests that routes/teacher.js has checked against the teacher's own courses. Lives only in this process,
// for one request: nothing a browser sends can create an entry.
const teacherRequests = new WeakSet();
export function grantTeacherRequest(req) { teacherRequests.add(req); }

// Synta Studio files reused inside « Espace enseignant » (the data they show is filtered by routes/teacher.js).
const TEACHER_ADMIN_FILES = new Set(["/pages/studio.html", "/js/studio.js", "/js/lesson-tools.js", "/js/course-labels.js",
  "/css/studio.css", "/css/lesson-tools.css"]);

// Files under /admin that the login page itself needs; everything else requires an admin session.
const PUBLIC_ADMIN_FILES = new Set(["/login.html", "/admin.css"]);

/**
 * BUG-008: server-side guard for the static admin panel (mount at "/admin" BEFORE express.static,
 * after session renewal). Navigations without a current admin session are redirected to the login page;
 * other requests (scripts, styles, iframe fetches) receive 401/403. Client-side checks remain a second layer.
 * featureGates: { "/pages/avatars.html": () => boolean } hides feature pages while their flag is off (404).
 */
export function createAdminPageGuard({ featureGates = {} } = {}) {
  return async function requireAdminPage(req, res, next) {
    if (PUBLIC_ADMIN_FILES.has(req.path)) return next();
    res.set("Cache-Control", "private, no-store");
    const payload = sessionPayload(req, { allowBearer: false });
    let allowed = false;
    if (payload) {
      try {
        allowed = (await adminDecision(payload)).isAdmin
          || (TEACHER_ADMIN_FILES.has(req.path) && await teacherAccount(payload));
      } catch (error) {
        return next(error);
      }
    }
    if (allowed) {
      const gate = featureGates[req.path];
      if (gate && !gate()) return res.status(404).type("text/plain").send("Not found");
      return next();
    }
    const navigation = req.get("Sec-Fetch-Mode") === "navigate" || /\btext\/html\b/.test(req.get("Accept") || "");
    if (navigation && req.method === "GET") return res.redirect(302, "/admin/login.html");
    return res.status(payload ? 403 : 401).type("text/plain").send(payload ? "Forbidden" : "Unauthorized");
  };
}

export const requireAdminPage = createAdminPageGuard();

/**
 * Cheap pre-check, no database: does the request carry a valid access token whose claims say admin?
 * Used only to choose the request-body size limit (server.js). It never grants access: every admin
 * route still runs requireAdmin, which re-reads the current role from the database.
 */
export function hasAdminToken(req) {
  const payload = sessionPayload(req, { allowBearer: true });
  return Boolean(payload && isAdminIdentity(payload.role, payload.email));
}

export async function requireAdmin(req, res, next) {
  // Already verified by routes/teacher.js for this exact request; req.user is the teacher.
  if (teacherRequests.has(req)) return next();
  const hasToken = Boolean(req.cookies?.synta_access || req.headers.authorization?.startsWith("Bearer "));
  if (!hasToken) {
    return res.status(401).json({ error: "Unauthorized: no session token found." });
  }
  const payload = sessionPayload(req, { allowBearer: true });
  if (!payload) {
    return res.status(401).json({ error: "Unauthorized: invalid or expired session." });
  }

  let decision;
  try {
    decision = await adminDecision(payload);
  } catch (error) {
    console.error("[requireAdmin] Authorization check failed:", error.code || error.name);
    return res.status(503).json({ error: "Service momentanément indisponible. Réessaie." });
  }
  if (!decision.isAdmin) {
    console.warn(`[requireAdmin] Access denied (${decision.reason}) for account ${payload.id}`);
    return res.status(403).json({
      error: "Forbidden: admin access required.",
    });
  }

  // The role claim may be stale; downstream code sees the role that was just verified.
  req.user = { ...payload, role: "admin" };
  next();
}
