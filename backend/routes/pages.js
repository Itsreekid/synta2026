import { dashboardTheme } from "../services/dashboard-theme.js";
import { newYearGiftFor } from "../services/new-year-gift.js";
import {campaignPublicPolicy,publishedCampaignOccurrence} from '../services/free-campaigns.js';
// =====================================================
// PAGE ROUTES
// Serves all HTML pages via EJS views.
//
// Architecture:
//  - Public routes: no auth required
//  - Auth routes:  redirect to /dashboard if already logged in
//  - Protected routes: requireAuth → attachUserProfile → render
//
// Every protected render receives: { user, profile }
// =====================================================
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import pool from "../config/db.js";
import { ensembleEnabled, ensembleReady } from "../services/practice-ensemble.js";
import { practiceEnsembleConfig } from "../services/practice-ensemble-config.js";
import { learningReady, practiceEnabledFor } from "../services/learning/flags.js";
import { BUGI_MESSAGES } from "../services/bugi-character.js";
import { requireAuth, verifyToken } from "../middleware/requireAuth.js";
import { safeReturnPath } from "../utils/returnPath.js";
import { requireAdmin } from "../middleware/requireAdmin.js";
import { attachUserProfile } from "../middleware/attachUserProfile.js";
import { incompleteLearner, savedLearnerFields } from "../utils/learnerProfile.js";
import { enrollmentAccess } from "../utils/offerAccess.js";
import { academicLabel, academicRequestsReady, getStudentAcademicState } from "../services/academic-requests.js";
import { isAcademicLearner } from "../services/course-catalog.js";
import { displayFirstName, studentWelcome, welcomeTrack } from "../services/student-welcome.js";
import { findActiveCampaign, SLUG_PATTERN } from "./session.js";

const router = express.Router();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim();

function renderPage(res, view, locals = {}) {
  res.render(view, { ...locals });
}

// --------------------------------------------------
// PUBLIC ROUTES
// --------------------------------------------------

router.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "../public/index.html"));
});

// --------------------------------------------------
// LEGACY .HTML REDIRECTS
// Old Supabase-era static URLs → new EJS routes
// --------------------------------------------------
router.get("/user.html",            (req, res) => res.redirect(301, "/dashboard"));
router.get("/dashboard.html",       (req, res) => res.redirect(301, "/dashboard"));
router.get("/login.html",           (req, res) => res.redirect(301, "/login"));
router.get("/register.html",        (req, res) => res.redirect(301, "/register"));
router.get("/courses.html",         (req, res) => res.redirect(301, "/app/courses"));
// Keep ?id= (and ?lesson=) so legacy links still open the right course.
router.get("/course-details.html",  (req, res) => {
  const query = req.originalUrl.indexOf("?");
  res.redirect(301, "/app/course-details" + (query === -1 ? "" : req.originalUrl.slice(query)));
});
router.get("/profile.html",         (req, res) => res.redirect(301, "/app/profile"));
router.get("/paiement.html",        (req, res) => res.redirect(301, "/app/paiement"));
router.get("/offers.html",          (req, res) => res.redirect(301, "/app/offers"));
router.get(["/contact.html", "/contact/contact.html", "/app/contact", "/app/contact.html"], (req, res) => res.redirect(301, "/#contact"));
router.get("/password-reset.html",  (req, res) => res.redirect(301, "/password-reset"));

// Old nested paths (pages/auth/...)
router.get("/pages/auth/login.html",    (req, res) => res.redirect(301, "/login"));
router.get("/pages/auth/register.html", (req, res) => res.redirect(301, "/register"));

// Admin static redirects
router.get("/admin",                (req, res) => res.redirect(301, "/admin/login.html"));
router.get("/admin/login",          (req, res) => res.redirect(301, "/admin/login.html"));
router.get("/admin/dashboard",      (req, res) => res.redirect(301, "/admin/dashboard.html"));

router.get("/admin/sessions/:sessionId/host", requireAdmin, async (req, res, next) => {
  try {
    const result = await pool.query(
      "SELECT zoom_start_url FROM live_sessions WHERE id = $1 AND status <> 'cancelled'",
      [req.params.sessionId]
    );
    const hostUrl = result.rows[0]?.zoom_start_url;
    if (!hostUrl) return res.sendStatus(404);
    res.set("Cache-Control", "no-store");
    res.set("Referrer-Policy", "no-referrer");
    return res.redirect(303, hostUrl);
  } catch (error) {
    return next(error);
  }
});


