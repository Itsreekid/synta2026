// =====================================================
// MAIN SERVER FILE
// =====================================================
// IMPORTANT: Load environment variables FIRST
import "./loadEnv.js";
import pool from "./config/db.js";
import timedOfferRoutes from "./routes/timed-offers.js";
import { sendOfferExpiryReminders } from "./services/offer-reminders.js";

// Now import everything else
import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import path from "path";
import { fileURLToPath } from "url";
import { createHomepageDelivery, setPublicAssetCache } from "./utils/homepageDelivery.js";
import { configureAccountChecks, sessionRenewal } from "./middleware/requireAuth.js";
import { isUploadRequest, JSON_BODY_LIMIT, UPLOAD_JSON_BODY_LIMIT } from "./middleware/bodyLimits.js";
import { contentSecurityPolicyHeader, contentSecurityPolicyNonce } from "./middleware/contentSecurityPolicy.js";
import cspReportRoutes from "./routes/csp-report.js";

// Import routes
import contentRoutes from "./routes/content.js";
import coursesRoutes from "./routes/courses.js";
import enrollmentRoutes from "./routes/enrollment.js";
import purchaseRoutes from "./routes/purchase.js";
import offersRoutes from "./routes/offers.js";
import liveRoutes from "./routes/live.js";
import trackingRoutes from "./routes/tracking.js";
import authApiRoutes from "./routes/auth-api.js";
import googleAuthRoutes from "./routes/google-auth.js";
import userApiRoutes from "./routes/user-api.js";
import pageRoutes from "./routes/pages.js";
import sessionRoutes from "./routes/session.js";
import adminApiRoutes from "./routes/admin-api.js";
import aiApiRoutes from "./routes/ai-api.js";
import zoomWebhookRoutes from "./routes/zoom-webhook.js";
import socialApiRoutes from "./routes/social-api.js";
import avatarApiRoutes from "./routes/avatar-api.js";
import practiceEnsembleRoutes from "./routes/practice-ensemble-api.js";
import adminSocialApiRoutes from "./routes/admin-social-api.js";
import academicRequestRoutes from "./routes/academic-requests.js";
import adminStudentActivityRoutes from "./routes/admin-student-activity.js";
import adminSessionReminderRoutes from "./routes/admin-session-reminder.js";
import adminStudentNotesRoutes from "./routes/admin-student-notes.js";
import adminCourseCategoryRoutes from "./routes/admin-course-categories.js";
import adminStudioRoutes from "./routes/admin-studio.js";
import learningRoutes from "./routes/learning-api.js";
import adminLearningRoutes from "./routes/admin-learning-api.js";
import learningXpRoutes from "./routes/learning-xp-api.js";
import newYearGiftRoutes from "./routes/new-year-gift.js";
import teacherRoutes from "./routes/teacher.js";
import adminTeachersRoutes from "./routes/admin-teachers.js";
import staffRoutes from "./routes/staff.js";
import adminStaffRoutes from "./routes/admin-staff.js";
import { learningFlags } from "./services/learning/flags.js";
import { createAdminPageGuard } from "./middleware/requireAdmin.js";
import { scheduleSocialMaintenance } from "./services/social/maintenance.js";
import { socialFlags } from "./services/social/flags.js";
import { detectLiveFeatures, liveFeatures, recordingImportsEnabled, recordingDiagnostics } from "./services/live-features.js";
import { recordingWorker } from "./services/recording-worker.js";
import { sessionRenewalReady } from "./services/sessions.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
// Production runs behind Coolify's reverse proxy (one hop). Without trusting it, every
// visitor shares the proxy IP and one busy moment trips the login rate limit for everyone.
// An explicit TRUST_PROXY_HOPS (including 0) always wins.
const proxyHopsSetting = process.env.TRUST_PROXY_HOPS?.trim();
const proxyHops = Number(proxyHopsSetting || (process.env.NODE_ENV === "production" ? 1 : 0));
if (Number.isInteger(proxyHops) && proxyHops > 0) app.set("trust proxy", proxyHops);
console.log(`[proxy] Trusted proxy hops: ${Number.isInteger(proxyHops) && proxyHops > 0 ? proxyHops : 0}${proxyHopsSetting ? "" : " (default)"}`);
const PORT = process.env.PORT || 3000;

