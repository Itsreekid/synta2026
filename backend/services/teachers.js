// =====================================================
// TEACHERS (« Espace enseignant ») — which content and sessions a teacher account may touch.
// A teacher is a users row with role = 'teacher'; teacher_courses (migration 202612260002) lists their courses.
// Chapters are shared between courses: a teacher edits a chapter only when EVERY course using it is theirs.
// Every function takes the teacher id verified by the session, never one sent by the browser.
// =====================================================
import { markSuggested } from "./zoom-recordings.js";
import { liveFeatures } from "./live-features.js";
import { courseCatalogReady } from "./course-catalog.js";

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let ready = false;
/** True once teacher_courses exists (a negative answer is checked again next time). */
export async function teachersReady(db) {
  if (!ready) ready = (await db.query("SELECT to_regclass('teacher_courses') IS NOT NULL AS ready")).rows[0].ready === true;
  return ready;
}

export async function teachesCourse(db, teacherId, courseId) {
  if (!UUID.test(courseId || "")) return false;
  return (await db.query("SELECT 1 FROM teacher_courses WHERE teacher_id = $1 AND course_id = $2", [teacherId, courseId])).rowCount > 0;
}

const access = ({ mine = 0, total = 0 } = {}) => ({ see: mine > 0, edit: mine > 0 && mine === total });
const NONE = access();

/** { see, edit } for a chapter. */
export async function chapterAccess(db, teacherId, moduleId) {
  if (!UUID.test(moduleId || "")) return NONE;
  const { rows: [row] } = await db.query(
    `SELECT COUNT(tc.course_id)::int AS mine, COUNT(*)::int AS total
     FROM course_modules cm LEFT JOIN teacher_courses tc ON tc.course_id = cm.course_id AND tc.teacher_id = $1
     WHERE cm.module_id = $2`, [teacherId, moduleId]);
  return access(row);
}

export async function lessonAccess(db, teacherId, lessonId) {
  if (!UUID.test(lessonId || "")) return NONE;
  const { rows: [lesson] } = await db.query("SELECT module_id FROM lessons WHERE id = $1", [lessonId]);
  return lesson ? chapterAccess(db, teacherId, lesson.module_id) : NONE;
}

// Every course of a live session: its own course and, for shared sessions, live_session_courses.
const sessionCourses = () => `(SELECT ls.course_id AS id WHERE ls.course_id IS NOT NULL
  ${liveFeatures.multiAudience ? "UNION SELECT sc.course_id FROM live_session_courses sc WHERE sc.session_id = ls.id" : ""})`;

// A free session has no course: it belongs to the teacher chosen by the admin on its campaign (migration 202612260003),
// for every date of that campaign. Its dates, title and classes stay with the administration.
const isFree = () => liveFeatures.freeSessions ? "ls.free_session_id IS NOT NULL" : "FALSE";
const freeTeacher = () => liveFeatures.freeSessions
  ? "EXISTS (SELECT 1 FROM free_sessions fs WHERE fs.id = ls.free_session_id AND to_jsonb(fs)->>'teacher_id' = $1::uuid::text)" : "FALSE";

// Sessions reserved for an offer or for chosen students are arranged by the administration.
const plainAudience = () => `(NOT (${isFree()}) AND ls.offer_id IS NULL AND ls.audience_student_ids IS NULL
  AND COALESCE(to_jsonb(ls)->>'additional_offer_ids', '[]') = '[]' AND COALESCE(to_jsonb(ls)->>'granted_student_ids', '[]') = '[]'
  ${liveFeatures.multiAudience ? "AND NOT EXISTS (SELECT 1 FROM live_session_offers so WHERE so.session_id = ls.id)" : ""})`;

