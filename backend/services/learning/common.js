// =====================================================
// LEARNING ENGINE — shared service helpers (errors, transactions, audience and access SQL)
// =====================================================
import { enrollmentAccess } from "../../utils/offerAccess.js";
import { AUDIENCE_CLASSES, AUDIENCE_BRANCHES } from "../course-catalog.js";

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const LOCALE = /^[a-z]{2}(-[A-Z]{2})?$/;
export const PROGRAMMING_LANGUAGE = /^[a-z][a-z0-9+#-]{0,19}$/;

/** Expected, user-facing error. `errors` = [{ path, message }] for forms and imports. */
export class LearningError extends Error {
  constructor(status, message, errors = undefined) {
    super(message);
    this.status = status;
    if (errors) this.errors = errors;
  }
}
export const badRequest = (message, errors) => new LearningError(400, message, errors);
export const notFound = message => new LearningError(404, message);
export const conflict = message => new LearningError(409, message);

export async function inTransaction(db, work) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const value = await work(client);
    await client.query("COMMIT");
    return value;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/** The student's school level, normalized like services/course-catalog.js (« other » = independent learner). */
export function viewerLevel(row) {
  const klass = String(row?.class ?? "").trim().toLowerCase();
  const branch = String(row?.branch ?? "").trim().toLowerCase();
  return {
    class: AUDIENCE_CLASSES.includes(klass) ? klass : null,
    branch: AUDIENCE_BRANCHES.includes(branch) ? branch : null,
  };
}

// SQL fragments. Aliases and placeholders are fixed strings from service code, never request values.

/** An activity's audience accepts the viewer ($class/$branch placeholders; NULL class = independent learner). */
export function activityAudienceMatch(activity, classParam, branchParam) {
  return `(${activity}.audience_type = 'general' OR EXISTS (
    SELECT 1 FROM learning_activity_audiences aa WHERE aa.activity_id = ${activity}.id
      AND aa.class = ${classParam} AND (aa.branch IS NULL OR aa.branch = ${branchParam})))`;
}

/** The viewer follows the programme: academic + matching audience, or an active membership. */
export function programmeFollowed(programme, userParam, classParam, branchParam) {
  return `((${programme}.kind = 'academic' AND EXISTS (
      SELECT 1 FROM learning_programme_audiences pa WHERE pa.programme_id = ${programme}.id
        AND pa.class = ${classParam} AND (pa.branch IS NULL OR pa.branch = ${branchParam})))
    OR (${programme}.kind = 'independent' AND EXISTS (
      SELECT 1 FROM learning_programme_memberships m WHERE m.programme_id = ${programme}.id
        AND m.user_id = ${userParam} AND m.status = 'active')))`;
}

/** Premium content opens through an active enrollment in ANY linked course (offers, timed grants, expiry included). */
export function premiumUnlocked(activity, userParam) {
  return `(${activity}.access_level = 'free' OR EXISTS (
    SELECT 1 FROM learning_activity_courses lac
    JOIN enrollments e ON e.course_id = lac.course_id AND e.user_id = ${userParam}
    WHERE lac.activity_id = ${activity}.id AND ${enrollmentAccess("e")}))`;
}

export function integerIn(value, { min, max, fallback, path, errors }) {
  if (value === undefined || value === null || value === "") return fallback;
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    errors.push({ path, message: `doit être un entier entre ${min} et ${max}.` });
    return fallback;
  }
  return number;
}

/** Postgres constraint errors → French messages (callers fall back to 500 for anything else). */
export function databaseError(error) {
  if (error.code === "23505") return conflict("Cet identifiant existe déjà.");
  if (error.code === "23503" || error.code === "23001") return conflict("Élément encore utilisé : retirez-le d'abord des activités ou des programmes.");
  if (error.code === "23514") return badRequest("Valeur refusée par la base de données (contrainte).");
  return null;
}
