// =====================================================
// CENTRALIZED STUDENT SOCIAL ELIGIBILITY
// - SQL fragments shared by every list/search query (no route writes its own rule).
// - loadPairContext(): ONE query returning everything needed to decide about a viewer/target pair.
// - decide(action, ctx): pure function, unit-tested; routes never re-implement these rules.
// Layers and overrides: STUDENT_SOCIAL_ARCHITECTURE_PLAN.md §A.2 / §A.3.
// =====================================================
import { enrollmentAccess } from "../../utils/offerAccess.js";
import { SOCIAL_POLICY } from "./policy.js";

const SAFE_CLASS = /^[a-z0-9]+$/;
const classList = SOCIAL_POLICY.allowedClasses.filter(value => SAFE_CLASS.test(value)).map(value => `'${value}'`).join(",");

/** Account-level participation for users alias `u` joined with profile alias `p`. */
export function participationSql(u, p) {
  return `(${u}.role = '${SOCIAL_POLICY.allowedRole}' AND ${u}.deactivated_at IS NULL
    ${SOCIAL_POLICY.requireVerifiedEmail ? `AND ${u}.email_verified` : ""}
    AND ${u}.class IN (${classList})
    AND ${p}.user_id IS NOT NULL AND ${p}.social_status <> 'hidden')`;
}

// Discovery scopes (extensible, D-2). Each scope gives:
//   pair(a, b)    boolean SQL: are students a and b related by this scope?
//   candidates(a) SQL returning user_id rows related to a (bounded set used by discovery).
// Add a scope here (e.g. free_session_campaign) and list it in SOCIAL_POLICY.discoveryScopes.
const SCOPES = {
  // Both currently access at least one shared NON-FREE course (free courses are self-enrollable).
  shared_paid_course: {
    pair: (a, b) => `EXISTS (
      SELECT 1 FROM enrollments ea
      JOIN enrollments eb ON eb.course_id = ea.course_id AND eb.user_id = ${b}
      JOIN courses sc ON sc.id = ea.course_id AND NOT sc.is_free
      WHERE ea.user_id = ${a} AND ${enrollmentAccess("ea")} AND ${enrollmentAccess("eb")})`,
    candidates: a => `SELECT eb.user_id FROM enrollments ea
      JOIN courses sc ON sc.id = ea.course_id AND NOT sc.is_free
      JOIN enrollments eb ON eb.course_id = ea.course_id AND eb.user_id <> ea.user_id
      WHERE ea.user_id = ${a} AND ${enrollmentAccess("ea")} AND ${enrollmentAccess("eb")}`,
  },
};

function enabledScopes() {
  return SOCIAL_POLICY.discoveryScopes.map(name => {
    if (!SCOPES[name]) throw new Error(`Unknown social discovery scope: ${name}`);
    return SCOPES[name];
  });
}

/** Distinct candidate classmates of a (before class, privacy and block filters). */
export function candidatesSql(a) {
  return enabledScopes().map(scope => scope.candidates(a)).join(" UNION ");
}

/** Same school year (and branch if configured) filter between users aliases ua and ub. */
export function sameYearSql(ua, ub) {
  return `${SOCIAL_POLICY.requireSameClass ? `${ua}.class = ${ub}.class` : "true"}
    ${SOCIAL_POLICY.requireSameBranch ? `AND ${ua}.branch IS NOT DISTINCT FROM ${ub}.branch` : ""}`;
}

/** Classmates: same school year (and branch if configured) AND any enabled discovery scope. */
export function classmatesSql(a, ua, b, ub) {
  const scopes = enabledScopes().map(scope => scope.pair(a, b));
  return `(${SOCIAL_POLICY.requireSameClass ? `${ua}.class = ${ub}.class AND ` : ""}
    ${SOCIAL_POLICY.requireSameBranch ? `${ua}.branch IS NOT DISTINCT FROM ${ub}.branch AND ` : ""}
    (${scopes.join(" OR ")}))`;
}

/** No block in either direction between a and b. */
export function notBlockedSql(a, b) {
  return `NOT EXISTS (SELECT 1 FROM student_blocks sb
    WHERE (sb.blocker_id = ${a} AND sb.blocked_id = ${b}) OR (sb.blocker_id = ${b} AND sb.blocked_id = ${a}))`;
}

/** A pending request older than the TTL is stale (not listed, cannot be accepted). */
export function freshPendingSql(c) {
  return `(${c}.status = 'pending' AND ${c}.requested_at > NOW() - make_interval(days => ${Number(SOCIAL_POLICY.pendingRequestTtlDays)}))`;
}

/**
 * Loads viewer, target, blocks, connection and classmate status in one round trip.
 * $1 viewer id, $2 target id. Returns null when the viewer account does not exist.
 */
