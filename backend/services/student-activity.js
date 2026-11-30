// =====================================================
// ADMIN « Activité de l'étudiant » — recent activity timeline for one student (admin only).
// Read-only: built from data the platform already stores (no new table). Each source is skipped when its table
// does not exist yet. Never returns Bugi message text, payment receipts or contact data of other people.
// =====================================================
const LIMIT = 30;
const CLASS_LABELS = { "1ere": "1ère année", "2eme": "2ème année", "3eme": "3ème année", bac: "Bac" };
const BRANCH_LABELS = { lettres: "Lettres", mathematiques: "Mathématiques", informatique: "Informatique", sciences: "Sciences",
  technique: "Technique", economie: "Économie" };
const academicLabel = (year, branch) => {
  const label = CLASS_LABELS[year] || "";
  const section = year !== "1ere" ? BRANCH_LABELS[branch] : "";
  return label && section ? label.replace(" année", "") + " " + section : label || section || "—";
};

let present = null;
async function presentTables(db) {
  if (present) return present;
  const { rows } = await db.query(
    `SELECT name FROM unnest($1::text[]) AS t(name) WHERE to_regclass(t.name) IS NOT NULL`,
    [["refresh_tokens", "bugi_messages", "academic_change_requests", "course_modules"]]);
  const found = new Set(rows.map(row => row.name));
  // Cache only a complete answer: a later migration may still add a table.
  if (found.size === 4) present = found;
  return found;
}

/** Summary + up to 30 most recent events, newest first. null when the student does not exist. */
export async function studentActivity(db, studentId) {
  const { rows: [student] } = await db.query(
    `SELECT id, name, email, class, branch, created_at, (to_jsonb(u)->>'last_active_at')::timestamptz AS last_active_at
     FROM users u WHERE id = $1 AND role = 'user'`, [studentId]);
  if (!student) return null;
  const tables = await presentTables(db);
  const courseOf = tables.has("course_modules")
    ? "COALESCE((SELECT c.title FROM course_modules cm JOIN courses c ON c.id = cm.course_id WHERE cm.module_id = m.id ORDER BY c.title LIMIT 1), mc.title)"
    : "mc.title";

  // Every branch returns (kind, at, title, detail); $1 is the student id.
  const sources = [
    `SELECT 'lesson' AS kind, lp.updated_at AS at, l.title AS title,
            CONCAT_WS(' · ', ${courseOf}, CASE WHEN lp.completed THEN 'Terminée' ELSE ROUND(lp.progress_percentage)::int || ' %' END) AS detail
     FROM lesson_progress lp JOIN lessons l ON l.id = lp.lesson_id JOIN modules m ON m.id = l.module_id
     LEFT JOIN courses mc ON mc.id = m.course_id WHERE lp.user_id = $1`,
    `SELECT 'course_open', e.last_accessed, c.title, 'A ouvert le cours'
     FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE e.user_id = $1 AND e.last_accessed IS NOT NULL`,
    `SELECT 'enrollment', e.enrolled_at, c.title, 'Accès au cours'
     FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE e.user_id = $1`,
    `SELECT 'payment', p.created_at, COALESCE(o.title, 'Offre'), CONCAT(p.amount, ' DT · ', p.status)
     FROM payments p LEFT JOIN offers o ON o.id = p.offer_id WHERE p.user_id = $1`,
    `SELECT 'deposit', t.created_at, 'Demande de rechargement', CONCAT(t.amount, ' DT · ', t.status)
     FROM transactions t WHERE t.user_id = $1 AND t.type = 'deposit'`,
  ];
  if (tables.has("refresh_tokens")) {
    // First token of each family = one sign-in (later tokens are silent renewals).
    sources.push(`SELECT 'login', MIN(rt.created_at), 'Connexion', NULL FROM refresh_tokens rt WHERE rt.user_id = $1 GROUP BY rt.family_id`);
  }
  if (tables.has("bugi_messages")) {
    // Grouped per hour; message text is never returned.
    sources.push(`SELECT 'bugi', MAX(b.created_at), 'Questions à Bugi', COUNT(*) || ' message(s)'
      FROM bugi_messages b WHERE b.user_id = $1 AND b.role = 'student' GROUP BY date_trunc('hour', b.created_at)`);
  }
  if (tables.has("academic_change_requests")) {
    sources.push(`SELECT 'academic_request', r.created_at, 'Demande de changement de niveau',
      CONCAT(r.requested_class, '|', COALESCE(r.requested_branch, ''), '|', r.status)
      FROM academic_change_requests r WHERE r.user_id = $1`);
  }
  const { rows } = await db.query(
    `SELECT kind, at, title, detail FROM (${sources.join(" UNION ALL ")}) events
     WHERE at IS NOT NULL ORDER BY at DESC LIMIT ${LIMIT}`, [studentId]);
  const { rows: [counts] } = await db.query(
    `SELECT (SELECT COUNT(*)::int FROM lesson_progress WHERE user_id = $1 AND completed) AS lessons_completed,
            (SELECT COUNT(*)::int FROM enrollments WHERE user_id = $1) AS courses`, [studentId]);

  const REQUEST_STATUS = { pending: "en attente", approved: "acceptée", rejected: "refusée", cancelled: "annulée" };
  return {
    student: { id: student.id, name: student.name, email: student.email, academic: academicLabel(student.class, student.branch),
      createdAt: student.created_at, lastActiveAt: student.last_active_at },
    summary: { lessonsCompleted: counts.lessons_completed, courses: counts.courses },
    events: rows.map(row => {
      if (row.kind !== "academic_request") return row;
      const [year, branch, status] = String(row.detail).split("|");
      return { ...row, detail: `${academicLabel(year, branch)} · ${REQUEST_STATUS[status] || status}` };
    }),
  };
}

export function resetStudentActivityCache() { present = null; }
