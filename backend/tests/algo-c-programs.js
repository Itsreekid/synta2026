// Whole programs for the Algorithme ⇄ C translator: [text, values typed, end of the console]. Used by algo-c.test.js (translation)
// and code-algo-browser.test.js (compiled and executed for real).
export const ALGO_PROGRAMS = [
  [`Algorithme Maximum
Début
  Répéter
    Ecrire("Donner n : "), Lire(n)
  Jusqu'à n ∈ [2..20]
  Remplir(T, n)
  Permuter(T[0], T[1])
  Ecrire("Max = ", Maxi(T, n), " premier = ", T[0], " moyenne = ", Moyenne(T, n))
Fin
TDO
n : entier
T : Tab
TDNT
Tab = Tableau de 20 entiers

Procédure Remplir(@T : Tab, n : entier)
Début
  Pour i de 0 à n - 1 Faire
    Lire(T[i])
  FinPour
Fin
TDO
i : entier

Procédure Permuter(@x, @y : entier)
Début
    aux ← x
    x ← y
    y ← aux
Fin
TDO
aux : entier

Fonction Maxi(T : Tab ; n : entier) : entier
Début
  max ← T[0]
  Pour i de 1 à n-1 Faire
    Si T[i] > max Alors max ← T[i] Fin Si
  Fin Pour
  Retourner max
Fin
TDO
i, max : entier

Fonction Moyenne(T : Tab ; n : entier) : réel
Début
  s ← 0
  Pour i de 0 à n - 1 Faire
    s ← s + T[i]
  Fin Pour
  Retourner s / n
Fin
TDO
i, s : entier`, ["1", "3", "4", "19", "8"], "Max = 19 premier = 19 moyenne = 10.333333"],
  [`# Textes
Début
    Lire(ch)
    inv ← ""
    Pour i de 0 à Long(ch) - 1 Faire
        inv ← ch[i] + inv
    Fin Pour
    maj ← Majus(inv)
    deb ← Sous_chaine(ch, 0, 3)
    fin1 ← Effacer(ch, 1, 3)
    Écrire(inv, maj, deb, fin1)
    Écrire(Pos("ta", ch), Pos("z", ch), Estnum("12"), Estnum("1a"), Valeur("41") + 1)
    ch ← Convch(Long(ch)) + "-" + ch
    c ← Chr(Ord(ch[2]) + 1)
    Si inv ≠ ch et "s" ∈ ch et c ∈ ["a".."z"] et c ∈ "tuv" Alors Écrire(ch, c, Ent(7.9), Arrondi(7.9), 7 / 2, 7 div 2, Abs(-3)) Fin Si
Fin
TDO
ch, inv, maj, deb, fin1 : chaîne
c : caractère
i : entier`, ["synta 1"], "1 atnys 1 ATNYS syn sta 1\n3 -1 1 0 42\n7-synta 1 t 7 8 3.500000 3 3"],
  [`Constante N = 3
Début
    compteur ← 0
    Pour i de 0 à N - 1 Faire
        Lire(noms[i])
        Compter(noms[i])
    Fin Pour
    Lire(k)
    Pour i de 0 à k - 1 Faire V[i] ← i * i Fin Pour
    Selon compteur
        0, 1 : Écrire("peu")
        2 : Écrire("deux ", noms[2], V[k - 1])
        Sinon Écrire("beaucoup")
    Fin Selon
    Selon k
        1..3 : Écrire("petit")
        4..9 : Écrire("moyen")
    Fin Selon
    de1 ← Aléa(1, 6)
    ok ← de1 ≥ 1 et de1 ≤ 6 et Aléa(-2, 0) ≤ 0
    Si ok et non (k = 0) Alors Écrire("bon") Fin Si
Fin
TDO
noms : Tableau de N chaînes
V : Tableau de k entiers
i, k, compteur, de1 : entier
ok : booléen

Procédure Compter(ch : chaîne)
Début
    Si Long(ch) > 3 Alors compteur ← compteur + 1 Fin Si
Fin`, ["Mohamed Ali", "Eya", "Yasmine", "5"], "deux Yasmine 16\nmoyen\nbon"],
];

export const C_PROGRAMS = [
  [`#include <stdio.h>
#include <string.h>
#include <stdbool.h>
#define MAX 50
/* remplir
 * le tableau */
void remplir(int T[], int n) {
  for (int i = 0; i < n; i++) { printf("T[%d] = ", i); scanf("%d", &T[i]); }
}
void trier(int *T, int n) {
  int i; bool echange;
  do {
    echange = false;
    for (i = 0; i < n - 1; i++)
      if (T[i] > T[i + 1]) { int aux = T[i]; T[i] = T[i + 1]; T[i + 1] = aux; echange = true; }
  } while (echange);
}
void permuter(int *a, int *b) { int aux = *a; *a = *b; *b = aux; }
float moyenne(int T[], int n) { int i, s = 0; for (i = 0; i < n; i++) s += T[i]; return (float) s / n; }
int fact(int n) { if (n <= 1) return 1; return n * fact(n - 1); }
int main() {
  int T[MAX], n, i = 0; // indices
  char ch[30] = "syn";
  do { printf("n = "); scanf("%d", &n); } while (n <= 0 || n > MAX);
  remplir(T, n);
  trier(T, n);
  permuter(&T[0], &T[n - 1]);
  for (i = 0; i < n; i++) printf("%d ", T[i]);
  printf("\\nmoyenne %.2f, fact %d\\n", moyenne(T, n), fact(5));
  strcat(ch, "ta");
  i = 0;
  while (ch[i] != '\\0') { if (ch[i] >= 'a' && ch[i] <= 'm') ch[i] = ch[i] - 32; i++; }
  switch (n) { case 1: case 2: puts("peu"); break; default: printf("%s\\n", ch); }
  if (!strcmp(ch, "x")) puts("non"); // fin
  else puts("oui");
  return 0;
}`, ["3", "9", "4", "7"], "9 7 4 \nmoyenne 6.67, fact 120\nsyntA\noui"],
];
