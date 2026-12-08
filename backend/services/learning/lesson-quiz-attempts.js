// =====================================================
// LEARNING ENGINE — server-graded lesson mini-défis (Phase 2, flag LEARNING_QUIZ_SERVER_GRADING)
// start → answer question k (graded once, a re-send returns the stored result) → finish.
// The attempt keeps a snapshot of the questions it grades; the server enforces the deadline (limit + 10 s grace);
// the pass rule is an integer fraction from xp_settings (2 of 3 by default). A first pass records one « quiz.passed »
// event per student and lesson, and XP when LEARNING_XP_ENABLED is on. Preview lessons are open to every student.
// =====================================================
import { createHash } from "node:crypto";
import { LearningError, UUID, conflict, inTransaction, notFound } from "./common.js";
import { gradeLessonQuestion, lessonForStudent, publicLessonQuestion } from "./lesson-quiz.js";
import { awardIfEnabled, loadXpConfig, quizPassed } from "./xp.js";
import { recordProgress } from "./achievements.js";

const GRACE_SECONDS = 10;
const DEFAULT_LIMIT = 90;
const MAX_RESPONSE_BYTES = 4000;

const forbidden = () => new LearningError(403, "Cette leçon fait partie d'une offre que tu n'as pas encore.");

function timeLimitOf(content) {
  const value = content?.timeLimitSeconds;
  return Number.isInteger(value) && value >= 15 && value <= 3600 ? value : DEFAULT_LIMIT;
}

/** The questions the legacy player would accept: exactly the stored array (the admin validator enforces its shape). */
function quizOf(lesson) {
  const questions = lesson?.type === "quiz" && Array.isArray(lesson.content?.questions) ? lesson.content.questions : [];
  return questions.length >= 1 && questions.length <= 10 ? questions : null;
}

async function accessibleLesson(db, viewer, lessonId) {
  if (!UUID.test(String(lessonId ?? ""))) throw notFound("Leçon introuvable.");
  const found = await lessonForStudent(db, viewer.id, lessonId, "l.id, l.is_preview, l.type, l.content");
  if (!found) throw notFound("Leçon introuvable.");
  if (!found.allowed) throw forbidden();
  return found.lesson;
}

function answeredView(answers) {
  return Object.fromEntries(Object.entries(answers ?? {}).map(([index, answer]) => [index, { isCorrect: answer.isCorrect, correction: answer.correction }]));
}

function attemptView(attempt) {
  const remainingMs = Math.max(0, new Date(attempt.deadline_at).getTime() - GRACE_SECONDS * 1000 - Date.now());
  return {
    attemptId: attempt.id, total: attempt.total, remainingMs, timeLimitSeconds: Math.round((new Date(attempt.deadline_at) - new Date(attempt.started_at)) / 1000) - GRACE_SECONDS,
    questions: attempt.questions.map(publicLessonQuestion), answered: answeredView(attempt.answers),
  };
}

async function closeAttempt(client, attempt, config) {
  const correct = Object.values(attempt.answers ?? {}).filter(answer => answer.isCorrect).length;
  const passed = quizPassed(correct, attempt.total, config.quizPass);
  await client.query("UPDATE lesson_quiz_attempts SET correct_count = $2, passed = $3, finished_at = NOW() WHERE id = $1", [attempt.id, correct, passed]);
  return { correct, passed };
}

/** Starts a new attempt, or resumes the open one while its time is not over. */
export async function startLessonQuiz(db, viewer, lessonId) {
  const lesson = await accessibleLesson(db, viewer, lessonId);
  const questions = quizOf(lesson);
  if (!questions) throw notFound("Ce quiz est indisponible pour le moment.");
  return inTransaction(db, async client => {
    const config = await loadXpConfig(client);
    // Serialize starts for this student and lesson (double click, two tabs).
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`lesson-quiz:${viewer.id}:${lesson.id}`]);
    const { rows: [open] } = await client.query(
      "SELECT * FROM lesson_quiz_attempts WHERE user_id = $1 AND lesson_id = $2 AND finished_at IS NULL FOR UPDATE", [viewer.id, lesson.id]);
    if (open && new Date(open.deadline_at).getTime() > Date.now()) return { resumed: true, ...attemptView(open) };
    if (open) await closeAttempt(client, open, config);
    const limit = timeLimitOf(lesson.content);
    const snapshot = JSON.stringify(questions);
    const { rows: [attempt] } = await client.query(
      `INSERT INTO lesson_quiz_attempts (user_id, lesson_id, questions, quiz_hash, total, deadline_at)
       VALUES ($1, $2, $3, $4, $5, NOW() + make_interval(secs => $6)) RETURNING *`,
      [viewer.id, lesson.id, snapshot, createHash("sha256").update(snapshot).digest("hex"), questions.length, limit + GRACE_SECONDS]);
    return { resumed: false, ...attemptView(attempt) };
  });
}

