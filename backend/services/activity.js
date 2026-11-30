// =====================================================
// STUDENT LAST ACTIVITY (admin « Dernière activité »)
// Every authenticated student request may refresh users.last_active_at, at most once per 5 minutes per student
// (memory throttle + SQL guard), fire-and-forget: it never delays or fails the request.
// Column added by migration 202611300003; before it is applied the update is skipped (re-tried every 10 min).
// Visible to admins only. Not shown to other students (Camarades presence stays separate and opt-in).
// =====================================================
const THROTTLE_MS = 5 * 60 * 1000;
const RETRY_MISSING_COLUMN_MS = 10 * 60 * 1000;
const lastWrite = new Map();
let pausedUntil = 0;
let lastErrorLog = 0;

export function touchStudentActivity(db, user) {
  if (!db || !user || user.role !== "user" || !user.id) return;
  const now = Date.now();
  if (now < pausedUntil) return;
  const previous = lastWrite.get(user.id);
  if (previous && now - previous < THROTTLE_MS) return;
  if (lastWrite.size > 50000) lastWrite.clear();
  lastWrite.set(user.id, now);
  // Never throws and never blocks the request, whatever the database client returns.
  let pending;
  try {
    pending = Promise.resolve(db.query(
      `UPDATE users SET last_active_at = NOW()
       WHERE id = $1 AND (last_active_at IS NULL OR last_active_at < NOW() - interval '5 minutes')`, [user.id]));
  } catch (error) {
    pending = Promise.reject(error);
  }
  pending.catch(error => {
    lastWrite.delete(user.id);
    if (error.code === "42703") { pausedUntil = now + RETRY_MISSING_COLUMN_MS; return; }
    if (now - lastErrorLog > 60000) { lastErrorLog = now; console.warn("[activity] Last activity not saved:", error.code || error.name); }
  });
}

export function resetActivityThrottle() { lastWrite.clear(); pausedUntil = 0; }
