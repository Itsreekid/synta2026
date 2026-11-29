// =====================================================
// USERNAME + DISPLAY NAME POLICY (pure functions, unit-tested)
// Usernames: ASCII, unique, lowercase. Display names: Latin/Arabic letters allowed, not unique.
// =====================================================
import { randomInt } from "node:crypto";

export const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._]{1,18}[a-z0-9]$/;

// Compared after confusable folding. "contains" entries block any name containing them.
const RESERVED_CONTAINS = ["synta", "admin", "moderat", "officiel", "official", "staff", "administrat"];
const RESERVED_EXACT = ["prof", "professeur", "enseignant", "teacher", "bugi", "system", "systeme", "root",
  "support", "equipe", "team", "aide", "help", "contact", "service", "null", "undefined", "anonymous", "anonyme",
  "مشرف", "ادارة", "الادارة", "استاذ", "الاستاذ", "سينتا"];
// Small starter list; the owner/moderators extend it. Matching is on folded skeletons.
const BLOCKED_WORDS = ["connard", "salope", "pute", "encule", "nique", "fdp", "batard", "merde", "zebi", "zebbi",
  "nikomok", "kahba", "9ahba", "sexe", "porn", "hitler", "nazi"];

// Bidi controls, zero-width characters and other invisible formatting are never allowed.
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f­؜ᅟᅠ឴឵᠎​-‏‪-‮⁠-⁯ㅤ﻿ﾠ￰-￿]/u;
const ARABIC_MARKS = /[ؐ-ًؚ-ٰٟۖ-ۭـ]/gu;

const LEET = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "@": "a", "$": "s", "!": "i", "|": "l" };

/** Lowercase, accent-free, Arabic-normalized string used for search and sorting. */
export function searchForm(text) {
  return String(text || "")
    .normalize("NFKD").replace(/\p{M}/gu, "")
    .replace(ARABIC_MARKS, "")
    .replace(/[أإآٱ]/gu, "ا").replace(/ى/gu, "ي").replace(/ة/gu, "ه").replace(/[ؤ]/gu, "و").replace(/[ئ]/gu, "ي")
    .toLowerCase().replace(/\s+/g, " ").trim();
}

/** Skeleton used for reserved-word and impersonation checks (separators removed, look-alikes folded). */
export function confusableSkeleton(text) {
  return searchForm(text).replace(/[0-9@$!|]/g, ch => LEET[ch] || ch).replace(/[^\p{L}\p{N}]/gu, "")
    .replace(/[ıì|]/g, "i").replace(/rn/g, "m").replace(/vv/g, "w");
}

function hasReservedOrBlocked(text) {
  const skeleton = confusableSkeleton(text);
  if (!skeleton) return false;
  if (RESERVED_CONTAINS.some(word => skeleton.includes(word))) return true;
  if (RESERVED_EXACT.some(word => skeleton === confusableSkeleton(word))) return true;
  // Offensive words match whole tokens only, so real names such as « Monique » or « Nazih » stay valid.
  const plain = searchForm(text);
  const tokens = new Set([
    ...plain.split(/[^\p{L}]+/u),
    ...plain.split(/[^\p{L}\p{N}]+/u),
    ...plain.replace(/[0-9@$!|]/g, ch => LEET[ch] || ch).split(/[^\p{L}]+/u),
  ].filter(Boolean));
  return BLOCKED_WORDS.some(word => tokens.has(word));
}

// ── Username look-alike protection ──
// Usernames are ASCII-only (USERNAME_PATTERN), so Unicode confusables cannot enter them; the remaining risk is
// ASCII look-alikes (0/o, 1/l/i, rn/m, vv/w, separators). Two usernames with the same skeleton are « trop proches ».
// The SQL expression below is the exact equivalent (one implementation per language, tested for equality); the
// held migration 202611290001_username_skeleton_unique.sql adds a unique index on the same expression.
const SKELETON_FROM = "01i34578._";
const SKELETON_TO = "olleastb"; // "." and "_" have no counterpart: removed (PostgreSQL translate() semantics)