router.get("/accueil", (req, res) => {
  res.sendFile(path.join(__dirname, "../public/Accueil.html"));
});

// Free-session campaigns: /session serves the default campaign, /session/<slug> the others.
function formatTunisDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const text = date.toLocaleDateString("fr-FR", { timeZone: "Africa/Tunis", weekday: "long", year: "numeric", month: "long", day: "numeric" })
    + " à " + date.toLocaleTimeString("fr-FR", { timeZone: "Africa/Tunis", hour: "2-digit", minute: "2-digit" });
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const CLASS_LABELS = { "1ere": "1ère année", "2eme": "2ème année", "3eme": "3ème année", bac: "Bac", other: "Autres niveaux" };
const BRANCH_LABELS = { informatique: "Informatique", sciences: "Sciences expérimentales", mathematiques: "Mathématiques",
  technique: "Sciences techniques", economie: "Économie et gestion", lettres: "Lettres", other: "Autres sections" };
/** « Pour les élèves de Bac Informatique », from the campaign's own class/section settings. */
function campaignAudienceLabel(campaign, targetBranches) {
  const branches = Array.isArray(targetBranches) && targetBranches.length ? targetBranches
    : campaign.target_branch ? [campaign.target_branch] : [];
  const klass = CLASS_LABELS[campaign.target_class] || "";
  const sections = branches.map(value => BRANCH_LABELS[value] || value).join(", ");
  if (!klass && !sections) return "Ouverte à tous les élèves";
  return "Pour les élèves de " + [klass, sections].filter(Boolean).join(" ");
}

async function renderCampaignPage(req, res, next, slug) {
  try {
    const campaign = await findActiveCampaign(pool, slug);
    if (campaign && slug && slug !== campaign.slug) {
      const queryAt = req.originalUrl.indexOf('?');
      const query = queryAt === -1 ? '' : req.originalUrl.slice(queryAt);
      // Renames can be reversed later: permanent cached redirects could form a loop.
      res.set('Cache-Control', 'private, no-store');
      return res.redirect(302, '/session/' + campaign.slug + query);
    }
    const viewer = verifyToken(req.cookies?.synta_access);
    if (campaign && viewer?.role === 'user') {
      const { rows: [student] } = await pool.query('SELECT role, phone, class, branch FROM users WHERE id=$1', [viewer.id]);
      if (incompleteLearner(student)) {
        res.set('Cache-Control','private, no-store');
        return res.redirect('/auth/complete-profile?next=' + encodeURIComponent(safeReturnPath(req.originalUrl) || '/dashboard'));
      }
    }
    const nextOccurrence=campaign?await publishedCampaignOccurrence(pool,campaign.id):null;
    const audiencePolicy=campaign?await campaignPublicPolicy(pool,campaign.id):null;
    res.set("Cache-Control", "private, no-store");
    if (!campaign) res.status(404);
    return renderPage(res, "pages/session/index", {
      campaign: campaign && {
        slug: campaign.slug,
        title: campaign.title,
        description: campaign.description || "",
        subject: campaign.subject,
        hasTarget: Boolean(campaign.target_class),
        hasBranch: Boolean(campaign.target_branch),
        date: formatTunisDate(nextOccurrence?.scheduled_at),
        dateRaw: nextOccurrence?.scheduled_at ? new Date(nextOccurrence.scheduled_at).toISOString() : "",
        duration: nextOccurrence?.duration_minutes || null,
        audience: audiencePolicy.target_groups
          ? 'Pour les élèves de ' + audiencePolicy.target_groups.map(g =>
            [CLASS_LABELS[g.class],g.branches.map(b=>BRANCH_LABELS[b]||b).join(', ')].filter(Boolean).join(' ')).join(' ou ')
          : campaignAudienceLabel(campaign, audiencePolicy.target_branches),
      },
      viewer: viewer ? { name: viewer.name || "", isStudent: viewer.role !== "admin" } : null,
      hasPlacement: Boolean(req.cookies?.synta_placement),
    });
  } catch (err) {
    return next(err);
  }
}

