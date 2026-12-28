// =====================================================
// « Mes appels » — everything an employee account (users.role = 'staff') may do. Nothing else on the site is opened to them:
// no admin route accepts this role, so payments, balances, settings and every change to a student stay refused.
//   GET  /equipe                          the page of their job
//   GET  /api/staff/students              the students of their classes (read only)
//   GET  /api/staff/students/:id          one student: contact, offers for their class, notes
//   POST /api/staff/students/:id/notes    { note?, result?, callbackOn? } adds a signed note; no edit, no delete
// Every request re-reads the account, its job and its classes from the database (services/staff.js).
// =====================================================
import express from "express";
import pool from "../config/db.js";
import { clearSessionCookies, currentAccount, requireAuth, verifyToken } from "../middleware/requireAuth.js";
import { addStaffNote, cleanCallNote, staffCan, staffMember, staffReady, staffStudent, staffStudents } from "../services/staff.js";
import { CALL_NOTE_MAX } from "../services/student-call-notes.js";

const NOT_FOUND = "Élève introuvable.";

export function createStaffRouter({ db = pool } = {}) {
  const router = express.Router();

  const allow = (permission, handler) => async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const payload = verifyToken(req.cookies?.synta_access);
    if (!payload) return res.status(401).json({ error: "Session expirée. Reconnectez-vous." });
    try {
      if (!(await staffReady(db))) return res.status(503).json({ error: "Service momentanément indisponible. Réessayez." });
      const member = await staffMember(db, payload.id);
      if (!staffCan(member, permission)) return res.status(403).json({ error: "Cette action n’est pas disponible avec votre compte." });
      return await handler(req, res, member);
    } catch (error) {
      console.error("[staff] Failed:", error.code || error.name);
      return res.status(500).json({ error: "Action impossible. Réessayez." });
    }
  };

  router.get("/api/staff/students", allow("students.read", async (req, res, member) => {
    const text = key => (typeof req.query[key] === "string" ? req.query[key] : "");
    const list = await staffStudents(db, member, { search: text("search"), className: text("class"), branch: text("branch"),
      offer: text("offer"), status: text("status"), page: text("page") });
    return list ? res.json(list) : res.status(400).json({ error: "Filtre invalide." });
  }));

  router.get("/api/staff/students/:id", allow("students.read", async (req, res, member) => {
    const found = await staffStudent(db, member, req.params.id);
    return found ? res.json(found) : res.status(404).json({ error: NOT_FOUND });
  }));

  router.post("/api/staff/students/:id/notes", allow("notes.add", async (req, res, member) => {
    const note = cleanCallNote(req.body, CALL_NOTE_MAX);
    if (note.error) return res.status(400).json({ error: note.error });
    return await addStaffNote(db, member, req.params.id, note) ? res.status(201).json({ success: true }) : res.status(404).json({ error: NOT_FOUND });
  }));

  router.get("/equipe", requireAuth, async (req, res, next) => {
    try {
      const account = await currentAccount(req.user.id);
      if (account?.role !== "staff") {
        // The token still says staff but the account no longer is: sign in again instead of looping with /dashboard.
        if (req.user.role === "staff") { clearSessionCookies(res); return res.redirect("/admin/login.html"); }
        return res.redirect("/dashboard");
      }
      const member = await staffReady(db) ? await staffMember(db, req.user.id) : null;
      if (!staffCan(member, "students.read")) return res.status(503).send("Votre espace n’est pas disponible pour le moment.");
      res.set("Cache-Control", "private, no-store");
      return res.render("pages/staff/index", { name: member.name, classes: member.classes });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}

export default createStaffRouter();
