// Choice activities: single_choice, multi_choice, true_false. Graded exactly on the server.
import { Checker, LIMITS, ResponseShapeError, explanationOf, publicBase, result, seededShuffle } from "./common.js";

function baseContent(checker, content) {
  return {
    prompt: checker.text(content?.prompt, "content.prompt", { max: LIMITS.prompt }),
    code: checker.code(content?.code, "content.code"),
    hints: checker.hints(content?.hints, "content.hints"),
  };
}

function choiceEvaluation(checker, evaluation) {
  const shuffle = checker.bool(evaluation?.shuffle, "evaluation.shuffle", { required: false }) ?? false;
  return { shuffle };
}

function publicOptions(version, seed) {
  const options = version.content.options.map(({ id, text }) => ({ id, text }));
  return version.evaluation?.shuffle ? seededShuffle(options, seed, { avoidIdentity: false }) : options;
}

const optionIds = version => new Set(version.content.options.map(option => option.id));

export const singleChoice = {
  type: "single_choice",
  label: "Choix unique",
  validate(input) {
    const checker = new Checker();
    const content = { ...baseContent(checker, input.content), options: checker.items(input.content?.options, "content.options", { min: 2, max: 8 }) };
    const answer = input.solution?.answer;
    if (answer === undefined || answer === null || answer === "") checker.fail("solution.answer", "est obligatoire (id de la bonne option).");
    else if (!content.options.some(option => option?.id === String(answer))) checker.fail("solution.answer", `« ${answer} » ne correspond à aucune option.`);
    const solution = { answer: String(answer ?? ""), explanation: explanationOf(checker, input.solution) };
    return { checker, content, solution, evaluation: choiceEvaluation(checker, input.evaluation) };
  },
  publicView(version, seed) { return { ...publicBase(version.content), options: publicOptions(version, seed) }; },
  grade(version, response) {
    const answer = response?.answer;
    if (typeof answer !== "string" || !optionIds(version).has(answer)) throw new ResponseShapeError("Choisis une réponse.");
    return result(answer === version.solution.answer);
  },
  reveal(version) { return { answer: version.solution.answer, explanation: version.solution.explanation ?? null }; },
  example: {
    content: { prompt: "Quelle instruction affiche un texte en Python ?", options: [{ id: "a", text: "print()" }, { id: "b", text: "input()" }, { id: "c", text: "len()" }], hints: ["Pense à « imprimer » en anglais."] },
    solution: { answer: "a", explanation: "print() affiche une valeur dans la console." },
  },
};

export const multiChoice = {
  type: "multi_choice",
  label: "Choix multiples",
  validate(input) {
    const checker = new Checker();
    const content = { ...baseContent(checker, input.content), options: checker.items(input.content?.options, "content.options", { min: 2, max: 10 }) };
    const raw = checker.array(input.solution?.answers, "solution.answers", { min: 1, max: 10 }) ?? [];
    const answers = [...new Set(raw.map(String))];
    if (answers.length !== raw.length) checker.fail("solution.answers", "contient un doublon.");
    for (const answer of answers) if (!content.options.some(option => option?.id === answer)) checker.fail("solution.answers", `« ${answer} » ne correspond à aucune option.`);
    if (answers.length && answers.length === content.options.length) checker.fail("solution.answers", "au moins une option doit être fausse.");
    const evaluation = {
      ...choiceEvaluation(checker, input.evaluation),
      partialCredit: checker.bool(input.evaluation?.partialCredit, "evaluation.partialCredit", { required: false }) ?? false,
    };
    return { checker, content, solution: { answers, explanation: explanationOf(checker, input.solution) }, evaluation };
  },
  publicView(version, seed) { return { ...publicBase(version.content), options: publicOptions(version, seed), multiple: true }; },
  grade(version, response) {
    const ids = optionIds(version);
    const chosen = response?.answers;
    if (!Array.isArray(chosen) || !chosen.length || chosen.length > ids.size || chosen.some(id => typeof id !== "string" || !ids.has(id))
      || new Set(chosen).size !== chosen.length) throw new ResponseShapeError("Choisis au moins une réponse.");
    const expected = new Set(version.solution.answers);
    const right = chosen.filter(id => expected.has(id)).length;
    const wrong = chosen.length - right;
    const exact = wrong === 0 && right === expected.size;
    const score = version.evaluation?.partialCredit ? Math.max(0, (right - wrong) / expected.size) : (exact ? 1 : 0);
    return result(exact, { score });
  },
  reveal(version) { return { answers: [...version.solution.answers], explanation: version.solution.explanation ?? null }; },
  example: {
    content: { prompt: "Quels types sont des séquences en Python ?", options: [{ id: "a", text: "list" }, { id: "b", text: "str" }, { id: "c", text: "int" }, { id: "d", text: "tuple" }] },
    solution: { answers: ["a", "b", "d"], explanation: "int n'est pas une séquence : on ne peut pas l'indexer." },
    evaluation: { partialCredit: false },
  },
};

export const trueFalse = {
  type: "true_false",
  label: "Vrai ou faux",
  validate(input) {
    const checker = new Checker();
    const content = baseContent(checker, input.content);
    const answer = checker.bool(input.solution?.answer, "solution.answer");
    return { checker, content, solution: { answer, explanation: explanationOf(checker, input.solution) }, evaluation: {} };
  },
  publicView(version) { return publicBase(version.content); },
  grade(version, response) {
    if (typeof response?.answer !== "boolean") throw new ResponseShapeError("Choisis Vrai ou Faux.");
    return result(response.answer === version.solution.answer);
  },
  reveal(version) { return { answer: version.solution.answer, explanation: version.solution.explanation ?? null }; },
  example: {
    content: { prompt: "En Python, une liste peut contenir des éléments de types différents.", code: "valeurs = [1, \"deux\", 3.0]" },
    solution: { answer: true, explanation: "Une liste Python est hétérogène." },
  },
};
