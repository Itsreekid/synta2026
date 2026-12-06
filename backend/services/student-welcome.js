// =====================================================
// WELCOME SHEET (« Bienvenue ») — first visit of a new student on /dashboard (owner request 2026-12-06).
// Shown to a student account created in the last 14 days that has not opened any lesson yet: once the first lesson is
// opened (lesson_progress row) it never comes back, on any device. No new table: closing it is remembered per browser.
// It points to ONE first lesson the student can really open, chosen in SQL with the same visibility as the catalogue:
//   school course for their class first, then any other visible course; within that, a course they own or a free
//   course first, then a free preview lesson (« Aperçu gratuit »); lessons in chapter order. Quizzes are skipped.
// Read-only; never fails the dashboard (returns null on any error).
// =====================================================
import { catalogColumns, catalogVisibility, courseCatalogReady } from "./course-catalog.js";
import { enrollmentAccess } from "../utils/offerAccess.js";

const NEW_ACCOUNT_DAYS = 14;

/** null (no sheet), or { lesson: { courseId, courseTitle, lessonId, lessonTitle, href } | null }. */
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
      `SELECT c.id AS course_id, c.title AS course_title, l.id AS lesson_id, l.title AS lesson_title
       FROM (SELECT c.*, ${catalogColumns(ready, "c")}, ${owned} AS owned
             FROM courses c LEFT JOIN users viewer ON viewer.id = $1
             WHERE c.is_published = true AND ${catalogVisibility(ready, "c", "$1")}) c
       JOIN course_modules cm ON cm.course_id = c.id
       JOIN lessons l ON l.module_id = cm.module_id
       WHERE l.type IS DISTINCT FROM 'quiz' AND (c.owned OR c.is_free OR l.is_preview)
       ORDER BY COALESCE(c.catalog_section = 'school', false) DESC, (c.owned OR COALESCE(c.is_free, false)) DESC, c.created_at DESC,
                cm.order_index, l.order_index, l.id
       LIMIT 1`, [userId]);
    return {
      lesson: first ? {
        courseId: first.course_id, courseTitle: first.course_title, lessonId: first.lesson_id, lessonTitle: first.lesson_title,
        href: "/app/course-details?" + new URLSearchParams({ id: first.course_id, lesson: first.lesson_id }),
      } : null,
    };
  } catch (error) {
    console.warn("[welcome] Not available:", error.code || error.name);
    return null;
  }
}
