// =====================================================
// CLASS / BRANCH CHANGE REQUESTS (« Demander un changement »)
// A student asks to change users.class / users.branch; nothing changes until an admin approves.
// Approval updates the account, the request, the admin audit log and the student's notification in ONE
// transaction. Table: academic_change_requests (migration 202611300002). Until the migration is applied,
// every endpoint answers 503 and the profile page keeps the « contacte l'équipe Synta » hint.
// =====================================================
import { insertNotification } from "./notify.js";
import { recordAdminAction } from "./audit-log.js";

export const ACADEMIC_CLASSES = Object.freeze(["1ere", "2eme", "3eme", "bac"]);
export const ACADEMIC_BRANCHES = Object.freeze(["lettres", "mathematiques", "informatique", "sciences", "technique", "economie"]);
const CLASS_LABELS = { "1ere": "1ère année", "2eme": "2ème année", "3eme": "3ème année", bac: "Bac", other: "Autre" };
const BRANCH_LABELS = { lettres: "Lettres", mathematiques: "Mathématiques", informatique: "Informatique", sciences: "Sciences",
  technique: "Technique", economie: "Économie", other: "Autre" };
// Anti-spam: at most this many requests (any outcome) per student over the rolling window.
const MAX_REQUESTS = 5;
const WINDOW_DAYS = 30;
// A reviewed request stays visible on the profile for this long.
const SHOW_RESOLVED_DAYS = 14;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class AcademicRequestError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}
const fail = (status, message, code) => { throw new AcademicRequestError(status, message, code); };

/** « Bac Informatique », « 2ème Informatique »; the year alone keeps « année ». */
export function academicLabel(userClass, branch) {
  const year = CLASS_LABELS[userClass] || "";
  const section = userClass !== "1ere" ? BRANCH_LABELS[branch] : "";
  if (year && section) return year.replace(" année", "") + " " + section;
  return year || section || "Non renseigné";
}

let readiness = null;
/** True once the request table and the admin audit log exist. Cached; a negative answer is re-probed later. */
export function academicRequestsReady(db) {
  readiness ??= db.query(
    "SELECT to_regclass('academic_change_requests') IS NOT NULL AND to_regclass('admin_audit_log') IS NOT NULL AS ready"
  ).then(result => {
    const ready = result.rows[0]?.ready === true;
    if (!ready) readiness = null;
    return ready;
  }).catch(error => { readiness = null; throw error; });
  return readiness;
}
export function resetAcademicRequestsCache() { readiness = null; }

async function licenceLabels(db, rows) {
  const codes = rows.flatMap(r => [r.current_faculty_program_code, r.requested_faculty_program_code, r.live_program]).filter(Boolean);
  if (!codes.length) return;
  const result = await db.query("SELECT code, concat_ws(' — ',degree,NULLIF(track,'')) AS label FROM faculty_programs WHERE code=ANY($1::text[])", [codes]);
  const labels = new Map(result.rows.map(p => [p.code, p.label]));
  for (const row of rows) {
    row.fromLicence = labels.get(row.current_faculty_program_code);
    row.toLicence = labels.get(row.requested_faculty_program_code);
    row.liveLicence = labels.get(row.live_program);
  }
}

function view(row) {
  if (!row) return null;
  return {
    id: row.id, status: row.status,
    currentClass: row.current_class, currentBranch: row.current_branch,
    currentLabel: row.fromLicence || academicLabel(row.current_class, row.current_branch),
    requestedClass: row.requested_class, requestedBranch: row.requested_branch,
    requestedLabel: row.toLicence || academicLabel(row.requested_class, row.requested_branch),
    message: row.message, adminNote: row.status === "rejected" ? row.admin_note : null,
    createdAt: row.created_at, resolvedAt: row.resolved_at,
  };
}

/** Student view: current account values, the open request (if any) and the latest recent decision. */
export async function getStudentAcademicState(db, userId) {
  const { rows: [account] } = await db.query("SELECT class, branch FROM users WHERE id = $1", [userId]);
  if (!account) fail(404, "Compte introuvable.", "NOT_FOUND");
  const { rows } = await db.query(
    `SELECT * FROM academic_change_requests
     WHERE user_id = $1 AND (status = 'pending' OR (status IN ('approved', 'rejected') AND resolved_at > NOW() - make_interval(days => $2)))
     ORDER BY created_at DESC LIMIT 2`, [userId, SHOW_RESOLVED_DAYS]);
  await licenceLabels(db, rows);
  return {
    current: { userClass: account.class || "", branch: account.branch || "", label: academicLabel(account.class, account.branch) },
    pending: view(rows.find(row => row.status === "pending")),
    latest: view(rows.find(row => row.status !== "pending")),
    options: { classes: ACADEMIC_CLASSES, branches: ACADEMIC_BRANCHES },
  };
}