const sessionColumns = () => `
  CASE WHEN ${isFree()} THEN (${freeTeacher()})::int
    ELSE (SELECT COUNT(*) FROM ${sessionCourses()} x JOIN teacher_courses tc ON tc.course_id = x.id AND tc.teacher_id = $1)::int END AS mine,
  CASE WHEN ${isFree()} THEN 1 ELSE (SELECT COUNT(*) FROM ${sessionCourses()} x)::int END AS total,
  ${plainAudience()} AS plain,
  ls.scheduled_at > NOW() AS upcoming,
  ls.status = 'completed' OR ls.scheduled_at + ls.duration_minutes * INTERVAL '1 minute' <= NOW() AS ended`;
const visibleSession = "ls.status <> 'cancelled'";

/** see: replay and files; edit: files; host: open the Zoom room; manage: postpone or cancel; publish: choose the replay;
 *  rename: title and description, before or after the session; finish: a session that has started. */
function sessionRights(row) {
  const { see, edit } = access(row);
  const manage = edit && row.plain && row.upcoming && row.status === "scheduled";
  return { see, edit, host: edit && !row.ended, finish: edit && !row.ended && row.upcoming === false, manage, rename: manage || Boolean(edit && row.plain && row.ended),
    // Publishing never widens access (the replay follows the session's own rule), so offer sessions are included.
    publish: edit && row.upcoming === false };
}

export async function sessionAccess(db, teacherId, sessionId) {
  if (!UUID.test(sessionId || "")) return sessionRights({});
  const { rows: [row] } = await db.query(
    `SELECT ls.status, ${sessionColumns()} FROM live_sessions ls WHERE ls.id = $2 AND ${visibleSession}`, [teacherId, sessionId]);
  return sessionRights(row || {});
}

/** Rights on the lesson or session a file belongs to. */
export async function resourceAccess(db, teacherId, resourceId) {
  if (!UUID.test(resourceId || "")) return NONE;
  const { rows: [file] } = await db.query("SELECT lesson_id, live_session_id FROM learning_resources WHERE id = $1", [resourceId]);
  if (!file) return NONE;
  return file.lesson_id ? lessonAccess(db, teacherId, file.lesson_id) : sessionAccess(db, teacherId, file.live_session_id);
}

/** Zoom recordings copied to Synta for a session, in order. Unmatched or deleted ones stay with the administration. */
export async function sessionRecordings(db, sessionId) {
  if (!liveFeatures.recordingsTable) return [];
  return markSuggested((await db.query(
    `SELECT id, recording_start, recording_end, file_size, status FROM zoom_recording_imports
     WHERE live_session_id = $1 AND status <> 'discarded' AND delete_requested_at IS NULL ORDER BY recording_start, id`, [sessionId])).rows);
}

/** { sessionId, key } of a stored recording, or null. */
export async function storedRecording(db, importId) {
  if (!liveFeatures.recordingsTable || !UUID.test(importId || "")) return null;
  const { rows: [row] } = await db.query(
    `SELECT live_session_id AS "sessionId", object_key AS key FROM zoom_recording_imports
     WHERE id = $1 AND status IN ('needs_review', 'published') AND object_key IS NOT NULL AND delete_requested_at IS NULL`, [importId]);
  return row || null;
}

/** Same shape as GET /api/admin/courses, without prices, offers or drafts of other courses. */
export async function teacherCourses(db, teacherId) {
  const audience = await courseCatalogReady(db) ? `, c.audience_type,
      ARRAY(SELECT concat_ws(' — ', p.degree, NULLIF(p.track, '')) FROM course_faculty_programs fp
            JOIN faculty_programs p ON p.code = fp.program_code WHERE fp.course_id = c.id ORDER BY fp.program_code) AS faculty_labels,
      COALESCE((SELECT json_agg(json_build_object('class', ca.class, 'branch', ca.branch) ORDER BY ca.class, ca.branch NULLS FIRST)
                FROM course_audiences ca WHERE ca.course_id = c.id), '[]'::json) AS audiences` : "";
  return (await db.query(
    `SELECT c.id, c.title, c.is_published${audience}
     FROM teacher_courses tc JOIN courses c ON c.id = tc.course_id WHERE tc.teacher_id = $1 ORDER BY c.title`, [teacherId])).rows;
}

