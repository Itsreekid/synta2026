// =====================================================
// Admin « Enseignants » — teacher accounts and the courses each one manages. ADMIN ONLY, audited.
//   GET   /api/admin/teachers       teachers with their courses, and every course for the picker
//   POST  /api/admin/teachers       { name, email, password, courseIds } creates an account (role = 'teacher')
//   PATCH /api/admin/teachers/:id   { name?, courseIds?, password?, active? }
// 503 until migration 202612260002 is applied. An existing student or admin account is never converted.
// =====================================================
import express from "express";
import bcrypt from "bcrypt";
import pool from "../config/db.js";
import { requireAdmin } from "../middleware/requireAdmin.js";
import { recordAdminAction } from "../services/audit-log.js";
import { accountDeactivationReady } from "../services/account-status.js";
import { courseCatalogReady } from "../services/course-catalog.js";
import { revokeAllUserSessions } from "../services/sessions.js";
import { teachersReady, UUID } from "../services/teachers.js";
import { passwordProblem } from "../utils/passwordPolicy.js";

const SALT_ROUNDS = 12;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

class Refusal extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function cleanName(value) {
  const name = typeof value === "string" ? value.trim() : "";
  if (name.length < 2 || name.length > 100) throw new Refusal(400, "Indiquez le nom de l’enseignant.");
  return name;
}
function cleanPassword(value) {
  if (passwordProblem(value)) throw new Refusal(400, "Le mot de passe doit contenir entre 8 et 72 caractères.");
  return bcrypt.hash(value, SALT_ROUNDS);
}
function cleanCourses(value) {
  if (!Array.isArray(value) || value.length > 100 || value.some(id => typeof id !== "string" || !UUID.test(id))) {
    throw new Refusal(400, "Liste de cours invalide.");
  }
  return [...new Set(value.map(id => id.toLowerCase()))];
}

async function saveCourses(client, teacherId, courseIds, adminId) {
  const found = await client.query("SELECT id FROM courses WHERE id = ANY($1::uuid[]) FOR SHARE", [courseIds]);
  if (found.rowCount !== courseIds.length) throw new Refusal(400, "Un des cours n’existe plus. Rechargez la page.");
  await client.query("DELETE FROM teacher_courses WHERE teacher_id = $1 AND course_id <> ALL($2::uuid[])", [teacherId, courseIds]);
  await client.query(
    `INSERT INTO teacher_courses (teacher_id, course_id, assigned_by) SELECT $1, unnest($2::uuid[]), $3
     ON CONFLICT (teacher_id, course_id) DO NOTHING`, [teacherId, courseIds, adminId]);
}

