// =====================================================
// LEARNING ENGINE — activity type registry
// Adding a type = one module here (validate / publicView / grade / reveal / example), one student renderer
// (public/js/practice-player.js), one admin form (public/admin/js/learning-bank.js) and the value in the
// learning_activities.type CHECK (additive migration). Attempts, events and later XP/challenges never change.
// =====================================================
import { createHash } from "node:crypto";
import { multiChoice, singleChoice, trueFalse } from "./choice.js";
import { matching, ordering, reorderInstructions } from "./sequence.js";
import { fillCode, findError, predictOutput } from "./text.js";
import { codeChallenge } from "./code.js";

export { ResponseShapeError } from "./common.js";

const MODULES = [singleChoice, multiChoice, trueFalse, ordering, reorderInstructions, matching, fillCode, predictOutput, findError, codeChallenge];
const REGISTRY = new Map(MODULES.map(module => [module.type, module]));

export const ACTIVITY_TYPES = Object.freeze(MODULES.map(module => module.type));
/** Default: graded on the server. A module may declare evaluationMode 'browser' (code_challenge: Code Pratique). */
export const EVALUATION_MODE = "server";
/** Types solved in Code Pratique, never in Entraînement sessions, modes or the Quiz du jour (Phase 3C). */
export const CODE_PRATIQUE_TYPES = Object.freeze(["code_challenge"]);

export function activityType(type) { return REGISTRY.get(type) ?? null; }
export function evaluationModeOf(type) { return REGISTRY.get(type)?.evaluationMode ?? EVALUATION_MODE; }

export function typeCatalogue() {
  return MODULES.map(module => ({ type: module.type, label: module.label, example: module.example }));
}

/** Drops undefined values and empty optional arrays so stored JSON stays small and stable. */
function compact(value) {
  if (Array.isArray(value)) return value.map(compact);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key, item]) => item !== undefined && !(key === "hints" && Array.isArray(item) && !item.length)
      && !(key === "accepted" && Array.isArray(item) && !item.length))
    .map(([key, item]) => [key, compact(item)]));
}

/**
 * Validates type-specific input { content, solution, evaluation }.
 * Returns { ok, errors: [{ path, message }], content, solution, evaluation } with normalized values.
 */
export function validateActivityBody(type, input) {
  const module = activityType(type);
  if (!module) return { ok: false, errors: [{ path: "type", message: `type inconnu (${ACTIVITY_TYPES.join(", ")}).` }] };
  const { checker, content, solution, evaluation } = module.validate(input ?? {});
  if (checker.errors.length) return { ok: false, errors: checker.errors };
  return { ok: true, errors: [], content: compact(content), solution: compact(solution), evaluation: compact(evaluation) };
}

function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stable(value[key])}`).join(",")}}`;
  return JSON.stringify(value);
}

/** Content fingerprint for duplicate detection (type + content + solution; titles and metadata excluded). */
export function contentHash(type, content, solution) {
  return createHash("sha256").update(stable({ type, content, solution })).digest("hex");
}

/** The only object a student may see before answering. Built from a whitelist by each type module. */
export function publicActivity(version, seed) {
  const module = activityType(version.type);
  return { type: version.type, title: version.title, content: module.publicView(version, seed) };
}

export function gradeResponse(version, response) { return activityType(version.type).grade(version, response); }
export function revealCorrection(version) { return activityType(version.type).reveal(version); }
