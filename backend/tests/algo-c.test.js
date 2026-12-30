// Algorithme ⇄ C translator (public/js/algo-c.js): the C table, whole programs that come back as the same program, and clear errors.
// The translated programs of tests/algo-c-programs.js are really compiled and executed in code-algo-browser.test.js.
import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { ALGO_PROGRAMS, C_PROGRAMS } from "./algo-c-programs.js";

const context = vm.createContext({});
for (const file of ["algo-python.js", "algo-c.js"]) vm.runInContext(readFileSync(new URL("../public/js/" + file, import.meta.url), "utf8"), context);
const { toC, fromC, toPython, C_EMPTY } = context.SyntaAlgo;
const ok = (r, text) => { assert.ok(r.ok, `line ${r.line}: ${r.message} ${r.cause?.stack || ""}\n${text}`); return r.code; };
const c = (text, before) => ok(toC(text, before), text);
const algo = text => ok(fromC(text), text);
const inMain = code => code.split("int main() {\n")[1].split("\n    return 0;\n}")[0].split("\n\n").slice(-1)[0].split("\n").map(l => l.slice(4)).join("\n");
const body = text => algo(text).split("\nFin")[0].split("Début\n").at(-1).split("\n").map(l => l.slice(4)).join("\n");

test("table: algorithm to C", () => {
  const tdo = "\nTDO\nn, a, b, i : entier\nx : réel\nch, ch1 : chaîne\nc : caractère\nok : booléen\nT : Tableau de 20 entiers";
  for (const [from, to] of [
    ["x ← 5", "x = 5;"], ['Écrire("n = ", n)', 'printf("n = %d\\n", n);'], ["Écrire(a, x, c, ch)", 'printf("%d %f %c %s\\n", a, x, c, ch);'],
    ['Écrire("50 % ")', 'printf("50 %% ");'], ['Écrire("n : ")\nLire(n)', 'printf("n : ");\nscanf("%d", &n);'], ['Écrire("n")\nLire(x)', 'printf("n");\nscanf("%f", &x);'],
    ["Lire(c)", 'scanf(" %c", &c);'], ["Lire(ch)", 'scanf(" %[^\\n]", ch);'], ["Lire(T[i])", 'scanf("%d", &T[i]);'],
    ["n ← a div b + a mod b", "n = a / b + a % b;"], ["x ← a / b", "x = (float) a / b;"], ["x ← x / b", "x = x / b;"], ["x ← (a + b) / 2", "x = (float) (a + b) / 2;"],
    ["ok ← (a = b) et non (a > 3) ou Faux", "ok = ((a == b) && !(a > 3)) || false;"], ["ok ← 5 ≤ a < b", "ok = 5 <= a && a < b;"], ["ok ← c ∈ [\"a\"..\"z\"]", "ok = 'a' <= c && c <= 'z';"],
    ['ch ← "abc"', 'strcpy(ch, "abc");'], ["ch ← ch + ch1", "strcat(ch, ch1);"], ["ch ← ch1 + c", "strcpy(ch, ch1);\nstrncat(ch, &c, 1);"], ["ch ← Convch(n)", 'sprintf(ch, "%d", n);'],
    ['Si ch = "a" et c ≠ "a" Alors n ← 1 Fin Si', "if (strcmp(ch, \"a\") == 0 && c != 'a') {\n    n = 1;\n}"], ["n ← Long(ch)", "n = strlen(ch);"], ["c ← Chr(Ord(c) + 1)", "c = (char) ((int) c + 1);"],
    ["n ← Aléa(1, 6)", "n = rand() % 6 + 1;"], ["n ← Aléa(1, a)", "n = rand() % a + 1;"], ["n ← Aléa(0, a - 1)", "n = rand() % a;"], ["n ← Aléa(a, b)", "n = rand() % (b - a + 1) + a;"],
    ["Pour i de 0 à n - 1 Faire\n a ← i\nFin Pour", "for (i = 0; i < n; i++) {\n    a = i;\n}"], ["Pour i de n à 1 (Pas = -1) Faire\n a ← i\nFin Pour", "for (i = n; i >= 1; i--) {\n    a = i;\n}"],
    ["Pour i de 1 à 9 (Pas = 2) Faire\n a ← i\nFin Pour", "for (i = 1; i <= 9; i = i + 2) {\n    a = i;\n}"],
    ["Répéter\n Lire(n)\nJusqu'à n > 0 et n < 9", "do {\n    scanf(\"%d\", &n);\n} while (n <= 0 || n >= 9);"], ["Tant que n > 0 Faire\n n ← n - 1\nFin Tant que", "while (n > 0) {\n    n = n - 1;\n}"],
    ["Selon n\n 1, 2 : a ← 1\n Sinon a ← 2\nFin Selon", "switch (n) {\n    case 1:\n    case 2:\n        a = 1;\n        break;\n    default:\n        a = 2;\n        break;\n}"],
    ["Selon n\n 1..5 : a ← 1\n 7 : a ← 2\nFin Selon", "if (1 <= n && n <= 5) {\n    a = 1;\n} else if (n == 7) {\n    a = 2;\n}"],
  ]) assert.equal(inMain(c(from + tdo)).replace("srand(time(NULL));\n", ""), to, from);
  assert.equal(c(""), C_EMPTY);
  assert.equal(algo(C_EMPTY), "");
  assert.equal(c("x ← 5"), "#include <stdio.h>\n\nint main() {\n    int x;\n\n    x = 5;\n    return 0;\n}\n");
  assert.match(c("Lire(n)\nT[n - 1] ← 2\nTDO\nn : entier\nT : Tableau de n entiers"), /scanf\("%d", &n\);\n {4}int T\[n\];\n {4}T\[n - 1\] = 2;/, "a size read by the program");
});

