// =====================================================
// STAFF (« Équipe ») — employee accounts with a limited job.
// An employee is a users row with role = 'staff'; staff_members (migration 202612280002) holds the job and the classes
// they follow. A job is only a list of permissions: anything not listed is refused. To add a job later (finance…),
// add it here, then add routes that ask for its permission.
// Nothing here changes a student: the only write is a new call note.
// =====================================================
import { matchesOfferTarget, offerEntitlement } from "../utils/offerAccess.js";

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const STAFF_JOBS = {
  sales_calls: { label: "Appels", permissions: ["students.read", "notes.add"] },
};
export const STAFF_CLASSES = ["bac", "3eme", "2eme", "1ere", "other", "faculty"];
const BRANCHES = ["lettres", "mathematiques", "informatique", "sciences", "technique", "economie", "other"];
export const CALL_RESULTS = { interested: "Intéressé", callback: "À rappeler", no_answer: "Pas de réponse", not_interested: "Pas intéressé" };
export const STUDENTS_PAGE = 25;
const CALLBACK_MAX_DAYS = 180;

let ready = false;
/** True once staff_members exists (a negative answer is checked again next time). */
export async function staffReady(db) {
  if (!ready) ready = (await db.query("SELECT to_regclass('staff_members') IS NOT NULL AS ready")).rows[0].ready === true;
  return ready;
}

/** Current, active employee account with its job, read from the database on every request; otherwise null. */
export async function staffMember(db, userId) {
  if (!UUID.test(userId || "")) return null;
  const { rows: [row] } = await db.query(
    `SELECT u.id, u.name, s.job, s.classes FROM users u JOIN staff_members s ON s.user_id = u.id
     WHERE u.id = $1 AND u.role = 'staff' AND to_jsonb(u)->>'deactivated_at' IS NULL`, [userId]);
  return row || null;
}
export const staffCan = (member, permission) =>
  Boolean(member && Object.hasOwn(STAFF_JOBS, member.job) && STAFF_JOBS[member.job].permissions.includes(permission));

const TODAY = "(NOW() AT TIME ZONE 'Africa/Tunis')::date";
// A faculty student is stored with class 'other' and a programme code.
const CLASS = "(CASE WHEN u.faculty_program_code IS NOT NULL THEN 'faculty' ELSE u.class END)";
// $1 = the employee's classes; empty = every class. Used by every student query of this file.
const VISIBLE = `u.role = 'user' AND to_jsonb(u)->>'deactivated_at' IS NULL AND (cardinality($1::text[]) = 0 OR ${CLASS} = ANY($1::text[]))`;
const OWNED = `COALESCE((SELECT json_agg(o.title ORDER BY o.title) FROM offers o WHERE ${offerEntitlement("u.id", "o.id")}), '[]'::json)`;
const LICENCE = "(SELECT concat_ws(' — ', degree, NULLIF(track, '')) FROM faculty_programs WHERE code = u.faculty_program_code)";
const LAST_SEEN = "GREATEST((to_jsonb(u)->>'last_active_at')::timestamptz, u.created_at)";
// The last call decides the status and the day to call back; a simple note without result does not erase it.
const LAST_CALL = `LEFT JOIN LATERAL (SELECT n.result, n.callback_on FROM student_call_notes n
  WHERE n.student_id = u.id AND n.result IS NOT NULL ORDER BY n.created_at DESC, n.id DESC LIMIT 1) call ON TRUE`;
const DUE = `COALESCE(call.callback_on <= ${TODAY}, FALSE)`;
const STATUS = {
  due: DUE,
  never: "NOT EXISTS (SELECT 1 FROM student_call_notes n WHERE n.student_id = u.id)",
  ...Object.fromEntries(Object.keys(CALL_RESULTS).map(result => [result, `call.result = '${result}'`])),
};

