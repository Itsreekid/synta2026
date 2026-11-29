// =====================================================
// STUDENT CONNECTIONS — state machine, lists and classmate discovery.
// Every mutation: one transaction → pair advisory lock → profile share locks → loadPairContext →
// decide() → write → notification (same transaction). See plan §6 and §A.2.
// =====================================================
import { SOCIAL_POLICY } from "./policy.js";
import { SocialError, lockPair, withTransaction } from "./db.js";
import { consumeDurable } from "./rate-limits.js";
import { decide, freshPendingSql, loadPairContext, notBlockedSql, participationSql, relationshipFromRow,
  relationshipState, candidatesSql, sameYearSql } from "./eligibility.js";
import { PROFILE_COLUMNS, publicProfile } from "./profiles.js";
import { deleteSocialNotifications, insertNotification } from "../notify.js";
import { searchForm } from "./name-policy.js";

const MESSAGES = {
  NOT_FOUND: "Élève introuvable.",
  INVALID_STATE: "Cette action n’est plus possible.",
  SOCIAL_RESTRICTED: "Tu ne peux pas envoyer de demande pour le moment.",
  REQUEST_NOT_ALLOWED: "Tu ne peux pas envoyer de demande à cet élève.",
  CONNECTION_NOT_ALLOWED: "Cette demande ne peut pas être acceptée pour le moment.",
  PROFILE_NOT_ACTIVATED: "Active d’abord Camarades.",
  SELF_ACTION: "Action impossible sur ton propre profil.",
  PENDING_LIMIT: "Trop de demandes en attente. Attends des réponses avant d’en envoyer d’autres.",
  RECIPIENT_LIMIT: "Cet élève ne peut pas recevoir de nouvelles demandes pour le moment.",
};

export function denial(decision) {
  return new SocialError(decision.status || 403, decision.code, MESSAGES[decision.code] || "Action non autorisée.");
}

/**
 * Lock order for every pair mutation (prevents deadlocks; 40P01/40001 are still retried):
 *   1. pair advisory lock   2. both users rows FOR SHARE (id order)   3. both profiles FOR SHARE (id order)
 * Users FOR SHARE blocks a concurrent deactivation or class change (UPDATE users) until commit;
 * profiles FOR SHARE blocks opt-out and moderation (FOR UPDATE). Decisions are therefore taken on
 * the latest committed account, profile and block state. Enrollment changes are not locked: they are
 * read at decision time and never delete an existing relationship.
 */
async function lockAccounts(client, a, b) {
  await client.query("SELECT id FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR SHARE", [[a, b]]);
  await client.query("SELECT user_id FROM student_profiles WHERE user_id = ANY($1::uuid[]) ORDER BY user_id FOR SHARE", [[a, b]]);
}

async function displayNameOf(client, userId) {
  return (await client.query("SELECT display_name FROM student_profiles WHERE user_id = $1", [userId])).rows[0]?.display_name || "Un élève";
}

async function pairTransaction(pool, viewerId, targetId, fn) {
  return withTransaction(pool, async client => {
    await lockPair(client, viewerId, targetId);
    await lockAccounts(client, viewerId, targetId);
    const ctx = await loadPairContext(client, viewerId, targetId);
    if (!ctx) throw new SocialError(404, "NOT_FOUND", "Compte introuvable.");
    return fn(client, ctx);
  });
}

async function notifyRequest(client, ctx) {
  const name = await displayNameOf(client, ctx.viewerId);
  await deleteSocialNotifications(client, { actorId: ctx.viewerId, recipientId: ctx.targetId, types: ["social_request"] });
  await insertNotification(client, {
    userId: ctx.targetId, title: "Nouvelle demande de camarade", message: `${name} veut t’ajouter comme camarade.`,
    type: "social_request", link: "/app/camarades?tab=recues", socialActorId: ctx.viewerId,
  });
}

async function markAccepted(client, ctx, accepterId, requesterId) {
  await client.query(
    "UPDATE student_connections SET status = 'accepted', responded_at = NOW(), updated_at = NOW() WHERE id = $1",
    [ctx.connection.id]
  );
  await deleteSocialNotifications(client, { actorId: requesterId, recipientId: accepterId, types: ["social_request"] });
  const name = await displayNameOf(client, accepterId);
  await insertNotification(client, {
    userId: requesterId, title: "Demande acceptée", message: `${name} et toi êtes maintenant camarades.`,
    type: "social_accepted", link: "/app/camarades?tab=mes", socialActorId: accepterId,
  });
}