export function usernameSkeleton(value) {
  let out = "";
  for (const ch of normalizeUsername(value)) {
    const index = SKELETON_FROM.indexOf(ch);
    if (index === -1) out += ch;
    else if (index < SKELETON_TO.length) out += SKELETON_TO[index];
  }
  return out.replaceAll("rn", "m").replaceAll("vv", "w");
}

/** SQL for usernameSkeleton(column). Must stay byte-identical to the expression of the unique index. */
export function usernameSkeletonSql(column) {
  return `replace(replace(translate(lower(${column}), '${SKELETON_FROM}', '${SKELETON_TO}'), 'rn', 'm'), 'vv', 'w')`;
}

export function normalizeUsername(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

/** Returns an error code or null. */
export function validateUsername(value) {
  const username = normalizeUsername(value);
  if (!USERNAME_PATTERN.test(username)) return "USERNAME_FORMAT";
  if (/[._]{2}/.test(username) || /^[0-9]+$/.test(username)) return "USERNAME_FORMAT";
  if (hasReservedOrBlocked(username)) return "USERNAME_RESERVED";
  return null;
}

/** NFKC, collapsed whitespace, trimmed. Validation happens on the normalized value. */
export function normalizeDisplayName(value) {
  return typeof value === "string" ? value.normalize("NFKC").replace(/\s+/g, " ").trim() : "";
}

export function validateDisplayName(value) {
  const name = normalizeDisplayName(value);
  if ([...name].length < 2 || [...name].length > 30) return "DISPLAY_NAME_LENGTH";
  if (INVISIBLE.test(name)) return "DISPLAY_NAME_CHARACTERS";
  // Letters (any script), combining marks, digits, spaces and a few separators only.
  if (!/^[\p{L}\p{M}\p{Nd} .'\-]+$/u.test(name)) return "DISPLAY_NAME_CHARACTERS";
  if ((name.match(/\p{L}/gu) || []).length < 2) return "DISPLAY_NAME_CHARACTERS";
  // One script family per name prevents mixed-script look-alikes (Latin + Arabic is the only pairing allowed).
  const scripts = new Set();
  for (const ch of name) {
    if (/\p{Script=Latin}/u.test(ch)) scripts.add("latin");
    else if (/\p{Script=Arabic}/u.test(ch)) scripts.add("arabic");
    else if (/\p{L}/u.test(ch)) scripts.add("other");
  }
  if (scripts.has("other") && scripts.size > 1) return "DISPLAY_NAME_CHARACTERS";
  if (hasReservedOrBlocked(name)) return "DISPLAY_NAME_RESERVED";
  return null;
}

function asciiFold(text) {
  return String(text || "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/** Privacy-friendly default: first name + last-name initial (« Amine B. »). Never the full real name. */
export function suggestDisplayName(fullName) {
  const parts = normalizeDisplayName(fullName).split(" ").filter(part => /\p{L}/u.test(part));
  if (!parts.length) return "Élève";
  const first = parts[0].slice(0, 20);
  const last = parts.length > 1 ? [...parts[parts.length - 1]][0].toUpperCase() + "." : "";
  const candidate = last ? `${first} ${last}` : first;
  return validateDisplayName(candidate) ? "Élève" : candidate;
}

/** Username candidates, most readable first; the caller retries on unique violations. */
export function suggestUsernames(fullName, count = 5) {
  const parts = normalizeDisplayName(fullName).split(" ").map(asciiFold).filter(Boolean);
  const base = parts[0] ? parts[0].slice(0, 14) : "";
  const initial = parts.length > 1 ? parts[parts.length - 1][0] : "";
  const results = [];
  const push = value => { if (!validateUsername(value) && !results.includes(value)) results.push(value); };
  if (base.length >= 2) {
    if (initial) push(`${base}.${initial}`);
    push(base.length >= 3 ? base : `${base}.eleve`);
  }
  while (results.length < count) {
    const stem = base.length >= 2 ? `${base}${initial ? "." + initial : ""}` : "eleve";
    push(`${stem}${randomInt(10, 10000)}`);
  }
  return results.slice(0, count);
}
