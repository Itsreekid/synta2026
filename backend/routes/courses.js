import { enrollmentAccess } from "../utils/offerAccess.js";
// =====================================================
// COURSES API ROUTES
// =====================================================
import express from "express";
import { liveSessionAccess, sessionCourseMatch, hasFreeSessionAccess, hasReplayCourseSharing, privateFinishedReplay, replayShareViewer } from "../utils/offerAccess.js";
import pool from "../config/db.js";
import { authMiddleware, checkCourseEnrollment } from "../middleware/auth.js";
import { authApiMiddleware } from "../middleware/requireAuth.js";
import { generateSignedUrl } from "../utils/r2Utils.js";
import { catalogColumns, catalogVisibility, courseCatalogReady } from "../services/course-catalog.js";

const router = express.Router();

/**
 * A course's published replays, as any catalogue viewer may discover them (title and date, locked): past, not
 * cancelled, with a replay, from Zoom or not, sold through an offer or not. Left out: a session reserved for chosen
 * students and free-session campaigns. This never gives access: playback stays behind liveSessionAccess.
 * Used by the course page's replay previews and by the catalogue's empty-course rule (`ls` = live_sessions).
 * A replay linked or shared with several courses counts for each of them.
 * The status is not required to be « completed »: publishing a Zoom recording does not set it.
 */
function publishedReplayCondition(course) {
  return `(${sessionCourseMatch(course)}
        ${hasReplayCourseSharing() ? `OR EXISTS (SELECT 1 FROM live_replay_course_shares rs
          WHERE rs.session_id=ls.id AND rs.course_id=${course} AND rs.replay_key=ls.replay_url)` : ''})
        AND ls.audience_student_ids IS NULL ${hasFreeSessionAccess() ? "AND ls.free_session_id IS NULL" : ''}
        AND ls.status<>'cancelled' AND btrim(COALESCE(ls.replay_url,''))<>'' AND ls.scheduled_at<NOW()`;
}

/** A course's planned lives anyone may know about (how many, when): same sessions left out as above, never a link. */
function upcomingLiveCondition(course) {
  return `${sessionCourseMatch(course)}
        AND ls.audience_student_ids IS NULL ${hasFreeSessionAccess() ? "AND ls.free_session_id IS NULL" : ''}
        AND ls.status NOT IN ('cancelled','completed')
        AND ls.scheduled_at + ls.duration_minutes * INTERVAL '1 minute' > NOW()`;
}

router.get("/:courseId/resource-types", authApiMiddleware, async (req, res) => {
  try {
    const { courseId } = req.params;
    const userId = req.user.id;
    if (!await checkCourseEnrollment(userId, courseId)) {
      return res.status(403).json({ error: "Course enrollment required" });
    }
    const { rows } = await pool.query(
      `WITH course_lessons AS (
         SELECT l.id, l.pdf_key FROM course_modules cm
         JOIN lessons l ON l.module_id = cm.module_id WHERE cm.course_id = $1
       ), file_types AS (
         SELECT 'pdf' AS extension FROM course_lessons WHERE NULLIF(TRIM(pdf_key), '') IS NOT NULL
         UNION
         SELECT substring(lower(trim(lr.file_name)) from '[.]([a-z0-9]{1,12})$')
         FROM learning_resources lr JOIN course_lessons l ON l.id = lr.lesson_id
         UNION
         SELECT substring(lower(trim(lr.file_name)) from '[.]([a-z0-9]{1,12})$')
         FROM learning_resources lr JOIN live_sessions ls ON ls.id = lr.live_session_id
         WHERE ${sessionCourseMatch('$1')} AND ${liveSessionAccess("$2")}
       )
       SELECT extension FROM file_types ORDER BY extension`,
      [courseId, userId]
    );
    res.json({ types: rows.map(row => row.extension || "file") });
  } catch (error) {
    console.error("Error loading course resource types:", error.code ?? error.name);
    res.status(500).json({ error: "Could not load course resource types" });
  }
});

router.get("/:courseId/resources", authMiddleware, async (req, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });
    const access = await checkCourseEnrollment(userId, req.params.courseId);
    if (!access) return res.status(403).json({ error: "Course enrollment required" });
    const result = await pool.query(
      `SELECT l.id, l.title, l.pdf_key, m.title AS module_title
       FROM course_modules cm JOIN modules m ON m.id = cm.module_id
       JOIN lessons l ON l.module_id = m.id
       WHERE cm.course_id = $1 AND l.pdf_key IS NOT NULL
       ORDER BY cm.order_index, l.order_index`,
      [req.params.courseId]
    );
    const resources = await Promise.all(result.rows.map(async (row) => ({
      id: row.id,
      title: row.title,
      chapter: row.module_title,
      url: /^https?:\/\//i.test(row.pdf_key) ? row.pdf_key : await generateSignedUrl(row.pdf_key, 3600),
    })));
    res.json({ resources });
  } catch (error) {
    console.error("Error loading course documents:", error.message);
    res.status(500).json({ error: "Could not load course documents" });
  }
});