/** Students this employee follows, those to call back first; null when a filter is invalid. */
export async function staffStudents(db, member, { search = "", className = "", branch = "", offer = "", status = "", page = 1 } = {}) {
  if ((className && !STAFF_CLASSES.includes(className)) || (branch && !BRANCHES.includes(branch))
    || (offer && !["with", "without"].includes(offer)) || (status && !Object.hasOwn(STATUS, status))) return null;
  const params = [member.classes];
  const add = value => "$" + params.push(value);
  let where = VISIBLE;
  if (className) where += ` AND ${CLASS} = ${add(className)}`;
  if (branch) where += ` AND u.branch = ${add(branch)}`;
  if (offer) where += ` AND ${offer === "without" ? "NOT " : ""}EXISTS (SELECT 1 FROM offers o WHERE ${offerEntitlement("u.id", "o.id")})`;
  const term = String(search).trim().replace(/\s+/g, " ").slice(0, 100);
  if (term) {
    const text = add(term);
    let match = `strpos(lower(u.name), lower(${text})) > 0 OR strpos(lower(u.email), lower(${text})) > 0`;
    if (/^\+?[\d ().-]+$/.test(term) && /\d/.test(term)) {
      match += ` OR strpos(regexp_replace(u.phone, '[^0-9]', '', 'g'), ${add(term.replace(/\D/g, "").replace(/^(?:00)?216(?=\d{8}$)/, ""))}) > 0`;
    }
    where += ` AND (${match})`;
  }
  // The « à rappeler » number follows the other filters, so it always matches what the button will show.
  const { rows: [counts] } = await db.query(
    `SELECT COUNT(*) FILTER (WHERE ${status ? STATUS[status] : "TRUE"})::int AS total, COUNT(*) FILTER (WHERE ${DUE})::int AS due
     FROM users u ${LAST_CALL} WHERE ${where}`, params);
  const offset = (Math.min(Math.max(parseInt(page, 10) || 1, 1), 10000) - 1) * STUDENTS_PAGE;
  const { rows } = await db.query(
    `SELECT u.id, u.name, u.phone, u.email, ${CLASS} AS class, u.branch, ${LICENCE} AS licence, u.created_at, ${LAST_SEEN} AS last_active_at, ${OWNED} AS offers,
       call.result, to_char(call.callback_on, 'YYYY-MM-DD') AS callback_on, ${DUE} AS due,
       (SELECT json_build_object('note', left(n.note, 160), 'created_at', n.created_at, 'author', a.name)
        FROM student_call_notes n LEFT JOIN users a ON a.id = n.author_id
        WHERE n.student_id = u.id ORDER BY n.created_at DESC, n.id DESC LIMIT 1) AS last_note
     FROM users u ${LAST_CALL} WHERE ${where} ${status ? "AND " + STATUS[status] : ""}
     ORDER BY ${DUE} DESC, CASE WHEN ${DUE} THEN call.callback_on END, u.created_at DESC, u.id
     LIMIT ${STUDENTS_PAGE} OFFSET ${add(offset)}`, params);
  return { students: rows, total: counts.total, due: counts.due, pages: Math.max(Math.ceil(counts.total / STUDENTS_PAGE), 1) };
}

/** One student with the offers of their class and every note; null when this employee does not follow them. */
export async function staffStudent(db, member, studentId) {
  if (!UUID.test(studentId || "")) return null;
  const { rows: [row] } = await db.query(
    `SELECT u.id, u.name, u.phone, u.email, u.class, u.branch, u.faculty_program_code, ${LICENCE} AS licence, u.created_at,
       ${LAST_SEEN} AS last_active_at
     FROM users u WHERE ${VISIBLE} AND u.id = $2`, [member.classes, studentId]);
  if (!row) return null;
  const [offers, notes] = await Promise.all([
    // Same rule as the student's own « Offres » page, plus the offers they already own.
    db.query(
      `SELECT o.id, o.title, o.description, o.fixed_price AS price, o.access_mode, o.target_classes, o.target_branches,
         ${offerEntitlement("$1::uuid", "o.id")} AS owned,
         o.is_active AND (o.valid_from IS NULL OR o.valid_from <= NOW()) AND (o.valid_until IS NULL OR o.valid_until > NOW()) AS on_sale,
         ARRAY(SELECT c.title FROM offer_courses oc JOIN courses c ON c.id = oc.course_id
               WHERE oc.offer_id = o.id AND c.is_published ORDER BY c.title) AS courses
       FROM offers o ORDER BY o.fixed_price, o.created_at DESC`, [studentId]),
    studentNotes(db, studentId),
  ]);
  const { faculty_program_code: faculty, ...student } = row;
  return {
    student: { ...student, class: faculty ? "faculty" : row.class },
    offers: offers.rows.filter(offer => offer.owned || (offer.on_sale && matchesOfferTarget(offer, row)))
      .map(({ id, title, description, price, access_mode, owned, courses }) => ({ id, title, description, price, access_mode, owned, courses })),
    notes,
  };
}

