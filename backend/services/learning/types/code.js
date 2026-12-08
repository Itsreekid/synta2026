// Code challenge (Phase 3C v1, « Défis de code »): the student writes a Python program in Code Pratique and the
// BROWSER runs it against the tests (public/js/code-challenge-runner.js, a terminable Skulpt worker). The server never
// runs student code. A submission therefore only records what the browser reported (verification 'browser'): it is
// history and feedback, never a reward, an « activity.solved » event or verified mastery (services/learning/practice.js).
// In v1 every test is visible to the browser, so nothing here is secret except the reference correction.
// evaluation.compare ("lines-trimmed" default, "whitespace", "numeric") is checked here and applied in the browser by
// the same module, public/js/code-output-compare.js (docs/LEARNING_ACTIVITY_IMPORT_FORMAT.md §4.1).
import { Checker, LIMITS, ResponseShapeError, result } from "./common.js";
import { COMPARE_MODES, DEFAULT_COMPARE, isNumericAnswer, normalizeLines } from "../../../public/js/code-output-compare.js";

export const CODE_LIMITS = Object.freeze({
  examples: 5, tests: 10, ioText: 500, evaluationBytes: 4000,
  timeLimitMs: { min: 500, max: 5000, default: 2000 },
});

function ioText(checker, value, path, { required }) {
  if (value === undefined || value === null) return required ? checker.fail(path, "est obligatoire (\"\" si vide).") : "";
  if (typeof value !== "string") return checker.fail(path, "doit être un texte (lignes séparées par \\n).");
  const text = value.replace(/\r\n?/g, "\n");
  if (text.length > CODE_LIMITS.ioText) return checker.fail(path, `dépasse ${CODE_LIMITS.ioText} caractères.`);
  return text;
}

function ioCases(checker, value, path, { min, max, outputRequired }) {
  const list = checker.array(value, path, { min, max }) ?? [];
  return list.map((item, index) => {
    if (!checker.object(item, `${path}[${index}]`)) return undefined;
    const output = ioText(checker, item.output, `${path}[${index}].output`, { required: true });
    if (outputRequired && typeof output === "string" && !output.trim()) checker.fail(`${path}[${index}].output`, "ne peut pas être vide.");
    const label = item.label === undefined ? undefined : checker.text(item.label, `${path}[${index}].label`, { max: 80, multiline: false });
    return { ...(label ? { label } : {}), input: ioText(checker, item.input, `${path}[${index}].input`, { required: false }), output };
  }).filter(Boolean);
}

/** Default comparison ("lines-trimmed"): trailing spaces and blank edge lines ignored. Shared with the browser. */
export { normalizeLines as normalizeProgramOutput };

const COMPARE_LABELS = "« lines-trimmed » (affichage exact, par défaut), « whitespace » (espaces libres entre les mots) ou « numeric » (un seul nombre, texte libre autour)";

/** evaluation.compare: absent means the default; anything else must be a known mode (never silently loosened). */
function compareMode(checker, value) {
  if (value === undefined || value === null) return DEFAULT_COMPARE;
  if (typeof value !== "string" || !COMPARE_MODES.includes(value)) {
    checker.fail("evaluation.compare", `mode de comparaison inconnu : choisis ${COMPARE_LABELS}.`);
    return DEFAULT_COMPARE;
  }
  return value;
}

/** In "numeric" mode every expected output (tests and examples) is exactly one number, so the answer is unambiguous. */
function checkNumericOutputs(checker, cases, path) {
  cases.forEach((item, index) => {
    if (typeof item.output === "string" && !isNumericAnswer(item.output)) {
      checker.fail(`${path}[${index}].output`, "doit être un seul nombre (par exemple 13, -1 ou 2.5) en mode « numeric ».");
    }
  });
}

