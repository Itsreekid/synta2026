// =====================================================
// « Notes d'appel » on the admin students page: private notes the owner writes while phoning a student,
// so the next call starts from what was already said. Admin-only (requireAdmin), never shown to students.
// Employees read and add notes through routes/staff.js; only this file can delete one.
//   GET    /api/admin/students/:id/call-notes            newest first
//   POST   /api/admin/students/:id/call-notes  { note }  add a note (1–2000 characters)
//   DELETE /api/admin/students/:id/call-notes/:noteId    remove a mistaken note
// Table student_call_notes comes from database/migrations/202612110001_student_call_notes.sql;
// until it is applied every endpoint answers 503 and the page hides the notes.
// =====================================================
import express from "express";
import pool from "../config/db.js";
import { requireAdmin } from "../middleware/requireAdmin.js";
import { CALL_NOTE_MAX, callNotesReady } from "../services/student-call-notes.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UNAVAILABLE = "Les notes d’appel ne sont pas encore activées sur le serveur (migration 202612110001).";

export function createAdminStudentNotesRouter(db = pool) {
  const router = express.Router();
  const base = "/api/admin/students/:id/call-notes";

  async function guard(req, res) {
    if (!UUID.test(req.params.id) || (req.params.noteId !== undefined && !UUID.test(req.params.noteId))) {
      res.status(400).json({ error: "Requête invalide." });
      return false;
    }
    if (!(await callNotesReady(db))) {
      res.status(503).json({ error: UNAVAILABLE, ready: false });
      return false;
    }
    res.set("Cache-Control", "private, no-store");
    return true;
  }

  router.get(base, requireAdmin, async (req, res) => {
    try {
      if (!(await guard(req, res))) return;
      const student = await db.query("SELECT 1 FROM users WHERE id = $1 AND role = 'user'", [req.params.id]);
      if (!student.rowCount) return res.status(404).json({ error: "Étudiant introuvable." });
      const { rows } = await db.query(
        `SELECT n.id, n.note, n.created_at, a.name AS author, to_jsonb(n)->>'result' AS result, to_jsonb(n)->>'callback_on' AS callback_on
           FROM student_call_notes n LEFT JOIN users a ON a.id = n.author_id
          WHERE n.student_id = $1 ORDER BY n.created_at DESC, n.id DESC LIMIT 200`, [req.params.id]);
      return res.json({ notes: rows });
    } catch (error) {
      console.error("[admin] Call notes failed:", error.code || error.name);
      return res.status(500).json({ error: "Impossible de charger les notes. Réessayez." });
    }
  });

  router.post(base, requireAdmin, async (req, res) => {
    const note = typeof req.body?.note === "string" ? req.body.note.trim() : "";
    if (!note || note.length > CALL_NOTE_MAX) {
      return res.status(400).json({ error: `La note doit contenir entre 1 et ${CALL_NOTE_MAX} caractères.` });
    }
    try {
      if (!(await guard(req, res))) return;
      const { rows } = await db.query(
        `INSERT INTO student_call_notes(student_id, author_id, note)
         SELECT u.id, $2, $3 FROM users u WHERE u.id = $1 AND u.role = 'user'
         RETURNING id, note, created_at`, [req.params.id, req.user.id, note]);
      if (!rows.length) return res.status(404).json({ error: "Étudiant introuvable." });
      const author = (await db.query("SELECT name FROM users WHERE id = $1", [req.user.id])).rows[0]?.name ?? null;
      return res.status(201).json({ note: { ...rows[0], author } });
    } catch (error) {
      console.error("[admin] Call note save failed:", error.code || error.name);
      return res.status(500).json({ error: "La note n’a pas été enregistrée. Réessayez." });
    }
  });

  router.delete(base + "/:noteId", requireAdmin, async (req, res) => {
    try {
      if (!(await guard(req, res))) return;
      const result = await db.query("DELETE FROM student_call_notes WHERE id = $1 AND student_id = $2",
        [req.params.noteId, req.params.id]);
      if (!result.rowCount) return res.status(404).json({ error: "Note introuvable." });
      return res.json({ success: true });
    } catch (error) {
      console.error("[admin] Call note delete failed:", error.code || error.name);
      return res.status(500).json({ error: "La note n’a pas été supprimée. Réessayez." });
    }
  });

  return router;
}

export default createAdminStudentNotesRouter();
