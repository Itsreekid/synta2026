// =====================================================
// APPROXIMATE PRESENCE (PostgreSQL only; never presented as real time)
// Write coalescing: at most one row update per student per presenceWriteIntervalSeconds,
// however often the browser pings. Reads are joined into list queries (no polling, no N+1).
// =====================================================
import { SOCIAL_POLICY } from "./policy.js";

/** Returns true when a row was written. Only students with an active social profile are tracked. */
export async function recordPresence(db, userId) {
  const result = await db.query(
    `INSERT INTO student_presence (user_id, last_seen_at)
     SELECT p.user_id, NOW() FROM student_profiles p WHERE p.user_id = $1 AND p.social_status <> 'hidden'
     ON CONFLICT (user_id) DO UPDATE SET last_seen_at = NOW()
       WHERE student_presence.last_seen_at < NOW() - make_interval(secs => $2)`,
    [userId, SOCIAL_POLICY.presenceWriteIntervalSeconds]
  );
  return result.rowCount > 0;
}
