// =====================================================
// GET /api/admin/students/:id/activity — « Activité de l'étudiant » popup on the admin students page.
// requireAdmin (current DB role). Read-only timeline from services/student-activity.js.
// =====================================================
import express from "express";
import pool from "../config/db.js";
import { requireAdmin } from "../middleware/requireAdmin.js";
import { studentActivity } from "../services/student-activity.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createAdminStudentActivityRouter(db = pool) {
  const router = express.Router();
  router.get("/api/admin/students/:id/activity", requireAdmin, async (req, res) => {
    if (!UUID.test(req.params.id)) return res.status(400).json({ error: "Étudiant invalide." });
    try {
      const activity = await studentActivity(db, req.params.id);
      if (!activity) return res.status(404).json({ error: "Étudiant introuvable." });
      res.set("Cache-Control", "private, no-store");
      return res.json(activity);
    } catch (error) {
      console.error("[admin] Student activity failed:", error.code || error.name);
      return res.status(500).json({ error: "Impossible de charger l’activité. Réessayez." });
    }
  });
  return router;
}

export default createAdminStudentActivityRouter();