// =====================================================
// ENVIRONMENT VALIDATION
// =====================================================
const requiredEnvVars = [
  'DATABASE_URL',
  'JWT_SECRET',
  'CLOUDFLARE_ACCOUNT_ID',
  'R2_ACCESS_KEY',
  'R2_SECRET_KEY',
  'R2_BUCKET'
];

const missingEnvVars = requiredEnvVars.filter(varName => !process.env[varName]);

if (missingEnvVars.length > 0) {
  console.error('\n❌ DEPLOYMENT ERROR: Missing required environment variables:');
  missingEnvVars.forEach(varName => {
    console.error(`   - ${varName}`);
  });
  console.error('\n📝 Please set these environment variables in your Coolify environment variables panel.\n');
  process.exit(1);
}

// =====================================================
// MIDDLEWARE
// =====================================================

// CORS Configuration
// Since Express now serves both frontend and API from the same origin,
// CORS is only needed if you have external clients calling the API.
const allowedOrigins = process.env.ALLOWED_ORIGINS?.split(",").map(o => o.trim()) || [];

const corsOptions = {
  origin: function (origin, callback) {
    // Requests without an Origin header do not need an allowlist match.
    if (!origin) return callback(null, true);
    // FIX #3: If no allowlist configured, default-deny. Otherwise check list.
    if (allowedOrigins.length > 0 && allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    // Reject any origin not explicitly in the allowlist
    return callback(null, false);
  },
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH', 'HEAD'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin'],
  credentials: true,
  maxAge: 86400,
  optionsSuccessStatus: 200
};

// GIS uses same-origin JSON or a redirect form POST with its own CSRF check.
// Neither flow requires cross-origin API access or CORS response headers.
app.use(cors((req, callback) => {
  if (req.get("Sec-Fetch-Site") === "same-origin" ||
      /^\/api\/auth\/google(?:\/callback)?\/?$/i.test(req.path)) {
    return callback(null, { origin: false });
  }
  return callback(null, corsOptions);
}));

// Security headers
app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" },
  crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
  // Helmet's enforcing CSP stays off: our own policy runs in report-only mode first
  // (middleware/contentSecurityPolicy.js, reports to /api/csp-report).
  contentSecurityPolicy: false,
}));
app.use(contentSecurityPolicyHeader());

// Cookie parser — must be before routes that read cookies
app.use(cookieParser());

// Zoom signs the raw request body, so this route reads it before JSON parsing.
app.use(zoomWebhookRoutes);

// =====================================================
// EJS VIEW ENGINE
// =====================================================
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

// =====================================================
// STATIC FILES
// Serve all frontend assets from backend/public/
// =====================================================
app.use(createHomepageDelivery(path.join(__dirname, "public")));
// BUG-008: the static admin panel is served only after server-side admin verification.
// Session renewal runs first so an admin with an expired access token is renewed, not bounced.
const renewSession = sessionRenewal(pool);
// Feature pages of the admin panel are additionally hidden (404) while their flag is off.
app.use("/admin", renewSession, createAdminPageGuard({
  featureGates: {
    "/pages/avatars.html": () => socialFlags().avatarAdmin, "/js/avatar-admin.js": () => socialFlags().avatarAdmin,
    "/pages/moderation.html": () => socialFlags().moderation, "/js/moderation-admin.js": () => socialFlags().moderation,
    "/pages/learning-programmes.html": () => learningFlags().studio, "/pages/learning-bank.html": () => learningFlags().studio,
    "/js/learning-studio.js": () => learningFlags().studio,
    "/pages/learning-xp.html": () => learningFlags().studio, "/js/learning-xp-admin.js": () => learningFlags().studio,
  },
}));
app.use(express.static(path.join(__dirname, "public"), { setHeaders: setPublicAssetCache }));

// Request logging
app.use((req, res, next) => {
  console.log(`${new Date().toISOString()} - ${req.method} ${req.path}`);
  next();
});

