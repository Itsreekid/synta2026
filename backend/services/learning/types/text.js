// Text activities: fill_code (blanks), predict_output, find_error. Graded on the server with explicit normalization.
import { Checker, LIMITS, ResponseShapeError, explanationOf, normalizeAnswer, publicBase, result } from "./common.js";

const BLANK = /\[\[(\d{1,2})\]\]/g;

function normalizationOptions(checker, evaluation, defaults) {
  return {
    ignoreCase: checker.bool(evaluation?.ignoreCase, "evaluation.ignoreCase", { required: false }) ?? defaults.ignoreCase,
    collapseSpaces: checker.bool(evaluation?.collapseSpaces, "evaluation.collapseSpaces", { required: false }) ?? defaults.collapseSpaces,
  };
}

function variants(checker, value, path, max = 10) {
  const list = Array.isArray(value) ? value : [value];
  if (!list.length || list.length > max) return checker.fail(path, `doit contenir 1 à ${max} réponses acceptées.`) ?? [];
  return list.map((item, index) => {
    if (typeof item !== "string" && typeof item !== "number") return checker.fail(`${path}[${index}]`, "doit être un texte.");
    const text = String(item).replace(/\r\n?/g, "\n");
    if (!text.trim()) return checker.fail(`${path}[${index}]`, "ne peut pas être vide.");
    if (text.length > LIMITS.answerText) return checker.fail(`${path}[${index}]`, `dépasse ${LIMITS.answerText} caractères.`);
    return text;
  }).filter(item => item !== undefined);
}

export const fillCode = {
  type: "fill_code",
  label: "Compléter le code",
  validate(input) {
    const checker = new Checker();
    const code = checker.code(input.content?.code, "content.code", { required: true });
    const markers = code ? [...code.matchAll(BLANK)].map(match => Number(match[1])) : [];
    if (code && !markers.length) checker.fail("content.code", "doit contenir au moins un trou [[1]].");
    if (markers.some((number, index) => number !== index + 1)) checker.fail("content.code", "les trous doivent être numérotés [[1]], [[2]]… dans l'ordre, sans répétition.");
    const content = { prompt: checker.text(input.content?.prompt, "content.prompt", { max: LIMITS.prompt }), code, hints: checker.hints(input.content?.hints, "content.hints") };
    const blanks = checker.array(input.solution?.blanks, "solution.blanks", { min: 1, max: 20 }) ?? [];
    if (markers.length && blanks.length !== markers.length) checker.fail("solution.blanks", `doit contenir ${markers.length} réponse(s), une par trou.`);
    const solution = { blanks: blanks.map((value, index) => variants(checker, value, `solution.blanks[${index}]`)), explanation: explanationOf(checker, input.solution) };
    return { checker, content, solution, evaluation: normalizationOptions(checker, input.evaluation, { ignoreCase: false, collapseSpaces: true }) };
  },
  publicView(version) {
    // Split around the markers: the student sees the code with numbered inputs, never the expected values.
    const parts = [];
    let last = 0;
    for (const match of version.content.code.matchAll(BLANK)) {
      parts.push({ text: version.content.code.slice(last, match.index) }, { blank: Number(match[1]) });
      last = match.index + match[0].length;
    }
    parts.push({ text: version.content.code.slice(last) });
    return { prompt: version.content.prompt, ...(version.content.hints?.length ? { hints: [...version.content.hints] } : {}), parts, blanks: version.solution.blanks.length };
  },
  grade(version, response) {
    const answers = response?.blanks;
    const expected = version.solution.blanks;
    if (!Array.isArray(answers) || answers.length !== expected.length || answers.some(value => typeof value !== "string" || value.length > 500)) {
      throw new ResponseShapeError("Remplis chaque trou.");
    }
    const options = version.evaluation ?? {};
    const correct = answers.map((value, index) => expected[index].some(variant => normalizeAnswer(variant, options) === normalizeAnswer(value, options)));
    const right = correct.filter(Boolean).length;
    return result(right === expected.length, { score: right / expected.length, details: { blanks: correct } });
  },
  reveal(version) { return { blanks: version.solution.blanks.map(list => list[0]), explanation: version.solution.explanation ?? null }; },
  example: {
    content: { prompt: "Complète la boucle pour afficher les nombres de 0 à 4.", code: "for i in [[1]](5):\n    [[2]](i)" },
    solution: { blanks: [["range"], ["print"]], explanation: "range(5) produit 0, 1, 2, 3, 4 ; print affiche chaque valeur." },
  },
};

