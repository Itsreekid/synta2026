// =====================================================
// Transaction helper and error type for social services.
// =====================================================

export class SocialError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

// Deadlock / serialization failures are safe to retry: the whole transaction is re-run.
const RETRYABLE = new Set(["40001", "40P01"]);

/** Runs fn(client) inside BEGIN/COMMIT on a client from the shared pool, retrying transient conflicts. */
export async function withTransaction(pool, fn, { retries = 2 } = {}) {
  for (let attempt = 0; ; attempt++) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      if (RETRYABLE.has(error?.code) && attempt < retries) continue;
      throw error;
    } finally {
      client.release();
    }
  }
}

/** Canonical unordered pair: user_low < user_high (UUID text order matches PostgreSQL uuid order for lowercase hex). */
export function orderedPair(a, b) {
  const x = String(a).toLowerCase();
  const y = String(b).toLowerCase();
  return x < y ? [x, y] : [y, x];
}

/** Serializes every operation on one student pair, including "no row yet" (FOR UPDATE cannot lock a missing row). */
export async function lockPair(client, a, b) {
  const [low, high] = orderedPair(a, b);
  await client.query("SELECT pg_advisory_xact_lock(hashtext('synta-social-pair'), hashtext($1))", [`${low}:${high}`]);
  return [low, high];
}

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function requireUuid(value, code = "INVALID_ID") {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) throw new SocialError(400, code, "Identifiant invalide.");
  return value.toLowerCase();
}
