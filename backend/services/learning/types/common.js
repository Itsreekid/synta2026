// =====================================================
// LEARNING ENGINE — shared helpers for activity type modules
// A type module validates admin/import input into normalized { content, solution, evaluation }, builds the public
// student view (never any solution field), grades a response on the server and reveals the correction after a
// submission. Errors carry a JSON path (« content.options[2].text ») so imports can point at the exact field.
// =====================================================
import { createHash } from "node:crypto";

export const ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,19}$/;
export const LIMITS = Object.freeze({ prompt: 2000, code: 8000, option: 500, explanation: 2000, hint: 500, hints: 3, answerText: 4000 });

/** Collects path-precise validation errors. */
export class Checker {
  constructor() { this.errors = []; }
  fail(path, message) { this.errors.push({ path, message }); return undefined; }

  object(value, path) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return this.fail(path, "doit être un objet.");
    return value;
  }

  text(value, path, { max, required = true, multiline = true } = {}) {
    if (value === undefined || value === null || value === "") {
      return required ? this.fail(path, "est obligatoire.") : undefined;
    }
    if (typeof value !== "string") return this.fail(path, "doit être un texte.");
    const clean = value.replace(/\r\n?/g, "\n");
    const trimmed = multiline ? clean.replace(/^\n+|\s+$/g, "") : clean.trim();
    if (!trimmed.trim()) return required ? this.fail(path, "est obligatoire.") : undefined;
    if (max && trimmed.length > max) return this.fail(path, `dépasse ${max} caractères.`);
    if (!multiline && trimmed.includes("\n")) return this.fail(path, "doit tenir sur une ligne.");
    return trimmed;
  }

  bool(value, path, { required = true } = {}) {
    if (value === undefined || value === null) return required ? this.fail(path, "est obligatoire (true ou false).") : undefined;
    if (typeof value !== "boolean") return this.fail(path, "doit être true ou false.");
    return value;
  }

  array(value, path, { min = 0, max = 50 } = {}) {
    if (!Array.isArray(value)) return this.fail(path, "doit être une liste.");
    if (value.length < min) return this.fail(path, `doit contenir au moins ${min} élément${min > 1 ? "s" : ""}.`);
    if (value.length > max) return this.fail(path, `ne peut pas dépasser ${max} éléments.`);
    return value;
  }

  hints(value, path) {
    if (value === undefined || value === null) return [];
    const list = this.array(value, path, { max: LIMITS.hints });
    if (!list) return [];
    return list.map((hint, index) => this.text(hint, `${path}[${index}]`, { max: LIMITS.hint })).filter(Boolean);
  }

  /** Items with optional ids; ids are generated (a, b, c…) when absent. Plain strings are accepted. */
  items(value, path, { min, max, maxText = LIMITS.option, code = false } = {}) {
    const list = this.array(value, path, { min, max });
    if (!list) return [];
    const seen = new Set();
    return list.map((raw, index) => {
      const item = typeof raw === "string" ? { text: raw } : raw;
      if (!item || typeof item !== "object") return this.fail(`${path}[${index}]`, "doit être un texte ou un objet { id, text }.");
      const id = item.id === undefined || item.id === null || item.id === "" ? defaultId(index) : String(item.id).trim();
      if (!ID_PATTERN.test(id)) this.fail(`${path}[${index}].id`, "doit contenir 1 à 20 caractères a-z, 0-9, - ou _.");
      else if (seen.has(id)) this.fail(`${path}[${index}].id`, `« ${id} » est utilisé deux fois.`);
      seen.add(id);
      // Code lines keep their indentation (it is part of the answer); other texts are trimmed.
      const text = code ? this.codeLine(item.text, `${path}[${index}].text`, maxText) : this.text(item.text, `${path}[${index}].text`, { max: maxText });
      return { id, text };
    });
  }

  codeLine(value, path, max) {
    if (typeof value !== "string" || !value.trim()) return this.fail(path, "est obligatoire.");
    const line = value.replace(/\r\n?/g, "\n").replace(/\s+$/g, "").replace(/\t/g, "    ");
    if (line.includes("\n")) return this.fail(path, "doit tenir sur une ligne (une instruction par élément).");
    if (line.length > max) return this.fail(path, `dépasse ${max} caractères.`);
    return line;
  }

  /** Optional code block shown with the prompt. */
  code(value, path, { required = false } = {}) {
    if (value === undefined || value === null || value === "") return required ? this.fail(path, "est obligatoire.") : undefined;
    if (typeof value !== "string") return this.fail(path, "doit être un texte.");
    const clean = value.replace(/\r\n?/g, "\n").replace(/\s+$/g, "");
    if (!clean.trim()) return required ? this.fail(path, "est obligatoire.") : undefined;
    if (clean.length > LIMITS.code) return this.fail(path, `dépasse ${LIMITS.code} caractères.`);
    return clean;
  }
}

export function defaultId(index) {
  // a … z, then a1, b1 … (never collides with author ids that follow the same pattern only by accident: checked above).
  const letter = String.fromCharCode(97 + (index % 26));
  return index < 26 ? letter : letter + Math.floor(index / 26);
}

/** Deterministic pseudo-random order from a seed (attempt id): same attempt, same order, no client trust needed. */
export function seededShuffle(list, seed, { avoidIdentity = true } = {}) {
  const result = [...list];
  let state = createHash("sha256").update(String(seed)).digest().readUInt32LE(0) || 1;
  const next = () => { state ^= state << 13; state ^= state >>> 17; state ^= state << 5; return (state >>> 0) / 4294967296; };
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  // Never hand an ordering exercise back already solved.
  if (avoidIdentity && result.length > 1 && result.every((item, index) => item === list[index])) result.push(result.shift());
  return result;
}

/** Text comparison used by fill-in, predict-the-output and similar types. */
export function normalizeAnswer(value, { ignoreCase = false, collapseSpaces = true, multiline = false } = {}) {
  let text = String(value ?? "").replace(/\r\n?/g, "\n");
  if (multiline) {
    text = text.split("\n").map(line => line.replace(/\s+$/g, "")).join("\n").replace(/^\n+|\n+$/g, "");
    if (collapseSpaces) text = text.split("\n").map(line => line.replace(/[ \t]+/g, " ").trim()).join("\n");
  } else {
    text = text.trim();
    if (collapseSpaces) text = text.replace(/\s+/g, " ");
  }
  return ignoreCase ? text.toLocaleLowerCase("fr") : text;
}

export function explanationOf(checker, solution) {
  return checker.text(solution?.explanation, "solution.explanation", { max: LIMITS.explanation, required: false });
}

/** Common public fields: prompt, optional code and hints. */
export function publicBase(content) {
  return {
    prompt: content.prompt,
    ...(content.code ? { code: content.code } : {}),
    ...(content.hints?.length ? { hints: [...content.hints] } : {}),
  };
}

export function result(correct, { score = correct ? 1 : 0, maxScore = 1, details = undefined } = {}) {
  return { isCorrect: Boolean(correct), score: Math.round(score * 1000) / 1000, maxScore, ...(details ? { details } : {}) };
}

/** A response without the expected shape: refused with 422 before grading, and the attempt stays open. */
export class ResponseShapeError extends Error {
  constructor(message) { super(message); this.status = 422; }
}
