// « Défis de code » output comparison (public/js/code-output-compare.js): the single implementation used by the
// browser verifier and the server's authoring validation. No database, no browser.
import assert from "node:assert/strict";
import test from "node:test";
import { COMPARE_MODES, DEFAULT_COMPARE, canonicalNumber, compareOutput, isNumericAnswer, numbersIn } from "../public/js/code-output-compare.js";
import { validateActivityBody } from "../services/learning/types/index.js";

const pass = (mode, expected, actual) => compareOutput(mode, expected, actual).passed;
const reason = (mode, expected, actual) => compareOutput(mode, expected, actual).reason;

test("modes: lines-trimmed stays the default; the list is closed", () => {
  assert.deepEqual(COMPARE_MODES, ["lines-trimmed", "whitespace", "numeric"]);
  assert.equal(DEFAULT_COMPARE, "lines-trimmed");
});

test("lines-trimmed: unchanged behaviour (trailing spaces and blank edge lines only)", () => {
  assert.equal(pass("lines-trimmed", "5", "5\n"), true);
  assert.equal(pass("lines-trimmed", "a b\nc", "\na b   \r\nc  \n\n"), true);
  assert.equal(pass("lines-trimmed", "5", "Le plus grand est : 5"), false, "descriptive text is not accepted by default");
  assert.equal(pass("lines-trimmed", "a b", "a  b"), false, "inner spaces still count");
  assert.equal(pass("lines-trimmed", "a b", " a b"), false, "leading spaces still count");
  assert.equal(pass("lines-trimmed", "pair", "Pair"), false, "case still counts");
});

test("unknown or missing stored mode at runtime: strict lines-trimmed fallback, never looser", () => {
  for (const mode of [undefined, null, "", "NUMERIC", "contains", 42]) {
    assert.equal(pass(mode, "5", "5"), true, String(mode));
    assert.equal(pass(mode, "5", "Le résultat est 5"), false, String(mode));
    assert.equal(pass(mode, "a b", "a   b"), false, String(mode));
  }
});

test("whitespace: free spacing between tokens; boundaries, order and case preserved", () => {
  assert.equal(pass("whitespace", "7 x 1 = 7\n7 x 2 = 14", "  7  x 1 =   7 \t\n\n7 x\n2 = 14 "), true);
  assert.equal(pass("whitespace", "a b", "ab"), false, "token boundary preserved");
  assert.equal(pass("whitespace", "ab", "a b"), false, "token boundary preserved");
  assert.equal(pass("whitespace", "a b", "b a"), false, "order preserved");
  assert.equal(pass("whitespace", "Pair", "pair"), false, "case preserved");
  assert.equal(pass("whitespace", "5", "5 5"), false, "no extra tokens");
  assert.equal(pass("whitespace", "", "   \n"), true, "empty against blank");
  assert.equal(reason("whitespace", "a", "b"), "different");
});

test("numeric: one number with optional descriptive text", () => {
  assert.equal(pass("numeric", "5", "Le plus grand est : 5"), true, "the pilot case");
  assert.equal(pass("numeric", "5", "5"), true);
  assert.equal(pass("numeric", "5", "Le plus grand est 5."), true, "a sentence may end after the number");
  assert.equal(pass("numeric", "13", "Somme des chiffres =\n13\n"), true, "multi-line text around it");
  assert.equal(pass("numeric", "5", "m=5"), true);
  assert.equal(pass("numeric", "5", "(5)"), true);
  assert.equal(pass("numeric", "5", "résultat : 5 !"), true);
});

test("numeric: 5 and 5.0 are equal; decimals compared exactly", () => {
  for (const printed of ["5.0", "5.00", "+5", "5e0", "0.5e1", "50e-1"]) assert.equal(pass("numeric", "5", printed), true, printed);
  assert.equal(pass("numeric", "2.5", "La moyenne est 2.50"), true);
  assert.equal(pass("numeric", "0", "-0"), true);
  assert.equal(pass("numeric", "0", "0.000"), true);
  assert.equal(pass("numeric", "0.5", ".5"), true);
  assert.equal(pass("numeric", "5", "5.1"), false);
  assert.equal(reason("numeric", "5", "5.1"), "wrong-number");
  // Precision: no tolerance. The expected value is what Python prints (0.1 + 0.2 is not 0.3).
  assert.equal(pass("numeric", "0.3", "0.30000000000000004"), false);
  assert.equal(pass("numeric", "0.30000000000000004", "0.30000000000000004"), true);
  assert.equal(pass("numeric", "0.333", "0.3333333333333333"), false);
});

test("numeric: negative numbers", () => {
  assert.equal(pass("numeric", "-1", "Le plus grand est : -1"), true);
  assert.equal(pass("numeric", "-1", "1"), false, "sign counts");
  assert.equal(pass("numeric", "1", "-1"), false, "sign counts");
  assert.equal(pass("numeric", "-2.5", "x = -2.50"), true);
  assert.equal(pass("numeric", "-7", "max:-7"), true);
});

