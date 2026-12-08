// =====================================================
// LEARNING ENGINE — student practice « Entraînement » (Phase 1)
//   GET  /app/entrainement                          page (requireAuth)
//   GET  /api/learning/hub                          programmes + practice modes (Phase 3A; unlocked activities only)
//   GET  /api/learning/programmes                   followed + discoverable programmes
//   POST /api/learning/programmes/:id/join|leave    independent programmes only
//   GET  /api/learning/programmes/:id/activities    activity cards (no content, locked premium = metadata only)
//   POST /api/learning/attempts                     { activityId, programmeId } → public activity (no answer)
//   POST /api/learning/attempts/:id/submit          { response } → server grade + correction
//   GET  /api/learning/challenges                   « Défis de code » catalogue for Code Pratique (Phase 3C)
//                                                   code_challenge submissions are browser-reported: history only, no event/XP
// Off (404) unless LEARNING_PRACTICE_ENABLED is on (and the student is in LEARNING_PILOT_USER_IDS when set);
// 503 until migration 202612060003_learning_core.sql is applied. Identity always comes from req.user.id.
// =====================================================
import express from "express";
import pool from "../config/db.js";
import { authApiMiddleware, requireAuth } from "../middleware/requireAuth.js";
import { attachUserProfile } from "../middleware/attachUserProfile.js";
import { learningFlags, learningGuard, learningReady, practiceEnabledFor } from "../services/learning/flags.js";
import { LearningError } from "../services/learning/common.js";
import { joinProgramme, leaveProgramme, listCodeChallenges, listProgrammeActivities, listStudentProgrammes, loadViewer, practiceHub, startAttempt, submitAttempt } from "../services/learning/practice.js";

const NOT_FOUND = { success: false, error: "Route not found" };

export function createLearningRouter(db = pool) {
  const router = express.Router();
  const guard = learningGuard(db, "practice");
  const student = (req, res, next) => (practiceEnabledFor(req.user) ? next() : res.status(404).json(NOT_FOUND));

  const handle = action => async (req, res) => {
    try {
      const viewer = await loadViewer(db, req.user.id);
      return res.json({ success: true, ...(await action(viewer, req)) });
    } catch (error) {
      if (error instanceof LearningError) {
        return res.status(error.status).json({ success: false, error: error.message, ...(error.locked ? { locked: error.locked } : {}) });
      }
      console.error("[learning] practice error:", error.code ?? error.name);
      return res.status(500).json({ success: false, error: "Erreur serveur" });
    }
  };
  // Flag first: while practice is off, these URLs behave exactly like unknown ones, signed in or not.
  const flagOn = (req, res, next) => (learningFlags().practice ? next() : res.status(404).json(NOT_FOUND));
  const api = [flagOn, authApiMiddleware, student, guard];

  router.get("/app/entrainement", (req, res, next) => next(learningFlags().practice ? undefined : "router"), requireAuth, async (req, res, next) => {
    if (!practiceEnabledFor(req.user)) return next(); // unknown page → the app's 404
    try {
      if (!(await learningReady(db))) return next();
    } catch {
      return next();
    }
    return attachUserProfile(req, res, () => res.render("pages/practice/index", { user: req.user, profile: req.userProfile }));
  });

  router.get("/api/learning/hub", ...api, handle(viewer => practiceHub(db, viewer)));
  router.get("/api/learning/programmes", ...api, handle(viewer => listStudentProgrammes(db, viewer)));
  router.get("/api/learning/challenges", ...api, handle(viewer => listCodeChallenges(db, viewer)));
  router.post("/api/learning/programmes/:id/join", ...api, handle((viewer, req) => joinProgramme(db, viewer, req.params.id, req.body?.levelCode ?? null)));
  router.post("/api/learning/programmes/:id/leave", ...api, handle((viewer, req) => leaveProgramme(db, viewer, req.params.id)));
  router.get("/api/learning/programmes/:id/activities", ...api, handle((viewer, req) => listProgrammeActivities(db, viewer, req.params.id)));
  router.post("/api/learning/attempts", ...api, handle((viewer, req) =>
    startAttempt(db, viewer, { activityId: req.body?.activityId, programmeId: req.body?.programmeId })));
  router.post("/api/learning/attempts/:id/submit", ...api, handle((viewer, req) => submitAttempt(db, viewer, req.params.id, req.body?.response)));

  return router;
}

export default createLearningRouter();
