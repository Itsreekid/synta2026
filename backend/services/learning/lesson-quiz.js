// Lesson « mini-défi » grading on the server. Lesson quizzes live in lessons.content ({version, questions[3], timeLimitSeconds})
// and are validated by isValidInteractiveQuiz (routes/admin-api.js). The five question shapes are graded here exactly like the
// historical browser player did (course-details.js), so a student's result never changes when grading moves to the server.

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
