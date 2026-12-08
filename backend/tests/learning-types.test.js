// Learning engine Phase 1 — activity type contracts (no database): validation, public view (no answer leak),
// deterministic grading, normalization, seeded shuffles, content hash, activity input parsing and flags.
import assert from "node:assert/strict";
import test from "node:test";
import {
  ACTIVITY_TYPES, contentHash, gradeResponse, publicActivity, revealCorrection, typeCatalogue, validateActivityBody, ResponseShapeError,
} from "../services/learning/types/index.js";
import { normalizeAnswer, seededShuffle } from "../services/learning/types/common.js";
import { parseActivityInput } from "../services/learning/studio.js";
import { learningFlags, practiceEnabledFor } from "../services/learning/flags.js";
import { importTemplate } from "../services/learning/import-export.js";

/** A version row built from a validated body, like publishActivity stores it. */
function version(type, input, title = "Titre") {
  const checked = validateActivityBody(type, input);
  assert.ok(checked.ok, `${type} example must validate: ${JSON.stringify(checked.errors)}`);
  return { type, title, content: checked.content, solution: checked.solution, evaluation: checked.evaluation };
}

/** Every string that only the solution knows must be absent from the public JSON. */
function assertNoLeak(v, seed = "seed") {
  const view = JSON.stringify(publicActivity(v, seed));
  assert.ok(!view.includes('"solution"') && !view.includes('"answer"') && !view.includes('"answers"') && !view.includes("explanation"),
    `${v.type}: public view must not carry solution fields: ${view}`);
  return JSON.parse(view);
}

test("every type example validates, renders without the answer and grades its own correction as correct", () => {
  assert.equal(ACTIVITY_TYPES.length, 10);
  for (const { type, example } of typeCatalogue()) {
    const v = version(type, example);
    const view = assertNoLeak(v);
    assert.equal(view.type, type);
    const correction = revealCorrection(v);
    // Build the perfect response from the correction (what a student who knows the answer would send).
    const perfect = {
      single_choice: () => ({ answer: correction.answer }),
      multi_choice: () => ({ answers: correction.answers }),
      true_false: () => ({ answer: correction.answer }),
      ordering: () => ({ order: correction.order }),
      reorder_instructions: () => ({ order: correction.order }),
      matching: () => ({ pairs: correction.pairs }),
      fill_code: () => ({ blanks: correction.blanks }),
      predict_output: () => ({ output: correction.output }),
      find_error: () => ({ line: correction.lines[0] }),
      // Browser-checked (Phase 3C): the response is the program and the browser's per-test report.
      code_challenge: () => ({ code: correction.referenceCode, results: v.evaluation.tests.map(() => ({ passed: true })) }),
    }[type]();
    const graded = gradeResponse(v, perfect);
    assert.equal(graded.isCorrect, true, `${type} perfect response`);
    assert.equal(graded.score, graded.maxScore);
  }
});

test("choices: wrong, partial and malformed responses", () => {
  const single = version("single_choice", { content: { prompt: "2 + 2 ?", options: ["3", "4", "5"] }, solution: { answer: "b" } });
  assert.deepEqual(assertNoLeak(single).content.options.map(o => o.id), ["a", "b", "c"]);
  assert.equal(gradeResponse(single, { answer: "a" }).isCorrect, false);
  assert.throws(() => gradeResponse(single, { answer: "z" }), ResponseShapeError);
  assert.throws(() => gradeResponse(single, {}), ResponseShapeError);
  assert.throws(() => gradeResponse(single, null), ResponseShapeError);

  const multi = version("multi_choice", { content: { prompt: "Pairs ?", options: ["2", "3", "4", "5"] }, solution: { answers: ["a", "c"] }, evaluation: { partialCredit: true } });
  assert.equal(gradeResponse(multi, { answers: ["a", "c"] }).isCorrect, true);
  const partial = gradeResponse(multi, { answers: ["a"] });
  assert.equal(partial.isCorrect, false);
  assert.ok(partial.score < partial.maxScore);
  assert.equal(gradeResponse(multi, { answers: ["a", "b", "c"] }).isCorrect, false, "an extra wrong option is never correct");
  assert.throws(() => gradeResponse(multi, { answers: ["a", "a"] }), ResponseShapeError);

  const tf = version("true_false", { content: { prompt: "Python est interprété." }, solution: { answer: true } });
  assert.equal(gradeResponse(tf, { answer: true }).isCorrect, true);
  assert.throws(() => gradeResponse(tf, { answer: "true" }), ResponseShapeError, "strings are not booleans");
});