router.get("/session", (req, res, next) => renderCampaignPage(req, res, next, null));

// The previous admin URL rendered a missing template; the campaigns are managed in the admin dashboard.
router.get("/session/admin", (req, res) => res.redirect(302, "/admin/dashboard.html"));

router.get("/session/:slug", (req, res, next) => {
  if (!SLUG_PATTERN.test(req.params.slug)) return next();
  return renderCampaignPage(req, res, next, req.params.slug);
});

// --------------------------------------------------
// AUTH ROUTES — Redirect to /dashboard if already logged in
// --------------------------------------------------

// Uses the same verifier as requireAuth so the two can never bounce a student between them.
function redirectIfLoggedIn(req, res, next) {
  if (verifyToken(req.cookies?.synta_access)) {
    return res.redirect(safeReturnPath(req.query.next) || "/dashboard");
  }
  return next();
}

router.get("/login", redirectIfLoggedIn, (req, res) => {
  const nextPath = safeReturnPath(req.query.next);
  const sessionNotice = req.query.reason === "expired" ? "expired"
    : req.query.reset === "done" ? "reset"
    : nextPath ? "required" : null;
  renderPage(res, "pages/auth/login", { googleClientId, nextPath, sessionNotice });
});

async function facultyCatalog() {
  try {
    const { rows } = await pool.query('SELECT code, category, degree, track FROM faculty_programs WHERE active ORDER BY category, degree, track');
    return rows;
  } catch (error) {
    console.warn('[registration] Catalogue indisponible', error.code || error.name);
    return [];
  }
}

router.get("/register", redirectIfLoggedIn, async (req, res) => {
  const nextPath = safeReturnPath(req.query.next);
  // Coming from « Réserver ma place gratuite »: compact form so name, e-mail and passwords fit on a phone screen.
  let bookingTitle = null;
  const fromSession = nextPath && /^\/session(?:\/([a-z0-9-]+))?(?:\?|$)/.exec(nextPath);
  if (fromSession) {
    try { bookingTitle = (await findActiveCampaign(pool, fromSession[1] || null))?.title || "Séance gratuite"; }
    catch { bookingTitle = "Séance gratuite"; }
  }
  renderPage(res, "pages/auth/register", { googleClientId, nextPath, bookingTitle, facultyPrograms: await facultyCatalog() });
});

router.get("/password-reset", (req, res) => {
  // The reset token lives in the URL fragment; keep the page out of caches and Referer headers anyway.
  res.set("Cache-Control", "no-store");
  res.set("Referrer-Policy", "no-referrer");
  renderPage(res, "pages/auth/password-reset");
});

/**
 * GET /auth/complete-profile
 * Onboarding page for Google users who haven't filled phone/class/branch yet.
 * - Requires a valid JWT session (requireAuth).
 * - Redirects to /dashboard if the profile is already complete.
 */
router.get("/auth/complete-profile", requireAuth, async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  try {
    const result = await pool.query(
      "SELECT role, phone, class, branch, name, email FROM users WHERE id = $1",
      [req.user.id]
    );
    const u = result.rows[0];

    // If the user already completed onboarding, send them to the dashboard
    if (!u) return res.sendStatus(401);
    if (!incompleteLearner(u)) {
      return res.redirect(safeReturnPath(req.query.next) || "/dashboard");
    }

    renderPage(res, "pages/auth/complete-profile", {
      facultyPrograms: await facultyCatalog(),
      nextPath: safeReturnPath(req.query.next),
      user: {
        ...savedLearnerFields(u),
        name:  u?.name  || req.user.name  || "",
        email: u?.email || req.user.email || "",
      },
    });
  } catch (err) {
    console.error("[complete-profile] Route error:", err.message);
    return res.status(503).send("Profil temporairement indisponible. Réessaie dans un instant.");
  }
});

/**
 * GET /auth/verify-email
 * Validates the email verification token and marks the account as verified.
 */
