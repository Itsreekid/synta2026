// =====================================================
// SESSION CANCELLED OR POSTPONED — tells the students who have access
// Postponed: the route writes its own notification; sessionStudents() then sendRescheduleEmails() after COMMIT.
// Cancelled:
// 1. prepareCancellation(): inside the cancelling transaction, BEFORE the status changes (a cancelled session
//    gives access to nobody). Adds one platform notification per student and returns who to e-mail.
// 2. sendCancellationEmails(): after COMMIT. Never throws: a mail outage cannot undo the change.
// Finished sessions are ignored, so hiding an old replay never writes to students.
// E-mails go to confirmed addresses only, and only in production (local work and tests never e-mail students).
// =====================================================
import crypto from "node:crypto";
import { buildSessionCancelledEmail, buildSessionPostponedEmail, sendEmailBatch, sessionMoment } from "./email.js";

export const CANCEL_NOTE_MAX = 500;
const BATCH = 100; // Resend limit per call

let sender = null;
/** Tests only: replaces Resend and lifts the production guard. */
export function setSessionEmailSender(send) { sender = send; }

/** Active students who can open these unfinished sessions, each with their own list of them. */
export async function sessionStudents(client, sessionIds, accessPredicate) {
  const { rows } = await client.query(
    `SELECT u.id, u.name, u.email, u.email_verified,
            json_agg(json_build_object('title', ls.title, 'scheduled_at', ls.scheduled_at, 'duration_minutes', ls.duration_minutes)
                     ORDER BY ls.scheduled_at) AS sessions
     FROM live_sessions ls JOIN users u ON ${accessPredicate("u.id")}
     WHERE ls.id = ANY($1::uuid[]) AND ls.status IN ('scheduled','live')
       AND ls.scheduled_at + ls.duration_minutes * INTERVAL '1 minute' > NOW()
       AND u.role = 'user' AND to_jsonb(u)->>'deactivated_at' IS NULL
     GROUP BY u.id ORDER BY u.id`, [sessionIds]);
  return rows;
}

export async function prepareCancellation(client, sessionIds, accessPredicate, note = "") {
  const students = await sessionStudents(client, sessionIds, accessPredicate);
  if (students.length) {
    const extra = note.trim() ? " " + note.trim() : "";
    await client.query(
      `INSERT INTO notifications(user_id,title,message,type,link)
       SELECT t.user_id, t.title, t.message, 'info', '/app/calendar'
       FROM unnest($1::uuid[], $2::text[], $3::text[]) AS t(user_id, title, message)`,
      [students.map(student => student.id),
        students.map(student => student.sessions.length > 1 ? "Séances annulées" : "Séance annulée"),
        students.map(({ sessions }) => (sessions.length > 1
          ? `${sessions.length} séances sont annulées, à partir du ${sessionMoment(sessions[0])}.`
          : `La séance « ${sessions[0].title} » du ${sessionMoment(sessions[0])} est annulée.`) + extra)]);
  }
  return { sessionIds, students, note };
}

/** @returns {Promise<{ emailed: number, emailFailed: number }>} */
export const sendCancellationEmails = ({ sessionIds, students, note }) =>
  deliver(students, ({ name, sessions }) => buildSessionCancelledEmail({ name, sessions, note }), ["cancelled", sessionIds]);

/**
 * @param change { session: { id, title, duration_minutes }, from, to, students } — students from sessionStudents()
 * @returns {Promise<{ emailed: number, emailFailed: number }>}
 */
export const sendRescheduleEmails = ({ session, from, to, students }) =>
  // The time is part of the key: moving a session back and forth is a new change each time, never a repeat.
  deliver(students, ({ name }) => buildSessionPostponedEmail({ name, session, from, to }), ["postponed", session.id, Date.now()]);

async function deliver(students, build, change) {
  const result = { emailed: 0, emailFailed: 0 };
  if (!sender && process.env.NODE_ENV !== "production") return result;
  const confirmed = students.filter(student => student.email_verified);
  for (let index = 0; index < confirmed.length; index += BATCH) {
    const group = confirmed.slice(index, index + BATCH);
    try {
      const messages = group.map(student => ({ to: student.email, ...build(student) }));
      const key = crypto.createHash("sha256").update(JSON.stringify([...change, messages])).digest("hex");
      const { refused } = await (sender || sendEmailBatch)(messages, key);
      result.emailed += group.length - refused;
      result.emailFailed += refused;
    } catch (error) {
      result.emailFailed += confirmed.length - index;
      console.error("[session-changes] E-mails stopped:", error.code || error.name);
      break;
    }
  }
  return result;
}