test("validation reports precise paths and refuses impossible activities", () => {
  const bad = validateActivityBody("single_choice", { content: { prompt: "", options: ["seul"] }, solution: { answer: "x" } });
  assert.equal(bad.ok, false);
  const paths = bad.errors.map(e => e.path);
  assert.ok(paths.includes("content.prompt"));
  assert.ok(paths.some(p => p.startsWith("content.options")));
  const allRight = validateActivityBody("multi_choice", { content: { prompt: "?", options: ["a", "b"] }, solution: { answers: ["a", "b"] } });
  assert.ok(allRight.errors.some(e => e.path === "solution.answers"), "at least one option must be wrong");
  const holes = validateActivityBody("fill_code", { content: { prompt: "?", code: "x = [[2]]" }, solution: { blanks: [["1"]] } });
  assert.ok(holes.errors.some(e => e.path === "content.code"), "blanks must be numbered from 1");
  const line = validateActivityBody("find_error", { content: { prompt: "?", code: "a\nb" }, solution: { lines: [3] } });
  assert.ok(line.errors.some(e => e.path === "solution.lines[0]"));
  assert.equal(validateActivityBody("unknown_type", {}).ok, false);
});

test("ordering and matching: seeded shuffles are stable per attempt, never the solved order, partial details", () => {
  const items = ["un", "deux", "trois", "quatre", "cinq"];
  const v = version("ordering", { content: { prompt: "Ordre", items } });
  const a = publicActivity(v, "attempt-1").content.items.map(i => i.id);
  const b = publicActivity(v, "attempt-1").content.items.map(i => i.id);
  assert.deepEqual(a, b, "same seed, same order (reload-safe)");
  for (let i = 0; i < 30; i++) {
    const order = publicActivity(v, "seed-" + i).content.items.map(item => item.id);
    assert.notDeepEqual(order, v.solution.order, "the public order never gives the answer away");
    assert.equal(new Set(order).size, items.length);
  }
  const swapped = [...v.solution.order]; [swapped[0], swapped[1]] = [swapped[1], swapped[0]];
  const graded = gradeResponse(v, { order: swapped });
  assert.equal(graded.isCorrect, false);
  assert.deepEqual(graded.details, { placed: 3, total: 5 });
  assert.throws(() => gradeResponse(v, { order: v.solution.order.slice(0, 4) }), ResponseShapeError);

  const code = version("reorder_instructions", { content: { prompt: "?", items: ["for i in range(3):", "    print(i)"] } });
  assert.equal(code.content.items[1].text, "    print(i)", "indentation is kept for code lines");
  assert.equal(publicActivity(code, "s").content.code, true);

  const match = version("matching", { content: { prompt: "?", pairs: [{ left: "len", right: "longueur" }, { left: "abs", right: "valeur absolue" }], distractors: ["arrondi"] } });
  const view = assertNoLeak(match).content;
  assert.equal(view.right.length, 3);
  assert.ok(!JSON.stringify(view).includes("pairs"));
  assert.equal(gradeResponse(match, { pairs: { l1: "r1", l2: "x1" } }).isCorrect, false);
  assert.throws(() => gradeResponse(match, { pairs: { l1: "r1" } }), ResponseShapeError);
});

test("text answers: normalization rules are explicit and deterministic", () => {
  assert.equal(normalizeAnswer("  print( x )  "), "print( x )");
  assert.equal(normalizeAnswer("a   b"), "a b");
  assert.equal(normalizeAnswer("Range", { ignoreCase: true }), "range");
  assert.equal(normalizeAnswer("1\r\n2  \n\n", { multiline: true }), normalizeAnswer("1\n2", { multiline: true }));
  const fill = version("fill_code", { content: { prompt: "?", code: "for i in [[1]](5):\n    [[2]](i)" }, solution: { blanks: [["range"], ["print"]] } });
  const view = assertNoLeak(fill).content;
  assert.equal(view.blanks, 2);
  assert.ok(!JSON.stringify(view).includes("range") && !JSON.stringify(view).includes("print"), "blank values never in the view");
  const half = gradeResponse(fill, { blanks: ["range", "show"] });
  assert.equal(half.isCorrect, false);
  assert.equal(half.score, 0.5);
  assert.deepEqual(half.details.blanks, [true, false]);
  assert.equal(gradeResponse(fill, { blanks: ["Range", "print"] }).isCorrect, false, "case matters unless ignoreCase");
  const output = version("predict_output", { content: { prompt: "?", code: "print(1)\nprint(2)" }, solution: { output: "1\n2" } });
  assert.equal(gradeResponse(output, { output: "1\r\n2\n" }).isCorrect, true, "line endings and trailing blank lines are ignored");
  assert.equal(gradeResponse(output, { output: "12" }).isCorrect, false);
});

