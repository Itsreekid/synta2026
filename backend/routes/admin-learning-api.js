// =====================================================
// LEARNING STUDIO — admin API (/api/admin/learning/*)
// Programmes, competencies, the activity bank (drafts → immutable published versions), preview / correction test,
// bulk actions, history (admin_audit_log) and JSON import (dry-run first) / export.
// Every route: requireAdmin + canManageLearning (future teacher scope) + LEARNING_STUDIO_ENABLED (404 when off)
// + learning tables present (503 until migration 202612060003_learning_core.sql is applied).
// Answers to the activities are visible here only: this is the authoring side.
// =====================================================
import express from "express";
import pool from "../config/db.js";
import { requireAdmin } from "../middleware/requireAdmin.js";
import { listAdminActions } from "../services/audit-log.js";
import { learningFlags, learningGuard, xpReady } from "../services/learning/flags.js";
import {
  adjustXp, adminStudentXp, adminXpOverview, recomputeXpTotals, reverseXp, searchXpStudents, updateXpLevels, updateXpRank, updateXpRule, updateXpSettings,
} from "../services/learning/xp.js";
import { canManageLearning } from "../services/learning/permissions.js";
import { LearningError, UUID, databaseError, inTransaction } from "../services/learning/common.js";
import { ResponseShapeError, gradeResponse, publicActivity, revealCorrection, typeCatalogue } from "../services/learning/types/index.js";
import {
  bulkActivities, createActivity, deleteDraftActivity, editActivity, getActivity, listActivities, listCompetencies, listProgrammes,
  previewVersion, programmeWarnings, publishActivity, restoreVersion, saveCompetency, saveProgramme, setArchived, studioMeta,
} from "../services/learning/studio.js";
import { MAX_IMPORT_BYTES, exportActivities, importTemplate, runImport } from "../services/learning/import-export.js";
import { calendar, plan, changeBatch, withReleaseStatus } from "../services/learning/releases.js";

const NOT_FOUND = { success: false, error: "Route not found" };