/** Free session of a date: its campaign, its classes as { class, branch } and the number of bookings, never who booked. */
const freeColumns = () => liveFeatures.freeSessions ? `
  (SELECT json_build_object('id', fs.id, 'title', fs.title, 'reserved', ${liveFeatures.freeReservations
    ? "(SELECT COUNT(*) FROM free_session_reservations r WHERE r.live_session_id = ls.id AND r.status = 'reserved')" : "0"},
    'paused', COALESCE((to_jsonb(ls)->>'free_session_paused')::boolean, false),
    'groups', COALESCE(NULLIF(to_jsonb(fs)->'target_groups', 'null'), jsonb_build_array(jsonb_build_object('class', fs.target_class,
      'branches', COALESCE(NULLIF(to_jsonb(fs)->'target_branches', 'null'), to_jsonb(array_remove(ARRAY[fs.target_branch], NULL)))))))
   FROM free_sessions fs WHERE fs.id = ls.free_session_id)` : "NULL::json";
const freeSession = campaign => {
  if (!campaign) return null;
  const { groups, ...free } = campaign;
  return { ...free, audiences: groups.filter(group => group.class)
    .flatMap(group => group.branches.length ? group.branches.map(branch => ({ class: group.class, branch })) : [{ class: group.class, branch: null }]) };
};

/** Sessions of the teacher's courses and free sessions, newest first. Never selects a Zoom link, an offer or a student. */
export async function teacherSessions(db, teacherId) {
  const { rows } = await db.query(
    `SELECT * FROM (
       SELECT ls.id, ls.title, ls.description, ls.scheduled_at, ls.duration_minutes, ls.status,
              ls.replay_url IS NOT NULL AS has_replay, ls.zoom_start_url IS NOT NULL AS has_room,
              ${liveFeatures.recordingsTable ? `(SELECT COUNT(*) FROM zoom_recording_imports z WHERE z.live_session_id = ls.id
                AND z.status <> 'discarded' AND z.delete_requested_at IS NULL)::int` : "0"} AS recordings, ${sessionColumns()}, ${freeColumns()} AS campaign,
              ARRAY(SELECT x.id FROM ${sessionCourses()} x JOIN teacher_courses tc ON tc.course_id = x.id AND tc.teacher_id = $1 ORDER BY x.id) AS course_ids,
              COALESCE((SELECT json_agg(json_build_object('id', r.id, 'file_name', r.file_name, 'file_size', r.file_size) ORDER BY r.created_at)
                        FROM learning_resources r WHERE r.live_session_id = ls.id), '[]') AS files
       FROM live_sessions ls WHERE ${visibleSession}
     ) s WHERE s.mine > 0 ORDER BY s.scheduled_at DESC LIMIT 300`, [teacherId]);
  return rows.map(({ mine, total, plain, upcoming, has_room, campaign, ...session }) => {
    const rights = sessionRights({ mine, total, plain, upcoming, ended: session.ended, status: session.status });
    return { ...session, free: freeSession(campaign), can_host: rights.host && has_room, can_finish: rights.finish, can_manage: rights.manage, can_rename: rights.rename, can_edit_files: rights.edit,
      can_publish: rights.publish && session.recordings > 0 };
  });
}

/**
 * Synta has one Zoom account, and Zoom runs one meeting at a time on it: opening a second room would end the first.
 * True when a session already occupies one of these times. exceptId: the session being moved.
 */
export async function zoomSlotTaken(db, times, durationMinutes, exceptId = null) {
  return (await db.query(
    `SELECT 1 FROM live_sessions ls JOIN unnest($1::timestamptz[]) AS t(start_at)
       ON ls.scheduled_at < t.start_at + $2::int * INTERVAL '1 minute'
      AND ls.scheduled_at + ls.duration_minutes * INTERVAL '1 minute' > t.start_at
     WHERE ls.status IN ('scheduled','live') AND ls.zoom_meeting_id IS NOT NULL AND ($3::uuid IS NULL OR ls.id <> $3) LIMIT 1`,
    [times, durationMinutes, exceptId])).rowCount > 0;
}
