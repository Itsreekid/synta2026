// Algorithme ⇄ Python translator (public/js/algo-python.js): every row of the equivalence table, whole school programs
// in both directions, and clear errors. When Python is installed the translated programs are really executed.
import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const context = vm.createContext({});
vm.runInContext(readFileSync(new URL("../public/js/algo-python.js", import.meta.url), "utf8"), context);
const { toPython, toAlgo } = context.SyntaAlgo;
const py = text => { const r = toPython(text); assert.ok(r.ok, `line ${r.line}: ${r.message} ${r.cause?.stack || ""}\n${text}`); return r.code; };
const algo = text => { const r = toAlgo(text); assert.ok(r.ok, `line ${r.line}: ${r.message} ${r.cause?.stack || ""}\n${text}`); return r.code; };
const main = text => algo(text).split("\nFin")[0].split("\n").slice(2).map(l => l.slice(4)).join("\n");

const hasPython = spawnSync("python", ["-c", "import numpy"]).status === 0;
const run = (code, input = "") => {
  const r = spawnSync("python", ["-X", "utf8", "-c", code], { input, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr + "\n" + code);
  return r.stdout.replace(/\r/g, "").trim();
};

test("table: algorithm to Python", () => {
  const tdo = "\nTDO\nn, a, b, i, d, f : entier\nx : réel\nch, ch1, ch2 : chaîne\nc : caractère\nok : booléen";
  for (const [from, to] of [
    ["x ← 5", "x = 5"], ["x <- 5", "x = 5"],
    ['Écrire("n = ", n)', 'print("n = ", n)'], ['ecrire("n = ", n)', 'print("n = ", n)'],
    ["Lire(n)", "n = int(input())"], ["Lire(x)", "x = float(input())"], ["Lire(ch)", "ch = input()"],
    ["n ← a div b", "n = a // b"], ["n ← a MOD b", "n = a % b"],
    ["ok ← a = b", "ok = a == b"], ["ok ← a ≠ b", "ok = a != b"], ["ok ← a ≤ b", "ok = a <= b"], ["ok ← a >= b", "ok = a >= b"],
    ["ok ← (a = b) et non (a > 3) ou Vrai", "ok = (a == b) and not (a > 3) or True"], ["ok ← Faux", "ok = False"],
    ["n ← Long(ch)", "n = len(ch)"], ["n ← Pos(ch1, ch2)", "n = ch2.find(ch1)"],
    ["ch ← Sous_chaine(ch, d, f)", "ch = ch[d:f]"], ["ch ← Effacer(ch, d, f)", "ch = ch[:d] + ch[f:]"],
    ["ch ← Majus(ch)", "ch = ch.upper()"], ["ch ← Convch(n)", "ch = str(n)"],
    ["n ← Valeur(ch)", "n = int(ch)"], ["x ← Valeur(ch)", "x = float(ch)"], ["ok ← Estnum(ch)", "ok = ch.isdecimal()"],
    ["n ← Ord(c)", "n = ord(c)"], ["c ← Chr(n)", "c = chr(n)"], ["n ← Ent(x)", "n = int(x)"], ["n ← Arrondi(x)", "n = round(x)"],
    ["x ← Abs(x)", "x = abs(x)"],
    ["x ← RacineCarré(x)", "from math import sqrt\n\nx = sqrt(x)"], ["n ← Aléa(a, b)", "from random import randint\n\nn = randint(a, b)"],
    ["Si a > b Alors\n n ← a\nSinon Si a = b Alors\n n ← 0\nSinon\n n ← b\nFin Si", "if a > b :\n    n = a\nelif a == b :\n    n = 0\nelse :\n    n = b"],
    ['Selon n\n 1 : Écrire("un")\n 2, 3 : Écrire("peu")\n 5..9 : Écrire("assez")\n Sinon Écrire("?")\nFin Selon',
      'match n :\n    case 1 :\n        print("un")\n    case 2 | 3 :\n        print("peu")\n    case _ if 5 <= n <= 9 :\n        print("assez")\n    case _ :\n        print("?")'],
    ["Pour i de 1 à n Faire\n a ← i\nFin Pour", "for i in range(1, n + 1) :\n    a = i"],
    ["Pour i de n à 1 (Pas = -1) Faire\n a ← i\nFin Pour", "for i in range(n, 0, -1) :\n    a = i"],
    ["Pour i de 0 à n - 1 (Pas=2) Faire\n a ← i\nFin Pour", "for i in range(0, n, 2) :\n    a = i"],
    ["Pour i de a à b (Pas = -1) Faire\n n ← i\nFin Pour", "for i in range(a, b - 1, -1) :\n    n = i"],
    ["Tant que n > 0 Faire\n n ← n - 1\nFin Tant que", "while n > 0 :\n    n = n - 1"],
    ["Répéter\n Lire(n)\nJusqu'à (n > 0) et (n < 10)", "n = int(input())\nwhile not ((n > 0) and (n < 10)) :\n    n = int(input())"],
    ["Répéter\n Lire(n)\nJusqu’à n ∈ [5..20]", "n = int(input())\nwhile not (5 <= n <= 20) :\n    n = int(input())"],
  ]) assert.equal(py(from + tdo), to, from);
  assert.equal(py("T : Tableau de 20 entiers"), "from numpy import array\n\nT = array([int()] * 20)");
});

test("table: Python to algorithm", () => {
  for (const [from, to] of [
    ["x = 5", "x ← 5"], ["x += 2", "x ← x + 2"], ["n = 3\nprint('n = ', n)", 'n ← 3\nÉcrire("n = ", n)'],
    ["n = int(input())", "Lire(n)"], ["n = int(input('n ? '))", 'Écrire("n ? ")\nLire(n)'],
    ["n = 7 // 2 + 7 % 2", "n ← 7 div 2 + 7 mod 2"], ["ok = 1 != 2 and not (3 <= 2)", "ok ← 1 ≠ 2 et non (3 ≤ 2)"],
    ["ch = 'abc'\nn = len(ch)\nn = ch.find('b')\nc = ch[1:2]\nch = ch[:1] + ch[2:]\nch = ch.upper()",
      'ch ← "abc"\nn ← Long(ch)\nn ← Pos("b", ch)\nc ← Sous_chaine(ch, 1, 2)\nch ← Effacer(ch, 1, 2)\nch ← Majus(ch)'],
    ["ch = input()\nx = float(ch)\nn = int(x)", "Lire(ch)\nx ← Valeur(ch)\nn ← Ent(x)"],
    ["import math\nimport random as r\nx = math.sqrt(9)\nn = r.randint(1, 6)", "x ← RacineCarré(9)\nn ← Aléa(1, 6)"],
    ["for i in range(1, 11):\n    print(i)", "Pour i de 1 à 10 Faire\n    Écrire(i)\nFin Pour"],
    ["for i in range(5):\n    print(i)", "Pour i de 0 à 4 Faire\n    Écrire(i)\nFin Pour"],
    ["n=3\nfor i in range(n, 0, -1): print(i)", "n ← 3\nPour i de n à 1 (Pas = -1) Faire\n    Écrire(i)\nFin Pour"],
    ["n = int(input())\nwhile not (n > 0) :\n    n = int(input())", "Répéter\n    Lire(n)\nJusqu'à n > 0"],
    ["while True:\n    n = int(input())\n    if n > 0: break", "Répéter\n    Lire(n)\nJusqu'à n > 0"],
  ]) assert.equal(main(from), to, from);
  assert.match(algo("from numpy import *\nT = array([float()] * 20)\nT[0] = 1.5"), /T\[0\] ← 1\.5\nFin\n\nTDO\n {4}T : Tableau de 20 réels$/);
  assert.equal(algo(""), "");
  assert.equal(py(""), "");
});

const PROGRAMS = [
  // [algorithm, input, output]
  [`Algorithme Maximum
Début
  Répéter
    Ecrire("Donner n : "), Lire(n)
  Jusqu'à n ∈ [2..20]
  Remplir(T, n)
  Ecrire("Max = ", Maxi(T, n))
Fin
TDO
Objet | Type/Nature
n | entier
T | Tab
Remplir : Procédure
`.replace("Remplir : Procédure\n", "") + `TDNT
Tab = Tableau de 20 entiers

Procédure Remplir(@T : Tab, n : entier)
Début
  Pour i de 0 à n - 1 Faire
    Lire(T[i])
  FinPour
Fin
TDO locaux
i : entier

Fonction Maxi(T : Tab ; n : entier) : entier
Début
  max ← T[0]
  Pour i de 1 à n-1 Faire
    Si T[i] > max Alors max ← T[i] Fin Si
  Fin Pour
  Retourner max
Fin
TDO
i, max : entier`, "1\n3\n4\n19\n7\n", "Donner n : \nDonner n : \nMax =  19"],
  [`Algorithme Echange
Début
    Saisir(a) ; Saisir(b)
    Permuter(a, b)
    Écrire(a, b)
Fin
TDO
    a, b : entier

Procédure Saisir(@x : entier)
Début
    Lire(x)
Fin

Procédure Permuter(@x, @y : entier)
Début
    aux ← x
    x ← y
    y ← aux
Fin
TDOL
    aux : entier`, "3\n8\n", "8 3"],
  [`# Palindrome
Début
    Lire(CH)
    inv ← ""
    Pour i de Long(ch) - 1 à 0 (Pas = -1) Faire
        inv ← inv + ch[i]
    Fin Pour
    Si Majus(inv) = Majus(ch) Alors Écrire("oui") Sinon Écrire("non") FinSi
Fin
ch, inv : chaîne de caractères
i : entier`, "Radar\n", "oui"],
  [`Début
    Lire(n)
    s ← 0
    Tant que n ≠ 0 Faire
        s ← s + n mod 10
        n ← n div 10
    Fin Tant que
    Selon s
        0 : Écrire("nul")
        1..9 : Écrire("petit", s)
        Sinon : Écrire("grand", s)
    Fin Selon
Fin
Var
n, s : entier`, "472\n", "grand 13"],
  [`Constante N = 3
Début
    Pour i de 0 à N - 1 Faire
        Lire(noms[i])
    Fin Pour
    Écrire(noms[2], Long(noms[0]))
Fin
TDO
noms : Tableau de N chaînes
i : entier`, "Mohamed\nAli\nYasmine\n", "Yasmine 7"],
  [`Début
    compteur ← 0
    Incrementer
    Incrementer()
    Écrire(compteur)
Fin
TDO
compteur : entier
Procédure Incrementer()
Début
    compteur ← compteur + 1
Fin`, "", "2"],
];

test("whole algorithms run in Python, and come back as the same algorithm", { skip: !hasPython }, () => {
  for (const [text, input, output] of PROGRAMS) {
    const code = py(text);
    assert.equal(run(code, input), output, code);
    const back = algo(code), again = py(back);
    assert.equal(run(again, input), output, back + "\n---\n" + again);
    assert.equal(algo(again), back); // stable: typing on either side does not make the other drift
  }
});

const PYTHON = [
  [`from numpy import array
def saisir():
    n = int(input("n = "))
    while not (5 <= n <= 10):
        n = int(input("n = "))
    return n

def remplir(T, n):
    for i in range(n):
        T[i] = int(input())

def trier(T, n):
    echange = True
    while echange:
        echange = False
        for i in range(n - 1):
            if T[i] > T[i + 1]:
                aux = T[i]
                T[i] = T[i + 1]
                T[i + 1] = aux
                echange = True
        n -= 1

def moyenne(T, n):
    s = 0
    for i in range(n):
        s = s + T[i]
    return s / n

# Programme principal
n = saisir()
T = array([int()] * n)
remplir(T, n)
trier(T, n)
for i in range(0, n):
    print(T[i])
print("Moyenne", moyenne(T, n))`, "2\n5\n9\n1\n4\n7\n4\n", ["1", "4", "4", "7", "9", "Moyenne 5.0"]],
  [`note = [12.5, 15, 9]
total = 0
for i in range(len(note)):
    total += note[i]
moy = total / 3
if moy >= 10 and moy < 12:
    print("Passable")
elif moy >= 12:
    print("Bien")
else:
    print("Insuffisant")
ch = "synta"
ph = ch[0 :2]
print(ph)
print(ch[-1], ch[2:], not ("z" in ch))
x = 3
match x:
    case 1 | 2:
        print("a")
    case -3:
        print("b")
    case _:
        print("c")`, "", ["Bien", "sy", "a nta True", "c"]],
];

test("whole Python programs become algorithms that give the same result", { skip: !hasPython }, () => {
  for (const [text, input, lines] of PYTHON) {
    const back = algo(text), code = py(back), last = run(code, input).split("\n").map(l => l.trim());
    assert.deepEqual(last.slice(-lines.length), lines, back + "\n---\n" + code);
    assert.equal(algo(code), algo(py(algo(code))));
  }
  const text = algo(PYTHON[0][0]);
  assert.match(text, /Fonction saisir\(\) : entier/);
  assert.match(text, /Procédure remplir\(T : Tableau de n entiers, n : entier\)|Procédure remplir\(T : .*, n : entier\)/);
  assert.match(text, /Fonction moyenne\(.*\) : réel/);
});

test("mistakes give the line and what to do, never a wrong program", () => {
  for (const [text, line, message] of [
    ["x ← 1\nn = 5", 2, /flèche/], ["Lire(n)", 1, /TDO.*n : entier/], ["Si a > 2 Alors\n a ← 1", 1, /Fin Si/], ["Si a > 2\n a ← 1\nFin Si", 1, /Alors/],
    ["Pour i de 1 à 5\nFin Pour", 1, /Faire/], ["Répéter\n x ← 1\nFin Si", 1, /Jusqu'à/], ['Écrire("a', 1, /guillemet/], ["Écrire(Long(1, 2))", 1, /attend 1/],
    ["x ← Racine2(4)", 1, /n’existe pas/], ["Si a == 1 Alors", 1, /un seul/], ["x ← (1 + 2", 1, /parenthèse/], ["Effacer(ch, 1, 2)", 1, /Garde le résultat/],
    ["M : Tableau de 10 lignes", 1, /tableau/i], ["Procédure P(@x : entier)\nDébut\nLire(x)\nFin\nDébut\nP(5)\nFin", 6, /attend une variable/],
    ["Écrire(x) x", 1, /pas/], ["E : Enregistrement", 1, /pas encore/], ["x ←", 1, /valeur/],
  ]) { const r = toPython(text); assert.equal(r.ok, false, text); assert.equal(r.line, line, text + " → " + r.message); assert.match(r.message, message); assert.equal(r.cause, undefined); }
  for (const [text, line, message] of [
    ["x = 1\nT.append(2)", 2, /append/], ["for c in ch:\n    print(c)", 1, /range/], ["x = {}", 1, /dictionnaires/i], ["import turtle", 1, /turtle/],
    ["if x > 1:\nprint(x)", 1, /décalée/], ["x = [i for i in range(3)]", 1, /plusieurs lignes/], ["a, b = b, a", 1, /aux/], ["x = 2 ** 3", 1, /puissance/],
    ["print(max(1, 2))", 1, /max/], ["while x:\n    break", 2, /break/], ["print('a", 1, /guillemet/], ["print(f'{x}')", 1, /f"/], ["print((1", 1, /parenthèse/], ["else:\n    x = 1", 1, /else/],
  ]) { const r = toAlgo(text); assert.equal(r.ok, false, text); assert.equal(r.line, line, text + " → " + r.message); assert.match(r.message, message); assert.equal(r.cause, undefined); }
});

test("unfinished typing never throws or hangs", () => {
  for (const [text] of PROGRAMS) for (let i = 0; i <= text.length; i += 3) assert.equal(toPython(text.slice(0, i)).cause, undefined, text.slice(0, i));
  for (const [text] of PYTHON) for (let i = 0; i <= text.length; i += 3) assert.equal(toAlgo(text.slice(0, i)).cause, undefined, text.slice(0, i));
  const started = Date.now();
  assert.equal(toPython("Répéter\n".repeat(40) + "x ← 1\n" + "Jusqu'à x = 1\n".repeat(40)).ok, false);
  assert.ok(Date.now() - started < 1000);
});
