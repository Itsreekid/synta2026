// =====================================================
// ADMIN AUDIT LOG (TASK-010 foundation)
// Append-only. Record identifiers, action names and changed field NAMES only: never passwords,
// tokens, emails, phone numbers or free text written by students (e.g. report details).
// Access: admins only, through GET /api/admin/audit-log (requireAdmin).
// Retention (proposed, not automated): 3 years.
// =====================================================

const ACTION = /^[a-z][a-z0-9_.]{2,60}$/;
const FORBIDDEN_KEYS = /pass|token|secret|email|phone|details|message|note/i;

function sanitize(metadata) {
  const clean = {};
  for (const [key, value] of Object.entries(metadata || {})) {
    if (FORBIDDEN_KEYS.test(key)) continue;
    if (value === null || ["string", "number", "boolean"].includes(typeof value)) {
      clean[key] = typeof value === "string" ? value.slice(0, 200) : value;
    } else if (Array.isArray(value)) {
      clean[key] = value.slice(0, 20).map(item => (typeof item === "string" ? item.slice(0, 60) : item))
        .filter(item => ["string", "number", "boolean"].includes(typeof item));
    }
  }
  return clean;
}

/** Writes one entry with the caller's client (inside its transaction, so the log and the action commit together). */
export async function recordAdminAction(client, { adminId, action, targetUserId = null, subjectType = null, subjectId = null, metadata = {} }) {
  if (!ACTION.test(action)) throw new Error("Invalid audit action name");
  await client.query(
    `INSERT INTO admin_audit_log (admin_id, action, target_user_id, subject_type, subject_id, metadata)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [adminId || null, action, targetUserId, subjectType, subjectId === null ? null : String(subjectId), JSON.stringify(sanitize(metadata))]
  );
}

/** Keyset-paginated read for the admin panel. */
export async function listAdminActions(db, { before = null, limit = 50, targetUserId = null, action = null, subjectType = null, subjectId = null } = {}) {
  const size = Math.min(Math.max(Number(limit) || 50, 1), 100);
  const result = await db.query(
    `SELECT l.id, l.action, l.admin_id, a.name AS admin_name, l.target_user_id, l.subject_type, l.subject_id, l.metadata, l.created_at
     FROM admin_audit_log l LEFT JOIN users a ON a.id = l.admin_id
     WHERE ($1::bigint IS NULL OR l.id < $1) AND ($2::uuid IS NULL OR l.target_user_id = $2) AND ($3::text IS NULL OR l.action = $3)
       AND ($5::text IS NULL OR l.subject_type = $5) AND ($6::text IS NULL OR l.subject_id = $6)
     ORDER BY l.id DESC LIMIT $4`,
    [before, targetUserId, action, size + 1, subjectType, subjectId === null ? null : String(subjectId)]
  );
  const rows = result.rows.slice(0, size);
  return { entries: rows, nextBefore: result.rows.length > size ? rows.at(-1).id : null };
}
