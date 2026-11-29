// =====================================================
// STUDENT SOCIAL API — /api/social/*  (Phase 1A, backend only)
// Disabled by default (SOCIAL_ENABLED). When disabled every route answers 404 like an unknown route.
// Order: socialGate (flag + schema) → authApiMiddleware → pilot gate → per-user limits → handler.
// Identity always comes from req.user.id; targetId values are only ever targets.
// =====================================================
import express from "express";
import pool from "../config/db.js";
import { authApiMiddleware } from "../middleware/requireAuth.js";
import { authRateLimit } from "../middleware/authRateLimit.js";
import { socialGate, socialPilotGate } from "../services/social/flags.js";
import { SOCIAL_POLICY } from "../services/social/policy.js";
import { SocialError, requireUuid } from "../services/social/db.js";
import {
  activateProfile, changeUsername, deactivateOwnProfile, getOwnProfile, updateOwnProfile, usernameAvailable,
} from "../services/social/profiles.js";
import {
  acceptRequest, cancelOrRemove, declineRequest, discoverClassmates, getProfileByUsername, listRelationships, sendRequest,
} from "../services/social/connections.js";
import { blockStudent, listBlocks, reportStudent, unblockStudent } from "../services/social/safety.js";
import { recordPresence } from "../services/social/presence.js";
import { avatarImage, listSelectableAvatars } from "../services/social/avatars.js";
import { sendAvatarImage } from "./admin-social-api.js";

export function createSocialRouter(db = pool) {
  const router = express.Router();
  const limit = (name, scope = name) => {
    const [count, windowMs] = SOCIAL_POLICY.memoryLimits[name];
    return authRateLimit(count, windowMs, req => `social.${scope}:${req.user.id}`);
  };

  router.use("/api/social", socialGate(db, "social"), authApiMiddleware, socialPilotGate);

  const handle = fn => async (req, res) => {
    try {
      await fn(req, res);
    } catch (error) {
      if (error instanceof SocialError) {
        if (error.status === 429 && error.extra?.retryAfterSeconds) res.set("Retry-After", String(error.extra.retryAfterSeconds));
        const { retryAfterSeconds, ...extra } = error.extra || {};
        return res.status(error.status).json({ error: error.message, code: error.code, ...extra });
      }
      console.error("[social] Request failed:", error.code || error.name || error.message);
      return res.status(500).json({ error: "Erreur interne. Réessaie.", code: "INTERNAL" });
    }
  };
  const target = req => requireUuid(req.params.targetId ?? req.body?.targetId);

  // ── Own profile ──
  router.get("/api/social/me", handle(async (req, res) => res.json(await getOwnProfile(db, req.user.id))));
  router.post("/api/social/me/activate", limit("settings", "activate"), handle(async (req, res) => {
    const result = await activateProfile(db, req.user.id, req.body);
    res.status(result.created ? 201 : 200).json(result);
  }));
  router.patch("/api/social/me", limit("settings"), handle(async (req, res) => res.json(await updateOwnProfile(db, req.user.id, req.body))));
  router.patch("/api/social/me/username", limit("settings", "username"), handle(async (req, res) =>
    res.json(await changeUsername(db, req.user.id, req.body?.username))));
  router.get("/api/social/username-available", limit("usernameCheck"), handle(async (req, res) =>
    res.json(await usernameAvailable(db, req.query.u))));
  router.delete("/api/social/me", limit("settings", "optout"), handle(async (req, res) => {
    if (req.body?.confirm !== "DESACTIVER") throw new SocialError(400, "CONFIRMATION_REQUIRED", "Confirmation requise.");
    res.json(await deactivateOwnProfile(db, req.user.id));
  }));

  // ── Avatars (owner-uploaded catalog; may be empty) ──
  router.get("/api/social/avatars", handle(async (req, res) => res.json({ avatars: await listSelectableAvatars(db) })));
  router.get("/api/social/avatars/:id/image", limit("avatarImage"), handle(async (req, res) =>
    sendAvatarImage(res, await avatarImage(db, requireUuid(req.params.id)), "private, max-age=1800")));

  // ── Discovery, profiles, lists ──
  router.get("/api/social/discover", limit("search"), limit("searchHourly"), handle(async (req, res) =>
    res.json(await discoverClassmates(db, req.user.id, { q: req.query.q, cursor: req.query.cursor, limit: req.query.limit }))));
  router.get("/api/social/profiles/:username", limit("profileLookup"), handle(async (req, res) =>
    res.json(await getProfileByUsername(db, req.user.id, req.params.username))));
  router.get("/api/social/connections", handle(async (req, res) =>
    res.json(await listRelationships(db, req.user.id, "connections", req.query))));
  router.get("/api/social/requests/incoming", handle(async (req, res) =>
    res.json(await listRelationships(db, req.user.id, "incoming", req.query))));
  router.get("/api/social/requests/outgoing", handle(async (req, res) =>
    res.json(await listRelationships(db, req.user.id, "outgoing", req.query))));

  // ── Connection state machine ──
  router.post("/api/social/connections", limit("actions"), handle(async (req, res) =>
    res.json(await sendRequest(db, req.user.id, target(req)))));
  router.post("/api/social/connections/:targetId/accept", limit("actions"), handle(async (req, res) =>
    res.json(await acceptRequest(db, req.user.id, target(req)))));
  router.post("/api/social/connections/:targetId/decline", limit("actions"), handle(async (req, res) =>
    res.json(await declineRequest(db, req.user.id, target(req)))));
  router.delete("/api/social/connections/:targetId", limit("actions"), handle(async (req, res) =>
    res.json(await cancelOrRemove(db, req.user.id, target(req)))));

  // ── Safety ──
  router.get("/api/social/blocks", handle(async (req, res) => res.json(await listBlocks(db, req.user.id, req.query))));
  router.post("/api/social/blocks", limit("actions"), handle(async (req, res) => {
    await blockStudent(db, req.user.id, target(req));
    res.status(204).end();
  }));
  router.delete("/api/social/blocks/:targetId", limit("actions"), handle(async (req, res) => {
    await unblockStudent(db, req.user.id, target(req));
    res.status(204).end();
  }));
  router.post("/api/social/reports", limit("actions"), handle(async (req, res) => {
    await reportStudent(db, req.user.id, { ...req.body, targetId: target(req) });
    res.status(202).json({ success: true });
  }));

  // ── Presence (coalesced; at most one write per student per interval) ──
  router.post("/api/social/presence/ping", limit("presence"), handle(async (req, res) => {
    await recordPresence(db, req.user.id);
    res.status(204).end();
  }));

  return router;
}

export default createSocialRouter();