router.get("/auth/verify-email", async (req, res) => {
  const token = req.query.token;

  if (!token) {
    return renderPage(res, "pages/auth/verify-email", { status: "error", message: "Ce lien de confirmation est incomplet." });
  }

  try {
    const result = await pool.query(
      `SELECT id, email_verified, token_expires_at FROM users WHERE verification_token = $1`,
      [token]
    );

    if (result.rowCount === 0) {
      return renderPage(res, "pages/auth/verify-email", { status: "error", message: "Ce lien de confirmation est invalide ou a déjà été utilisé." });
    }

    const user = result.rows[0];

    if (user.email_verified) {
      return renderPage(res, "pages/auth/verify-email", { status: "success", message: "Ton adresse e-mail est déjà confirmée. Tu peux te connecter." });
    }

    if (new Date() > new Date(user.token_expires_at)) {
      return renderPage(res, "pages/auth/verify-email", { status: "error", message: "Ce lien a expiré. Demande un nouveau lien depuis la connexion." });
    }

    await pool.query(
      `UPDATE users SET email_verified = true, verification_token = NULL, token_expires_at = NULL WHERE id = $1`,
      [user.id]
    );

    return renderPage(res, "pages/auth/verify-email", { status: "success", message: "Ton adresse e-mail est confirmée. Connecte-toi pour découvrir tes formations." });
  } catch (err) {
    console.error("[verify-email] Route error:", err.message);
    return renderPage(res, "pages/auth/verify-email", { status: "error", message: "La confirmation a été interrompue. Réessaie dans un instant." });
  }
});


// --------------------------------------------------
// PROTECTED APP ROUTES
// --------------------------------------------------

// Teacher and employee accounts have their own space (routes/teacher.js, routes/staff.js) instead of the student pages.
const OWN_SPACE = { teacher: "/enseignant", staff: "/equipe" };
const ownSpace = (req, res, next) => (Object.hasOwn(OWN_SPACE, req.user.role) ? res.redirect(OWN_SPACE[req.user.role]) : next());
const protect = [requireAuth, ownSpace, attachUserProfile];