/** Send a request (or auto-accept a reciprocal one). Idempotent. */
export function sendRequest(pool, viewerId, targetId) {
  return pairTransaction(pool, viewerId, targetId, async (client, ctx) => {
    const decision = decide("request", ctx);
    if (!decision.allowed) throw denial(decision);
    const state = relationshipState(ctx);
    if (state === "connected" || state === "outgoing") return { state, changed: false };
    if (state === "incoming") {
      if (!SOCIAL_POLICY.autoAcceptReciprocal) return { state, changed: false };
      await markAccepted(client, ctx, ctx.viewerId, ctx.targetId);
      return { state: "connected", changed: true };
    }
    if (ctx.connection?.status === "declined" && ctx.connection.viewerIsRequester && ctx.connection.inCooldown) {
      // Silently declined and then withdrawn: show it as sent again, without notifying or consuming quota.
      await client.query("UPDATE student_connections SET withdrawn_at = NULL, updated_at = NOW() WHERE id = $1", [ctx.connection.id]);
      return { state: "outgoing", changed: false };
    }
    const ttl = SOCIAL_POLICY.pendingRequestTtlDays;
    const counts = (await client.query(
      `SELECT
         (SELECT COUNT(*)::int FROM student_connections WHERE requester_id = $1 AND status = 'pending'
            AND requested_at > NOW() - make_interval(days => $3)) AS outgoing,
         (SELECT COUNT(*)::int FROM student_connections WHERE (user_low = $2 OR user_high = $2) AND requester_id <> $2
            AND status = 'pending' AND requested_at > NOW() - make_interval(days => $3)) AS incoming`,
      [ctx.viewerId, ctx.targetId, ttl]
    )).rows[0];
    if (counts.outgoing >= SOCIAL_POLICY.maxPendingOutgoing) throw new SocialError(429, "PENDING_LIMIT", MESSAGES.PENDING_LIMIT);
    if (counts.incoming >= SOCIAL_POLICY.maxPendingIncoming) throw new SocialError(429, "RECIPIENT_LIMIT", MESSAGES.RECIPIENT_LIMIT);
    await consumeDurable(client, `social.request:${ctx.viewerId}`, SOCIAL_POLICY.durableLimits.connectionRequest);
    const [low, high] = [ctx.viewerId, ctx.targetId].sort();
    if (ctx.connection) {
      // Declined row after its cooldown, a row declined BY the viewer, or a stale pending request.
      await client.query(
        `UPDATE student_connections SET requester_id = $2, status = 'pending', requested_at = NOW(), responded_at = NULL,
           withdrawn_at = NULL, updated_at = NOW()
         WHERE id = $1`, [ctx.connection.id, ctx.viewerId]);
    } else {
      await client.query(
        "INSERT INTO student_connections (user_low, user_high, requester_id, status) VALUES ($1, $2, $3, 'pending')",
        [low, high, ctx.viewerId]);
    }
    await notifyRequest(client, ctx);
    return { state: "outgoing", changed: true };
  });
}

export function acceptRequest(pool, viewerId, targetId) {
  return pairTransaction(pool, viewerId, targetId, async (client, ctx) => {
    const decision = decide("accept", ctx);
    if (!decision.allowed) throw denial(decision);
    if (ctx.connection.status === "accepted") return { state: "connected", changed: false };
    await markAccepted(client, ctx, ctx.viewerId, ctx.targetId);
    return { state: "connected", changed: true };
  });
}

/** Silent decline: the requester is not notified and keeps seeing « pending » during the cooldown. */
export function declineRequest(pool, viewerId, targetId) {
  return pairTransaction(pool, viewerId, targetId, async (client, ctx) => {
    if (!ctx.connection || ctx.connection.status === "declined") return { state: "none", changed: false };
    const decision = decide("decline", ctx);
    if (!decision.allowed) throw denial(decision);
    await client.query(
      "UPDATE student_connections SET status = 'declined', responded_at = NOW(), updated_at = NOW() WHERE id = $1", [ctx.connection.id]);
    await deleteSocialNotifications(client, { actorId: ctx.targetId, recipientId: ctx.viewerId, types: ["social_request"] });
    return { state: "none", changed: true };
  });
}

/** Cancels an outgoing request or removes an accepted connection (no notification to the other side). */
export function cancelOrRemove(pool, viewerId, targetId) {
  return pairTransaction(pool, viewerId, targetId, async (client, ctx) => {
    const c = ctx.connection;
    if (!c || (c.status === "declined" && !c.viewerIsRequester)) return { state: "none", changed: false };
    if (c.status === "declined") {
      // The requester cancels a request that was silently declined: hide it, keep the cooldown row.
      if (!c.withdrawn) await client.query("UPDATE student_connections SET withdrawn_at = NOW(), updated_at = NOW() WHERE id = $1", [c.id]);
      return { state: "none", changed: !c.withdrawn };
    }
    const action = c.status === "accepted" ? "remove" : "cancel";
    const decision = decide(action, ctx);
    if (!decision.allowed) throw denial(decision);
    await client.query("DELETE FROM student_connections WHERE id = $1", [c.id]);
    await deleteSocialNotifications(client, { actorId: ctx.viewerId, recipientId: ctx.targetId });
    if (action === "remove") await deleteSocialNotifications(client, { actorId: ctx.targetId, recipientId: ctx.viewerId });
    return { state: "none", changed: true };
  });
}

