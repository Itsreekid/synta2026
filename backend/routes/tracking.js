// =====================================================
// TRACKING API ROUTES
// =====================================================
import express from "express";
import pool from "../config/db.js";
import { authMiddleware, checkLessonAccess } from "../middleware/auth.js";
import { gradeLessonQuestion, lessonForStudent as lessonAccess, questionIndexOf, quizQuestions } from "../services/learning/lesson-quiz.js";
import { recordLessonEvidence } from "../services/learning/lesson-evidence.js";
import { learningFeatureFor, xpReadySafe } from "../services/learning/flags.js";

const router = express.Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const lessonForStudent = (userId, lessonId, columns) => lessonAccess(pool, userId, lessonId, columns);

/**
 * POST /api/tracking/response — one answer of a lesson mini-défi (legacy analytics row in quiz_responses).
 * The server grades the answer from the lesson's own questions: the client's isCorrect / pointsEarned are ignored,
 * points_earned is always 0 (rewards never come from this route). Rows written before 2026-12-07 are client-reported.
 */
router.post("/response", authMiddleware, async (req, res) => {
  try {
    if (!req.user) return res.status(401).json({ error: "Unauthorized" });

    const userId = req.user.id;
    const { lessonId, questionId, selectedOption } = req.body || {};
    if (typeof lessonId !== "string" || !UUID.test(lessonId)) return res.status(400).json({ error: "A valid lesson ID is required" });
    if (typeof selectedOption !== "string" || selectedOption.length > 4000) return res.status(400).json({ error: "Invalid answer" });

    const found = await lessonForStudent(userId, lessonId, "l.is_preview, l.type, l.content");
    if (!found) return res.status(404).json({ error: "Lesson not found" });
    if (!found.allowed) return res.status(403).json({ error: "Access denied" });

    const questions = quizQuestions(found.lesson);
    const index = questionIndexOf(questionId, questions.length);
    if (index === null) return res.status(400).json({ error: "Unknown question" });
    let response;
    try { response = JSON.parse(selectedOption); } catch { return res.status(400).json({ error: "Invalid answer" }); }
    const graded = gradeLessonQuestion(questions[index], response);
    if (!graded.ok) return res.status(400).json({ error: "Invalid answer" });

    await pool.query(
      `INSERT INTO quiz_responses
         (user_id, lesson_id, question_id, category, selected_option, is_correct, points_earned)
       VALUES ($1, $2, $3, $4, $5, $6, 0)`,
      [userId, lessonId, `q${index + 1}`, questions[index].type, selectedOption, graded.isCorrect]
    );

    res.json({ success: true, isCorrect: graded.isCorrect });
  } catch (error) {
    console.error("Error saving quiz response:", error.code ?? error.name);
    res.status(500).json({ error: "Internal server error" });
  }
});

/**
 * GET /api/tracking/weak-topics
 */