test("numeric: large integers are compared digit by digit, never rounded", () => {
  const big = "123456789012345678901234567890";
  assert.equal(pass("numeric", big, "n! = " + big), true);
  assert.equal(pass("numeric", big, "123456789012345678901234567891"), false, "differs in the last digit only");
  assert.notEqual(canonicalNumber("12345678901234567890"), canonicalNumber("12345678901234567891"));
  assert.equal(Number("12345678901234567890"), Number("12345678901234567891"), "(a float comparison would have accepted it)");
  const huge = "9".repeat(400); // a Python integer beyond the float range is still a finite answer
  assert.equal(pass("numeric", huge, huge), true);
  assert.equal(pass("numeric", "1000000", "1e6"), true);
  assert.equal(pass("numeric", "1e+20", "100000000000000000000"), true);
});

test("numeric: ambiguous, multiple, malformed, missing or non-finite results are rejected", () => {
  // The expected value appearing somewhere is never enough.
  assert.equal(reason("numeric", "5", "Le max de 3, 5, 2 est 5"), "several-numbers");
  assert.equal(reason("numeric", "5", "5\n5"), "several-numbers");
  assert.equal(reason("numeric", "5", "5 5"), "several-numbers");
  assert.equal(reason("numeric", "7", "10-3=7"), "several-numbers");
  assert.equal(reason("numeric", "3", "3,5"), "several-numbers", "a decimal comma is two numbers (Python prints a dot)");
  assert.equal(reason("numeric", "5", "Le résultat est"), "no-number");
  assert.equal(reason("numeric", "5", ""), "no-number");
  for (const printed of ["5e", "1.2.3", "3x", "5DT", "5..", "0x5", "1e999", "1_000"]) {
    assert.equal(reason("numeric", "5", "résultat : " + printed), "malformed-number", printed);
  }
  for (const printed of ["inf", "-inf", "nan", "Infinity", "NaN"]) {
    assert.equal(pass("numeric", "5", printed), false, printed);
    assert.equal(reason("numeric", "5", printed), "no-number", printed + " is a word, not a number");
  }
  assert.equal(pass("numeric", "5", "x5"), false, "digits glued to a name are not a result");
  assert.equal(pass("numeric", "5", "a5 = 5"), true, "a variable name with a digit is text; one number remains");
});

test("numeric: invalid stored expectation never passes", () => {
  assert.equal(pass("numeric", "cinq", "cinq"), false);
  assert.equal(pass("numeric", "5 6", "5 6"), false);
});

test("helpers: numbersIn and isNumericAnswer", () => {
  assert.deepEqual(numbersIn("Le plus grand est : 5."), { numbers: ["5e0"], malformed: [] });
  assert.deepEqual(numbersIn("1e+20 et 5e"), { numbers: ["1e20"], malformed: ["5e"] });
  for (const value of ["5", "-1", "2.5", "+3", "0", "1e6", " 13 \n"]) assert.equal(isNumericAnswer(value), true, value);
  for (const value of ["", "5.", "cinq", "5 6", "Le résultat : 5", "1e999", "inf", "nan", "3,5"]) assert.equal(isNumericAnswer(value), false, value);
});

test("authoring/import validation: modes, French errors, numeric expectations", () => {
  const body = (evaluation, examples = [{ input: "1", output: "5" }]) => ({
    content: { statement: "Affiche un nombre.", examples },
    evaluation: { tests: [{ input: "1", output: "5" }, { input: "2", output: "-2.5" }], timeLimitMs: 2000, ...evaluation },
    solution: { explanation: "Explication.", referenceCode: "print(5)" },
  });
  assert.equal(validateActivityBody("code_challenge", body({})).evaluation.compare, "lines-trimmed", "absent: default");
  assert.equal(validateActivityBody("code_challenge", body({ compare: null })).evaluation.compare, "lines-trimmed");
  for (const mode of COMPARE_MODES) {
    const checked = validateActivityBody("code_challenge", body({ compare: mode }));
    assert.equal(checked.ok, true, mode + " " + JSON.stringify(checked.errors));
    assert.equal(checked.evaluation.compare, mode);
  }
  for (const bad of ["exact", "NUMERIC", "contains", 1, true]) {
    const checked = validateActivityBody("code_challenge", body({ compare: bad }));
    assert.equal(checked.ok, false, String(bad));
    const error = checked.errors.find(e => e.path === "evaluation.compare");
    assert.ok(error, String(bad));
    assert.match(error.message, /mode de comparaison inconnu.*« lines-trimmed ».*« whitespace ».*« numeric »/);
  }
  const notNumber = validateActivityBody("code_challenge", body({ compare: "numeric", tests: [{ input: "1", output: "Le résultat est 5" }, { input: "2", output: "5 6" }] }, [{ input: "1", output: "cinq" }]));
  assert.equal(notNumber.ok, false);
  assert.deepEqual(notNumber.errors.map(e => e.path).sort(), ["content.examples[0].output", "evaluation.tests[0].output", "evaluation.tests[1].output"]);
  assert.ok(notNumber.errors.every(e => /un seul nombre/.test(e.message)));
  const textual = validateActivityBody("code_challenge", body({ compare: "whitespace", tests: [{ input: "1", output: "pair" }] }, [{ input: "1", output: "pair" }]));
  assert.equal(textual.ok, true, "text outputs are fine outside numeric mode");
});