// ── Reads ────────────────────────────────────────────────────────────────────

export function encodeCursor(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

export function decodeCursor(raw, shape) {
  if (raw === undefined || raw === null || raw === "") return null;
  try {
    if (typeof raw !== "string" || raw.length > 300) throw new Error();
    const value = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    if (!shape(value)) throw new Error();
    return value;
  } catch {
    throw new SocialError(400, "INVALID_CURSOR", "Pagination invalide.");
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const nameCursor = v => v && typeof v.s === "string" && v.s.length <= 60 && UUID.test(v.id);
const timeCursor = v => v && typeof v.t === "string" && !Number.isNaN(Date.parse(v.t)) && UUID.test(v.id);

export function pageSize(raw) {
  const size = Number(raw ?? SOCIAL_POLICY.pageSize);
  return Number.isInteger(size) && size >= 1 ? Math.min(size, SOCIAL_POLICY.maxPageSize) : SOCIAL_POLICY.pageSize;
}

const OTHER_JOINS = `JOIN users ou ON ou.id = rel.other_id
  JOIN student_profiles op ON op.user_id = ou.id
  LEFT JOIN avatar_catalog av ON av.id = op.avatar_id`;

/**
 * kind: "connections" | "incoming" | "outgoing". One query per page (presence joined, no N+1).
 * Dormant relationships (other side not participating, or blocked) are excluded, not deleted.
 */
export async function listRelationships(db, viewerId, kind, { cursor, limit, q } = {}) {
  const size = pageSize(limit);
  const byName = kind === "connections";
  const position = decodeCursor(cursor, byName ? nameCursor : timeCursor);
  const cooldown = SOCIAL_POLICY.declineCooldownDays;
  const filter = {
    connections: "c.status = 'accepted'",
    incoming: `${freshPendingSql("c")} AND c.requester_id <> $1`,
    outgoing: `c.requester_id = $1 AND (${freshPendingSql("c")}
      OR (c.status = 'declined' AND c.withdrawn_at IS NULL AND c.responded_at > NOW() - make_interval(days => ${Number(cooldown)})))`,
  }[kind];
  if (!filter) throw new Error("Unknown relationship list");
  const values = [viewerId, size + 1];
  let keyset = "";
  if (position) {
    values.push(byName ? position.s : position.t, position.id);
    keyset = byName ? "AND (op.display_name_search, op.user_id) > ($3, $4::uuid)"
      : "AND (rel.requested_at, rel.other_id) < ($3::timestamptz, $4::uuid)";
  }
  let search = "";
  const needle = byName && typeof q === "string" ? q.trim().toLowerCase().replace(/^@/, "").slice(0,40) : "";
  if (needle) {
    const index = values.push(needle);
    search = `AND (strpos(lower(op.display_name), ${"$"}${index}) > 0 OR strpos(op.username, ${"$"}${index}) > 0)`;
  }
  const result = await db.query(
    `WITH rel AS (
       SELECT CASE WHEN c.user_low = $1 THEN c.user_high ELSE c.user_low END AS other_id,
              c.id AS c_id, c.status AS c_status, c.requester_id AS c_requester, c.requested_at, c.responded_at AS c_responded_at,
              c.withdrawn_at AS c_withdrawn_at
       FROM student_connections c WHERE (c.user_low = $1 OR c.user_high = $1) AND ${filter}
     )
     SELECT ${PROFILE_COLUMNS}, rel.c_id, rel.c_status, rel.c_requester, rel.requested_at AS c_requested_at, rel.requested_at,
            rel.c_responded_at, rel.c_withdrawn_at, rel.other_id,
            CASE WHEN rel.c_status = 'accepted' AND op.presence_visibility = 'connections' THEN pr.last_seen_at END AS last_seen_at
     FROM rel ${OTHER_JOINS}
     LEFT JOIN student_presence pr ON pr.user_id = ou.id
     WHERE ${participationSql("ou", "op")} AND ${notBlockedSql("$1::uuid", "ou.id")} ${keyset} ${search}
     ORDER BY ${byName ? "op.display_name_search, op.user_id" : "rel.requested_at DESC, rel.other_id DESC"}
     LIMIT $2`,
    values
  );
  const rows = result.rows.slice(0, size);
  const now = new Date();
  return {
    items: rows.map(row => publicProfile(row, {
      relationship: relationshipFromRow(row, viewerId, now),
      lastSeenAt: row.last_seen_at, canSeePresence: Boolean(row.last_seen_at), now,
    })),
    nextCursor: result.rows.length > size
      ? encodeCursor(byName ? { s: rows.at(-1).display_name_search, id: rows.at(-1).user_id }
        : { t: new Date(rows.at(-1).requested_at).toISOString(), id: rows.at(-1).other_id })
      : null,
  };
}

function escapeLike(value) {
  return value.replace(/[\\%_]/g, ch => "\\" + ch);
}

/** Paginated, bounded classmate discovery. No totals are returned (anti-enumeration). */
export async function discoverClassmates(db, viewerId, { q, cursor, limit } = {}) {
  const size = pageSize(limit);
  const position = decodeCursor(cursor, nameCursor);
  let search = null;
  if (q !== undefined && q !== null && q !== "") {
    if (typeof q !== "string") throw new SocialError(400, "INVALID_SEARCH", "Recherche invalide.");
    const normalized = searchForm(q).replace(/^@/, "");
    if ([...normalized].length < SOCIAL_POLICY.searchMinLength || [...normalized].length > SOCIAL_POLICY.searchMaxLength) {
      throw new SocialError(400, "INVALID_SEARCH", `La recherche doit contenir ${SOCIAL_POLICY.searchMinLength} à ${SOCIAL_POLICY.searchMaxLength} caractères.`);
    }
    search = escapeLike(normalized);
  }
  const values = [viewerId, size + 1, search];
  let keyset = "";
  if (position) {
    values.push(position.s, position.id);
    keyset = "AND (op.display_name_search, op.user_id) > ($4, $5::uuid)";
  }
  const result = await db.query(
    `WITH cand AS (SELECT DISTINCT user_id FROM (${candidatesSql("$1::uuid")}) scoped)
     SELECT ${PROFILE_COLUMNS}, c.id AS c_id, c.status AS c_status, c.requester_id AS c_requester,
            c.requested_at AS c_requested_at, c.responded_at AS c_responded_at, c.withdrawn_at AS c_withdrawn_at
     FROM cand
     JOIN users me ON me.id = $1
     JOIN users ou ON ou.id = cand.user_id
     JOIN student_profiles op ON op.user_id = ou.id
     LEFT JOIN avatar_catalog av ON av.id = op.avatar_id
     LEFT JOIN student_connections c ON c.user_low = LEAST($1::uuid, ou.id) AND c.user_high = GREATEST($1::uuid, ou.id)
     WHERE ou.id <> $1 AND ${sameYearSql("me", "ou")}
       AND ${participationSql("ou", "op")} AND op.discoverability = 'classmates'
       AND ${notBlockedSql("$1::uuid", "ou.id")}
       AND ($3::text IS NULL OR op.username LIKE $3 || '%' OR op.display_name_search LIKE $3 || '%'
            OR op.display_name_search LIKE '% ' || $3 || '%')
       ${keyset}
     ORDER BY op.display_name_search, op.user_id
     LIMIT $2`,
    values
  );
  const rows = result.rows.slice(0, size);
  const now = new Date();
  return {
    items: rows.map(row => publicProfile(row, { relationship: relationshipFromRow(row, viewerId, now), now })),
    nextCursor: result.rows.length > size ? encodeCursor({ s: rows.at(-1).display_name_search, id: rows.at(-1).user_id }) : null,
  };
}

/** Profile by username. Every reason for refusal is the same 404. */
export async function getProfileByUsername(db, viewerId, username) {
  const normalized = typeof username === "string" ? username.trim().toLowerCase() : "";
  if (!/^[a-z0-9._]{3,20}$/.test(normalized)) throw new SocialError(404, "NOT_FOUND", MESSAGES.NOT_FOUND);
  const found = await db.query("SELECT user_id FROM student_profiles WHERE username = $1", [normalized]);
  const targetId = found.rows[0]?.user_id || "00000000-0000-0000-0000-000000000000";
  const ctx = await loadPairContext(db, viewerId, targetId);
  const decision = decide("view_profile", ctx);
  if (!decision.allowed) {
    if (decision.status === 404 || !found.rowCount) throw new SocialError(404, "NOT_FOUND", MESSAGES.NOT_FOUND);
    throw denial(decision);
  }
  const presenceAllowed = decide("see_presence", ctx).allowed;
  const row = (await db.query(
    `SELECT ${PROFILE_COLUMNS}, pr.last_seen_at FROM student_profiles op JOIN users ou ON ou.id = op.user_id
     LEFT JOIN avatar_catalog av ON av.id = op.avatar_id LEFT JOIN student_presence pr ON pr.user_id = op.user_id
     WHERE op.user_id = $1`, [targetId])).rows[0];
  return publicProfile(row, {
    relationship: relationshipState(ctx), lastSeenAt: presenceAllowed ? row.last_seen_at : null, canSeePresence: presenceAllowed,
  });
}