test("content hash: stable across key order, sensitive to the solution, independent of the title", () => {
  const one = contentHash("true_false", { prompt: "P" }, { answer: true, explanation: null });
  const two = contentHash("true_false", { prompt: "P" }, { explanation: null, answer: true });
  assert.equal(one, two);
  assert.notEqual(one, contentHash("true_false", { prompt: "P" }, { answer: false, explanation: null }));
  assert.equal(seededShuffle([1, 2, 3], "x").length, 3);
});

test("activity input parsing: separate locale / programming language / subject, academic audience, path prefixes", () => {
  const { errors, meta, body } = parseActivityInput({
    externalId: "bac-info-001", type: "true_false", title: "Listes", contentLocale: "en", programmingLanguage: "Python",
    difficulty: 3, estimatedSeconds: 45, audience: { type: "academic", levels: [{ class: "bac", branch: "informatique" }] },
    access: "free", content: { prompt: "A list is mutable." }, solution: { answer: true },
  });
  assert.deepEqual(errors, []);
  assert.equal(meta.contentLocale, "en");
  assert.equal(meta.programmingLanguage, "python");
  assert.equal(body.solution.answer, true);
  const bad = parseActivityInput({ type: "true_false", title: "", audience: { type: "academic", levels: [] }, contentLocale: "français", difficulty: 9,
    content: { prompt: "?" }, solution: {} }, { basePath: "activities[4]." });
  const paths = bad.errors.map(e => e.path);
  for (const expected of ["activities[4].title", "activities[4].audience.levels", "activities[4].contentLocale", "activities[4].difficulty", "activities[4].solution.answer"]) {
    assert.ok(paths.includes(expected), `missing ${expected} in ${paths}`);
  }
  const general = parseActivityInput({ type: "true_false", title: "x", audience: { type: "general", levels: [{ class: "bac" }] }, content: { prompt: "?" }, solution: { answer: false } });
  assert.ok(general.errors.some(e => e.path === "audience.levels"));
});

test("import template: one valid example per type, every activity parses", () => {
  const template = importTemplate();
  assert.equal(template.format, "synta-activities");
  assert.equal(template.activities.length, ACTIVITY_TYPES.length);
  for (const [index, activity] of template.activities.entries()) {
    const checked = validateActivityBody(activity.type, activity);
    assert.ok(checked.ok, `template activity ${index}: ${JSON.stringify(checked.errors)}`);
  }
});

test("flags: off by default, students only, optional pilot list", () => {
  assert.deepEqual({ ...learningFlags({}), pilotUserIds: null }, {
    studio: false, practice: false, xp: false, quizServerGrading: false, lessonEvidence: false, practiceXp: false, xpAllStudents: false, pilotUserIds: null,
  }, "Phase 2 flags are off by default too");
  const student = { id: "11111111-1111-4111-8111-111111111111", role: "user" };
  assert.equal(practiceEnabledFor(student, {}), false);
  assert.equal(practiceEnabledFor(student, { LEARNING_PRACTICE_ENABLED: "true" }), true);
  assert.equal(practiceEnabledFor({ ...student, role: "admin" }, { LEARNING_PRACTICE_ENABLED: "true" }), false);
  assert.equal(practiceEnabledFor(student, { LEARNING_PRACTICE_ENABLED: "1", LEARNING_PILOT_USER_IDS: "22222222-2222-4222-8222-222222222222" }), false);
  assert.equal(practiceEnabledFor(student, { LEARNING_PRACTICE_ENABLED: "1", LEARNING_PILOT_USER_IDS: student.id.toUpperCase() }), true);
});