async function studentNotes(db, studentId) {
  return (await db.query(
    `SELECT n.id, n.note, n.result, to_char(n.callback_on, 'YYYY-MM-DD') AS callback_on, n.created_at, a.name AS author
     FROM student_call_notes n LEFT JOIN users a ON a.id = n.author_id
     WHERE n.student_id = $1 ORDER BY n.created_at DESC, n.id DESC LIMIT 200`, [studentId])).rows;
}

/** Checks a new note: { note, result, callbackOn } or { error }. A result alone is enough: its name becomes the note. */
export function cleanCallNote(body, maxLength) {
  const text = typeof body?.note === "string" ? body.note.trim() : "";
  const result = body?.result || null;
  if (result !== null && (typeof result !== "string" || !Object.hasOwn(CALL_RESULTS, result))) return { error: "Résultat d’appel invalide." };
  if (!text && !result) return { error: "Choisissez le résultat de l’appel ou écrivez une note." };
  if (text.length > maxLength) return { error: `La note ne peut pas dépasser ${maxLength} caractères.` };
  if (result !== "callback") return { note: text || CALL_RESULTS[result], result, callbackOn: null };
  const day = body.callbackOn;
  const valid = typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(day)) && new Date(day).toISOString().startsWith(day);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Tunis" });
  const latest = new Date(Date.parse(today) + CALLBACK_MAX_DAYS * 86400000).toISOString().slice(0, 10);
  if (!valid || day < today || day > latest) return { error: "Choisissez le jour du rappel, à partir d’aujourd’hui (6 mois maximum)." };
  return { note: text || CALL_RESULTS.callback, result, callbackOn: day };
}

/** Adds a note signed by this employee; false when they do not follow this student. There is no edit and no delete. */
export async function addStaffNote(db, member, studentId, { note, result, callbackOn }) {
  if (!UUID.test(studentId || "")) return false;
  return (await db.query(
    `INSERT INTO student_call_notes(student_id, author_id, note, result, callback_on)
     SELECT u.id, $3, $4, $5, $6 FROM users u WHERE ${VISIBLE} AND u.id = $2`,
    [member.classes, studentId, member.id, note, result, callbackOn])).rowCount === 1;
}

/** For the admin: calls of the last 30 days per employee, and how many of the students they called bought afterwards. */
export async function staffResults(db) {
  const { rows } = await db.query(
    `WITH calls AS (
       SELECT n.author_id, n.student_id, n.result, n.created_at FROM student_call_notes n JOIN staff_members s ON s.user_id = n.author_id
       WHERE n.result IS NOT NULL AND n.created_at > NOW() - INTERVAL '30 days'
     ), first_calls AS (
       SELECT author_id, student_id, MIN(created_at) AS at FROM calls GROUP BY author_id, student_id
     ), bought AS (
       SELECT f.author_id, COUNT(*)::int AS buyers FROM first_calls f
       WHERE EXISTS (SELECT 1 FROM payments p WHERE p.user_id = f.student_id AND p.offer_id IS NOT NULL AND p.created_at > f.at
           AND p.status IN ('wallet_completed','admin_authorized','timed_wallet_completed','timed_admin_authorized'))
         OR EXISTS (SELECT 1 FROM offer_upgrade_confirmations x WHERE x.user_id = f.student_id AND x.confirmed_at > f.at)
       GROUP BY f.author_id
     )
     SELECT c.author_id AS id, COUNT(*)::int AS calls, COUNT(DISTINCT c.student_id)::int AS students,
       COUNT(*) FILTER (WHERE (c.created_at AT TIME ZONE 'Africa/Tunis')::date = ${TODAY})::int AS today,
       ${Object.keys(CALL_RESULTS).map(result => `COUNT(*) FILTER (WHERE c.result = '${result}')::int AS ${result}`).join(", ")},
       COALESCE(MAX(b.buyers), 0) AS buyers
     FROM calls c LEFT JOIN bought b ON b.author_id = c.author_id GROUP BY c.author_id`);
  return new Map(rows.map(({ id, ...results }) => [id, results]));
}

/** For the admin: the latest notes written by the team. */
export async function staffNotes(db) {
  return (await db.query(
    `SELECT n.id, n.note, n.result, to_char(n.callback_on, 'YYYY-MM-DD') AS callback_on, n.created_at, a.name AS author, u.name AS student
     FROM student_call_notes n JOIN users a ON a.id = n.author_id AND a.role = 'staff' JOIN users u ON u.id = n.student_id
     ORDER BY n.created_at DESC, n.id DESC LIMIT 20`)).rows;
}