test("table: C to algorithm", () => {
  const program = lines => "#include <stdio.h>\nint main() {\n int n, i, a, b, T[20]; float x; char c, ch[50], ch1[50];\n" + lines + "\n return 0;\n}";
  for (const [from, to] of [
    ["n = 5;", "n ← 5"], ["n++;", "n ← n + 1"], ["n += 2; --a;", "n ← n + 2\na ← a - 1"], ["a = b = 0;", "b ← 0\na ← b"],
    ['printf("n = %d\\n", n);', 'Écrire("n = ", n)'], ['printf("%.2f", x);', "Écrire(x)"], ['printf("\\n");', 'Écrire("")'], ['puts("ok");', 'Écrire("ok")'], ['printf("100%%");', 'Écrire("100%")'],
    ['scanf("%d%d", &n, &T[i]);', "Lire(n)\nLire(T[i])"], ["gets(ch);", "Lire(ch)"], ["c = getchar();", "Lire(c)"],
    ["n = a / b;", "n ← a div b"], ["x = (float) a / b;", "x ← a / b"], ["x = a / 2.0;", "x ← a / 2.0"], ["x = a / 2;", "x ← a div 2"], ["n = a % 2;", "n ← a mod 2"], ["n = x;", "n ← Ent(x)"], ["n = (int) round(x);", "n ← Arrondi(x)"],
    ["if (!(a == b) || c != 'o') n = 1;", 'Si non (a = b) ou c ≠ "o" Alors\n    n ← 1\nFin Si'], ["if (n) a = 1; else a = 2;", "Si n ≠ 0 Alors\n    a ← 1\nSinon\n    a ← 2\nFin Si"],
    ["if (strcmp(ch, ch1) == 0) n = strlen(ch);", "Si ch = ch1 Alors\n    n ← Long(ch)\nFin Si"], ['strcpy(ch, "a"); strcat(ch, ch1);', 'ch ← "a" + ch1'], ["c = c + 1;", "c ← Chr(Ord(c) + 1)"], ["c = c - 32;", "c ← Chr(Ord(c) - 32)"],
    ["for (i = 0; i < 10; i++) a = i;", "Pour i de 0 à 9 Faire\n    a ← i\nFin Pour"], ["for (int j = n; j > 0; j -= 2) a = j;", "Pour j de n à 1 (Pas = -2) Faire\n    a ← j\nFin Pour"],
    ["for (i = 0; i < n; i++) n = n - 1;", "i ← 0\nTant que i < n Faire\n    n ← n - 1\n    i ← i + 1\nFin Tant que"], ["do { n--; } while (n > 5);", "Répéter\n    n ← n - 1\nJusqu'à n ≤ 5"],
    ["while (1) { n--; if (n == 0) break; }", "Répéter\n    n ← n - 1\nJusqu'à n = 0"], ["n = rand() % 6 + 1;", "n ← Aléa(1, 6)"], ["n = a + rand() % (b - a + 1);", "n ← Aléa(a, b)"],
    ["while (ch[i] != '\\0') i++;", "Tant que i < Long(ch) Faire\n    i ← i + 1\nFin Tant que"], ["n = 1; // un\n/* deux */\na = 2;", "n ← 1\n# un\n# deux\na ← 2"],
    ["switch (n) { case 1: case 2: a = 1; break; default: a = 2; }", "Selon n\n    1, 2 :\n        a ← 1\n    Sinon\n        a ← 2\nFin Selon"],
  ]) assert.equal(body(program(from)), to, from);
  assert.match(algo("#define MAX 50\nvoid lire(int *x, int T[]) { scanf(\"%d\", x); T[0] = *x; }\nint main() { int n, T[MAX]; lire(&n, T); return 0; }"), /Procédure lire\(@x : entier, @T : Tableau de MAX entiers\)\nDébut\n {4}Lire\(x\)\n {4}T\[0\] ← x[^]*lire\(n, T\)[^]*Constante MAX = 50/);
  assert.match(algo("int f(int a);\nint main() { int t[3] = {1, 2}; t[0] = f(t[1]); return 0; }\nint f(int a) { return a * 2; }"), /Fonction f\(a : entier\) : entier[^]*t\[2\] ← 0\n {4}t\[0\] ← f\(t\[1\]\)/);
});

