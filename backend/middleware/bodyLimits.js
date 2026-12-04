// =====================================================
// REQUEST BODY LIMITS (security audit 2026-12-04)
// Bodies used to be accepted up to 50 MB on every route, so anyone could make the server parse
// huge requests. Now 1 MB by default; the larger limit applies only where images travel inside JSON.
// =====================================================
import { hasAdminToken } from "./requireAdmin.js";

/** Default limit for JSON and form bodies. */
export const JSON_BODY_LIMIT = "1mb";
/** Receipts may be 20 MB images (utils/courseImages.js MAX_RECEIPT_IMAGE_BYTES) ≈ 27 MB once base64-encoded. */
export const UPLOAD_JSON_BODY_LIMIT = "28mb";

/**
 * True when the request may carry an image inside its JSON body:
 * - POST /api/user/transactions: a student's deposit request with its receipt photo;
 * - /api/admin/*: admin uploads (course pictures, avatars, payment receipts), only with an admin token.
 *   Authorization is still enforced by requireAdmin on each route; this only picks the size limit.
 */
export function isUploadRequest(req) {
  if (req.method === "POST" && req.path === "/api/user/transactions") return true;
  return req.path.startsWith("/api/admin/") && hasAdminToken(req);
}