export function createAdminLearningRouter(db = pool) {
  const router = express.Router();
  const base = "/api/admin/learning";
  const flagOn = (req, res, next) => (learningFlags().studio ? next() : res.status(404).json(NOT_FOUND));
  const allowed = (req, res, next) => (canManageLearning(req.user) ? next() : res.status(403).json({ success: false, error: "Accès refusé." }));
  const ids = (req, res, next) => (req.params.id !== undefined && !UUID.test(req.params.id) ? res.status(404).json({ success: false, error: "Introuvable." }) : next());
  const studio = [flagOn, requireAdmin, allowed, learningGuard(db, "studio"), ids];

  const handle = action => async (req, res) => {
    try {
      const payload = await action(req, res);
      if (!res.headersSent) res.json({ success: true, ...payload });
    } catch (error) {
      if (error instanceof LearningError) return res.status(error.status).json({ success: false, error: error.message, ...(error.errors ? { errors: error.errors } : {}) });
      const known = databaseError(error);
      if (known) return res.status(known.status).json({ success: false, error: known.message });
      console.error("[learning] studio error:", error.code ?? error.name);
      return res.status(500).json({ success: false, error: "Erreur serveur" });
    }
  };
  const admin = req => req.user.id;
  router.get(`${base}/releases`, ...studio, handle(() => calendar(db)));
  router.post(`${base}/releases`, ...studio, handle(req => plan(db, admin(req), req.body ?? {})));
  router.patch(`${base}/releases/:id`, ...studio, handle(req => changeBatch(db, admin(req), req.params.id, req.body ?? {})));

  // ── Reference data ──
  router.get(`${base}/meta`, ...studio, handle(async () => ({ ...(await studioMeta(db)), typeCatalogue: typeCatalogue() })));

  // ── Programmes ──
  router.get(`${base}/programmes`, ...studio, handle(async () => ({ programmes: await listProgrammes(db) })));
  router.post(`${base}/programmes`, ...studio, handle(async (req, res) => {
    const id = await saveProgramme(db, admin(req), null, req.body);
    res.status(201);
    return { id, warnings: await programmeWarnings(db, id), programmes: await listProgrammes(db) };
  }));
  router.put(`${base}/programmes/:id`, ...studio, handle(async req => {
    const id = await saveProgramme(db, admin(req), req.params.id, req.body);
    return { id, warnings: await programmeWarnings(db, id), programmes: await listProgrammes(db) };
  }));

  // ── Competencies ──
  router.get(`${base}/competencies`, ...studio, handle(async req => ({ competencies: await listCompetencies(db, req.query) })));
  router.post(`${base}/competencies`, ...studio, handle(async (req, res) => {
    const id = await saveCompetency(db, admin(req), null, req.body);
    res.status(201);
    return { id };
  }));
  router.put(`${base}/competencies/:id`, ...studio, handle(async req => ({ id: await saveCompetency(db, admin(req), req.params.id, req.body) })));

  // ── Activities ──
  router.get(`${base}/activities`, ...studio, handle(async req => withReleaseStatus(db, await listActivities(db, req.query))));
  router.post(`${base}/activities`, ...studio, handle(async (req, res) => {
    const id = await createActivity(db, admin(req), req.body);
    res.status(201);
    return { id, activity: await getActivity(db, id) };
  }));
  router.get(`${base}/activities/:id`, ...studio, handle(async req => ({ activity: await getActivity(db, req.params.id) })));
  router.patch(`${base}/activities/:id`, ...studio, handle(async req => {
    await editActivity(db, admin(req), req.params.id, req.body);
    return { activity: await getActivity(db, req.params.id) };
  }));
  router.delete(`${base}/activities/:id`, ...studio, handle(async req => {
    await inTransaction(db, client => deleteDraftActivity(client, admin(req), req.params.id));
    return { deleted: true };
  }));
  router.post(`${base}/activities/:id/publish`, ...studio, handle(async req => {
    const version = await inTransaction(db, client => publishActivity(client, admin(req), req.params.id));
    return { version: version.version, activity: await getActivity(db, req.params.id) };
  }));
  router.post(`${base}/activities/:id/archive`, ...studio, handle(async req => {
    const archived = req.body?.archived !== false;
    const status = await inTransaction(db, client => setArchived(client, admin(req), req.params.id, archived));
    return { status, activity: await getActivity(db, req.params.id) };
  }));
  router.post(`${base}/activities/:id/restore`, ...studio, handle(async req => {
    const version = Number(req.body?.version);
    if (!Number.isInteger(version) || version < 1) throw new LearningError(400, "Version invalide.");
    await inTransaction(db, client => restoreVersion(client, admin(req), req.params.id, version));
    return { activity: await getActivity(db, req.params.id) };
  }));
  // Student view exactly as the player receives it (no answer), from the draft or the published version.
  router.post(`${base}/activities/:id/preview`, ...studio, handle(async req => {
    const version = await previewVersion(db, req.params.id, req.body?.source === "published" ? "published" : "draft");
    return { source: version.source, activity: publicActivity(version, `preview:${req.params.id}:${Date.now()}`) };
  }));
  // « Tester la correction »: grades a response with the real evaluator. Nothing is stored, no event is written.
  router.post(`${base}/activities/:id/test`, ...studio, handle(async req => {
    const version = await previewVersion(db, req.params.id, req.body?.source === "published" ? "published" : "draft");
    try {
      return { source: version.source, result: gradeResponse(version, req.body?.response), correction: revealCorrection(version) };
    } catch (error) {
      if (error instanceof ResponseShapeError) throw new LearningError(422, error.message);
      throw error;
    }
  }));
  router.get(`${base}/activities/:id/history`, ...studio, handle(async req => {
    const before = /^\d{1,18}$/.test(String(req.query.before ?? "")) ? req.query.before : null;
    return listAdminActions(db, { subjectType: "learning_activity", subjectId: req.params.id, before, limit: 50 });
  }));
  router.post(`${base}/activities/bulk`, ...studio, handle(async req => bulkActivities(db, admin(req), req.body ?? {})));

  // ── Import / export ──
  router.get(`${base}/import-template`, ...studio, (req, res) => {
    res.set("Content-Disposition", 'attachment; filename="synta-activites-modele.json"');
    res.json(importTemplate());
  });
  router.post(`${base}/import`, ...studio, handle(async req => {
    if (Buffer.byteLength(JSON.stringify(req.body ?? null)) > MAX_IMPORT_BYTES) {
      throw new LearningError(413, "Fichier trop lourd (2 Mo au plus) : découpe-le en plusieurs imports.");
    }
    const dryRun = req.query.dryRun !== "0" && req.query.dryRun !== "false";
    return { report: await runImport(db, admin(req), req.body, { dryRun }) };
  }));
  router.get(`${base}/export`, ...studio, handle(async (req, res) => {
    const list = String(req.query.ids ?? "").split(",").map(id => id.trim().toLowerCase()).filter(id => UUID.test(id)).slice(0, 1000);
    const programmeId = UUID.test(String(req.query.programmeId ?? "")) ? String(req.query.programmeId) : null;
    const status = ["draft", "published", "archived"].includes(req.query.status) ? req.query.status : null;
    const file = await exportActivities(db, { ids: list.length ? list : null, programmeId, status, source: req.query.source === "draft" ? "draft" : "published" });
    res.set("Content-Disposition", `attachment; filename="synta-activites-${new Date().toISOString().slice(0, 10)}.json"`);
    res.json(file);
  }));

  // ── XP et niveaux (Phase 2): rules, caps, levels, ranks, student ledgers, audited adjustments ──
  // Same guards as the Studio, plus the Phase 2 tables (503 until 202612070001_learning_xp.sql is applied).
  const xpTables = async (req, res, next) => {
    try {
      if (await xpReady(db)) return next();
    } catch (error) {
      console.error("[learning] xp readiness check failed:", error.code ?? error.name);
    }
    return res.status(503).json({ success: false, error: "XP et niveaux seront disponibles après la migration Phase 2." });
  };
  const xp = [...studio, xpTables];
  router.get(`${base}/xp`, ...xp, handle(() => adminXpOverview(db)));
  router.put(`${base}/xp/settings`, ...xp, handle(req => updateXpSettings(db, admin(req), req.body ?? {})));
  router.put(`${base}/xp/rules/:eventType`, ...xp, handle(req => updateXpRule(db, admin(req), req.params.eventType, req.body ?? {})));
  router.put(`${base}/xp/levels`, ...xp, handle(req => updateXpLevels(db, admin(req), req.body ?? {})));
  router.put(`${base}/xp/ranks/:position`, ...xp, handle(req => updateXpRank(db, admin(req), Number(req.params.position), req.body ?? {})));
  router.get(`${base}/xp/students`, ...xp, handle(req => searchXpStudents(db, req.query.q)));
  router.get(`${base}/xp/students/:studentId`, ...xp, handle(req => adminStudentXp(db, req.params.studentId, { before: req.query.before ?? null })));
  router.post(`${base}/xp/students/:studentId/adjust`, ...xp, handle(req => adjustXp(db, admin(req), req.params.studentId, req.body ?? {})));
  router.post(`${base}/xp/ledger/:entryId/reverse`, ...xp, handle(req => reverseXp(db, admin(req), req.params.entryId, req.body ?? {})));
  router.post(`${base}/xp/recompute`, ...xp, handle(req => recomputeXpTotals(db, admin(req))));

  return router;
}

export default createAdminLearningRouter();