async function lockedAttempt(client, viewer, attemptId) {
  if (!UUID.test(String(attemptId ?? ""))) throw notFound("Tentative introuvable.");
  const { rows: [attempt] } = await client.query("SELECT * FROM lesson_quiz_attempts WHERE id = $1 AND user_id = $2 FOR UPDATE", [attemptId, viewer.id]);
  if (!attempt) throw notFound("Tentative introuvable.");
  return attempt;
}

/** Grades question `index` once. Re-sending the same index returns the stored result (network retries are safe). */
export async function answerLessonQuiz(db, viewer, attemptId, { index, response } = {}) {
  if (Buffer.byteLength(JSON.stringify(response ?? null)) > MAX_RESPONSE_BYTES) throw new LearningError(413, "Réponse trop longue.");
  return inTransaction(db, async client => {
    const attempt = await lockedAttempt(client, viewer, attemptId);
    if (!Number.isInteger(index) || index < 0 || index >= attempt.total) throw new LearningError(400, "Question inconnue.");
    const stored = attempt.answers?.[String(index)];
    if (stored) return { alreadyAnswered: true, isCorrect: stored.isCorrect, correction: stored.correction };
    if (attempt.finished_at) throw conflict("Ce mini-défi est terminé.");
    if (new Date(attempt.deadline_at).getTime() <= Date.now()) throw new LearningError(409, "Temps écoulé.");
    await accessibleLesson(client, viewer, attempt.lesson_id);
    const graded = gradeLessonQuestion(attempt.questions[index], response);
    if (!graded.ok) throw new LearningError(400, "Réponse invalide.");
    const answers = { ...(attempt.answers ?? {}), [index]: { response, isCorrect: graded.isCorrect, correction: graded.correction, at: new Date().toISOString() } };
    await client.query("UPDATE lesson_quiz_attempts SET answers = $2 WHERE id = $1", [attempt.id, JSON.stringify(answers)]);
    return { alreadyAnswered: false, isCorrect: graded.isCorrect, correction: graded.correction };
  });
}

/** Closes the attempt (also after the deadline) and returns the score; a first pass records quiz.passed (+ XP). */
export async function finishLessonQuiz(db, viewer, attemptId) {
  return inTransaction(db, async client => {
    const attempt = await lockedAttempt(client, viewer, attemptId);
    if (attempt.finished_at) {
      return { alreadyFinished: true, correct: attempt.correct_count, total: attempt.total, passed: attempt.passed, answered: Object.keys(attempt.answers ?? {}).length };
    }
    const config = await loadXpConfig(client);
    const { correct, passed } = await closeAttempt(client, attempt, config);
    let firstPass = false, xp = null;
    if (passed) {
      // The reward needs access at the moment of the pass (an expired enrollment still sees its score, without XP).
      const found = await lessonForStudent(client, viewer.id, attempt.lesson_id);
      if (found?.allowed) {
        const metadata = { attemptId: attempt.id, correct, total: attempt.total, quizHash: attempt.quiz_hash, preview: Boolean(found.lesson.is_preview) };
        const { rows: [event] } = await client.query(
          `INSERT INTO learning_events (user_id, event_type, source_type, source_id, dedupe_key, verification, metadata)
           VALUES ($1, 'quiz.passed', 'lesson', $2, $3, 'server', $4) ON CONFLICT (user_id, dedupe_key) DO NOTHING RETURNING id`,
          [viewer.id, attempt.lesson_id, `quiz.passed:${attempt.lesson_id}`, JSON.stringify(metadata)]);
        firstPass = Boolean(event);
        if (event) xp = await awardIfEnabled(client, viewer, { eventId: event.id, eventType: "quiz.passed", metadata });
        // Phase 3D: any pass (a revision too, even without new XP) is a learning day; may unlock achievements.
        await recordProgress(client, viewer);
      }
    }
    return { alreadyFinished: false, correct, total: attempt.total, passed, firstPass, answered: Object.keys(attempt.answers ?? {}).length, ...(xp ? { xp } : {}) };
  });
}
