// Lesson « mini-défi » grading on the server. Lesson quizzes live in lessons.content ({version, questions[3], timeLimitSeconds})
// and are validated by isValidInteractiveQuiz (routes/admin-api.js). The five question shapes are graded here exactly like the
// historical browser player did (course-details.js), so a student's result never changes when grading moves to the server.
import { randomInt } from "node:crypto";
import { enrollmentAccess } from "../../utils/offerAccess.js";

/** The lesson (or null) and whether this student may open it: preview, or an active (or timed) enrollment. */
export async function lessonForStudent(db, userId, lessonId, columns = "l.is_preview") {
  const { rows: [row] } = await db.query(
    `SELECT ${columns},
            EXISTS (
              SELECT 1
              FROM course_modules cm
              JOIN enrollments e ON e.course_id = cm.course_id
              WHERE cm.module_id = l.module_id
                AND e.user_id = $1
                AND ${enrollmentAccess("e")}
            ) AS enrolled
     FROM lessons l
     WHERE l.id = $2`,
    [userId, lessonId]
  );
  return row ? { lesson: row, allowed: row.is_preview || row.enrolled } : null;
}

function shuffled(items) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index--) {
    const other = randomInt(index + 1);
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}

/** A question without its answer (server-graded mode): ordering items and matching choices are shuffled by the server. */
export function publicLessonQuestion(question) {
  const base = { type: question.type, text: question.text, ...(question.code ? { code: question.code } : {}) };
  switch (question.type) {
    case "multiple_choice":
    case "code_drag_drop":
      return { ...base, options: [...(question.options ?? [])] };
    case "true_false":
      return base;
    case "ordering":
      return { ...base, items: shuffled(question.items ?? question.answer ?? []) };
    case "matching":
      // Right answers and the optional wrong ones (distractors) are mixed in one list: nothing tells them apart.
      return { ...base, pairs: (question.pairs ?? []).map(pair => ({ left: pair.left })),
        rights: shuffled([...new Set([...(question.pairs ?? []).map(pair => pair.right), ...(question.distractors ?? [])])]) };
    default:
      return base;
  }
}

/** The lesson payload a student receives in server-graded mode: same shape, no answers. */
export function publicQuizContent(content) {
  const questions = Array.isArray(content?.questions) ? content.questions.map(publicLessonQuestion) : [];
  return { version: content?.version, timeLimitSeconds: content?.timeLimitSeconds, questions, graded: "server" };
}

/** Normalizes a response for one question; returns null when its shape does not fit the question. */
function readResponse(question, response) {
  switch (question?.type) {
    case "multiple_choice":
    case "code_drag_drop":
      return typeof response === "string" && response.length <= 1000 ? response : null;
    case "true_false":
      return typeof response === "boolean" ? response : null;
    case "ordering":
      return Array.isArray(response) && response.length === (question.answer ?? []).length && response.every(item => typeof item === "string" && item.length <= 1000)
        ? response : null;
    case "matching": {
      if (!response || typeof response !== "object" || Array.isArray(response)) return null;
      const pairs = question.pairs ?? [];
      const out = {};
      for (let index = 0; index < pairs.length; index++) {
        const value = response[index] ?? response[String(index)];
        if (typeof value !== "string" || value.length > 1000) return null;
        out[index] = value;
      }
      return Object.keys(response).length === pairs.length ? out : null;
    }
    default:
      return null;
  }
}

/** { ok:false } for a malformed response, else { ok:true, isCorrect, correction } (correction = what the player shows). */
export function gradeLessonQuestion(question, response) {
  const value = readResponse(question, response);
  if (value === null) return { ok: false };
  let isCorrect = false;
  if (question.type === "multiple_choice" || question.type === "code_drag_drop" || question.type === "true_false") isCorrect = value === question.answer;
  else if (question.type === "ordering") isCorrect = value.every((item, index) => item === question.answer[index]);
  else if (question.type === "matching") isCorrect = question.pairs.every((pair, index) => value[index] === pair.right);
  return { ok: true, isCorrect, correction: correctionOf(question) };
}

export function correctionOf(question) {
  if (question.type === "matching") return { pairs: question.pairs.map(pair => ({ left: pair.left, right: pair.right })) };
  return { answer: question.answer };
}

/** « q1 » … « qN » (the id the legacy player sends) → 0-based index, or null. */
export function questionIndexOf(questionId, count) {
  const match = /^q([1-9][0-9]?)$/.exec(String(questionId ?? ""));
  const index = match ? Number(match[1]) - 1 : -1;
  return index >= 0 && index < count ? index : null;
}

export function quizQuestions(lesson) {
  const questions = lesson?.content?.questions;
  return lesson?.type === "quiz" && Array.isArray(questions) ? questions : [];
}
