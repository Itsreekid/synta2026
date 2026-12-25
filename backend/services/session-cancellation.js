// =====================================================
// SESSION CANCELLED — tells the students who had access
// 1. prepareCancellation(): inside the cancelling transaction, BEFORE the status changes (a cancelled session
//    gives access to nobody). Adds one platform notification per student and returns who to e-mail.
// 2. sendCancellationEmails(): after COMMIT. Never throws: a mail outage cannot undo a cancellation.
// Finished sessions are ignored, so hiding an old replay never writes to students.
// E-mails go to confirmed addresses only, and only in production (local work and tests never e-mail students).
// =====================================================
import crypto from "node:crypto";
import { buildSessionCancelledEmail, sendEmailBatch, sessionMoment } from "./email.js";

export const CANCEL_NOTE_MAX = 500;
const BATCH = 100; // Resend limit per call

let sender = null;
/** Tests only: replaces Resend and lifts the production guard. */
export function setCancellationEmailSender(send) { sender = send; }

export async function prepareCancellation(client, sessionIds, accessPredicate, note = "") {
  const { rows: students } = await client.query(
    `SELECT u.id, u.name, u.email, u.email_verified,
            json_agg(json_build_object('title', ls.title, 'scheduled_at', ls.scheduled_at, 'duration_minutes', ls.duration_minutes)
                     ORDER BY ls.scheduled_at) AS sessions
     FROM live_sessions ls JOIN users u ON ${accessPredicate("u.id")}
     WHERE ls.id = ANY($1::uuid[]) AND ls.status IN ('scheduled','live')
       AND ls.scheduled_at + ls.duration_minutes * INTERVAL '1 minute' > NOW()
       AND u.role = 'user' AND to_jsonb(u)->>'deactivated_at' IS NULL
     GROUP BY u.id ORDER BY u.id`, [sessionIds]);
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
export async function sendCancellationEmails({ sessionIds, students, note }) {
  const result = { emailed: 0, emailFailed: 0 };
  if (!sender && process.env.NODE_ENV !== "production") return result;
  const confirmed = students.filter(student => student.email_verified);
  for (let index = 0; index < confirmed.length; index += BATCH) {
    const group = confirmed.slice(index, index + BATCH);
    try {
      const messages = group.map(({ name, email, sessions }) => ({ to: email, ...buildSessionCancelledEmail({ name, sessions, note }) }));
      const key = crypto.createHash("sha256").update(JSON.stringify(["cancelled", sessionIds, messages])).digest("hex");
      const { refused } = await (sender || sendEmailBatch)(messages, key);
      result.emailed += group.length - refused;
      result.emailFailed += refused;
    } catch (error) {
      result.emailFailed += confirmed.length - index;
      console.error("[session-cancelled] E-mails stopped:", error.code || error.name);
      break;
    }
  }
  return result;
}
