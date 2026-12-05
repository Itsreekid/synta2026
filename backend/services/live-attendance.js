// =====================================================
// LIVE ATTENDANCE + REPLAY VIEWS (admin « Activité de l'étudiant »)
// Records that a student joined a live (Synta join redirect to Zoom) or started a replay.
// Fire-and-forget: never delays or fails the student's request. Table from migration 202612060001;
// before it is applied the write is skipped (re-tried every 10 min). Repeated opens within 5 minutes count once.
// =====================================================
const RETRY_MISSING_TABLE_MS = 10 * 60 * 1000;
let pausedUntil = 0;
let lastErrorLog = 0;

export function recordLiveActivity(db, user, sessionId, kind) {
  if (!db || !user || user.role !== "user" || !user.id || !sessionId || !["join", "replay"].includes(kind)) return;
  const now = Date.now();
  if (now < pausedUntil) return;
  let pending;
  try {
    pending = Promise.resolve(db.query(
      `INSERT INTO live_session_activity AS a (user_id, live_session_id, kind) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, live_session_id, kind) DO UPDATE SET last_at = NOW(), open_count = a.open_count + 1
       WHERE a.last_at < NOW() - interval '5 minutes'`, [user.id, sessionId, kind]));
  } catch (error) {
    pending = Promise.reject(error);
  }
  pending.catch(error => {
    if (error.code === "42P01") { pausedUntil = now + RETRY_MISSING_TABLE_MS; return; }
    if (now - lastErrorLog > 60000) { lastErrorLog = now; console.warn("[live-activity] Not saved:", error.code || error.name); }
  });
}

export function resetLiveActivityPause() { pausedUntil = 0; }
