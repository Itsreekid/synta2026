// =====================================================
// ADMIN SOCIAL API — avatar catalog, moderation, audit log (requireAdmin on every route)
//   /api/admin/social/avatars*   needs SOCIAL_AVATAR_ADMIN_ENABLED
//   /api/admin/social/reports*, /api/admin/social/students/*   needs SOCIAL_MODERATION_ENABLED (defaults to SOCIAL_ENABLED)
//   /api/admin/audit-log         needs any of the above (the table is created by the same held migrations)
// =====================================================
import express from "express";
import pool from "../config/db.js";
import { requireAdmin } from "../middleware/requireAdmin.js";
import { socialFlags, socialGate, socialSchemaReady } from "../services/social/flags.js";
import { SocialError, requireUuid } from "../services/social/db.js";
import {
  avatarImage, createAvatar, deleteAvatar, listAvatarsForAdmin, updateAvatar, uploadAvatarImage, upsertAvatarBySlug,
} from "../services/social/avatars.js";

/** Redirect to a signed URL (R2) or stream the private bytes (local test storage). */
export async function sendAvatarImage(res, image, cacheControl) {
  if (!image) throw new SocialError(404, "NOT_FOUND", "Image introuvable.");
  res.set("Cache-Control", cacheControl);
  if (image.url) return res.redirect(302, image.url);
  res.set({ "Content-Type": image.contentType, "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline" });
  return res.end(image.bytes);
}
import { adminStudentSocial, listReports, moderateStudent, updateReport } from "../services/social/moderation.js";
import { listAdminActions } from "../services/audit-log.js";

export function createAdminSocialRouter(db = pool) {
  const router = express.Router();
  const handle = fn => async (req, res) => {
    try {
      res.set("Cache-Control", "private, no-store");
      await fn(req, res);
    } catch (error) {
      if (error instanceof SocialError) return res.status(error.status).json({ error: error.message, code: error.code, ...(error.extra || {}) });
      console.error("[admin-social] Request failed:", error.code || error.name || error.message);
      return res.status(500).json({ error: "Erreur interne.", code: "INTERNAL" });
    }
  };

  // ── Avatar catalog ──
  router.use("/api/admin/social/avatars", socialGate(db, "avatarAdmin"), requireAdmin);
  const text = value => (typeof value === "string" && value !== "" ? value : null);
  router.get("/api/admin/social/avatars", handle(async (req, res) => res.json(await listAvatarsForAdmin(db, {
    q: text(req.query.q), category: text(req.query.category), status: text(req.query.status) || "all",
    page: req.query.page, limit: req.query.limit,
  }))));
  router.post("/api/admin/social/avatars", handle(async (req, res) => res.status(201).json({ avatar: await createAvatar(db, req.user.id, req.body) })));
  // Bulk item: idempotent create-or-reuse by stable identifier (slug) with its image in one request.
  router.put("/api/admin/social/avatars/by-slug/:slug", handle(async (req, res) => {
    const result = await upsertAvatarBySlug(db, req.user.id, req.params.slug, req.body);
    res.status(result.status === "created" ? 201 : 200).json(result);
  }));
  router.patch("/api/admin/social/avatars/:id", handle(async (req, res) =>
    res.json({ avatar: await updateAvatar(db, req.user.id, requireUuid(req.params.id), req.body) })));
  router.put("/api/admin/social/avatars/:id/image", handle(async (req, res) =>
    res.json(await uploadAvatarImage(db, req.user.id, requireUuid(req.params.id), req.body?.data))));
  router.delete("/api/admin/social/avatars/:id", handle(async (req, res) => {
    await deleteAvatar(db, req.user.id, requireUuid(req.params.id));
    res.status(204).end();
  }));
  router.get("/api/admin/social/avatars/:id/image", handle(async (req, res) =>
    sendAvatarImage(res, await avatarImage(db, requireUuid(req.params.id)), "private, no-store")));

  // ── Moderation ──
  router.use(["/api/admin/social/reports", "/api/admin/social/students"], socialGate(db, "moderation"), requireAdmin);
  router.get("/api/admin/social/reports", handle(async (req, res) =>
    res.json(await listReports(db, { status: req.query.status || "open", reason: req.query.reason || null, before: req.query.after, limit: req.query.limit }))));
  router.patch("/api/admin/social/reports/:id", handle(async (req, res) =>
    res.json(await updateReport(db, req.user.id, requireUuid(req.params.id), req.body || {}))));
  router.get("/api/admin/social/students/:id", handle(async (req, res) =>
    res.json({ profile: await adminStudentSocial(db, requireUuid(req.params.id)) })));
  router.post("/api/admin/social/students/:id/moderation", handle(async (req, res) => {
    const reportId = req.body?.reportId ? requireUuid(req.body.reportId) : null;
    res.json(await moderateStudent(db, req.user.id, requireUuid(req.params.id), { ...req.body, reportId }));
  }));

  // ── Audit log (admins only) ──
  router.get("/api/admin/audit-log", async (req, res, next) => {
    const flags = socialFlags();
    if (!flags.social && !flags.moderation && !flags.avatarAdmin) return res.status(404).json({ error: "Route not found" });
    try {
      if (!(await socialSchemaReady(db))) return res.status(503).json({ error: "Fonction indisponible pour le moment.", code: "SOCIAL_NOT_READY" });
    } catch {
      return res.status(503).json({ error: "Service momentanément indisponible.", code: "SOCIAL_UNAVAILABLE" });
    }
    return next();
  }, requireAdmin, handle(async (req, res) => {
    const before = req.query.before !== undefined ? Number(req.query.before) : null;
    if (before !== null && !Number.isSafeInteger(before)) throw new SocialError(400, "INVALID_CURSOR", "Pagination invalide.");
    const targetUserId = req.query.targetUserId ? requireUuid(req.query.targetUserId) : null;
    const action = typeof req.query.action === "string" && /^[a-z][a-z0-9_.]{2,60}$/.test(req.query.action) ? req.query.action : null;
    res.json(await listAdminActions(db, { before, limit: req.query.limit, targetUserId, action }));
  }));

  return router;
}

export default createAdminSocialRouter();
