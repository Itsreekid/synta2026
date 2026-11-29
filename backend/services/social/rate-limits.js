// =====================================================
// DURABLE RATE LIMITS (PostgreSQL, fixed windows)
// One atomic upsert per consumed unit. The row lock taken by ON CONFLICT DO UPDATE serializes
// concurrent consumers of the same bucket, so parallel requests can never exceed the limit.
// Call inside the action's transaction: a rollback (refused or failed action) returns the unit.
// =====================================================
import { SocialError } from "./db.js";

export async function consumeDurable(client, bucket, { limit, windowSeconds }) {
  const result = await client.query(
    `INSERT INTO rate_limit_counters (bucket, window_start, hits)
     VALUES ($1, to_timestamp(floor(extract(epoch FROM NOW()) / $2) * $2), 1)
     ON CONFLICT (bucket, window_start) DO UPDATE SET hits = rate_limit_counters.hits + 1
       WHERE rate_limit_counters.hits < $3
     RETURNING hits`,
    [bucket, windowSeconds, limit]
  );
  if (!result.rowCount) {
    throw new SocialError(429, "RATE_LIMITED", "Limite atteinte. Réessaie plus tard.", {
      retryAfterSeconds: windowSeconds,
    });
  }
  return result.rows[0].hits;
}

export function purgeOldCounters(db, retentionDays) {
  return db.query("DELETE FROM rate_limit_counters WHERE window_start < NOW() - make_interval(days => $1)", [retentionDays]);
}
