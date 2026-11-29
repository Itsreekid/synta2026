// =====================================================
// /api/avatars/* — private personal avatar for students (SOCIAL_AVATARS_ENABLED). Independent of Camarades.
// Order: avatarGate (flag + schema) → authApiMiddleware → student role → per-user limits → handler.
// Identity always comes from req.user.id (JWT cookie); nothing here is visible to other students.
// =====================================================
import express from "express";
import pool from "../config/db.js";
import { authApiMiddleware } from "../middleware/requireAuth.js";
import { authRateLimit } from "../middleware/authRateLimit.js";
import { avatarGate } from "../services/social/flags.js";
import { SOCIAL_POLICY } from "../services/social/policy.js";
import { SocialError, requireUuid } from "../services/social/db.js";
import { getPersonalAvatars, personalAvatarImage, setPersonalAvatar } from "../services/social/personal-avatars.js";
import { sendAvatarImage } from "./admin-social-api.js";

export function createAvatarRouter(db = pool) {
  const router = express.Router();
  const limit = (name, scope = name) => {
    const [count, windowMs] = SOCIAL_POLICY.memoryLimits[name];
    return authRateLimit(count, windowMs, req => `avatars.${scope}:${req.user.id}`);
  };
  // Staff accounts manage the catalog in the admin panel; the personal picker is a student feature (404 otherwise).
  const studentOnly = (req, res, next) => (req.user?.role === "user" ? next() : res.status(404).json({ error: "Route not found" }));

  router.use("/api/avatars", avatarGate(db), authApiMiddleware, studentOnly);

  const handle = fn => async (req, res) => {
    try {
      await fn(req, res);
    } catch (error) {
      if (error instanceof SocialError) return res.status(error.status).json({ error: error.message, code: error.code });
      console.error("[avatars] Request failed:", error.code || error.name || error.message);
      return res.status(500).json({ error: "Erreur interne. Réessaie.", code: "INTERNAL" });
    }
  };

  router.get("/api/avatars", handle(async (req, res) => res.json(await getPersonalAvatars(db, req.user.id))));
  router.put("/api/avatars/me", limit("settings", "choice"), handle(async (req, res) =>
    res.json(await setPersonalAvatar(db, req.user.id, req.body?.avatarId))));
  router.get("/api/avatars/:id/image", limit("avatarImage"), handle(async (req, res) =>
    sendAvatarImage(res, await personalAvatarImage(db, req.user.id, requireUuid(req.params.id)), "private, max-age=1800")));

  return router;
}

export default createAvatarRouter();