export async function loadPairContext(db, viewerId, targetId) {
  const result = await db.query(
    `SELECT
       vu.id AS v_id, vu.role AS v_role, vu.deactivated_at AS v_deactivated, vu.email_verified AS v_verified, vu.class AS v_class,
       vp.user_id IS NOT NULL AS v_has_profile, vp.social_status AS v_status, vp.social_restricted_until AS v_restricted_until,
       tu.id AS t_id, tu.role AS t_role, tu.deactivated_at AS t_deactivated, tu.email_verified AS t_verified, tu.class AS t_class,
       tp.user_id IS NOT NULL AS t_has_profile, tp.social_status AS t_status, tp.social_restricted_until AS t_restricted_until,
       tp.discoverability AS t_discoverability, tp.request_permission AS t_request_permission,
       tp.presence_visibility AS t_presence_visibility, tp.invitation_permission AS t_invitation_permission,
       EXISTS (SELECT 1 FROM student_blocks WHERE blocker_id = $1 AND blocked_id = $2) AS blocked_by_viewer,
       EXISTS (SELECT 1 FROM student_blocks WHERE blocker_id = $2 AND blocked_id = $1) AS blocked_by_target,
       c.id AS c_id, c.status AS c_status, c.requester_id AS c_requester, c.requested_at AS c_requested_at, c.responded_at AS c_responded_at, c.withdrawn_at AS c_withdrawn_at,
       CASE WHEN tu.id IS NULL OR vu.class IS NULL OR tu.class IS NULL THEN false
            ELSE ${classmatesSql("$1::uuid", "vu", "$2::uuid", "tu")} END AS classmates
     FROM users vu
     LEFT JOIN student_profiles vp ON vp.user_id = vu.id
     LEFT JOIN users tu ON tu.id = $2
     LEFT JOIN student_profiles tp ON tp.user_id = tu.id
     LEFT JOIN student_connections c ON c.user_low = LEAST($1::uuid, $2::uuid) AND c.user_high = GREATEST($1::uuid, $2::uuid)
     WHERE vu.id = $1`,
    [viewerId, targetId]
  );
  return result.rows[0] ? toContext(result.rows[0], viewerId, targetId) : null;
}

function side(row, prefix, now) {
  const restrictedUntil = row[prefix + "restricted_until"];
  const status = row[prefix + "status"];
  const reasons = [];
  if (!row[prefix + "id"]) reasons.push("ACCOUNT_NOT_FOUND");
  else {
    if (row[prefix + "deactivated"]) reasons.push("ACCOUNT_INACTIVE");
    if (row[prefix + "role"] !== SOCIAL_POLICY.allowedRole) reasons.push("NOT_A_STUDENT");
    if (SOCIAL_POLICY.requireVerifiedEmail && !row[prefix + "verified"]) reasons.push("EMAIL_NOT_VERIFIED");
    if (!SOCIAL_POLICY.allowedClasses.includes(row[prefix + "class"])) reasons.push("CLASS_NOT_ELIGIBLE");
  }
  const accountEligible = reasons.length === 0;
  if (!row[prefix + "has_profile"]) reasons.push("PROFILE_NOT_ACTIVATED");
  else if (status === "hidden") reasons.push("PROFILE_HIDDEN");
  return {
    exists: Boolean(row[prefix + "id"]),
    accountEligible,
    hasProfile: Boolean(row[prefix + "has_profile"]),
    participates: reasons.length === 0,
    restricted: status === "restricted" && (!restrictedUntil || new Date(restrictedUntil) > now),
    reasons,
  };
}

export function toContext(row, viewerId, targetId, now = new Date()) {
  const ttlMs = SOCIAL_POLICY.pendingRequestTtlDays * 86400000;
  const cooldownMs = SOCIAL_POLICY.declineCooldownDays * 86400000;
  const connection = row.c_id ? {
    id: row.c_id,
    status: row.c_status,
    requesterId: String(row.c_requester).toLowerCase(),
    requestedAt: new Date(row.c_requested_at),
    respondedAt: row.c_responded_at ? new Date(row.c_responded_at) : null,
    withdrawn: Boolean(row.c_withdrawn_at),
  } : null;
  if (connection) {
    connection.viewerIsRequester = connection.requesterId === String(viewerId).toLowerCase();
    connection.stale = connection.status === "pending" && now - connection.requestedAt > ttlMs;
    connection.inCooldown = connection.status === "declined" && connection.respondedAt && now - connection.respondedAt < cooldownMs;
  }
  return {
    viewerId: String(viewerId).toLowerCase(),
    targetId: String(targetId).toLowerCase(),
    self: String(viewerId).toLowerCase() === String(targetId).toLowerCase(),
    viewer: side(row, "v_", now),
    target: side(row, "t_", now),
    targetPrivacy: {
      discoverability: row.t_discoverability,
      requestPermission: row.t_request_permission,
      presenceVisibility: row.t_presence_visibility,
      invitationPermission: row.t_invitation_permission,
    },
    blocked: Boolean(row.blocked_by_viewer || row.blocked_by_target),
    blockedByViewer: Boolean(row.blocked_by_viewer),
    blockedByTarget: Boolean(row.blocked_by_target),
    classmates: Boolean(row.classmates),
    connection,
  };
}

