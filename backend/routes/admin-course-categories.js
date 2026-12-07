// =====================================================
// ADMIN — academic subjects and training categories (« Public cible »)
// /api/admin/course-categories: list, create, rename/reorder/link a subject to school levels, delete (refused while a
// course uses it). Also returned by GET /api/admin/courses (catalog.categories). 503 until migration 202612030001 is applied.
// =====================================================
import express from "express";
import pool from "../config/db.js";
import { requireAdmin } from "../middleware/requireAdmin.js";
import { CatalogInputError, courseCatalogReady, listCourseCategories, parseCategoryInput, saveSubjectLevels } from "../services/course-catalog.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createAdminCourseCategoryRouter(db = pool) {
  const router = express.Router();
  const base = "/api/admin/course-categories";

  const handle = action => async (req, res) => {
    try {
      if (!(await courseCatalogReady(db))) {
        return res.status(503).json({ success: false, error: "Les catégories seront disponibles après la migration du catalogue." });
      }
      if (req.params.id !== undefined && !UUID.test(req.params.id)) return res.status(404).json({ success: false, error: "Catégorie introuvable." });
      return await action(req, res);
    } catch (error) {
      if (error instanceof CatalogInputError) return res.status(400).json({ success: false, error: error.message });
      if (error.code === "23505") return res.status(409).json({ success: false, error: "Ce nom existe déjà." });
      // 23503 = foreign key (NO ACTION), 23001 = ON DELETE RESTRICT (course links, learning programmes/competencies/activities).
      if (error.code === "23503" || error.code === "23001") {
        return res.status(409).json({ success: false, error: "Catégorie encore utilisée (cours, programmes ou activités) : retirez-la d'abord avant de la supprimer." });
      }
      console.error("Course category error:", error.code ?? error.name);
      return res.status(500).json({ success: false, error: "Erreur serveur" });
    }
  };

  // Category row + subject levels in one transaction.
  const inTransaction = async work => {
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
  };

  router.get(base, requireAdmin, handle(async (req, res) => res.json({ success: true, categories: await listCourseCategories(db) })));

  router.post(base, requireAdmin, handle(async (req, res) => {
    const input = parseCategoryInput(req.body);
    if (input.kind !== "subject" && input.levels?.length) throw new CatalogInputError("Seules les matières sont liées à des classes.");
    const row = await inTransaction(async client => {
      const { rows: [created] } = await client.query(
        `INSERT INTO course_categories (kind, label, sort_order)
         VALUES ($1, $2, COALESCE($3, (SELECT COALESCE(MAX(sort_order), 0) + 10 FROM course_categories WHERE kind = $1)))
         RETURNING id, kind, label, sort_order`,
        [input.kind, input.label, input.sort_order ?? null]
      );
      if (input.levels?.length) await saveSubjectLevels(client, created.id, input.levels);
      return created;
    });
    return res.status(201).json({ success: true, category: { ...row, course_count: 0, levels: input.levels ?? [] }, categories: await listCourseCategories(db) });
  }));

  router.patch(base + "/:id", requireAdmin, handle(async (req, res) => {
    const input = parseCategoryInput(req.body, { partial: true });
    if (input.kind) throw new CatalogInputError("Le type d’une catégorie ne peut pas changer.");
    const found = await inTransaction(async client => {
      const { rows: [row] } = await client.query(
        "UPDATE course_categories SET label = COALESCE($2, label), sort_order = COALESCE($3, sort_order) WHERE id = $1 RETURNING kind",
        [req.params.id, input.label ?? null, input.sort_order ?? null]
      );
      if (!row) return false;
      if (input.levels) {
        if (row.kind !== "subject") throw new CatalogInputError("Seules les matières sont liées à des classes.");
        await saveSubjectLevels(client, req.params.id, input.levels);
      }
      return true;
    });
    if (!found) return res.status(404).json({ success: false, error: "Catégorie introuvable." });
    return res.json({ success: true, categories: await listCourseCategories(db) });
  }));

  router.delete(base + "/:id", requireAdmin, handle(async (req, res) => {
    const { rowCount } = await db.query("DELETE FROM course_categories WHERE id = $1", [req.params.id]);
    if (!rowCount) return res.status(404).json({ success: false, error: "Catégorie introuvable." });
    return res.json({ success: true, categories: await listCourseCategories(db) });
  }));

  return router;
}

export default createAdminCourseCategoryRouter();
