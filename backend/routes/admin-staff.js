// =====================================================
// Admin « Équipe » — employee accounts, their job and the classes they follow. ADMIN ONLY, audited.
//   GET    /api/admin/staff       employees with their results of the last 30 days, and the team's latest notes
//   POST   /api/admin/staff       { name, email, password, job, classes } creates an account (role = 'staff')
//   PATCH  /api/admin/staff/:id   { name?, job?, classes?, password?, active? }
//   DELETE /api/admin/staff/:id   closes the account for good and frees its e-mail; the name stays on the notes
// 503 until migration 202612280002 is applied. An existing student, teacher or admin account is never converted.
// =====================================================
import express from "express";
import bcrypt from "bcrypt";
import pool from "../config/db.js";
import { requireAdmin } from "../middleware/requireAdmin.js";
import { recordAdminAction } from "../services/audit-log.js";
import { accountDeactivationReady } from "../services/account-status.js";
import { revokeAllUserSessions } from "../services/sessions.js";
import { STAFF_CLASSES, STAFF_JOBS, staffNotes, staffReady, staffResults, UUID } from "../services/staff.js";
import { passwordProblem } from "../utils/passwordPolicy.js";

const SALT_ROUNDS = 12;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

class Refusal extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function cleanName(value) {
  const name = typeof value === "string" ? value.trim() : "";
  if (name.length < 2 || name.length > 100) throw new Refusal(400, "Indiquez le nom de la personne.");
  return name;
}
function cleanPassword(value) {
  if (passwordProblem(value)) throw new Refusal(400, "Le mot de passe doit contenir entre 8 et 72 caractères.");
  return bcrypt.hash(value, SALT_ROUNDS);
}
function cleanJob(value) {
  if (typeof value !== "string" || !Object.hasOwn(STAFF_JOBS, value)) throw new Refusal(400, "Choisissez un poste.");
  return value;
}
function cleanClasses(value) {
  if (!Array.isArray(value) || value.some(item => !STAFF_CLASSES.includes(item))) throw new Refusal(400, "Choisissez les classes suivies.");
  return [...new Set(value)];
}