function validate(body) {
  const requestedClass = typeof body?.requestedClass === "string" ? body.requestedClass.trim() : "";
  const rawBranch = typeof body?.requestedBranch === "string" ? body.requestedBranch.trim() : "";
  const message = typeof body?.message === "string" ? body.message.trim().replace(/\s+\n/g, "\n") : "";
  if (body?.requestedLicence != null) {
    if (requestedClass || rawBranch || typeof body.requestedLicence !== 'string' || !/^[a-z0-9-]{1,64}$/.test(body.requestedLicence))
      fail(400, "Choisis une licence valide.", "INVALID_LICENCE");
    if (message.length > 500) fail(400, "Message trop long.", "MESSAGE_TOO_LONG");
    return { licence: body.requestedLicence, message: message || null };
  }
  if (!ACADEMIC_CLASSES.includes(requestedClass)) fail(400, "Choisis un niveau scolaire valide.", "INVALID_CLASS");
  const requestedBranch = requestedClass === "1ere" ? null : rawBranch;
  if (requestedClass !== "1ere" && !ACADEMIC_BRANCHES.includes(requestedBranch)) fail(400, "Choisis une branche valide.", "INVALID_BRANCH");
  if (message.length > 500) fail(400, "Le message ne doit pas dépasser 500 caractères.", "MESSAGE_TOO_LONG");
  return { requestedClass, requestedBranch, message: message || null };
}

