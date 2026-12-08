// =====================================================
// « Défis de code » — output comparison modes (evaluation.compare). ONE implementation, shared by:
// - the browser verifier (code-challenges.js loads it with import()), which decides whether each test passes;
// - the authoring/import validation (services/learning/types/code.js), which checks the stored settings.
// Modes:
// - "lines-trimmed" (default): line by line, trailing spaces and blank first/last lines ignored, otherwise exact.
// - "whitespace": the same words in the same order and case; any spaces, tabs or line breaks between them.
// - "numeric": optional descriptive text around exactly ONE well-formed, finite number equal to the expected one
//   (5 = 5.0 = 5.00; decimal comparison, so large integers and decimals are compared digit by digit, never rounded).
//   Several numbers, a malformed number (5e, 1.2.3, 3x) or no number fail: the expected value merely appearing
//   somewhere in the output is never enough.
// An unknown stored mode falls back to "lines-trimmed" (the strictest), never to a looser comparison.
// =====================================================

export const COMPARE_MODES = Object.freeze(['lines-trimmed', 'whitespace', 'numeric']);
export const DEFAULT_COMPARE = 'lines-trimmed';

/** Line by line, trailing spaces and blank edge lines ignored. */
export function normalizeLines(text) {
  return String(text ?? '').replace(/\r\n?/g, '\n').split('\n').map(function (line) { return line.replace(/\s+$/, ''); }).join('\n').replace(/^\n+|\n+$/g, '');
}

function words(text) {
  var trimmed = String(text ?? '').trim();
  return trimmed ? trimmed.split(/\s+/) : [];
}

// A strictly written number: optional sign, digits with an optional decimal part (dot), optional exponent.
var NUMBER = /^([-+]?)(?:(\d+)(?:\.(\d+))?|\.(\d+))(?:[eE]([-+]?\d+))?$/;
// Anything that starts like a number and is not glued to a letter, digit, « _ » or « . » before it. It runs on
// through letters, digits, « _ », « . » and an exponent sign, so "5e", "1.2.3" or "3x" are seen whole (malformed),
// never as a valid number hidden inside a longer word.
var CANDIDATE = /(?<![\p{L}\p{N}_.])[-+]?\.?\d(?:[\p{L}\p{N}_.]|(?<=[eE])[-+])*/gu;

/** Canonical decimal form ("-125e-2") of a strictly written finite number, or null. */
export function canonicalNumber(text) {
  var match = NUMBER.exec(String(text ?? '').trim());
  if (!match) return null;
  // Plain digits are always finite (Python integers have no size limit). Only an exponent can leave the float range
  // (Python itself prints inf there); "inf" and "nan" are words, never numbers.
  if (match[5] !== undefined && !Number.isFinite(Number(match[0]))) return null;
  var whole = match[2] ?? '';
  var fraction = match[3] ?? match[4] ?? '';
  var digits = (whole + fraction).replace(/^0+/, '');
  if (!digits) return '0'; // 0, -0, 0.000
  var exponent = Number(match[5] ?? 0) - fraction.length;
  var trailing = /0*$/.exec(digits)[0].length;
  digits = digits.slice(0, digits.length - trailing);
  exponent += trailing;
  return (match[1] === '-' ? '-' : '') + digits + 'e' + exponent;
}

/** True when the text is one number and nothing else (what an author must give as expected output in "numeric"). */
export function isNumericAnswer(text) {
  return canonicalNumber(text) !== null;
}

/** The numbers a program printed: { numbers: [canonical], malformed: [text] }. */
export function numbersIn(text) {
  var numbers = [];
  var malformed = [];
  var found = String(text ?? '').match(CANDIDATE) || [];
  found.forEach(function (raw) {
    // A sentence may end right after the number: « Le plus grand est 5. »
    var candidate = /\d\.$/.test(raw) ? raw.slice(0, -1) : raw;
    var value = canonicalNumber(candidate);
    if (value === null) malformed.push(raw); else numbers.push(value);
  });
  return { numbers: numbers, malformed: malformed };
}

/**
 * Compares a program's output with the expected output.
 * Returns { passed, reason } where reason is null (passed), 'different', 'no-number', 'several-numbers',
 * 'malformed-number' or 'wrong-number'.
 */
export function compareOutput(mode, expected, actual) {
  if (mode === 'whitespace') {
    var same = words(actual).join(' ') === words(expected).join(' ');
    return { passed: same, reason: same ? null : 'different' };
  }
  if (mode === 'numeric') {
    var wanted = canonicalNumber(expected);
    if (wanted === null) return { passed: false, reason: 'different' }; // invalid stored setting: never a pass
    var printed = numbersIn(actual);
    if (printed.malformed.length) return { passed: false, reason: 'malformed-number' };
    if (!printed.numbers.length) return { passed: false, reason: 'no-number' };
    if (printed.numbers.length > 1) return { passed: false, reason: 'several-numbers' };
    var right = printed.numbers[0] === wanted;
    return { passed: right, reason: right ? null : 'wrong-number' };
  }
  var exact = normalizeLines(actual) === normalizeLines(expected); // "lines-trimmed" and any unknown value
  return { passed: exact, reason: exact ? null : 'different' };
}