export function createAdminTeachersRouter(db = pool) {
  const router = express.Router();

  const handle = work => async (req, res) => {
    try {
      if (!(await teachersReady(db))) throw new Refusal(503, "Cette page sera disponible après la migration 202612260002.");
      res.set("Cache-Control", "private, no-store");
      return await work(req, res);
    } catch (error) {
      if (error instanceof Refusal) return res.status(error.status).json({ error: error.message });
      if (error.code === "23505") return res.status(409).json({ error: "Un compte utilise déjà cette adresse e-mail." });
      console.error("[admin/teachers] Failed:", error.code || error.name);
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

  router.get("/api/admin/teachers", requireAdmin, handle(async (_req, res) => {
    const audience = await courseCatalogReady(db) ? `, c.audience_type,
      ARRAY(SELECT concat_ws(' — ', p.degree, NULLIF(p.track, '')) FROM course_faculty_programs fp
            JOIN faculty_programs p ON p.code = fp.program_code WHERE fp.course_id = c.id ORDER BY fp.program_code) AS faculty_labels,
      COALESCE((SELECT json_agg(json_build_object('class', ca.class, 'branch', ca.branch) ORDER BY ca.class, ca.branch NULLS FIRST)
                FROM course_audiences ca WHERE ca.course_id = c.id), '[]'::json) AS audiences` : "";
    const [teachers, courses] = await Promise.all([
      db.query(`SELECT u.id, u.name, u.email, to_jsonb(u)->>'deactivated_at' IS NULL AS active,
                  ARRAY(SELECT tc.course_id FROM teacher_courses tc WHERE tc.teacher_id = u.id) AS course_ids
                FROM users u WHERE u.role = 'teacher' ORDER BY u.name`),
      db.query(`SELECT c.id, c.title, c.is_published${audience} FROM courses c ORDER BY c.title`),
    ]);
    return res.json({ teachers: teachers.rows, courses: courses.rows });
  }));

  router.post("/api/admin/teachers", requireAdmin, handle(async (req, res) => {
    const { name, email, password, courseIds = [] } = req.body || {};
    const address = typeof email === "string" ? email.toLowerCase().trim() : "";
    if (!EMAIL.test(address) || address.length > 254) throw new Refusal(400, "Indiquez une adresse e-mail valide.");
    const cleanedName = cleanName(name), courses = cleanCourses(courseIds), hash = await cleanPassword(password);
    const id = await transaction(async client => {
      const { rows: [teacher] } = await client.query(
        `INSERT INTO users (email, name, password_hash, role, email_verified) VALUES ($1, $2, $3, 'teacher', true) RETURNING id`,
        [address, cleanedName, hash]);
      await saveCourses(client, teacher.id, courses, req.user.id);
      await recordAdminAction(client, { adminId: req.user.id, action: "teacher.create", targetUserId: teacher.id,
        subjectType: "teacher", subjectId: teacher.id, metadata: { courses } });
      return teacher.id;
    });
    return res.status(201).json({ success: true, id });
  }));

  router.patch("/api/admin/teachers/:id", requireAdmin, handle(async (req, res) => {
    const { id } = req.params;
    const { name, courseIds, password, active } = req.body || {};
    if (!UUID.test(id)) throw new Refusal(400, "Enseignant invalide.");
    if (active !== undefined && typeof active !== "boolean") throw new Refusal(400, "Requête invalide.");
    const cleanedName = name === undefined ? null : cleanName(name);
    const courses = courseIds === undefined ? null : cleanCourses(courseIds);
    const hash = password === undefined ? null : await cleanPassword(password);
    if (active !== undefined && !(await accountDeactivationReady(db))) throw new Refusal(503, "La désactivation des comptes n’est pas encore disponible.");
    await transaction(async client => {
      const found = await client.query("SELECT 1 FROM users WHERE id = $1 AND role = 'teacher' FOR UPDATE", [id]);
      if (!found.rowCount) throw new Refusal(404, "Enseignant introuvable.");
      if (cleanedName) await client.query("UPDATE users SET name = $2, updated_at = NOW() WHERE id = $1", [id, cleanedName]);
      if (hash) await client.query("UPDATE users SET password_hash = $2, updated_at = NOW() WHERE id = $1", [id, hash]);
      if (active === true) await client.query("UPDATE users SET deactivated_at = NULL, deactivated_by = NULL, updated_at = NOW() WHERE id = $1", [id]);
      if (active === false) {
        await client.query("UPDATE users SET deactivated_at = NOW(), deactivated_by = $2, updated_at = NOW() WHERE id = $1", [id, req.user.id]);
      }
      if (courses) await saveCourses(client, id, courses, req.user.id);
      // A new password or a deactivation signs the teacher out everywhere.
      if (hash || active === false) await revokeAllUserSessions(client, id);
      await recordAdminAction(client, { adminId: req.user.id, action: "teacher.update", targetUserId: id, subjectType: "teacher", subjectId: id,
        metadata: { fields: Object.entries({ name, courseIds, credentials: password, active }).filter(([, value]) => value !== undefined).map(([key]) => key),
          ...(courses && { courses }), ...(active !== undefined && { active }) } });
    });
    return res.json({ success: true });
  }));

  return router;
}

export default createAdminTeachersRouter();