/** Relationship state as the viewer sees it (silent decline: the requester keeps seeing « pending »). */
export function relationshipState(ctx) {
  const c = ctx.connection;
  if (!c) return "none";
  if (c.status === "accepted") return "connected";
  if (c.status === "pending") return c.stale ? "none" : (c.viewerIsRequester ? "outgoing" : "incoming");
  if (c.status === "declined") return c.viewerIsRequester && c.inCooldown && !c.withdrawn ? "outgoing" : "none";
  return "none";
}

/** Same as relationshipState for list rows carrying c_id, c_status, c_requester, c_requested_at, c_responded_at. */
export function relationshipFromRow(row, viewerId, now = new Date()) {
  if (!row.c_id) return "none";
  return relationshipState(toContext({ ...row, t_id: null, v_id: viewerId }, viewerId, "", now));
}

const allow = { allowed: true };
const deny = (code, status = 403) => ({ allowed: false, code, status });
const NOT_FOUND = deny("NOT_FOUND", 404);

/**
 * Pure authorization decision. Actions:
 *   view_profile, request, accept, decline, cancel, remove, see_presence, invite (future), block, report.
 * Safety actions (decline, cancel, remove, block, report) only need the viewer's own profile.
 */
export function decide(action, ctx) {
  if (!ctx || ctx.self) return action === "view_profile" ? NOT_FOUND : deny("SELF_ACTION", 400);
  const { viewer, target, connection: c } = ctx;
  const state = relationshipState(ctx);

  switch (action) {
    case "block":
    case "report":
      if (!viewer.hasProfile) return deny("PROFILE_NOT_ACTIVATED");
      return target.exists ? allow : NOT_FOUND;
    case "decline":
      if (!viewer.hasProfile) return deny("PROFILE_NOT_ACTIVATED");
      return c?.status === "pending" && !c.viewerIsRequester ? allow : deny("INVALID_STATE", 409);
    case "cancel":
      if (!viewer.hasProfile) return deny("PROFILE_NOT_ACTIVATED");
      return c?.status === "pending" && c.viewerIsRequester ? allow : deny("INVALID_STATE", 409);
    case "remove":
      if (!viewer.hasProfile) return deny("PROFILE_NOT_ACTIVATED");
      return c?.status === "accepted" ? allow : deny("INVALID_STATE", 409);
  }

  // Everything below needs both sides to participate and no block; otherwise the target is "not found".
  if (!viewer.participates) return deny(viewer.reasons[0] || "NOT_ELIGIBLE");
  if (!target.participates || ctx.blocked) return NOT_FOUND;

  const visible = state !== "none" || (ctx.classmates && ctx.targetPrivacy.discoverability === "classmates");
  switch (action) {
    case "view_profile":
      return visible ? allow : NOT_FOUND;
    case "accept":
      if (c?.status === "accepted") return allow; // idempotent repeat
      if (state !== "incoming") return deny("INVALID_STATE", 409);
      // Accepting creates a relationship: it is revalidated against the CURRENT policy, exactly like a
      // new request (owner decision 2026-11-28). The request is kept so it can be accepted later if
      // eligibility returns before it goes stale, or declined at any time.
      if (viewer.restricted || target.restricted) return deny("SOCIAL_RESTRICTED");
      if (!ctx.classmates) return deny("CONNECTION_NOT_ALLOWED");
      return allow;
    case "request": {
      if (state === "connected" || state === "outgoing") return allow; // idempotent repeat (no new row)
      if (state === "incoming") return decide("accept", ctx); // reciprocal request → auto-accept, same rules
      if (!visible && !ctx.classmates) return NOT_FOUND;
      if (viewer.restricted) return deny("SOCIAL_RESTRICTED");
      if (!ctx.classmates || ctx.targetPrivacy.requestPermission !== "classmates") return deny("REQUEST_NOT_ALLOWED");
      return allow;
    }
    case "see_presence":
      return state === "connected" && ctx.targetPrivacy.presenceVisibility === "connections" ? allow : deny("PRESENCE_HIDDEN");
    case "invite":
      if (state !== "connected") return deny("NOT_CONNECTED");
      if (viewer.restricted) return deny("SOCIAL_RESTRICTED");
      return ctx.targetPrivacy.invitationPermission === "connections" ? allow : deny("INVITATION_NOT_ALLOWED");
    default:
      throw new Error(`Unknown social action: ${action}`);
  }
}