router.get("/weak-topics", authMiddleware, async (req, res) => {
  try {
    if (!req.user) return res.status(401).json({ error: "Unauthorized" });

    const userId = req.user.id;

    const result = await pool.query(
      `SELECT * FROM user_weak_topics
       WHERE user_id = $1 AND success_rate <= 60
       ORDER BY success_rate ASC`,
      [userId]
    );

    res.json(result.rows);
  } catch (error) {
    console.error("Error fetching weak topics:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

/**
 * POST /api/tracking/progress
 */
router.post("/progress", authMiddleware, async (req, res) => {
  try {
    if (!req.user) return res.status(401).json({ error: "Unauthorized" });

    const userId = req.user.id;
    const { lessonId, progress, courseId } = req.body;

    // Handle marking a specific lesson
    if (lessonId) {
      if (!(await checkLessonAccess(userId, lessonId))) {
        return res.status(403).json({ error: "Accès refusé à cette leçon." });
      }
      await pool.query(
        `INSERT INTO lesson_progress (user_id, lesson_id, completed, progress_percentage, updated_at)
         VALUES ($1, $2, true, $3, NOW())
         ON CONFLICT (user_id, lesson_id)
         DO UPDATE SET completed = true, progress_percentage = EXCLUDED.progress_percentage, updated_at = NOW()`,
        [userId, lessonId, progress || 100]
      );

      // Recalculate and update enrollments table
      await pool.query(
        `WITH affected_courses AS (
           SELECT DISTINCT course_id FROM course_modules
           WHERE module_id = (SELECT module_id FROM lessons WHERE id = $2)
         ), stats AS (
           SELECT cm.course_id,
                  COUNT(l.id)::int AS total_lessons,
                  COUNT(lp.id) FILTER (WHERE lp.completed = true)::int AS completed_lessons
           FROM affected_courses ac
           JOIN course_modules cm ON cm.course_id = ac.course_id
           JOIN lessons l ON l.module_id = cm.module_id
           LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id AND lp.user_id = $1
           WHERE l.type IS DISTINCT FROM 'quiz'
           GROUP BY cm.course_id
         )
         UPDATE enrollments e
         SET progress = ROUND(100.0 * stats.completed_lessons / NULLIF(stats.total_lessons, 0)),
             completed_lessons = stats.completed_lessons,
             completed = stats.completed_lessons = stats.total_lessons,
             last_accessed = NOW()
         FROM stats
         WHERE e.user_id = $1 AND e.course_id = stats.course_id`,
        [userId, lessonId]
      );
    }
    
    res.json({ success: true });
  } catch (error) {
    console.error("Error marking lesson progress:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

/**
 * POST /api/tracking/position — save a student's current lesson playback position
 */
router.post("/position", authMiddleware, async (req, res) => {
  try {
    if (!req.user) return res.status(401).json({ error: "Unauthorized" });

    const { lessonId, position } = req.body || {};
    const lastPosition = Number(position);
    if (!lessonId || !Number.isFinite(lastPosition) || lastPosition < 0) {
      return res.status(400).json({ error: "A lesson ID and non-negative position are required" });
    }

    if (typeof lessonId !== "string" || !UUID.test(lessonId)) return res.status(400).json({ error: "A valid lesson ID is required" });
    const evidenceOn = learningFeatureFor(req.user, "lessonEvidence") && (await xpReadySafe(pool));
    const access = await lessonForStudent(req.user.id, lessonId,
      evidenceOn ? "l.id, l.is_preview, l.type, l.video_key, l.duration" : "l.is_preview");
    if (!access) return res.status(404).json({ error: "Lesson not found" });
    if (!access.allowed) return res.status(403).json({ error: "Access denied" });

    await pool.query(
      `INSERT INTO lesson_progress (user_id, lesson_id, last_position, updated_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (user_id, lesson_id) DO UPDATE SET
         last_position = EXCLUDED.last_position,
         updated_at = NOW()`,
      [req.user.id, lessonId, Math.floor(lastPosition)]
    );

    // Phase 2 evidence (flag LEARNING_LESSON_EVIDENCE): optional played segments ride along with the position save.
    // A failure here never loses the position that was just saved.
    if (evidenceOn && req.body.segments !== undefined) {
      const client = await pool.connect();
      try {
        const evidence = await recordLessonEvidence(client, { id: req.user.id, role: req.user.role }, access.lesson,
          { segments: req.body.segments, duration: req.body.duration });
        if (evidence?.xp) return res.json({ success: true, xp: evidence.xp });
      } catch (error) {
        console.error("[learning] lesson evidence failed:", error.code ?? error.name);
      } finally {
        client.release();
      }
    }

    res.json({ success: true });
  } catch (error) {
    console.error("Error saving lesson position:", error);
    res.status(500).json({ error: "Could not save lesson position" });
  }
});

/**
 * GET /api/tracking/course-progress/:courseId
 */
router.get("/course-progress/:courseId", authMiddleware, async (req, res) => {
  try {
    if (!req.user) return res.status(401).json({ error: "Unauthorized" });

    const userId = req.user.id;
    const { courseId } = req.params;

    // Get total lessons in course vs completed lessons
    const result = await pool.query(
      `SELECT 
         COUNT(l.id) as total_lessons,
         COUNT(lp.id) FILTER (WHERE lp.completed = true) as completed_lessons,
         json_agg(l.id) FILTER (WHERE lp.completed = true) as completed_lesson_ids
       FROM lessons l
       JOIN course_modules cm ON l.module_id = cm.module_id
       LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id AND lp.user_id = $1
       WHERE cm.course_id = $2 AND l.type IS DISTINCT FROM 'quiz'`,
      [userId, courseId]
    );

    const stats = result.rows[0];
    const total = parseInt(stats.total_lessons) || 0;
    const completed = parseInt(stats.completed_lessons) || 0;
    const percentage = total === 0 ? 0 : Math.round((completed / total) * 100);
    const completedIds = stats.completed_lesson_ids || [];

    res.json({ total, completed, percentage, completedIds });
  } catch (error) {
    console.error("Error fetching course progress:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