// Server-rendered pages get a CSP nonce for their inline scripts (after static files: no cookie on cached files).
app.use(contentSecurityPolicyNonce());

// Renew expired access tokens from the rotating refresh token before any route checks auth.
app.use(renewSession);

// Request bodies (security audit 2026-12-04, was 50 MB everywhere): 1 MB by default. Only the routes
// that receive images inside JSON accept more — the student deposit receipt (≤ 20 MB image ≈ 27 MB of
// base64) and admin uploads (course pictures, avatars, payment receipts) from an admin session.
// Parsed after session renewal so an admin whose access token just expired is still recognized.
const defaultJsonBody = express.json({ limit: JSON_BODY_LIMIT });
const uploadJsonBody = express.json({ limit: UPLOAD_JSON_BODY_LIMIT });
app.use((req, res, next) => (isUploadRequest(req) ? uploadJsonBody : defaultJsonBody)(req, res, next));
app.use(express.urlencoded({ limit: JSON_BODY_LIMIT, extended: true }));

// Every protected route also rejects deactivated accounts immediately, even with a valid token.
configureAccountChecks(pool);

// =====================================================
// ROUTES
// =====================================================

// Health check
app.get("/health", (req, res) => {
  res.json({ status: "healthy", timestamp: new Date().toISOString() });
});

// Browser CSP violation reports (public, rate-limited, logs only)
app.use(cspReportRoutes);

// Auth cookie routes (must come before page routes)
app.use(authApiRoutes);
app.use(googleAuthRoutes); // Google OAuth endpoint

// User data API routes
app.use(userApiRoutes);

// « Espace enseignant »: must stay before the admin and live routes, which it opens to a teacher for their own courses only.
app.use(teacherRoutes);

// Existing API routes
app.use("/api/content", contentRoutes);
app.use("/api/courses", coursesRoutes);
app.use("/api/enrollment", enrollmentRoutes);
app.use(timedOfferRoutes);
app.use("/api/purchase", purchaseRoutes);
app.use("/api/offers", offersRoutes);
app.use("/api/live", liveRoutes);
app.use("/api/tracking", trackingRoutes);
app.use("/api/ai", aiApiRoutes);

// Student social infrastructure (Phase 1A). Every route is a 404 unless its SOCIAL_* flag is on.
app.use(socialApiRoutes);
app.use(avatarApiRoutes); // private personal avatar (SOCIAL_AVATARS_ENABLED), independent of Camarades
app.use(practiceEnsembleRoutes);
app.use(adminSocialApiRoutes);

// Class / branch change requests (student request, admin review)
app.use(academicRequestRoutes);
// Admin « Activité de l'étudiant » popup (read-only)
app.use(adminStudentActivityRoutes);
// Admin « Envoyer un rappel » : reminder e-mail for one live session
app.use(adminSessionReminderRoutes);
// Admin « Notes d'appel » per student (private, migration 202612110001)
app.use(adminStudentNotesRoutes);
// Admin academic subjects / training categories (« Public cible » of a course)
app.use(adminCourseCategoryRoutes);
// Synta Studio: read-only chapter workspace (existing tables only)
app.use(adminStudioRoutes);
// Learning engine Phase 1: student « Entraînement » and admin Learning Studio. 404 unless LEARNING_* flags are on.
app.use(learningRoutes);
app.use(adminLearningRoutes);
// Learning engine Phase 2: XP, levels/ranks and server-graded mini-défis. 404 unless LEARNING_XP_ENABLED /
// LEARNING_QUIZ_SERVER_GRADING are on (pilot list applies); 503 until the Phase 2 migration is applied.
app.use(learningXpRoutes);
// Yearly « Cadeau du Nouvel An » (student pop-up + admin page). 503 until migration 202612260001 is applied.
app.use(newYearGiftRoutes);
// Admin « Enseignants »: teacher accounts and their courses. 503 until migration 202612260002 is applied.
app.use(adminTeachersRoutes);
// « Équipe »: employee accounts (admin) and their own « Mes appels » space. 503 until migration 202612280002 is applied.
app.use(adminStaffRoutes);
app.use(staffRoutes);

// Admin routes
app.use(adminApiRoutes);