test("whole programs: going to the other side and back never drifts", () => {
  for (const [text] of ALGO_PROGRAMS) { const code = c(text), back = algo(code); assert.equal(c(back), code); assert.equal(algo(c(back)), back); }
  for (const [text] of C_PROGRAMS) { const code = c(algo(text), text), back = algo(code); assert.equal(c(back, text), code); assert.equal(algo(c(back, text)), back); } // the first pass only puts the declarations in order
});

test("the student's own choices in C stay when the algorithm changes", () => {
  const mine = '#include <stdio.h>\nint main() {\n  double x; char nom[30];\n  scanf("%lf", &x);\n  printf("%.2f", x);\n  gets(nom);\n  return 0;\n}';
  const code = c(algo(mine).replace("Lire(nom)", "Lire(nom)\n    x ← x + 1"), mine);
  assert.match(code, /double x;\n {4}char nom\[30\];[^]*scanf\("%lf", &x\);\n {4}printf\("%\.2f", x\);[^]*x = x \+ 1;/);
});

test("mistakes give the line and what to do, never a wrong program", () => {
  for (const [text, line, message] of [
    ["x ← 1\nn = 5", 2, /flèche/], ["y ← 1\nÉcrire(x)", 2, /type de « x »/], ["ch ← \"a\"\nSi Majus(ch) = \"A\" Alors ch ← \"b\" Fin Si", 2, /garde d’abord/], ["Écrire(T)\nT : Tableau de 5 entiers", 1, /case par case/],
    ["T[0] ← 1\nLire(n)\nTDO\nn : entier\nT : Tableau de n entiers", 1, /taille de « T »/], ["c ← \"ab\"\nc : caractère", 1, /un seul caractère/], ["n ← \"ab\"\nn : entier", 1, /texte/],
    ["Fonction f(x : entier) : chaîne\nDébut\nRetourner \"a\"\nFin\nDébut\nFin", 1, /ne retourne pas un texte/], ["Procédure p(x)\nDébut\nÉcrire(1)\nFin\nDébut\nFin", 1, /type du paramètre « x »/],
  ]) { const r = toC(text); assert.equal(r.ok, false, text); assert.equal(r.line, line, text + " → " + r.message); assert.match(r.message, message); assert.equal(r.cause, undefined); }
  for (const [lines, line, message] of [
    ["int x = 5\nx = 2;", 2, /point-virgule/], ["x = 5;", 2, /« x » n’est pas déclarée/], ["int n;\nif (n = 2) n = 1;", 3, /écris « == »/], ["int n;\nscanf(\"%d\", n);", 3, /&/], ["int M[3][3];", 2, /matrices/],
    ["int *p;", 2, /pointeurs/], ["struct a b;", 2, /enregistrements/], ["char ch[9];\nch = \"a\";", 3, /strcpy/], ["char ch[9];\nif (ch == \"a\") puts(ch);", 3, /strcmp/], ["int n;\nn = n > 0 ? 1 : 2;", 3, /« if »/],
    ["int n = 1;\nwhile (n) { if (n > 3) break; n++; }", 3, /break/], ["int n = 1;\nswitch (n) { case 1: n = 2; case 2: n = 3; }", 3, /break;/], ["int n; float x;\nx = pow(n, 2);", 3, /puissance/], ["int n;\nprintf(\"%d %d\", n);", 3, /plus de %/],
    ["int n;\nprintf(\"%s\", n);", 3, /%s/], ["puts(\"a);", 2, /guillemet/], ["int n = 1;\nif (n > 0) {\nn = 2;", 5, /accolade/], ["int a[5];\nif (a[0] < a[1] < a[2]) puts(\"x\");", 3, /a < b && b < c/],
  ]) { const text = "int main() {\n" + lines + "\nreturn 0;\n}", r = fromC(text); assert.equal(r.ok, false, text); assert.equal(r.line, line, text + " → " + r.message); assert.match(r.message, message); assert.equal(r.cause, undefined); }
});

test("unfinished typing never throws or hangs", () => {
  for (const [text] of ALGO_PROGRAMS) for (let i = 0; i <= text.length; i += 3) assert.equal(toC(text.slice(0, i)).cause, undefined, text.slice(0, i));
  for (const [text] of C_PROGRAMS) {
    for (let i = 0; i <= text.length; i += 2) assert.equal(fromC(text.slice(0, i)).cause, undefined, text.slice(0, i));
    for (let i = 0; i <= text.length; i += 3) assert.equal(fromC(text.slice(0, i) + text.slice(i + 1)).cause, undefined, "without character " + i);
  }
  assert.equal(toPython("x ← 5").code, "x = 5", "the Python side is the same");
});
