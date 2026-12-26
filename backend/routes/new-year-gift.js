// =====================================================
// CADEAU DU NOUVEL AN (services/new-year-gift.js)
//   POST /api/new-year-gift/seen         student: the pop-up was displayed
//   POST /api/new-year-gift/open         student: opens the gift, once per season → { gift, xp }
//   GET  /api/admin/new-year-gift        admin: settings, results, list of openings
//   PUT  /api/admin/new-year-gift        admin: on/off, dates, XP and message per class and status
// 503 until migration 202612260001_new_year_gift.sql is applied. The student always comes from the JWT.
// =====================================================
import express from "express";
import pool from "../config/db.js";
import { authApiMiddleware } from "../middleware/requireAuth.js";
import { requireAdmin } from "../middleware/requireAdmin.js";
import { LearningError } from "../services/learning/common.js";
import { adminGift, markGiftSeen, newYearGiftReady, openGift, saveGift } from "../services/new-year-gift.js";

export function createNewYearGiftRouter(db = pool) {
  const router = express.Router();
  const handle = action => async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    try {
      if (!(await newYearGiftReady(db))) return res.status(503).json({ success: false, error: "Le cadeau sera disponible après sa migration." });
      return res.json({ success: true, ...(await action(req)) });
    } catch (error) {
      if (error instanceof LearningError) return res.status(error.status).json({ success: false, error: error.message });
      console.error("[new-year-gift] Failed:", error.code ?? error.name);
      return res.status(500).json({ success: false, error: "Erreur serveur. Réessaie." });
    }
  };
  const viewer = req => ({ id: req.user.id, role: req.user.role });

  router.post("/api/new-year-gift/seen", authApiMiddleware, handle(req => markGiftSeen(db, viewer(req))));
  router.post("/api/new-year-gift/open", authApiMiddleware, handle(req => openGift(db, viewer(req))));
  router.get("/api/admin/new-year-gift", requireAdmin, handle(() => adminGift(db)));
  router.put("/api/admin/new-year-gift", requireAdmin, handle(req => saveGift(db, req.user.id, req.body)));
  return router;
}

export default createNewYearGiftRouter();
