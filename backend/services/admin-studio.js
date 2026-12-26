// Synta Studio read model: chapter (`modules`) summaries from existing tables, plus chapter deletion. No schema change.
// Used by routes/admin-studio.js. zoom_start_url is never selected.
import { recordAdminAction } from "./audit-log.js";

/**
 * Deletes a chapter, its lessons and their attached file records (existing ON DELETE CASCADE),
 * and its placements in every course, in one transaction with an audit entry.
 * Returns null when the chapter does not exist. R2 objects are not removed, as for a single lesson deletion.
 */
export async function deleteStudioChapter(client, adminId, moduleId) {
  await client.query("BEGIN");
  try {
    const { rows: [chapter] } = await client.query(
      `SELECT m.title,
              (SELECT COUNT(*) FROM lessons l WHERE l.module_id = m.id)::int AS lesson_count,
              (SELECT COUNT(*) FROM course_modules cm WHERE cm.module_id = m.id)::int AS course_count
       FROM modules m WHERE m.id = $1 FOR UPDATE`, [moduleId]);
    if (!chapter) {
      await client.query("ROLLBACK");
      return null;
    }
    await client.query("DELETE FROM modules WHERE id = $1", [moduleId]);
    await recordAdminAction(client, { adminId, action: "chapter.delete", subjectType: "module", subjectId: moduleId,
      metadata: { title: chapter.title, lessonCount: chapter.lesson_count, courseCount: chapter.course_count } });
    await client.query("COMMIT");
    return chapter;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
}

// Optional tables (feature migrations): detected per request, so Studio works before they exist.
async function presentTables(db, names) {
  const { rows } = await db.query(
    "SELECT name FROM unnest($1::text[]) AS t(name) WHERE to_regclass(name) IS NOT NULL", [names]);
  return new Set(rows.map(row => row.name));
}

// Teacher view (routes/teacher.js): only their own courses are named; « locked » = another course also uses the chapter.
const teacherCourse = param => `EXISTS (SELECT 1 FROM teacher_courses tc WHERE tc.teacher_id = ${param} AND tc.course_id = cm.course_id)`;
const lockedColumn = param => `EXISTS (SELECT 1 FROM course_modules cm WHERE cm.module_id = m.id AND NOT ${teacherCourse(param)}) AS locked,`;

export async function studioChapters(db, { teacherId = null } = {}) {
  const { rows } = await db.query(
    `SELECT m.id, m.title, m.description, ${teacherId ? lockedColumn("$1") : ""}
            COALESCE((SELECT json_agg(json_build_object('id', c.id, 'title', c.title, 'is_published', c.is_published,
                                                        'order_index', cm.order_index) ORDER BY c.title)
                      FROM course_modules cm JOIN courses c ON c.id = cm.course_id
                      WHERE cm.module_id = m.id ${teacherId ? "AND " + teacherCourse("$1") : ""}), '[]') AS courses,
            COUNT(l.id) FILTER (WHERE l.type = 'video')::int AS videos,
            COUNT(l.id) FILTER (WHERE l.type = 'pdf' OR (l.type <> 'quiz' AND l.pdf_key IS NOT NULL))::int AS documents,
            COUNT(l.id) FILTER (WHERE l.type = 'quiz')::int AS quizzes,
            (SELECT COUNT(*) FROM learning_resources r JOIN lessons rl ON rl.id = r.lesson_id
             WHERE rl.module_id = m.id)::int AS files
     FROM modules m LEFT JOIN lessons l ON l.module_id = m.id
     ${teacherId ? `WHERE EXISTS (SELECT 1 FROM course_modules cm WHERE cm.module_id = m.id AND ${teacherCourse("$1")})` : ""}
     GROUP BY m.id ORDER BY m.title`, teacherId ? [teacherId] : []);
  return rows;
}

export async function studioChapter(db, moduleId, { teacherId = null } = {}) {
  const { rows: [chapter] } = await db.query(
    `SELECT m.id, m.title, m.description, ${teacherId ? lockedColumn("$2") : ""}
            COALESCE((SELECT json_agg(json_build_object('id', c.id, 'title', c.title, 'is_published', c.is_published,
                                                        'order_index', cm.order_index) ORDER BY c.title)
                      FROM course_modules cm JOIN courses c ON c.id = cm.course_id
                      WHERE cm.module_id = m.id ${teacherId ? "AND " + teacherCourse("$2") : ""}), '[]') AS courses,
            COALESCE((SELECT json_agg(json_build_object(
                'id', l.id, 'title', l.title, 'description', l.description, 'type', l.type, 'duration', l.duration, 'order_index', l.order_index,
                'content', CASE WHEN l.type = 'quiz' THEN l.content END,
                'is_preview', l.is_preview, 'has_video', (NULLIF(TRIM(l.video_key), '') IS NOT NULL),
                'has_document', (l.pdf_key IS NOT NULL),
                'questions', CASE WHEN jsonb_typeof(l.content->'questions') = 'array'
                                  THEN jsonb_array_length(l.content->'questions') ELSE 0 END,
                'resources', COALESCE((SELECT json_agg(json_build_object('id', r.id, 'title', r.title, 'file_name', r.file_name,
                                                                         'file_size', r.file_size) ORDER BY r.created_at)
                                       FROM learning_resources r WHERE r.lesson_id = l.id), '[]'::json)
              ) ORDER BY l.order_index, l.title) FROM lessons l WHERE l.module_id = m.id), '[]') AS lessons
     FROM modules m WHERE m.id = $1`, teacherId ? [moduleId, teacherId] : [moduleId]);
  if (!chapter) return null;
  // Practice activities and other sessions belong to courses, not to this chapter: not part of the teacher view.
  if (teacherId) return { ...chapter, activities: null, sessions: [] };

  const courseIds = chapter.courses.map(course => course.id);
  const tables = await presentTables(db, ["learning_activities", "learning_activity_courses", "live_session_courses"]);
  chapter.activities = null; // null = Banque d'activités not installed
  if (courseIds.length && tables.has("learning_activities") && tables.has("learning_activity_courses")) {
    const { rows } = await db.query(
      `SELECT a.id, a.title, a.type, a.status, a.difficulty,
              array_agg(DISTINCT lac.course_id) AS course_ids
       FROM learning_activities a JOIN learning_activity_courses lac ON lac.activity_id = a.id
       WHERE lac.course_id = ANY($1::uuid[]) AND a.status <> 'archived'
       GROUP BY a.id ORDER BY a.title NULLS LAST LIMIT 300`, [courseIds]);
    chapter.activities = rows;
  } else if (tables.has("learning_activities")) {
    chapter.activities = [];
  }

  chapter.sessions = [];
  if (courseIds.length) {
    const multi = tables.has("live_session_courses")
      ? "OR EXISTS (SELECT 1 FROM live_session_courses x WHERE x.session_id = s.id AND x.course_id = ANY($1::uuid[]))" : "";
    const { rows } = await db.query(
      `SELECT s.id, s.title, s.scheduled_at, s.duration_minutes, s.status, (s.replay_url IS NOT NULL) AS has_replay
       FROM live_sessions s
       WHERE (s.course_id = ANY($1::uuid[]) ${multi}) AND s.status <> 'cancelled'
       ORDER BY s.scheduled_at DESC LIMIT 200`, [courseIds]);
    chapter.sessions = rows;
  }
  return chapter;
}