async function transaction(pool, work) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/** Creates the student's request. Identity comes from the session only. */
export async function createAcademicRequest(pool, userId, body) {
  const input = validate(body);
  try {
    return await transaction(pool, async client => {
      // Serializes concurrent submissions of the same student.
      const { rows: [account] } = await client.query("SELECT class, branch, role, faculty_program_code FROM users WHERE id = $1 FOR UPDATE", [userId]);
      if (!account || account.role !== "user") fail(404, "Compte introuvable.", "NOT_FOUND");
      if (input.licence) {
        if (!account.faculty_program_code || input.licence === account.faculty_program_code)
          fail(400, "Choisis une autre licence.", "INVALID_LICENCE");
        const target = await client.query("SELECT code FROM faculty_programs WHERE code=$1 AND active FOR SHARE", [input.licence]);
        if (!target.rowCount) fail(400, "Licence indisponible.", "INVALID_LICENCE");
      }
      const sameBranch = (input.requestedBranch || "") === (input.requestedClass === "1ere" ? "" : (account.branch || ""));
      if (account.class === input.requestedClass && sameBranch) {
        fail(400, "C’est déjà ton niveau et ta branche actuels.", "UNCHANGED");
      }
      const { rows: [{ pending, recent }] } = await client.query(
        `SELECT COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
                COUNT(*) FILTER (WHERE created_at > NOW() - make_interval(days => $2))::int AS recent
         FROM academic_change_requests WHERE user_id = $1`, [userId, WINDOW_DAYS]);
      if (pending) fail(409, "Tu as déjà une demande en attente. Annule-la pour en envoyer une autre.", "ALREADY_PENDING");
      if (recent >= MAX_REQUESTS) fail(429, "Trop de demandes ce mois-ci. Contacte l’équipe Synta.", "TOO_MANY_REQUESTS");
      if (input.licence) {
        const { rows } = await client.query(
          `INSERT INTO academic_change_requests (user_id,current_class,current_branch,current_faculty_program_code,requested_faculty_program_code,message)
           VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
          [userId,account.class,account.branch,account.faculty_program_code,input.licence,input.message]);
        await licenceLabels(client, rows);
        return view(rows[0]);
      }
      const { rows: [row] } = await client.query(
        `INSERT INTO academic_change_requests (user_id, current_class, current_branch, requested_class, requested_branch, message)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [userId, account.class || null, account.branch || null, input.requestedClass, input.requestedBranch, input.message]);
      return view(row);
    });
  } catch (error) {
    if (error.code === "23505") fail(409, "Tu as déjà une demande en attente. Annule-la pour en envoyer une autre.", "ALREADY_PENDING");
    throw error;
  }
}

/** The student withdraws their own open request. */
export async function cancelAcademicRequest(db, userId) {
  const { rows: [row] } = await db.query(
    `UPDATE academic_change_requests SET status = 'cancelled', resolved_at = NOW()
     WHERE user_id = $1 AND status = 'pending' RETURNING *`, [userId]);
  if (!row) fail(409, "Aucune demande en attente à annuler.", "NOT_PENDING");
  await licenceLabels(db, [row]);
  return view(row);
}

/** Admin queue. status: pending (default, oldest first) or history (newest first). */
export async function listAcademicRequests(db, { status = "pending", limit = 50 } = {}) {
  const size = Math.min(Math.max(Number(limit) || 50, 1), 100);
  const history = status === "history";
  const { rows } = await db.query(
    `SELECT r.*, u.name AS student_name, u.email AS student_email, u.class AS live_class, u.branch AS live_branch, u.faculty_program_code AS live_program,
            a.name AS reviewer_name
     FROM academic_change_requests r
     JOIN users u ON u.id = r.user_id
     LEFT JOIN users a ON a.id = r.reviewed_by
     WHERE ${history ? "r.status <> 'pending'" : "r.status = 'pending'"}
     ORDER BY ${history ? "COALESCE(r.resolved_at, r.created_at) DESC, r.id DESC" : "r.created_at ASC, r.id ASC"}
     LIMIT $1`, [size]);
  await licenceLabels(db, rows);
  const { rows: [{ count }] } = await db.query("SELECT COUNT(*)::int AS count FROM academic_change_requests WHERE status = 'pending'");
  return {
    pendingCount: count,
    requests: rows.map(row => ({
      ...view(row), adminNote: row.admin_note,
      student: { id: row.user_id, name: row.student_name, email: row.student_email,
        currentLabel: row.liveLicence || academicLabel(row.live_class, row.live_branch) },
      reviewerName: row.reviewer_name,
    })),
  };
}

/** Admin decision. approve → account updated + student notified; reject → student notified with the optional note. */
export async function reviewAcademicRequest(pool, adminId, requestId, body) {
  if (!UUID.test(String(requestId))) fail(400, "Demande invalide.", "INVALID_ID");
  const decision = body?.decision;
  if (decision !== "approve" && decision !== "reject") fail(400, "Décision invalide.", "INVALID_DECISION");
  const note = typeof body?.note === "string" ? body.note.trim() : "";
  if (note.length > 500) fail(400, "La note ne doit pas dépasser 500 caractères.", "NOTE_TOO_LONG");
  return transaction(pool, async client => {
    const { rows: [request] } = await client.query("SELECT * FROM academic_change_requests WHERE id = $1 FOR UPDATE", [requestId]);
    if (!request) fail(404, "Demande introuvable.", "NOT_FOUND");
    if (request.status !== "pending") fail(409, "Cette demande a déjà été traitée ou annulée.", "NOT_PENDING");
    const { rows: [student] } = await client.query("SELECT id, class, branch, faculty_program_code FROM users WHERE id = $1 FOR UPDATE", [request.user_id]);
    if (!student) fail(404, "Étudiant introuvable.", "NOT_FOUND");
    const approved = decision === "approve";
    // First-year requests have no specialisation. Store the same common-core value as registration.
    const targetBranch = approved && request.requested_class === "1ere" ? "other" : request.requested_branch;
    const licence = request.requested_faculty_program_code;
    if (approved && licence) {
      if (student.faculty_program_code !== request.current_faculty_program_code)
        fail(409, "La licence a changé depuis la demande.", "STALE_LICENCE");
      const target = await client.query("SELECT code FROM faculty_programs WHERE code=$1 AND active FOR SHARE", [licence]);
      if (!target.rowCount) fail(409, "Licence indisponible.", "INVALID_LICENCE");
      await client.query("UPDATE users SET faculty_program_code=$2 WHERE id=$1", [student.id, licence]);
    } else if (approved) {
      await client.query("UPDATE users SET class = $2, branch = $3, faculty_program_code = NULL WHERE id = $1",
        [student.id, request.requested_class, targetBranch]);
    }
    const { rows: [row] } = await client.query(
      `UPDATE academic_change_requests SET status = $2, admin_note = $3, reviewed_by = $4, resolved_at = NOW()
       WHERE id = $1 RETURNING *`, [requestId, approved ? "approved" : "rejected", note || null, adminId]);
    await licenceLabels(client, [row]);
    const label = row.toLicence || academicLabel(request.requested_class, request.requested_branch);
    await insertNotification(client, approved
      ? { userId: student.id, type: "info", link: "/app/profile",
          title: licence ? "Changement de licence accepté" : "Changement de niveau accepté", message: `Ton profil indique maintenant : ${label}.` }
      : { userId: student.id, type: "info", link: "/app/profile",
          title: "Demande de changement refusée",
          message: note ? `Ta demande (${label}) n’a pas été acceptée : ${note}` : `Ta demande (${label}) n’a pas été acceptée. Contacte l’équipe Synta pour en savoir plus.` });
    await recordAdminAction(client, {
      adminId, action: approved ? "academic_request.approve" : "academic_request.reject", targetUserId: student.id,
      subjectType: "academic_change_request", subjectId: requestId,
      metadata: licence ? { from_licence: request.current_faculty_program_code, to_licence: licence } : { from_class: student.class, from_branch: student.branch, to_class: request.requested_class, to_branch: targetBranch },
    });
    return view(row);
  });
}