export const codeChallenge = {
  type: "code_challenge",
  label: "Défi de code",
  evaluationMode: "browser",
  validate(input) {
    const checker = new Checker();
    const content = {
      statement: checker.text(input.content?.statement, "content.statement", { max: LIMITS.prompt }),
      starterCode: checker.code(input.content?.starterCode, "content.starterCode"),
      examples: ioCases(checker, input.content?.examples, "content.examples", { min: 1, max: CODE_LIMITS.examples, outputRequired: true }),
      hints: checker.hints(input.content?.hints, "content.hints"),
    };
    const tests = ioCases(checker, input.evaluation?.tests, "evaluation.tests", { min: 1, max: CODE_LIMITS.tests, outputRequired: true });
    let timeLimitMs = input.evaluation?.timeLimitMs ?? CODE_LIMITS.timeLimitMs.default;
    if (!Number.isInteger(timeLimitMs) || timeLimitMs < CODE_LIMITS.timeLimitMs.min || timeLimitMs > CODE_LIMITS.timeLimitMs.max) {
      checker.fail("evaluation.timeLimitMs", `doit être un entier entre ${CODE_LIMITS.timeLimitMs.min} et ${CODE_LIMITS.timeLimitMs.max} (millisecondes par test).`);
      timeLimitMs = CODE_LIMITS.timeLimitMs.default;
    }
    const compare = compareMode(checker, input.evaluation?.compare);
    if (compare === "numeric") {
      checkNumericOutputs(checker, tests, "evaluation.tests");
      checkNumericOutputs(checker, content.examples, "content.examples");
    }
    const evaluation = { tests, compare, timeLimitMs };
    if (Buffer.byteLength(JSON.stringify(evaluation)) > CODE_LIMITS.evaluationBytes) {
      checker.fail("evaluation.tests", `les tests dépassent ${CODE_LIMITS.evaluationBytes} octets : raccourcis les entrées ou les sorties.`);
    }
    const solution = {
      explanation: checker.text(input.solution?.explanation, "solution.explanation", { max: LIMITS.explanation }),
      referenceCode: checker.code(input.solution?.referenceCode, "solution.referenceCode", { required: true }),
    };
    return { checker, content, solution, evaluation };
  },
  publicView(version) {
    const { content, evaluation } = version;
    return {
      statement: content.statement,
      ...(content.starterCode ? { starterCode: content.starterCode } : {}),
      examples: content.examples.map(example => ({ ...example })),
      ...(content.hints?.length ? { hints: [...content.hints] } : {}),
      // v1: the browser runs every test, so they are public (documented limitation; never a reward source).
      tests: evaluation.tests.map(test => ({ ...test })),
      compare: evaluation.compare, timeLimitMs: evaluation.timeLimitMs,
    };
  },
  /** Records what the browser reported. Shape-checked only: the result is the student's own claim. */
  grade(version, response) {
    const tests = version.evaluation.tests;
    if (typeof response?.code !== "string" || !response.code.trim() || response.code.length > LIMITS.code) {
      throw new ResponseShapeError("Écris ton programme avant de le vérifier.");
    }
    const results = response.results;
    if (!Array.isArray(results) || results.length !== tests.length || results.some(item => typeof item?.passed !== "boolean")) {
      throw new ResponseShapeError("Relance la vérification : le résultat des tests est incomplet.");
    }
    const passed = results.filter(item => item.passed).length;
    return result(passed === tests.length, { score: passed / tests.length, details: { passed, total: tests.length } });
  },
  reveal(version) { return { explanation: version.solution.explanation, referenceCode: version.solution.referenceCode }; },
  example: {
    content: {
      statement: "Écris un programme qui lit un entier n et affiche « pair » si n est pair, sinon « impair ».",
      starterCode: "n = int(input())\n",
      examples: [{ input: "4", output: "pair" }, { input: "7", output: "impair" }],
      hints: ["Le reste de la division par 2 s'obtient avec n % 2."],
    },
    evaluation: { tests: [{ input: "4", output: "pair" }, { input: "7", output: "impair" }, { input: "0", output: "pair" }, { input: "-3", output: "impair" }], timeLimitMs: 2000 },
    solution: {
      explanation: "n % 2 vaut 0 pour un nombre pair (y compris 0 et les négatifs pairs) : un seul if/else suffit.",
      referenceCode: "n = int(input())\nif n % 2 == 0:\n    print(\"pair\")\nelse:\n    print(\"impair\")",
    },
  },
};
