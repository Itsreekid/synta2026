// =====================================================
// « Demander un changement » — class / branch change requests
//   Student (JWT cookie, student role):  GET/POST/DELETE /api/user/academic-request
//   Admin (requireAdmin, current DB role): GET /api/admin/academic-requests, POST /api/admin/academic-requests/:id/review
// The student id always comes from req.user.id. 503 until migration 202611300002 is applied.
// =====================================================
import express from "express";
import pool from "../config/db.js";
import { authApiMiddleware } from "../middleware/requireAuth.js";
import { requireAdmin } from "../middleware/requireAdmin.js";
import { authRateLimit } from "../middleware/authRateLimit.js";
import {
  AcademicRequestError, academicRequestsReady, cancelAcademicRequest, createAcademicRequest,
  getStudentAcademicState, listAcademicRequests, reviewAcademicRequest,
} from "../services/academic-requests.js";

export function createAcademicRequestRouter(db = pool) {
  const router = express.Router();

  const ready = async (req, res, next) => {
    try {
      if (await academicRequestsReady(db)) { res.set("Cache-Control", "private, no-store"); return next(); }
      return res.status(503).json({ error: "Fonction indisponible pour le moment.", code: "ACADEMIC_REQUESTS_NOT_READY" });
    } catch (error) {
      console.error("[academic-requests] Schema check failed:", error.code || error.name);
      return res.status(503).json({ error: "Service momentanément indisponible. Réessaie.", code: "ACADEMIC_REQUESTS_UNAVAILABLE" });
    }
  };
  // Admin and staff accounts do not have a student class.
  const studentOnly = (req, res, next) => (req.user?.role === "user" ? next() : res.status(404).json({ error: "Route not found" }));
  // Burst guard only; the real anti-spam rule (5 requests / 30 days) is enforced in the database.
  const writeLimit = authRateLimit(30, 60 * 60 * 1000, req => `academic-request:${req.user.id}`);

  const handle = fn => async (req, res) => {
    try {
      await fn(req, res);
    } catch (error) {
      if (error instanceof AcademicRequestError) return res.status(error.status).json({ error: error.message, code: error.code });
      console.error("[academic-requests] Request failed:", error.code || error.name);
      return res.status(500).json({ error: "Erreur interne. Réessaie.", code: "INTERNAL" });
    }
  };

  router.use("/api/user/academic-request", authApiMiddleware, studentOnly, ready);
  router.get("/api/user/academic-request", handle(async (req, res) => res.json(await getStudentAcademicState(db, req.user.id))));
  router.post("/api/user/academic-request", writeLimit, handle(async (req, res) => {
    const request = await createAcademicRequest(db, req.user.id, req.body);
    res.status(201).json({ request, state: await getStudentAcademicState(db, req.user.id) });
  }));
  router.delete("/api/user/academic-request", writeLimit, handle(async (req, res) => {
    await cancelAcademicRequest(db, req.user.id);
    res.json({ state: await getStudentAcademicState(db, req.user.id) });
  }));

  router.use("/api/admin/academic-requests", requireAdmin, ready);
  router.get("/api/admin/academic-requests", handle(async (req, res) =>
    res.json(await listAcademicRequests(db, { status: req.query.status === "history" ? "history" : "pending", limit: req.query.limit }))));
  router.post("/api/admin/academic-requests/:id/review", handle(async (req, res) =>
    res.json({ request: await reviewAcademicRequest(db, req.user.id, req.params.id, req.body) })));

  return router;
}

export default createAcademicRequestRouter();
