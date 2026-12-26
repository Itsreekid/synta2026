// =====================================================
// « Espace enseignant » — everything a teacher account (users.role = 'teacher') may do.
// Mounted BEFORE the admin and live routes. Two kinds of routes:
//   1. The teacher's own page and endpoints: /enseignant, /api/teacher/*.
//   2. The complete list of admin endpoints a teacher may use, each limited to their own courses. A request that
//      passes its check gets a one-request grant that requireAdmin honours, so the existing handlers are reused.
// An admin endpoint missing from this file stays closed to teachers: payments, offers, students, prices,
// course publication, recording deletion, Zoom cleanup and settings are never listed here.
// zoom_start_url is only ever used in a redirect, never returned.
// =====================================================
import express from "express";
import pool from "../config/db.js";
import { clearSessionCookies, currentAccount, requireAuth, verifyToken } from "../middleware/requireAuth.js";
import { grantTeacherRequest, teacherAccount } from "../middleware/requireAdmin.js";
import { chapterAccess, lessonAccess, resourceAccess, sessionAccess, sessionRecordings, storedRecording, teacherCourses, teacherSessions, teachersReady,
  teachesCourse, zoomSlotTaken } from "../services/teachers.js";
import { studioChapter, studioChapters } from "../services/admin-studio.js";
import { lessonVideoReadUrl } from "../services/lesson-thumbnails.js";
import { generateSignedUrl } from "../utils/r2Utils.js";
import { getZoomStartUrl } from "../utils/zoomClient.js";

const REFUSED = "Cette action n’est pas disponible avec votre compte enseignant.";
const SHARED = "Ce contenu est aussi utilisé dans un autre cours : seule l’administration peut le modifier.";
const TITLE_MAX = 200, DESCRIPTION_MAX = 2000, SERIES_MAX = 20, DURATION_MAX = 300;
const SLOT_TAKEN = "Une autre séance Synta occupe déjà cet horaire. Choisissez une autre heure.";

