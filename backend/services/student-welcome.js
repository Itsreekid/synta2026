// =====================================================
// WELCOME SHEET (« Bienvenue ») — first visit of a new student on /dashboard (owner request 2026-12-06).
// Shown to a student account created in the last 14 days that has not opened any lesson yet: once the first lesson is
// opened (lesson_progress row) it never comes back, on any device. No new table: closing it is remembered per browser
// (a per-account « closed » flag needs the held migration database/pending-migrations/202612060002_welcome_dismissed.sql).
// It points to ONE first lesson the student can really open, chosen in SQL with the same visibility as the catalogue
// (course_audiences: one course can serve several classes and branches; course names never decide anything):
//   school course for their class first, then any other visible course; within that, a course they are enrolled in
//   first, then by catalogue order (newest course first); lessons in chapter order. Quizzes are skipped.
// « Can really open » mirrors the lesson access check (routes/content.js): a free preview lesson (« Aperçu gratuit »,
// lessons.is_preview) or an active enrollment. courses.is_free alone does NOT open lessons (enrollment is still needed).
// Read-only; never fails the dashboard (returns null on any error).
// =====================================================
import { catalogColumns, catalogVisibility, courseCatalogReady } from "./course-catalog.js";
import { enrollmentAccess } from "../utils/offerAccess.js";
import { discoverLiveSessions, hasAccessibleUpcoming } from "./live-discovery.js";

const NEW_ACCOUNT_DAYS = 14;

/** null (no sheet), or { lesson: {…} | null, freeSession: { title, scheduledAt, href } | null, hasLives }. */
export async function studentWelcome(db, userId) {
  try {
    const { rows: [state] } = await db.query(
      `SELECT u.created_at > NOW() - make_interval(days => $2) AS recent,
              EXISTS (SELECT 1 FROM lesson_progress lp WHERE lp.user_id = u.id) AS started
       FROM users u WHERE u.id = $1 AND u.role = 'user'`, [userId, NEW_ACCOUNT_DAYS]);
    if (!state?.recent || state.started) return null;

    const ready = await courseCatalogReady(db);
    const owned = `EXISTS (SELECT 1 FROM enrollments e WHERE e.course_id = c.id AND e.user_id = $1 AND ${enrollmentAccess("e")})`;
    const { rows: [first] } = await db.query(
      `SELECT c.id AS course_id, c.title AS course_title, l.id AS lesson_id, l.title AS lesson_title,
              COALESCE(l.is_preview, false) AS free
       FROM (SELECT c.*, ${catalogColumns(ready, "c")}, ${owned} AS owned
             FROM courses c LEFT JOIN users viewer ON viewer.id = $1
             WHERE c.is_published = true AND ${catalogVisibility(ready, "c", "$1")}) c
       JOIN course_modules cm ON cm.course_id = c.id
       JOIN lessons l ON l.module_id = cm.module_id
       WHERE l.type IS DISTINCT FROM 'quiz' AND (c.owned OR l.is_preview)
       ORDER BY COALESCE(c.catalog_section = 'school', false) DESC, c.owned DESC, c.created_at DESC,
                cm.order_index, l.order_index, l.id
       LIMIT 1`, [userId]);
    // Main action, in this order: the first lesson; else a free live session to book; else the class courses.
    // « Voir les prochains lives » is offered whenever an upcoming session exists for them (joinable or to discover).
    const discovered = await discoverLiveSessions(db, userId).catch(() => []);
    const free = discovered.find(session => session.access === "free");
    const hasLives = discovered.length > 0 || await hasAccessibleUpcoming(db, userId).catch(() => false);
    return {
      lesson: first ? {
        courseId: first.course_id, courseTitle: first.course_title, lessonId: first.lesson_id, lessonTitle: first.lesson_title,
        free: first.free === true,
        href: "/app/course-details?" + new URLSearchParams({ id: first.course_id, lesson: first.lesson_id }),
      } : null,
      freeSession: free ? { title: free.title, scheduledAt: free.scheduled_at, href: free.reserve_url } : null,
      hasLives,
    };
  } catch (error) {
    console.warn("[welcome] Not available:", error.code || error.name);
    return null;
  }
}

/** « MELKI » / « melki » → « Melki », « jean-paul » → « Jean-Paul » (display only; the stored name is untouched). */
export function displayFirstName(name) {
  return String(name || "").trim().toLocaleLowerCase("fr")
    .replace(/(^|[\s\-'’])(\p{L})/gu, (_, sep, letter) => sep + letter.toLocaleUpperCase("fr"));
}

// Subject named in the welcome line, by branch (users.branch values). 1ère and unknown branches get no subject.
const BRANCH_SUBJECTS = {
  informatique: "en informatique", mathematiques: "en maths", sciences: "en sciences", technique: "en technique",
  economie: "en économie", lettres: "en lettres",
};
/** Welcome line, Code Pratique / Bugi eligibility (Informatique branches: Bugi is a Python tutor living in Code Pratique). */
export function welcomeTrack(userClass, branch) {
  const klass = String(userClass || "").trim().toLowerCase();
  const section = String(branch || "").trim().toLowerCase();
  const subject = klass !== "1ere" ? BRANCH_SUBJECTS[section] : null;
  return { subject: subject || null, coding: klass !== "1ere" && section === "informatique" };
}