export const predictOutput = {
  type: "predict_output",
  label: "Prédire l'affichage",
  validate(input) {
    const checker = new Checker();
    const content = {
      prompt: checker.text(input.content?.prompt, "content.prompt", { max: LIMITS.prompt }),
      code: checker.code(input.content?.code, "content.code", { required: true }),
      hints: checker.hints(input.content?.hints, "content.hints"),
    };
    const output = variants(checker, input.solution?.output, "solution.output", 1)[0];
    const accepted = input.solution?.accepted === undefined ? [] : variants(checker, input.solution.accepted, "solution.accepted", 5);
    const solution = { output, accepted, explanation: explanationOf(checker, input.solution) };
    return { checker, content, solution, evaluation: normalizationOptions(checker, input.evaluation, { ignoreCase: false, collapseSpaces: false }) };
  },
  publicView(version) { return publicBase(version.content); },
  grade(version, response) {
    if (typeof response?.output !== "string" || response.output.length > LIMITS.answerText) throw new ResponseShapeError("Écris l'affichage attendu.");
    const options = { ...version.evaluation, multiline: true };
    const given = normalizeAnswer(response.output, options);
    return result([version.solution.output, ...(version.solution.accepted ?? [])].some(value => normalizeAnswer(value, options) === given));
  },
  reveal(version) { return { output: version.solution.output, explanation: version.solution.explanation ?? null }; },
  example: {
    content: { prompt: "Qu'affiche ce programme ?", code: "x = 3\nfor i in range(2):\n    x = x * 2\nprint(x)" },
    solution: { output: "12", explanation: "x vaut 3, puis 6, puis 12." },
  },
};

export const findError = {
  type: "find_error",
  label: "Trouver l'erreur",
  validate(input) {
    const checker = new Checker();
    const code = checker.code(input.content?.code, "content.code", { required: true });
    const lineCount = code ? code.split("\n").length : 0;
    if (code && lineCount > 60) checker.fail("content.code", "ne peut pas dépasser 60 lignes.");
    const content = { prompt: checker.text(input.content?.prompt, "content.prompt", { max: LIMITS.prompt }), code, hints: checker.hints(input.content?.hints, "content.hints") };
    const lines = checker.array(input.solution?.lines, "solution.lines", { min: 1, max: 5 }) ?? [];
    for (const [index, line] of lines.entries()) {
      if (!Number.isInteger(line) || line < 1 || line > lineCount) checker.fail(`solution.lines[${index}]`, `doit être un numéro de ligne entre 1 et ${lineCount}.`);
    }
    return { checker, content, solution: { lines: [...new Set(lines)], explanation: explanationOf(checker, input.solution) }, evaluation: {} };
  },
  publicView(version) { return { ...publicBase(version.content), lines: version.content.code.split("\n").length }; },
  grade(version, response) {
    const line = response?.line;
    if (!Number.isInteger(line) || line < 1 || line > version.content.code.split("\n").length) throw new ResponseShapeError("Choisis la ligne qui contient l'erreur.");
    return result(version.solution.lines.includes(line));
  },
  reveal(version) { return { lines: [...version.solution.lines], explanation: version.solution.explanation ?? null }; },
  example: {
    content: { prompt: "Quelle ligne contient l'erreur ?", code: "n = int(input(\"n = \"))\nif n % 2 = 0:\n    print(\"pair\")" },
    solution: { lines: [2], explanation: "La comparaison s'écrit == ; = est une affectation." },
  },
};