export function createTeacherRouter({ db = pool, signUrl = generateSignedUrl, startUrl = getZoomStartUrl } = {}) {
  const router = express.Router();

  function fail(res, error) {
    console.error("[teacher] Failed:", error.code || error.name);
    return res.status(503).json({ error: "Service momentanément indisponible. Réessayez." });
  }

  /** Verified teacher of this request, or null (students and admins cost no query: their token does not say teacher). */
  async function teacherOf(req) {
    const payload = verifyToken(req.cookies?.synta_access);
    if (payload?.role !== "teacher" || !(await teacherAccount(payload)) || !(await teachersReady(db))) return null;
    return payload;
  }

  // Other accounts skip these routes and reach the normal ones.
  const asTeacher = handler => async (req, res, next) => {
    try {
      const teacher = await teacherOf(req);
      if (!teacher) return next("route");
      req.user = teacher;
      res.set("Cache-Control", "private, no-store");
      return await handler(req, res, next);
    } catch (error) {
      return fail(res, error);
    }
  };

  // check(req) → true, or a French message explaining the refusal.
  const allow = check => asTeacher(async (req, res, next) => {
    const verdict = await check(req);
    if (verdict !== true) return res.status(403).json({ error: verdict || REFUSED });
    grantTeacherRequest(req);
    return next();
  });
  const editable = rights => rights.edit || (rights.see ? SHARED : REFUSED);

  // ── Courses and chapters (Synta Studio) ──
  router.get("/api/admin/courses", asTeacher(async (req, res) =>
    res.json({ success: true, data: await teacherCourses(db, req.user.id) })));
  router.get("/api/admin/studio/chapters", asTeacher(async (req, res) =>
    res.json({ chapters: await studioChapters(db, { teacherId: req.user.id }) })));
  router.get("/api/admin/studio/chapters/:id", asTeacher(async (req, res) => {
    const visible = (await chapterAccess(db, req.user.id, req.params.id)).see;
    const chapter = visible ? await studioChapter(db, req.params.id, { teacherId: req.user.id }) : null;
    return chapter ? res.json({ chapter }) : res.status(404).json({ error: "Chapitre introuvable." });
  }));

  const ownCourse = async req => await teachesCourse(db, req.user.id, req.params.courseId) || REFUSED;
  const ownChapter = async req => editable(await chapterAccess(db, req.user.id, req.params.moduleId || req.params.id));
  const ownLesson = async req => editable(await lessonAccess(db, req.user.id, req.params.lessonId));

  router.get("/api/admin/courses/:courseId/modules", allow(ownCourse));
  router.post("/api/admin/courses/:courseId/modules", allow(async req => {
    if (!await teachesCourse(db, req.user.id, req.params.courseId)) return REFUSED;
    const linked = req.body?.moduleId; // an existing chapter; absent = a new one
    return linked ? editable(await chapterAccess(db, req.user.id, String(linked))) : true;
  }));
  router.patch("/api/admin/courses/:courseId/modules/:moduleId", allow(ownCourse)); // order inside the course
  router.patch("/api/admin/modules/:moduleId", allow(ownChapter));
  router.delete("/api/admin/studio/chapters/:id", allow(ownChapter));

  // ── Lessons and files ──
  // « Aperçu gratuit » opens a lesson to everyone without payment: only the administration decides it.
  const withoutFreePreview = check => async req => {
    if (req.body) delete req.body.isPreview;
    return check(req);
  };
  router.post("/api/admin/modules/:moduleId/lessons", allow(withoutFreePreview(ownChapter)));
  router.patch("/api/admin/lessons/:lessonId", allow(withoutFreePreview(ownLesson)));
  router.delete("/api/admin/lessons/:lessonId", allow(ownLesson));
  router.post("/api/admin/lessons/:lessonId/video-upload-url", allow(ownLesson));
  router.patch("/api/admin/lessons/:lessonId/video", allow(ownLesson));
  router.get("/api/admin/lessons/:lessonId/video-url", allow(ownLesson));
  router.post("/api/admin/lessons/:lessonId/thumbnail-upload-url", allow(ownLesson));

  const fileOwner = async req => {
    const { lessonId, liveSessionId } = req.body || {};
    if (Boolean(lessonId) === Boolean(liveSessionId)) return REFUSED;
    return editable(lessonId ? await lessonAccess(db, req.user.id, String(lessonId))
      : await sessionAccess(db, req.user.id, String(liveSessionId)));
  };
  router.post("/api/admin/resources/upload-url", allow(fileOwner));
  router.post("/api/admin/resources", allow(fileOwner));
  router.delete("/api/admin/resources/:resourceId", allow(async req =>
    editable(await resourceAccess(db, req.user.id, req.params.resourceId))));

  // ── Live sessions ──
  router.get("/api/teacher/sessions", asTeacher(async (req, res) =>
    res.json({ sessions: await teacherSessions(db, req.user.id) })));

  // The body is rebuilt field by field: a teacher never chooses offers, students or another course.
  router.post("/api/live/schedule", asTeacher(async (req, res, next) => {
    const { courseId, title, description = "", startTimes, durationMinutes } = req.body || {};
    if (!await teachesCourse(db, req.user.id, String(courseId))) return res.status(403).json({ error: REFUSED });
    const bad = message => res.status(400).json({ error: message });
    if (typeof title !== "string" || !title.trim() || title.length > TITLE_MAX) return bad("Donnez un titre à la séance.");
    if (typeof description !== "string" || description.length > DESCRIPTION_MAX) return bad("La description est trop longue.");
    if (!Number.isInteger(durationMinutes) || durationMinutes < 15 || durationMinutes > DURATION_MAX) {
      return bad("La durée doit être comprise entre 15 et " + DURATION_MAX + " minutes.");
    }
    if (!Array.isArray(startTimes) || !startTimes.length || startTimes.length > SERIES_MAX
        || startTimes.some(time => typeof time !== "string" || !(Date.parse(time) > Date.now()))) return bad("Choisissez une date à venir.");
    if (await zoomSlotTaken(db, startTimes, durationMinutes)) return res.status(409).json({ error: SLOT_TAKEN });
    req.body = { courseId, title: title.trim(), description: description.trim(), startTimes, durationMinutes };
    grantTeacherRequest(req);
    return next();
  }));
  const managed = async req => (await sessionAccess(db, req.user.id, req.params.sessionId)).manage
    || "Cette séance est gérée par l’administration, ou elle a déjà commencé.";
  router.patch("/api/live/:sessionId/reschedule", asTeacher(async (req, res, next) => {
    const verdict = await managed(req);
    if (verdict !== true) return res.status(403).json({ error: verdict });
    const startTime = req.body?.startTime;
    if (typeof startTime === "string" && Number.isFinite(Date.parse(startTime))) {
      const { rows: [session] } = await db.query("SELECT duration_minutes FROM live_sessions WHERE id = $1", [req.params.sessionId]);
      if (await zoomSlotTaken(db, [startTime], session.duration_minutes, req.params.sessionId)) return res.status(409).json({ error: SLOT_TAKEN });
    }
    grantTeacherRequest(req);
    return next();
  }));
  // Marks the session finished on Synta; the teacher ends the Zoom meeting itself in Zoom.
  router.patch("/api/live/:sessionId/finish", allow(async req =>
    (await sessionAccess(db, req.user.id, req.params.sessionId)).finish || "Seule une séance commencée peut être terminée."));
  // Title and description only: the time and the course sent to the shared handler are the ones already stored.
  router.patch("/api/live/:sessionId/details", asTeacher(async (req, res, next) => {
    const { title, description = "" } = req.body || {};
    if (!(await sessionAccess(db, req.user.id, req.params.sessionId)).rename) return res.status(403).json({ error: REFUSED });
    if (typeof title !== "string" || !title.trim() || title.length > TITLE_MAX) return res.status(400).json({ error: "Donnez un titre à la séance." });
    if (typeof description !== "string" || description.length > DESCRIPTION_MAX) return res.status(400).json({ error: "La description est trop longue." });
    const { rows: [session] } = await db.query("SELECT scheduled_at, duration_minutes FROM live_sessions WHERE id = $1", [req.params.sessionId]);
    req.body = { title: title.trim(), description, startTime: new Date(session.scheduled_at).toISOString(), durationMinutes: session.duration_minutes };
    grantTeacherRequest(req);
    return next();
  }));
  // One session at a time: cancelling a whole series stays with the administration.
  router.delete("/api/live/:sessionId", allow(async req => (req.query.series === undefined ? managed(req) : REFUSED)));

  // ── Replay: the teacher watches the Zoom recording of their own session, then publishes it ──
  router.get("/api/teacher/sessions/:sessionId/recordings", asTeacher(async (req, res) => {
    if (!(await sessionAccess(db, req.user.id, req.params.sessionId)).publish) return res.status(404).json({ error: "Séance introuvable." });
    return res.json({ recordings: await sessionRecordings(db, req.params.sessionId) });
  }));
  // The shared handler refuses any recording that does not belong to this session.
  router.post("/api/live/admin/recordings/publish", allow(async req => {
    const { sessionId, importIds } = req.body || {};
    req.body = { sessionId, importIds };
    return (await sessionAccess(db, req.user.id, String(sessionId))).publish || REFUSED;
  }));

  // ── Opening files, videos, replays and the Zoom room: short-lived redirects ──
  async function redirectTo(res, url) {
    if (!url) return res.status(404).send("Fichier introuvable.");
    res.set("Referrer-Policy", "no-referrer");
    return res.redirect(303, url);
  }
  const readable = async key => !key?.trim() ? null : /^https?:\/\//i.test(key) ? key : signUrl(key.trim(), 3600);

  router.get("/api/teacher/lessons/:lessonId/:kind(video|document)", asTeacher(async (req, res) => {
    if (!(await lessonAccess(db, req.user.id, req.params.lessonId)).see) return res.status(404).send("Leçon introuvable.");
    const { rows: [lesson] } = await db.query("SELECT video_key, pdf_key FROM lessons WHERE id = $1", [req.params.lessonId]);
    if (req.params.kind === "document") return redirectTo(res, await readable(lesson?.pdf_key));
    return redirectTo(res, lesson?.video_key?.trim() ? await lessonVideoReadUrl(lesson.video_key) : null);
  }));
  router.get("/api/teacher/resources/:resourceId", asTeacher(async (req, res) => {
    if (!(await resourceAccess(db, req.user.id, req.params.resourceId)).see) return res.status(404).send("Fichier introuvable.");
    const { rows: [file] } = await db.query("SELECT object_key, file_name FROM learning_resources WHERE id = $1", [req.params.resourceId]);
    // PDFs open in the browser unless a download is asked for; any other file is downloaded under its own name.
    const inline = /\.pdf$/i.test(file?.file_name) && req.query.download === undefined;
    return redirectTo(res, file && await signUrl(file.object_key, 3600, inline ? null : file.file_name));
  }));
  router.get("/api/teacher/sessions/:sessionId/replay", asTeacher(async (req, res) => {
    if (!(await sessionAccess(db, req.user.id, req.params.sessionId)).see) return res.status(404).send("Séance introuvable.");
    const { rows: [session] } = await db.query("SELECT replay_url FROM live_sessions WHERE id = $1", [req.params.sessionId]);
    return redirectTo(res, await readable(session?.replay_url));
  }));

  router.get("/api/teacher/recordings/:importId/video", asTeacher(async (req, res) => {
    const recording = await storedRecording(db, req.params.importId);
    if (!recording || !(await sessionAccess(db, req.user.id, recording.sessionId)).publish) return res.status(404).send("Enregistrement introuvable.");
    return redirectTo(res, await signUrl(recording.key, 3600));
  }));

  router.get("/enseignant/seances/:sessionId/lancer", asTeacher(async (req, res) => {
    if (!(await sessionAccess(db, req.user.id, req.params.sessionId)).host) return res.status(404).send("Cette séance n’est pas disponible.");
    const { rows: [session] } = await db.query("SELECT zoom_meeting_id, zoom_start_url FROM live_sessions WHERE id = $1", [req.params.sessionId]);
    // The host link stored at creation expires after two hours; Zoom gives a fresh one on request.
    const fresh = session.zoom_meeting_id ? await startUrl(session.zoom_meeting_id).catch(() => null) : null;
    return redirectTo(res, fresh || session.zoom_start_url);
  }));

  // ── The page ──
  router.get("/enseignant", requireAuth, async (req, res, next) => {
    try {
      const account = await currentAccount(req.user.id);
      if (account?.role !== "teacher") {
        // The token still says teacher but the account no longer is: sign in again instead of looping with /dashboard.
        if (req.user.role === "teacher") { clearSessionCookies(res); return res.redirect("/login"); }
        return res.redirect("/dashboard");
      }
      if (!(await teachersReady(db))) return res.status(503).send("Espace enseignant indisponible pour le moment.");
      res.set("Cache-Control", "private, no-store");
      return res.render("pages/teacher/index", { name: req.user.name || req.user.email });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}

export default createTeacherRouter();