export function createAdminStaffRouter(db = pool) {
  const router = express.Router();

  const handle = work => async (req, res) => {
    try {
      if (!(await staffReady(db))) throw new Refusal(503, "Cette page sera disponible après la migration 202612280002.");
      res.set("Cache-Control", "private, no-store");
      return await work(req, res);
    } catch (error) {
      if (error instanceof Refusal) return res.status(error.status).json({ error: error.message });
      if (error.code === "23505") return res.status(409).json({ error: "Un compte utilise déjà cette adresse e-mail." });
      console.error("[admin/staff] Failed:", error.code || error.name);
      return res.status(500).json({ error: "Action impossible. Réessayez." });
    }
  };
  async function transaction(work) {
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }
  async function lockMember(client, id) {
    const found = await client.query(
      "SELECT 1 FROM users u JOIN staff_members s ON s.user_id = u.id WHERE u.id = $1 AND u.role = 'staff' FOR UPDATE", [id]);
    if (!found.rowCount) throw new Refusal(404, "Compte introuvable.");
  }

  router.get("/api/admin/staff", requireAdmin, handle(async (_req, res) => {
    const [members, results, notes] = await Promise.all([
      db.query(`SELECT u.id, u.name, u.email, s.job, s.classes, to_jsonb(u)->>'deactivated_at' IS NULL AS active
                FROM users u JOIN staff_members s ON s.user_id = u.id WHERE u.role = 'staff' ORDER BY u.name, u.id`),
      staffResults(db), staffNotes(db),
    ]);
    return res.json({ staff: members.rows.map(member => ({ ...member, results: results.get(member.id) || null })), notes,
      jobs: Object.entries(STAFF_JOBS).map(([id, { label }]) => ({ id, label })) });
  }));

  router.post("/api/admin/staff", requireAdmin, handle(async (req, res) => {
    const { name, email, password, job, classes } = req.body || {};
    const address = typeof email === "string" ? email.toLowerCase().trim() : "";
    if (!EMAIL.test(address) || address.length > 254) throw new Refusal(400, "Indiquez une adresse e-mail valide.");
    const member = { name: cleanName(name), job: cleanJob(job), classes: cleanClasses(classes) };
    const hash = await cleanPassword(password);
    const id = await transaction(async client => {
      const { rows: [created] } = await client.query(
        `INSERT INTO users (email, name, password_hash, role, email_verified) VALUES ($1, $2, $3, 'staff', true) RETURNING id`,
        [address, member.name, hash]);
      await client.query("INSERT INTO staff_members (user_id, job, classes, created_by) VALUES ($1, $2, $3, $4)",
        [created.id, member.job, member.classes, req.user.id]);
      await recordAdminAction(client, { adminId: req.user.id, action: "staff.create", targetUserId: created.id,
        subjectType: "staff", subjectId: created.id, metadata: { job: member.job, classes: member.classes } });
      return created.id;
    });
    return res.status(201).json({ success: true, id });
  }));

  router.patch("/api/admin/staff/:id", requireAdmin, handle(async (req, res) => {
    const { id } = req.params;
    const { name, job, classes, password, active } = req.body || {};
    if (!UUID.test(id)) throw new Refusal(400, "Compte invalide.");
    if (active !== undefined && typeof active !== "boolean") throw new Refusal(400, "Requête invalide.");
    const cleanedName = name === undefined ? null : cleanName(name);
    const cleanedJob = job === undefined ? null : cleanJob(job);
    const cleanedClasses = classes === undefined ? null : cleanClasses(classes);
    const hash = password === undefined ? null : await cleanPassword(password);
    if (active !== undefined && !(await accountDeactivationReady(db))) throw new Refusal(503, "La désactivation des comptes n’est pas encore disponible.");
    await transaction(async client => {
      await lockMember(client, id);
      if (cleanedName) await client.query("UPDATE users SET name = $2, updated_at = NOW() WHERE id = $1", [id, cleanedName]);
      if (hash) await client.query("UPDATE users SET password_hash = $2, updated_at = NOW() WHERE id = $1", [id, hash]);
      if (cleanedJob || cleanedClasses) {
        await client.query("UPDATE staff_members SET job = COALESCE($2, job), classes = COALESCE($3::text[], classes) WHERE user_id = $1",
          [id, cleanedJob, cleanedClasses]);
      }
      if (active === true) await client.query("UPDATE users SET deactivated_at = NULL, deactivated_by = NULL, updated_at = NOW() WHERE id = $1", [id]);
      if (active === false) {
        await client.query("UPDATE users SET deactivated_at = NOW(), deactivated_by = $2, updated_at = NOW() WHERE id = $1", [id, req.user.id]);
      }
      // A new password or a deactivation signs the person out everywhere.
      if (hash || active === false) await revokeAllUserSessions(client, id);
      await recordAdminAction(client, { adminId: req.user.id, action: "staff.update", targetUserId: id, subjectType: "staff", subjectId: id,
        metadata: { fields: Object.entries({ name, job, classes, credentials: password, active }).filter(([, value]) => value !== undefined).map(([key]) => key),
          ...(cleanedJob && { job: cleanedJob }), ...(cleanedClasses && { classes: cleanedClasses }), ...(active !== undefined && { active }) } });
    });
    return res.json({ success: true });
  }));

  // The users row stays, without any way to sign in, only so that past notes keep their author's name.
  router.delete("/api/admin/staff/:id", requireAdmin, handle(async (req, res) => {
    const { id } = req.params;
    if (!UUID.test(id)) throw new Refusal(400, "Compte invalide.");
    if (!(await accountDeactivationReady(db))) throw new Refusal(503, "La suppression des comptes n’est pas encore disponible.");
    await transaction(async client => {
      await lockMember(client, id);
      await client.query(
        `UPDATE users SET email = 'supprime-' || id || '@equipe.invalid', password_hash = NULL, google_id = NULL, phone = NULL,
           deactivated_at = COALESCE(deactivated_at, NOW()), deactivated_by = $2, updated_at = NOW() WHERE id = $1`, [id, req.user.id]);
      await client.query("DELETE FROM staff_members WHERE user_id = $1", [id]);
      await revokeAllUserSessions(client, id);
      await recordAdminAction(client, { adminId: req.user.id, action: "staff.delete", targetUserId: id, subjectType: "staff", subjectId: id });
    });
    return res.json({ success: true });
  }));

  return router;
}

export default createAdminStaffRouter();
