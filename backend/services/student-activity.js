// =====================================================
// ADMIN « Activité de l'étudiant » — recent activity timeline for one student (admin only).
// Read-only: built from data the platform already stores (no new table). Each source is skipped when its table
// does not exist yet. Never returns Bugi message text, payment receipts or contact data of other people.
// =====================================================
import { liveSessionAccess } from "../utils/offerAccess.js";

const LIMIT = 30;
const CLASS_LABELS = { "1ere": "1ère année", "2eme": "2ème année", "3eme": "3ème année", bac: "Bac" };
const BRANCH_LABELS = { lettres: "Lettres", mathematiques: "Mathématiques", informatique: "Informatique", sciences: "Sciences",
  technique: "Technique", economie: "Économie" };
const academicLabel = (year, branch) => {
  const label = CLASS_LABELS[year] || "";
  const section = year !== "1ere" ? BRANCH_LABELS[branch] : "";
  return label && section ? label.replace(" année", "") + " " + section : label || section || "—";
};

const OPTIONAL_TABLES = ["refresh_tokens", "bugi_messages", "academic_change_requests", "course_modules",
  "live_session_activity", "schema_migrations"];
const LIVE_ACTIVITY_MIGRATION = "202612060001_live_session_activity.sql";
const RECENT_LIVES = 5;

let present = null;
async function presentTables(db) {
  if (present) return present;
  const { rows } = await db.query(
    `SELECT name FROM unnest($1::text[]) AS t(name) WHERE to_regclass(t.name) IS NOT NULL`, [OPTIONAL_TABLES]);
  const found = new Set(rows.map(row => row.name));
  // Cache only a complete answer: a later migration may still add a table.
  if (found.size === OPTIONAL_TABLES.length) present = found;
  return found;
}

/**
 * Last lives the student could attend (already started, Zoom link, not cancelled), newest first, with whether they
 * joined through Synta and opened the replay. joined is null for lives that ended before join tracking existed.
 */
async function recentLives(db, studentId, tables) {
  const tracked = tables.has("live_session_activity");
  const trackingSince = tracked && tables.has("schema_migrations")
    ? (await db.query("SELECT applied_at FROM schema_migrations WHERE filename = $1", [LIVE_ACTIVITY_MIGRATION])).rows[0]?.applied_at || null
    : null;
  const { rows } = await db.query(
    `SELECT ls.id, ls.title, ls.scheduled_at, ls.duration_minutes, c.title AS course_title,
            ${tracked ? "j.first_at AS joined_at, r.last_at AS replay_at" : "NULL::timestamptz AS joined_at, NULL::timestamptz AS replay_at"}
     FROM live_sessions ls LEFT JOIN courses c ON c.id = ls.course_id
     ${tracked ? `LEFT JOIN live_session_activity j ON j.live_session_id = ls.id AND j.user_id = $1 AND j.kind = 'join'
     LEFT JOIN live_session_activity r ON r.live_session_id = ls.id AND r.user_id = $1 AND r.kind = 'replay'` : ""}
     WHERE ls.zoom_join_url IS NOT NULL AND ls.scheduled_at <= NOW() AND ${liveSessionAccess("$1")}
     ORDER BY ls.scheduled_at DESC LIMIT ${RECENT_LIVES}`, [studentId]);
  return rows.map(row => {
    const endsAt = new Date(new Date(row.scheduled_at).getTime() + Number(row.duration_minutes || 60) * 60000);
    const known = tracked && (!trackingSince || endsAt > new Date(trackingSince));
    return { id: row.id, title: row.title, course: row.course_title, scheduledAt: row.scheduled_at,
      inProgress: endsAt > new Date(), joined: row.joined_at ? true : known ? false : null, joinedAt: row.joined_at,
      replayWatchedAt: row.replay_at };
  });
}

/** Summary + up to 30 most recent events, newest first. null when the student does not exist. */
export async function studentActivity(db, studentId) {
  const { rows: [student] } = await db.query(
    `SELECT id, name, email, class, branch, created_at, email_verified, google_id IS NOT NULL AS google_account,
            (to_jsonb(u)->>'last_active_at')::timestamptz AS last_active_at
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
    `SELECT 'signup', u.created_at, 'Inscription', CASE WHEN u.email_verified THEN 'E-mail confirmé' ELSE 'E-mail non confirmé' END
     FROM users u WHERE u.id = $1`,
  ];
  if (tables.has("live_session_activity")) {
    // Live joined through Synta (redirect to Zoom) / replay started; repeated opens are summarised in one row.
    sources.push(`SELECT CASE a.kind WHEN 'join' THEN 'live_join' ELSE 'replay' END, a.last_at, ls.title,
      CONCAT_WS(' · ', c.title, 'Séance du ' || to_char(ls.scheduled_at AT TIME ZONE 'Africa/Tunis', 'DD/MM/YYYY HH24:MI'),
        CASE WHEN a.open_count > 1 THEN a.open_count || ' fois' END)
      FROM live_session_activity a JOIN live_sessions ls ON ls.id = a.live_session_id LEFT JOIN courses c ON c.id = ls.course_id
      WHERE a.user_id = $1`);
  }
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
      createdAt: student.created_at, lastActiveAt: student.last_active_at, emailVerified: student.email_verified === true,
      googleAccount: student.google_account === true },
    summary: { lessonsCompleted: counts.lessons_completed, courses: counts.courses },
    liveTracking: tables.has("live_session_activity"),
    recentLives: await recentLives(db, studentId, tables),
    events: rows.map(row => {
      if (row.kind !== "academic_request") return row;
      const [year, branch, status] = String(row.detail).split("|");
      return { ...row, detail: `${academicLabel(year, branch)} · ${REQUEST_STATUS[status] || status}` };
    }),
  };
}

export function resetStudentActivityCache() { present = null; }