// Session onboarding API routes
app.use("/api/session", sessionRoutes);

// HTML page routes (must come last among GET routes)
app.use(pageRoutes);

// =====================================================
// ERROR HANDLING
// =====================================================
app.use((req, res) => {
  // For API requests return JSON, for page requests render 404
  if (req.path.startsWith("/api/")) {
    return res.status(404).json({ error: "Route not found" });
  }
  res.status(404).send("<h1>404 – Page introuvable</h1><a href='/'>Retour à l'accueil</a>");
});

app.use((error, req, res, next) => {
  const clientError = error.status >= 400 && error.status < 500;
  if (!clientError) console.error("Server error:", error);
  if (req.path.startsWith("/api/")) {
    if (error.type === "entity.too.large") {
      return res.status(413).json({ error: "La requête est trop volumineuse. Pour une image, envoyez un fichier plus léger." });
    }
    if (clientError) {
      return res.status(error.status).json({ error: error.expose ? error.message : "Invalid request" });
    }
    return res.status(500).json({
      error: "Internal server error",
      message: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
  res.status(clientError ? error.status : 500).send("<h1>Erreur</h1><a href='/'>Retour à l'accueil</a>");
});

// =====================================================
// START SERVER
// =====================================================
app.listen(PORT, '0.0.0.0', () => {
  console.log(`
╔═══════════════════════════════════════════╗
║      🎓 Synta Academy — Full Stack       ║
║      Port: ${PORT}                          ║
║      Environment: ${process.env.NODE_ENV || 'development'}      ║
╚═══════════════════════════════════════════╝
  `);
  console.log(`✅ Server running → http://localhost:${PORT}`);
  console.log(`📄 Pages:   GET /  /login  /register  /dashboard`);
  console.log(`🔐 Auth:    POST /api/auth/session  /api/auth/logout`);
  console.log(`📊 API:     GET /api/user/stats  /api/user/balance`);
});

// Handle graceful shutdown
process.on("SIGTERM", () => {
  console.log("SIGTERM received, shutting down gracefully...");
  recordingWorker.stop();
  process.exit(0);
});

sessionRenewalReady(pool).then(ready => {
  if(ready)console.log('[sessions] Automatic renewal ready: 30-day idle window, 90-day maximum.');
  else console.warn('[sessions] Automatic renewal unavailable: apply approved migration 202611200001_create_refresh_tokens.sql. Logins currently fall back to one-hour access.');
}).catch(error=>console.error('[sessions] Cannot verify renewal storage:',error.code??error.name));

detectLiveFeatures(pool).then(features => {
  console.log(`[Live] Extended session access: ${features.extendedAccess ? "on" : "off (migration pending)"}`);
  console.log(`[Live] Free-session campaigns: ${features.freeSessions ? "on" : "off (migration 202611250002 pending)"}`);
  const diagnostics=recordingDiagnostics(true);
  if (recordingImportsEnabled() && diagnostics.status==='ready') {
    recordingWorker.start();
    console.log("[Recordings] Zoom recording import worker started");
  }
  console.log(JSON.stringify({service:'zoom-recordings',event:'readiness',...recordingDiagnostics(recordingWorker.isRunning())}));
}).catch(error => console.error("[Live] Feature detection failed:", error.code ?? error.name));

{
  const flags = socialFlags();
  console.log(`[social] Camarades API: ${flags.social ? "on" : "off"}${flags.pilotUserIds ? ` (pilot: ${flags.pilotUserIds.size} accounts)` : ""}; avatar admin: ${flags.avatarAdmin ? "on" : "off"}; student avatars: ${flags.avatars ? "on" : "off"}; moderation: ${flags.moderation ? "on" : "off"}`);
  if (flags.social || flags.avatarAdmin || flags.moderation) scheduleSocialMaintenance(pool);
}

if (process.env.TIMED_OFFER_REMINDERS_ENABLED === "true") {
  const remind = () => sendOfferExpiryReminders(pool, { daytimeOnly: true }).catch(error =>
    console.error("Offer reminder job failed:", error.code ?? error.name));
  remind();
  setInterval(remind, 15 * 60 * 1000).unref();
}
