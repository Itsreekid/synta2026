// Order and pairing activities: ordering, reorder_instructions (code lines), matching. Graded exactly on the server.
// The stored item order is the author's; students always receive a seeded shuffle, so the order never leaks.
import { Checker, LIMITS, ResponseShapeError, explanationOf, publicBase, result, seededShuffle } from "./common.js";

function validateOrdering(input, { code }) {
  const checker = new Checker();
  const content = {
    prompt: checker.text(input.content?.prompt, "content.prompt", { max: LIMITS.prompt }),
    items: checker.items(input.content?.items, "content.items", { min: 2, max: code ? 20 : 12, maxText: code ? 300 : LIMITS.option, code }),
    hints: checker.hints(input.content?.hints, "content.hints"),
  };
  const ids = content.items.map(item => item?.id);
  // Default: the items are written in the correct order.
  let order = input.solution?.order;
  if (order === undefined || order === null) order = ids;
  else if (checker.array(order, "solution.order", { min: 2, max: 20 })) {
    order = order.map(String);
    if (order.length !== ids.length || new Set(order).size !== order.length || order.some(id => !ids.includes(id))) {
      checker.fail("solution.order", "doit contenir chaque id de content.items exactement une fois.");
    }
  }
  return { checker, content, solution: { order: Array.isArray(order) ? order.map(String) : [], explanation: explanationOf(checker, input.solution) }, evaluation: {} };
}

function gradeOrdering(version, response) {
  const expected = version.solution.order;
  const order = response?.order;
  if (!Array.isArray(order) || order.length !== expected.length || new Set(order).size !== order.length
    || order.some(id => typeof id !== "string" || !expected.includes(id))) throw new ResponseShapeError("Remets tous les éléments dans l'ordre.");
  const placed = order.filter((id, index) => id === expected[index]).length;
  return result(placed === expected.length, { details: { placed, total: expected.length } });
}

function orderingType(type, label, code) {
  return {
    type, label,
    validate: input => validateOrdering(input, { code }),
    publicView(version, seed) {
      return { prompt: version.content.prompt, ...(version.content.hints?.length ? { hints: [...version.content.hints] } : {}),
        items: seededShuffle(version.content.items.map(({ id, text }) => ({ id, text })), seed), code };
    },
    grade: gradeOrdering,
    reveal(version) { return { order: [...version.solution.order], explanation: version.solution.explanation ?? null }; },
  };
}

export const ordering = {
  ...orderingType("ordering", "Remettre dans l'ordre", false),
  example: {
    content: { prompt: "Remets les étapes de la résolution d'un problème dans l'ordre.", items: ["Comprendre l'énoncé", "Écrire l'algorithme", "Traduire en Python", "Tester le programme"] },
    solution: { explanation: "On comprend, on conçoit, on code, puis on teste." },
  },
};

export const reorderInstructions = {
  ...orderingType("reorder_instructions", "Remettre les instructions dans l'ordre", true),
  example: {
    content: { prompt: "Remets les instructions dans l'ordre pour afficher la somme de 1 à 5.", items: ["s = 0", "for i in range(1, 6):", "    s = s + i", "print(s)"] },
    solution: { explanation: "On initialise s, on boucle en ajoutant i, puis on affiche s après la boucle." },
  },
};

export const matching = {
  type: "matching",
  label: "Associer",
  validate(input) {
    const checker = new Checker();
    const raw = input.content ?? {};
    let left; let right; let pairs;
    if (raw.pairs !== undefined) {
      // Author-friendly form: [{ left, right }, …] (+ optional extra distractors on the right).
      const list = checker.array(raw.pairs, "content.pairs", { min: 2, max: 10 }) ?? [];
      left = list.map((pair, index) => ({ id: `l${index + 1}`, text: checker.text(pair?.left, `content.pairs[${index}].left`, { max: LIMITS.option }) }));
      right = list.map((pair, index) => ({ id: `r${index + 1}`, text: checker.text(pair?.right, `content.pairs[${index}].right`, { max: LIMITS.option }) }));
      const extras = raw.distractors === undefined ? [] : (checker.array(raw.distractors, "content.distractors", { max: 5 }) ?? []);
      extras.forEach((text, index) => right.push({ id: `x${index + 1}`, text: checker.text(text, `content.distractors[${index}]`, { max: LIMITS.option }) }));
      pairs = Object.fromEntries(left.map((item, index) => [item.id, `r${index + 1}`]));
    } else {
      left = checker.items(raw.left, "content.left", { min: 2, max: 10 });
      right = checker.items(raw.right, "content.right", { min: 2, max: 15 });
      pairs = input.solution?.pairs;
      if (!checker.object(pairs, "solution.pairs")) pairs = {};
      const leftIds = new Set(left.map(item => item?.id));
      const rightIds = new Set(right.map(item => item?.id));
      for (const id of leftIds) if (!rightIds.has(pairs[id])) checker.fail(`solution.pairs.${id}`, "doit indiquer l'id d'un élément de droite.");
      for (const id of Object.keys(pairs)) if (!leftIds.has(id)) checker.fail(`solution.pairs.${id}`, "ne correspond à aucun élément de gauche.");
      pairs = Object.fromEntries([...leftIds].map(id => [id, String(pairs[id] ?? "")]));
    }
    const content = { prompt: checker.text(raw.prompt, "content.prompt", { max: LIMITS.prompt }), left, right, hints: checker.hints(raw.hints, "content.hints") };
    return { checker, content, solution: { pairs, explanation: explanationOf(checker, input.solution) }, evaluation: {} };
  },
  publicView(version, seed) {
    return { ...publicBase(version.content), left: version.content.left.map(({ id, text }) => ({ id, text })),
      right: seededShuffle(version.content.right.map(({ id, text }) => ({ id, text })), seed, { avoidIdentity: false }) };
  },
  grade(version, response) {
    const pairs = response?.pairs;
    const leftIds = version.content.left.map(item => item.id);
    const rightIds = new Set(version.content.right.map(item => item.id));
    if (!pairs || typeof pairs !== "object" || Array.isArray(pairs) || Object.keys(pairs).length !== leftIds.length
      || leftIds.some(id => typeof pairs[id] !== "string" || !rightIds.has(pairs[id]))) throw new ResponseShapeError("Associe chaque élément.");
    const right = leftIds.filter(id => pairs[id] === version.solution.pairs[id]).length;
    return result(right === leftIds.length, { details: { matched: right, total: leftIds.length } });
  },
  reveal(version) { return { pairs: { ...version.solution.pairs }, explanation: version.solution.explanation ?? null }; },
  example: {
    content: { prompt: "Associe chaque fonction à son rôle.", pairs: [{ left: "len()", right: "Longueur d'une séquence" }, { left: "range()", right: "Suite d'entiers" }, { left: "input()", right: "Lecture au clavier" }], distractors: ["Arrondi d'un réel"] },
    solution: { explanation: "len mesure, range génère, input lit." },
  },
};