router.get('/replay/:slug', (req,res) => {
  const slug=req.params.slug;
  if(slug.length<2 || slug.length>60 || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return res.sendStatus(404);
  res.redirect('/dashboard?watch='+slug);
});

async function studentTheme() {
  try {
    return await dashboardTheme(pool);
  } catch (error) {
    console.warn('[student] Theme setting unavailable', error.code);
    return "default";
  }
}

router.get("/dashboard", ...protect, async (req, res) => {
  // « Bienvenue » sheet for new students who have not opened a lesson yet (services/student-welcome.js).
  const [welcome, activeTheme, newYearGift] = req.user?.role === "user" ? await Promise.all([
    studentWelcome(pool, req.user.id),
    studentTheme(),
    newYearGiftFor(pool, req.user),
  ]) : [null, "default", null];
  res.set('Cache-Control', 'private, no-store');
  const { user_class: userClass, user_branch: userBranch } = req.userProfile;
  const level = welcome && isAcademicLearner(userClass)
    ? academicLabel(String(userClass).trim().toLowerCase(), String(userBranch || "").trim().toLowerCase())
    : "";
  renderPage(res, "pages/dashboard/index", {
    activeTheme, newYearGift,
    user: req.user, profile: req.userProfile,
    welcome: welcome && {
      ...welcome, level, ...welcomeTrack(level ? userClass : "", userBranch), firstName: displayFirstName(req.userProfile.firstName),
    },
  });
});

router.get("/app/courses", ...protect, async (req, res) => {
  // Section titles only (« Mes cours scolaires — 3ème Informatique »); which course goes where is decided by /api/courses.
  const { user_class: userClass, user_branch: userBranch } = req.userProfile;
  const catalogViewer = isAcademicLearner(userClass)
    ? { academic: true, label: academicLabel(String(userClass).trim().toLowerCase(), String(userBranch).trim().toLowerCase()) }
    : { academic: false, label: "" };
  const winter = req.user?.role === "user" && await studentTheme() === "winter";
  renderPage(res, "pages/courses/index", { winter, user: req.user, profile: req.userProfile, catalogViewer });
});

router.get(["/app/course-details", "/app/course-details.html"], ...protect, (req, res) => {
  renderPage(res, "pages/courses/details", { user: req.user, profile: req.userProfile });
});

router.get("/app/calendar", ...protect, (req, res) => {
  renderPage(res, "pages/calendar/index", { user: req.user, profile: req.userProfile });
});

// Camarades (student social). Exists only while the feature is enabled for THIS student (flag, pilot, role,
// schema): otherwise the request falls through to the regular 404, exactly like an unknown page.
router.get("/app/camarades", ...protect, (req, res, next) => {
  if (!req.userProfile?.social?.enabled) return next();
  res.set("Cache-Control", "private, no-store");
  renderPage(res, "pages/camarades/index", { user: req.user, profile: req.userProfile });
});

router.get("/app/profile", ...protect, async (req, res) => {
  // Identity card facts: member since + number of courses the student can open now. Optional: a failure hides them.
  let profileStats = null;
  try {
    const { rows: [row] } = await pool.query(
      `SELECT u.created_at, u.faculty_program_code, (SELECT concat_ws(' — ', degree, NULLIF(track,'')) FROM faculty_programs WHERE code=u.faculty_program_code) AS licence,
              (SELECT COUNT(*)::int FROM enrollments e WHERE e.user_id = u.id AND ${enrollmentAccess("e")}) AS courses
       FROM users u WHERE u.id = $1`, [req.user.id]);
    if (row) profileStats = { programCode: row.faculty_program_code, licence: row.licence, memberSince: row.created_at, courses: row.courses };
  } catch (error) {
    console.warn("[profile] Stats unavailable:", error.code || error.name);
  }
  // « Demander un changement »: shown only for students once migration 202611300002 is applied.
  let academicRequest = null;
  if (req.user.role === "user") {
    try {
      if (await academicRequestsReady(pool)) academicRequest = await getStudentAcademicState(pool, req.user.id);
    } catch (error) {
      console.warn("[profile] Academic request state unavailable:", error.code || error.name);
    }
  }
  let licences = [];
  if (profileStats?.licence && academicRequest) {
    const schema = await pool.query("SELECT 1 FROM pg_attribute WHERE attrelid='academic_change_requests'::regclass AND attname='requested_faculty_program_code' AND NOT attisdropped");
    if (schema.rowCount) licences = (await facultyCatalog()).filter(p => p.code !== profileStats.programCode);
  }
  renderPage(res, "pages/profile/index", { licences, user: req.user, profile: req.userProfile, profileStats, academicRequest });
});

router.get("/app/paiement", ...protect, (req, res) => {
  renderPage(res, "pages/wallet/index", { user: req.user, profile: req.userProfile });
});

router.get("/app/offers", ...protect, (req, res) => {
  renderPage(res, "pages/offers/index", { user: req.user, profile: req.userProfile });
});


router.get("/app/code-pratique", ...protect, async (req, res) => {
  const embed = req.query.embed === "1";
  const config = practiceEnsembleConfig();
  const ensembleAvailable = !embed && Boolean(req.userProfile?.social?.enabled && config && ensembleEnabled() &&
    await ensembleReady(pool).catch(() => false));
  const ensemble = ensembleAvailable && req.query.ensemble === "1";
  if (ensemble) {
    res.set({
      "Cache-Control": "private, no-store",
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
      "Permissions-Policy": 'cross-origin-isolated=(self "' + config.runner + '")',
    });
  }
  // « Défis de code » (Learning engine Phase 3C): Solo only, with the same flag, pilot list and migration as Entraînement.
  const codeChallenges = !embed && !ensemble && practiceEnabledFor(req.user) && await learningReady(pool).catch(() => false);
  // The C language is for faculty students only (owner, 2026-12-29).
  const cLanguage = !embed && !ensemble && req.userProfile?._raw?.role === "user" && Boolean(req.userProfile.faculty);
  renderPage(res, "pages/code/index", { user: req.user, profile: req.userProfile, bugiMessages: BUGI_MESSAGES, embed, cLanguage,
    ensembleAvailable, ensemble, codeChallenges,
    // Inside the site (menu and top bar) by default; the arrow of the menu opens the whole screen in a new tab. Ensemble keeps the whole screen.
    inSite: !ensemble && req.query.plein !== "1" });
});

export default router;
