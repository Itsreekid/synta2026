// =====================================================
// Synta Studio — one workspace per chapter (`modules`).
// Read-only summaries built from existing tables; no schema change. Edits go through the
// existing admin endpoints (chapters, lessons, resources, Learning Studio, live sessions).
//   GET /api/admin/studio/chapters        chapter list with linked courses and content counts
//   GET /api/admin/studio/chapters/:id    one chapter: courses, lessons, quizzes, files,
//                                         and the activities / replays of its linked courses
//   DELETE /api/admin/studio/chapters/:id deletes a chapter, its lessons and course placements (audited)
// requireAdmin on every route. zoom_start_url is never selected.
// =====================================================
import express from "express";
import pool from "../config/db.js";
import { requireAdmin } from "../middleware/requireAdmin.js";
import { studioChapters, studioChapter, deleteStudioChapter } from "../services/admin-studio.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createAdminStudioRouter(db = pool) {
  const router = express.Router();
  router.get("/api/admin/studio/chapters", requireAdmin, async (_req, res) => {
    try {
      res.set("Cache-Control", "private, no-store");
      return res.json({ chapters: await studioChapters(db) });
    } catch (error) {
      console.error("[admin] Studio chapters failed:", error.code || error.name);
      return res.status(500).json({ error: "Impossible de charger les chapitres." });
    }
  });
  router.get("/api/admin/studio/chapters/:id", requireAdmin, async (req, res) => {
    if (!UUID.test(req.params.id)) return res.status(400).json({ error: "Chapitre invalide." });
    try {
      const chapter = await studioChapter(db, req.params.id);
      if (!chapter) return res.status(404).json({ error: "Chapitre introuvable." });
      res.set("Cache-Control", "private, no-store");
      return res.json({ chapter });
    } catch (error) {
      console.error("[admin] Studio chapter failed:", error.code || error.name);
      return res.status(500).json({ error: "Impossible de charger le chapitre." });
    }
  });
  router.delete("/api/admin/studio/chapters/:id", requireAdmin, async (req, res) => {
    if (!UUID.test(req.params.id)) return res.status(400).json({ error: "Chapitre invalide." });
    let client;
    try {
      client = await db.connect();
      const deleted = await deleteStudioChapter(client, req.user.id, req.params.id);
      if (!deleted) return res.status(404).json({ error: "Chapitre introuvable." });
      return res.json({ success: true });
    } catch (error) {
      if (error.code === "23503") {
        return res.status(409).json({ error: "Des réponses d’élèves sont encore liées à une leçon de ce chapitre : il ne peut pas être supprimé." });
      }
      console.error("[admin] Studio chapter delete failed:", error.code || error.name);
      return res.status(500).json({ error: "Impossible de supprimer le chapitre." });
    } finally {
      client?.release();
    }
  });
  return router;
}

export default createAdminStudioRouter();
