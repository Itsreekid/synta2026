# Algorithme ↔ Python (Code Pratique)

Convention given by the owner. Code: `backend/public/js/algo-python.js`; tests: `backend/tests/algo-python.test.js`. Change a rule here, there and in the tests together.

| Algorithme | Python |
|---|---|
| `x ← 5` (also `<-`) | `x = 5` |
| `Écrire("n = ", n)` | `print("n = ", n)` |
| `Lire(n)` entier / réel / chaîne | `int(input())` / `float(input())` / `input()` |
| `div`, `mod` | `//`, `%` |
| `=`, `≠`, `≤`, `≥` | `==`, `!=`, `<=`, `>=` |
| `et`, `ou`, `non`, `Vrai`, `Faux` | `and`, `or`, `not`, `True`, `False` |
| `Si … Alors` / `Sinon Si … Alors` / `Sinon` | `if … :` / `elif … :` / `else :` |
| `Selon x` | `match x :` |
| `Pour i de 1 à n Faire` | `for i in range(1, n + 1) :` |
| `Pour i de n à 1 (Pas = -1) Faire` | `for i in range(n, 0, -1) :` |
| `Tant que … Faire` | `while … :` |
| `Répéter … Jusqu'à c` | traitement, then `while not (c) :` traitement |
| `T : Tableau de 20 entiers` | `T = array([int()] * 20)` |
| `Fonction`, `Procédure`, `Retourner r` | `def`, `return r` |
| `Long(ch)` | `len(ch)` |
| `Pos(ch1, ch2)` | `ch2.find(ch1)` |
| `Sous_chaine(ch, d, f)` | `ch[d:f]` |
| `Effacer(ch, d, f)` | `ch[:d] + ch[f:]` |
| `Majus(ch)`, `Convch(n)` | `ch.upper()`, `str(n)` |
| `Valeur(ch)` | `int(ch)` or `float(ch)` |
| `Estnum(ch)` | `ch.isdecimal()` |
| `Ord`, `Chr`, `Ent`, `Arrondi`, `Abs`, `RacineCarré` | `ord`, `chr`, `int`, `round`, `abs`, `sqrt` |
| `Aléa(a, b)` | `randint(a, b)` |

The type of a variable comes from the TDO (`n : entier`). Accents and capitals are optional. `@` parameters become returned values.

Not translated (a French message names the line): matrices, enregistrements, fichiers, dictionaries, f-strings, `append`, `for c in ch`, multiple assignment. Such Python still runs.

## Algorithme ↔ C (« Duo » of faculty students)

Code: `backend/public/js/algo-c.js`; tests: `backend/tests/algo-c.test.js`, and `code-algo-browser.test.js` compiles and runs the translated programs.

| Algorithme | C |
|---|---|
| (always) | `#include <stdio.h>`, `int main() { … return 0; }` |
| entier, réel, booléen, caractère | `int`, `float`, `bool`, `char` |
| chaîne, `Tableau de 20 entiers` | `char ch[100]`, `int T[20]` |
| `Constante N = 3` | `#define N 3` |
| `Écrire("n = ", n)` | `printf("n = %d\n", n);` |
| `Lire(n)` entier / réel / caractère / chaîne | `scanf("%d", &n)` / `"%f"` / `" %c"` / `" %[^\n]"` |
| `a div b`, `a mod b`, `a / b` (entiers) | `a / b`, `a % b`, `(float) a / b` |
| `et`, `ou`, `non` | `&&`, `\|\|`, `!` |
| `Pour i de 0 à n - 1 Faire` | `for (i = 0; i < n; i++)` |
| `Répéter … Jusqu'à c` | `do { … } while (contraire de c);` |
| `Selon` with values / with intervals | `switch` / `if … else if` |
| `Procédure p(@x : entier)`, `p(a)` | `void p(int *x)`, `p(&a)` |
| `ch ← ch1 + ch2`, `ch1 = ch2` | `strcpy` + `strcat`, `strcmp(ch1, ch2) == 0` |
| `Long`, `Convch`, `Valeur` | `strlen`, `sprintf`, `atoi` / `atof` |
| `Ord`, `Chr`, `Ent`, `Arrondi`, `Abs`, `RacineCarré` | `(int)`, `(char)`, `(int)`, `round`, `abs` / `fabs`, `sqrt` |
| `Aléa(a, b)` | `rand() % (b - a + 1) + a`, with `srand` in main |
| `Pos`, `Sous_chaine`, `Effacer`, `Majus`, `Estnum` | a small function written above main, only when used |

- No `\n` when the text ends with a space, or when a `Lire` follows: the answer stays on the line of the question.
- What the student typed in C and an algorithm cannot say (`%.2f`, no `\n`, `double`, `char ch[30]`) is kept when the algorithm changes.
- A variable of the main algorithm used inside a module is global in C. A size read by the program gives `int T[n]` after the `scanf`.
- Not translated (a French message names the line; the C still runs): `struct`, pointers other than parameters, `malloc`, matrices, `? :`, `break` in a loop, `continue`, `pow`. A function cannot return a text.
