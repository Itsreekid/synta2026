// =====================================================
// LEARNING ENGINE — Phase 2 student API (XP and server-graded mini-défis)
//   GET  /api/learning/xp/summary                          level, rank, progress, today's XP, pending celebration
//   GET  /api/learning/xp/history?before=<id>              the student's own private XP history
//   POST /api/learning/xp/celebrated  { level }            level-up celebration seen (shown once, never a dialog)
//   POST /api/learning/achievements/seen  { keys }         achievement celebrations seen (Phase 3D)
//   GET  /app/succes                                       « Mes succès » page (Phase 3D; requireAuth, 404 when off)
//   POST /api/learning/lesson-quiz/attempts  { lessonId }  start or resume a mini-défi → public questions (no answers)
//   POST /api/learning/lesson-quiz/attempts/:id/answers  { index, response } → { isCorrect, correction }
//   POST /api/learning/lesson-quiz/attempts/:id/finish     → { correct, total, passed, xp? }
// XP routes need LEARNING_XP_ENABLED, quiz routes LEARNING_QUIZ_SERVER_GRADING (pilot list applies, students only):
// off → 404 like an unknown URL; on but migration 202612070001_learning_xp.sql missing → 503.
// Identity always comes from req.user.id (JWT cookie). Nothing here is visible to other students.
// =====================================================
import express from "express";
import pool from "../config/db.js";
import { authApiMiddleware, requireAuth } from "../middleware/requireAuth.js";
import { attachUserProfile } from "../middleware/attachUserProfile.js";
import { achievementCollection, markAchievementsSeen, progressionEnabledFor, progressionSummary } from "../services/learning/achievements.js";
import { LearningError } from "../services/learning/common.js";
import { learningFeatureFor, learningFlags, xpReady } from "../services/learning/flags.js";
import { acknowledgeCelebration, xpHistory, xpSummary } from "../services/learning/xp.js";
import { answerLessonQuiz, finishLessonQuiz, startLessonQuiz } from "../services/learning/lesson-quiz-attempts.js";

const NOT_FOUND = { success: false, error: "Route not found" };
const NOT_READY = { success: false, error: "Cette fonctionnalité sera disponible après sa migration." };

export function createLearningXpRouter(db = pool) {
  const router = express.Router();

  const feature = flag => [
    // Flag first: while it is off, these URLs behave exactly like unknown ones, signed in or not.
    (req, res, next) => (learningFlags()[flag] ? next() : res.status(404).json(NOT_FOUND)),
    authApiMiddleware,
    (req, res, next) => (learningFeatureFor(req.user, flag) ? next() : res.status(404).json(NOT_FOUND)),
    async (req, res, next) => {
      try {
        if (await xpReady(db)) return next();
      } catch (error) {
        console.error("[learning] xp readiness check failed:", error.code ?? error.name);
      }
      return res.status(503).json(NOT_READY);
    },
    (req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); },
  ];

  const handle = action => async (req, res) => {
    try {
      return res.json({ success: true, ...(await action({ id: req.user.id, role: req.user.role }, req)) });
    } catch (error) {
      if (error instanceof LearningError) return res.status(error.status).json({ success: false, error: error.message });
      console.error("[learning] xp/quiz error:", error.code ?? error.name);
      return res.status(500).json({ success: false, error: "Erreur serveur" });
    }
  };

  // Phase 3D: the same request also carries the streak and the achievements to celebrate (once the tables exist).
  router.get("/api/learning/xp/summary", ...feature("xp"), handle(async viewer => ({
    ...(await xpSummary(db, viewer.id)),
    ...(await progressionSummary(db, viewer).catch(error => { console.error("[learning] progression summary failed:", error.code ?? error.name); return {}; })),
  })));
  router.post("/api/learning/achievements/seen", ...feature("xp"), handle((viewer, req) => markAchievementsSeen(db, viewer.id, req.body?.keys)));
  // « Mes succès » page: XP feature for this student and the Phase 3D tables, else the app's 404.
  router.get("/app/succes", (req, res, next) => next(learningFlags().xp ? undefined : "router"), requireAuth, async (req, res, next) => {
    if (!(await progressionEnabledFor(db, req.user)) || !(await xpReady(db).catch(() => false))) return next();
    try {
      const collection = await achievementCollection(db, { id: req.user.id, role: req.user.role });
      return attachUserProfile(req, res, () => res.render("pages/achievements/index", { user: req.user, profile: req.userProfile, collection }));
    } catch (error) {
      return next(error);
    }
  });
  router.get("/api/learning/xp/history", ...feature("xp"), handle((viewer, req) => xpHistory(db, viewer.id, { before: req.query.before ?? null })));
  router.post("/api/learning/xp/celebrated", ...feature("xp"), handle((viewer, req) => acknowledgeCelebration(db, viewer.id, req.body?.level)));

  router.post("/api/learning/lesson-quiz/attempts", ...feature("quizServerGrading"), handle((viewer, req) => startLessonQuiz(db, viewer, req.body?.lessonId)));
  router.post("/api/learning/lesson-quiz/attempts/:id/answers", ...feature("quizServerGrading"),
    handle((viewer, req) => answerLessonQuiz(db, viewer, req.params.id, { index: req.body?.index, response: req.body?.response })));
  router.post("/api/learning/lesson-quiz/attempts/:id/finish", ...feature("quizServerGrading"), handle((viewer, req) => finishLessonQuiz(db, viewer, req.params.id)));

  return router;
}

export default createLearningXpRouter();
