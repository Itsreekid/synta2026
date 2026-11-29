// =====================================================
// SOCIAL MAINTENANCE SWEEP (hourly, in-process, same pattern as offer reminders in server.js)
// Deletes stale pending requests, declined rows past their cooldown, and old rate-limit windows.
// Each statement is independent and idempotent; a failure is logged and retried next run.
// =====================================================
import { SOCIAL_POLICY } from "./policy.js";
import { purgeOldCounters } from "./rate-limits.js";
import { socialFlags, socialSchemaReady } from "./flags.js";

export async function runSocialMaintenance(db) {
  const stale = await db.query(
    `DELETE FROM student_connections WHERE status = 'pending' AND requested_at < NOW() - make_interval(days => $1)`,
    [SOCIAL_POLICY.pendingRequestTtlDays]);
  const declined = await db.query(
    `DELETE FROM student_connections WHERE status = 'declined' AND responded_at < NOW() - make_interval(days => $1)`,
    [SOCIAL_POLICY.declineCooldownDays]);
  const counters = await purgeOldCounters(db, SOCIAL_POLICY.rateCounterRetentionDays);
  return { stalePending: stale.rowCount, expiredDeclines: declined.rowCount, counters: counters.rowCount };
}

/** Starts the sweep only when a social flag is on and the held migrations are applied. */
export function scheduleSocialMaintenance(db) {
  const run = async () => {
    const flags = socialFlags();
    if (!flags.social && !flags.moderation && !flags.avatarAdmin) return;
    try {
      if (!(await socialSchemaReady(db))) return;
      await runSocialMaintenance(db);
    } catch (error) {
      console.error("[social] Maintenance sweep failed:", error.code || error.name);
    }
  };
  setTimeout(run, 60 * 1000).unref();
  return setInterval(run, SOCIAL_POLICY.sweepIntervalMinutes * 60 * 1000).unref();
}