/**
 * GET /api/courses
 */
router.get("/", authMiddleware, async (req, res) => {
  try {
    const { category, level } = req.query;
    const userId = req.user?.id || null;
    const ready = await courseCatalogReady(pool);

    // Visibility and catalogue section (school / training / other) are decided here; the page only groups.
    // The student's access to each séance is worked out once per séance (viewer_sessions), not once per course and
    // séance: that access check is long, and repeating it made the whole catalogue time out (2026-12-30).
    let sql = `
      WITH viewer_sessions AS MATERIALIZED (
        SELECT ls.*, (${liveSessionAccess("$1")}) AS viewer_access FROM live_sessions ls
      )${hasReplayCourseSharing() ? `, viewer_shares AS MATERIALIZED (
        SELECT rs.session_id, rs.course_id FROM live_replay_course_shares rs JOIN live_sessions ls ON ls.id = rs.session_id
        WHERE rs.replay_key = ls.replay_url AND ${privateFinishedReplay()} AND ${replayShareViewer("rs.course_id", "$1")}
      )` : ""}
      SELECT c.*,
        (SELECT COUNT(l.id) FROM lessons l JOIN course_modules cm ON cm.module_id = l.module_id WHERE cm.course_id = c.id AND l.type IS DISTINCT FROM 'quiz')::int AS lessons_count,
        (SELECT COUNT(l.id) FROM lessons l JOIN course_modules cm ON cm.module_id = l.module_id WHERE cm.course_id = c.id AND l.type = 'quiz')::int AS quizzes_count,
        (SELECT COUNT(ls.id) FROM viewer_sessions ls WHERE ls.viewer_access AND ${sessionCourseMatch('c.id')})::int AS lives_count,
        -- Empty-course rule (BR-06a): chapters placed in the course, and its published replays (same rule as the
        -- course page's replay previews). Only booleans/counts: nothing about a restricted session is revealed.
        (SELECT COUNT(*) FROM course_modules cm WHERE cm.course_id = c.id)::int AS chapters_count,
        (SELECT COUNT(*) FROM viewer_sessions ls WHERE (${publishedReplayCondition('c.id')})
          ${hasReplayCourseSharing() ? "OR EXISTS (SELECT 1 FROM viewer_shares vs WHERE vs.session_id = ls.id AND vs.course_id = c.id)" : ""}
          -- A replay this student can already watch (Zoom recording, offer session…) counts too.
          OR (ls.viewer_access AND ${sessionCourseMatch('c.id')}
            AND ls.scheduled_at<NOW() AND btrim(COALESCE(ls.replay_url,''))<>''))::int AS replays_count,
        (SELECT COUNT(*) FROM viewer_sessions ls WHERE ${upcomingLiveCondition('c.id')})::int AS upcoming_lives_count,
        ${catalogColumns(ready, "c")}
      FROM courses c
      LEFT JOIN users viewer ON viewer.id = $1
      WHERE c.is_published = true
        AND ${catalogVisibility(ready, "c", "$1")}
    `;
    const params = [userId];

    if (category) {
      params.push(category);
      sql += ` AND c.category = $${params.length}`;
    }
    if (level) {
      params.push(level);
      sql += ` AND c.level = $${params.length}`;
    }

    sql += ` ORDER BY c.created_at DESC`;

    const result = await pool.query(sql, params);
    res.json(result.rows.map(row => ({ ...row, has_published_replays: row.replays_count > 0 })));
  } catch (error) {
    console.error("Error fetching courses:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

/**
 * GET /api/courses/user/my-courses — PROTECTED
 */
router.get("/user/my-courses", authMiddleware, async (req, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    const result = await pool.query(
      `SELECT e.id as enrollment_id, e.enrolled_at, e.expires_at, e.last_accessed,
              (e.id IS NOT NULL) as is_enrolled,
              c.id as course_id, c.title, c.description, c.category, c.level, c.thumbnail_url, c.is_published,
              COALESCE(
                (SELECT COUNT(lp.id) FILTER (WHERE lp.completed = true)
                 FROM lessons l2
                 JOIN course_modules cm2 ON l2.module_id = cm2.module_id
                 LEFT JOIN lesson_progress lp ON lp.lesson_id = l2.id AND lp.user_id = $1
                 WHERE cm2.course_id = c.id AND l2.type IS DISTINCT FROM 'quiz'), 0
              ) as dynamic_completed,
              COALESCE(
                (SELECT COUNT(l2.id)
                 FROM lessons l2
                 JOIN course_modules cm2 ON l2.module_id = cm2.module_id
                 WHERE cm2.course_id = c.id AND l2.type IS DISTINCT FROM 'quiz'), 0
              ) as total_lessons,
              (
                SELECT MAX(lp.updated_at)
                FROM lessons l2
                JOIN course_modules cm2 ON l2.module_id = cm2.module_id
                JOIN lesson_progress lp ON lp.lesson_id = l2.id AND lp.user_id = $1
                WHERE cm2.course_id = c.id
              ) as last_lesson_activity
       FROM courses c
       JOIN enrollments e ON c.id = e.course_id AND e.user_id = $1
         AND ${enrollmentAccess("e")}
       WHERE e.user_id = $1
         AND c.is_published = true
       ORDER BY COALESCE(e.last_accessed, (
                SELECT MAX(lp.updated_at)
                FROM lessons l2
                JOIN course_modules cm2 ON l2.module_id = cm2.module_id
                JOIN lesson_progress lp ON lp.lesson_id = l2.id AND lp.user_id = $1
                WHERE cm2.course_id = c.id
              ), e.enrolled_at) DESC NULLS LAST`,
      [userId]
    );

    const rows = result.rows.map(row => {
      const total = parseInt(row.total_lessons) || 0;
      const completed = parseInt(row.dynamic_completed) || 0;
      row.progress = total === 0 ? 0 : Math.round((completed / total) * 100);
      row.completed_lessons = completed;
      return row;
    });

    res.json(rows);
  } catch (error) {
    console.error("Error fetching user courses:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

/**
 * GET /api/courses/:courseId
 */
router.get("/:courseId", authMiddleware, async (req, res) => {
  try {
    const { courseId } = req.params;

    const userId = req.user?.id || null;
    const courseResult = await pool.query(
      `SELECT c.*,
         (SELECT COUNT(l.id) FROM course_modules cm JOIN lessons l ON l.module_id = cm.module_id
          WHERE cm.course_id = c.id AND l.type IS DISTINCT FROM 'quiz')::int AS lessons_count,
         (SELECT COUNT(l.id) FROM course_modules cm JOIN lessons l ON l.module_id = cm.module_id
          WHERE cm.course_id = c.id AND l.type = 'quiz')::int AS quizzes_count
       FROM courses c
       LEFT JOIN users viewer ON viewer.id = $2
       WHERE c.id = $1
         AND c.is_published = true
         AND ${catalogVisibility(await courseCatalogReady(pool), "c", "$2")}`,
      [courseId, userId]
    );

    if (courseResult.rowCount === 0) {
      return res.status(404).json({ error: "Course not found" });
    }

    const course = courseResult.rows[0];

    // Replay discovery only. Never return media/file URLs, or reveal sessions
    // reserved for chosen students to catalogue viewers.
    const previews = await pool.query(`SELECT ls.id,ls.title,ls.scheduled_at,ls.duration_minutes
      FROM live_sessions ls WHERE ${publishedReplayCondition("$1")} ORDER BY ls.scheduled_at DESC`,[courseId]);
    course.replay_previews = previews.rows;
    const { rows: [upcoming] } = await pool.query(`SELECT COUNT(*)::int AS count, MIN(ls.scheduled_at) AS next_at
      FROM live_sessions ls WHERE ${upcomingLiveCondition("$1")}`, [courseId]);
    course.upcoming_lives = upcoming;

    const modulesResult = await pool.query(
      `SELECT m.id, m.title, m.description, cm.order_index FROM course_modules cm
       JOIN modules m ON m.id = cm.module_id
       WHERE cm.course_id = $1 ORDER BY cm.order_index ASC`,
      [courseId]
    );

    course.modules = await Promise.all(
      modulesResult.rows.map(async (mod) => {
        const lessonsResult = await pool.query(
          `SELECT id, title, description, type, duration, order_index, is_preview,
                  md5(to_jsonb(lessons)::text) AS revision
           FROM lessons WHERE module_id = $1 ORDER BY order_index ASC, id ASC`,
          [mod.id]
        );
        return { ...mod, lessons: lessonsResult.rows };
      })
    );

    res.json(course);
  } catch (error) {
    console.error("Error fetching course:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

/**
 * GET /api/courses/:courseId/enrollment — PROTECTED
 */
router.get("/:courseId/enrollment", authMiddleware, async (req, res) => {
  try {
    const { courseId } = req.params;
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    const isEnrolled = await checkCourseEnrollment(userId, courseId);
    res.json({ enrolled: isEnrolled });
  } catch (error) {
    console.error("Error checking enrollment:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

/**
 * GET /api/courses/:courseId/progress — PROTECTED
 */
router.get("/:courseId/progress", authMiddleware, async (req, res) => {
  try {
    const { courseId } = req.params;
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    const result = await pool.query(
      `SELECT progress, completed_lessons, enrolled_at, last_accessed
       FROM enrollments e WHERE user_id = $1 AND course_id = $2 AND ${enrollmentAccess("e")}`,
      [userId, courseId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Enrollment not found" });
    }

    res.json(result.rows[0]);
  } catch (error) {
    console.error("Error fetching progress:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});



export default router;
