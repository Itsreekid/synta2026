// Code Pratique « Algo » and « C » (faculty) in real headless Chrome: the switch, live translation both ways, running, mistakes that lock the
// other side, drafts after a reload, phones. The real template is rendered with a made-up student, so no database is needed.
// Needs TIMED_QA_CHROME (network for the CodeMirror, Skulpt and Pyodide CDNs). Optional ALGO_SHOTS=<directory>.
import assert from "node:assert/strict";
import test from "node:test";
import { withPage } from "./code-page-browser.js";
import { ALGO_PROGRAMS, C_PROGRAMS } from "./algo-c-programs.js";

test("Algo: both ways, live", { skip: !process.env.TIMED_QA_CHROME, timeout: 240000 }, () => withPage(async ({ evaluate, command, wait, waitFor, shot, visit, state, click, type, consoleHas, answer }) => {
  // Python alone, the algorithm alone, and both linked with « Duo ».
  await visit("/app/code-pratique");
  assert.equal(await evaluate("!document.querySelector('.algo-on') && document.querySelectorAll('#cp-lang button').length"), 2);
  await evaluate(`pyEditor.setValue('ch="synta"\\nph = ch[0 :2]\\nprint(ph)')`);
  const mine = 'ch="synta"\nph = ch[0 :2]\nprint(ph)';
  const screen = () => evaluate("({ algo: !!syntaAlgo.editor() && syntaAlgo.editor().getWrapperElement().offsetHeight > 60, python: pyEditor.getWrapperElement().offsetHeight > 60, pressed: [...document.querySelectorAll('#cp-lang [aria-pressed=true]')].map(b => b.textContent).join() })");
  assert.deepEqual(await screen(), { algo: false, python: true, pressed: "Python" });
  await click("#cp-lang [data-lang=algo]");
  assert.deepEqual(await screen(), { algo: true, python: false, pressed: "Algorithme" });
  assert.equal((await state()).algo, "", "the algorithm alone starts empty, not with the Python");
  await evaluate("syntaAlgo.editor().setValue('x ← 20\\nÉcrire(x + 1)')");
  await click("#run-btn");
  await waitFor(consoleHas("21"), "the algorithm alone runs");
  assert.equal(await evaluate("pyEditor.getValue()"), mine, "the Python is untouched");
  assert.deepEqual(await evaluate("[practiceCode() === syntaAlgo.editor().getValue(), document.getElementById('python-filename').textContent]"), [true, "algorithme"]);
  await shot("0-algo-alone");
  await evaluate("syntaAlgo.editor().setValue('x ← 1 div 0\\nÉcrire(x)')");
  await click("#run-btn");
  await waitFor(consoleHas("celui du Python"), "runtime error of an algorithm alone");
  await evaluate("syntaAlgo.editor().setValue('x ← 20\\nÉcrire(x + 1)')");
  // Two different programs: linking asks first, and « no » changes nothing.
  await evaluate("window.asked = []; window.answerYes = false; window.confirm = text => { asked.push(text); return answerYes; }");
  await click("#cp-duo");
  assert.deepEqual([await evaluate("asked.length"), await evaluate("pyEditor.getValue()"), (await state()).mode], [1, mine, "algo"]);
  await click("#cp-lang [data-lang=python]");
  await evaluate("answerYes = true");
  await click("#cp-duo");
  assert.deepEqual(await screen(), { algo: true, python: true, pressed: "" }, "side by side, only « Duo » is on");
  assert.match((await state()).algo, /ph ← Sous_chaine\(ch, 0, 2\)\n {4}Écrire\(ph\)\nFin/);
  assert.equal((await state()).python, 'ch="synta"\nph = ch[0 :2]\nprint(ph)', "linking from Python never rewrites the Python");
  // Going to one side alone and back keeps the pair, without another question, even after a change.
  await click("#cp-lang [data-lang=algo]");
  await click("#cp-duo");
  assert.equal((await state()).python, mine);
  await click("#cp-lang [data-lang=python]");
  await evaluate("pyEditor.setValue(pyEditor.getValue() + '\\nprint(1)')");
  await click("#cp-duo");
  assert.match((await state()).algo, /Écrire\(1\)/);
  assert.equal(await evaluate("asked.length"), 2);
  await shot("1-desktop");

  // Typing the algorithm writes the Python; blocks align by themselves.
  await evaluate("syntaAlgo.editor().setValue(''); syntaAlgo.editor().focus()");
  await type("n, s, i : entier\nDébut\nLire(n)\ns <- 0\nPour i de 1 à n Faire\ns ← s + i\nFin Pour\nSi s mod 2 = 0 Alors\nÉcrire(\"pair \", s)\nSinon\nÉcrire(\"impair \", s)\nFin Si\nFin");
  await waitFor(consoleHas("") + " && syntaAlgo.state().python.includes('impair')", "typed algorithm");
  assert.equal((await state()).python, 'n = int(input())\ns = 0\nfor i in range(1, n + 1) :\n    s = s + i\nif s % 2 == 0 :\n    print("pair ", s)\nelse :\n    print("impair ", s)');
  const lines = (await state()).algo.split("\n");
  assert.equal(lines[5], "        s ← s + i"); assert.equal(lines[10], "        Écrire(\"impair \", s)");
  await click("#run-btn");
  await answer("4");
  await waitFor(consoleHas("pair  10"), "run from the algorithm");
  await shot("2-typed-algorithm");

  // Typing Python writes the algorithm.
  await evaluate("pyEditor.setValue(''); pyEditor.focus()");
  await type("x = 7\nwhile x > 1:\nx = x // 2\nprint(x)");
  await waitFor("syntaAlgo.state().algo.includes('Tant que')", "typed Python");
  assert.match((await state()).algo, /x ← 7\n {4}Tant que x > 1 Faire\n {8}x ← x div 2\n {8}Écrire\(x\)\n {4}Fin Tant que/);

  // A mistake: the line is named, the other side waits, nothing is lost, and Exécuter explains instead of running old code.
  const kept = (await state()).python;
  await evaluate("syntaAlgo.editor().setValue('x ← 5\\ny = 3')");
  await waitFor("!document.querySelector('.algo-status').hidden", "message");
  assert.match(await evaluate("document.querySelector('.algo-status').textContent"), /^Algorithme, ligne 2 : .*flèche/);
  assert.equal((await state()).python, kept);
  assert.equal(await evaluate("pyEditor.getOption('readOnly')"), true);
  await click("#run-btn");
  await waitFor(consoleHas("Algorithme, ligne 2"), "run with a mistake");
  await shot("3-mistake");
  await evaluate("syntaAlgo.editor().setValue('x ← 5\\ny ← 3')");
  await waitFor("syntaAlgo.state().python === 'x = 5\\ny = 3' && !pyEditor.getOption('readOnly') && document.querySelector('.algo-status').hidden", "corrected");

  // Python with no equivalent still runs, untouched; the algorithm side waits.
  await evaluate("pyEditor.setValue('d = {1: 2}\\nprint(d[1] + 40)')");
  await waitFor("syntaAlgo.state().problem", "no equivalent");
  assert.equal(await evaluate("syntaAlgo.editor().getOption('readOnly')"), true);
  await click("#run-btn");
  await waitFor(consoleHas("42"), "Python without equivalent runs");
  await click("#cp-lang [data-lang=python]");
  assert.equal(await evaluate("!document.querySelector('.algo-on') && !pyEditor.getOption('readOnly') && pyEditor.getValue().startsWith('d = {')"), true);

  await click("#cp-duo");
  assert.equal((await state()).mode, "python", "nothing to link: explained, nothing replaced");
  await waitFor(consoleHas("Corrige cette ligne"), "why");
  // From the algorithm, that Python is replaced only after a yes.
  await click("#cp-lang [data-lang=algo]");
  await evaluate("asked.length = 0; answerYes = false; syntaAlgo.editor().setValue('x ← 3')");
  await click("#cp-duo");
  assert.deepEqual(await evaluate("[asked.length, pyEditor.getValue().startsWith('d = {')]"), [1, true]);
  await evaluate("answerYes = true");
  await click("#cp-lang [data-lang=python]");

  // Estnum in the light engine, tableaux in the complete one.
  await evaluate("pyEditor.setValue('x = 1')");
  await click("#cp-duo");
  await evaluate("pyEditor.setValue('')");
  await waitFor("syntaAlgo.state().algo === '' && !syntaAlgo.editor().getOption('readOnly')", "empty");
  await evaluate("syntaAlgo.editor().setValue('Si Estnum(\"12\") et Pos(\"n\", \"synta\") = 2 Alors Écrire(\"bon\") Fin Si')");
  await click("#run-btn");
  await waitFor(consoleHas("bon"), "Estnum");
  await evaluate("syntaAlgo.editor().setValue('T : Tableau de 5 entiers\\ni : entier\\nPour i de 0 à 4 Faire\\n T[i] ← i * i\\nFin Pour\\nSelon T[3]\\n 9 : Écrire(\"neuf\", RacineCarré(T[4]))\\nFin Selon')");
  await click("#run-btn");
  await waitFor(consoleHas("neuf 4.0"), "tableau", 90000);

  // Reload: Algo is still there with the student's own text.
  const own = "# mon essai\nx ← 1   \nÉcrire( x )";
  await evaluate(`syntaAlgo.editor().setValue(${JSON.stringify(own)})`);
  await waitFor("syntaAlgo.state().python === '# mon essai\\nx = 1\\nprint(x)'", "comment");
  await visit("/app/code-pratique");
  await waitFor("syntaAlgo.state()?.mode === 'duo'", "both after reload");
  assert.equal((await state()).algo, own);

  // Phones: one side at a time, nothing sticks out, « Algorithme » and « Python » choose it.
  for (const w of [320, 375]) {
    await visit("/app/code-pratique", w);
    await waitFor("syntaAlgo.state()?.on", "Algo on a phone");
    await shot("4-phone-algo-" + w);
    assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true, "no sideways scroll " + w);
    assert.equal(await evaluate("[...document.querySelectorAll('.ide-ribbon button, #cp-duo')].filter(b => b.offsetParent).every(b => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.width > 30 && r.height >= 36; })"), true, "header fits " + w);
    const shown = "({ algo: document.querySelector('.algo-pane').offsetHeight > 60, python: pyEditor.getWrapperElement().offsetHeight > 60, keys: document.querySelector('.st-keys').offsetHeight >= 44 && document.querySelector('.st-key').textContent })";
    await click("#cp-lang [data-lang=algo]");
    assert.deepEqual(await evaluate(shown), { algo: true, python: false, keys: "←" });
    await click("#cp-lang [data-lang=python]");
    assert.deepEqual(await evaluate(shown), { algo: false, python: true, keys: "(" });
    await shot("5-phone-python-" + w);
  }
  await click("#cp-duo"); await click("#cp-lang [data-lang=algo]");
  assert.equal((await state()).mode, "algo");
  assert.equal(await evaluate("[...document.querySelectorAll('.algo-tab')].every(b => !b.offsetParent) && document.querySelector('.algo-pane').offsetHeight > 60 && !pyEditor.getWrapperElement().offsetHeight"), true, "algorithm alone on a phone");
  await shot("5-phone-algo-alone");
  await click("#run-btn");
  await waitFor("document.querySelector('.cp-workspace').dataset.wsView === 'results'", "results on a phone");

  // With « Ensemble » in the header too, and never inside a lesson.
  for (const path of ["/qa/ensemble", "/qa/faculte", "/qa/faculte-ensemble"]) for (const w of [320, 375]) {
    await visit(path, w);
    await shot("6-phone-" + path.slice(4) + "-" + w);
    assert.deepEqual(await evaluate("(() => { const all = [...document.querySelectorAll('.ide-ribbon button, .ide-ribbon a')].filter(b => b.offsetParent).map(b => [b.textContent.trim() || b.title, b.getBoundingClientRect()]); const bad = all.filter(([, r]) => r.left < 0 || r.right > innerWidth).map(a => a[0]); for (const [n, a] of all) for (const [m, b] of all) if (n !== m && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) bad.push(n + '/' + m); return bad; })()"), [], "header fits " + path + " " + w);
  }
  await visit("/qa/embed");
  assert.equal(await evaluate("!document.getElementById('cp-lang') && !window.syntaAlgo"), true);
}));

test("C for faculty students", { skip: !process.env.TIMED_QA_CHROME, timeout: 240000 }, () => withPage(async ({ evaluate, command, wait, waitFor, shot, visit, state, click, type, consoleHas, answer }) => {
  // ── C, for faculty students ──
  await visit("/app/code-pratique");
  assert.equal(await evaluate("!document.querySelector('[data-lang=c]') && !window.syntaC"), true, "no C for lycée students");
  await evaluate("localStorage.clear()");
  await visit("/qa/faculte");
  const python = await evaluate("pyEditor.getValue()");
  await click("#cp-lang [data-lang=c]");
  assert.equal(await evaluate("syntaC.code()"), "#include <stdio.h>\n\nint main() {\n    \n    return 0;\n}\n");
  assert.deepEqual(await evaluate("[document.getElementById('python-filename').textContent, document.querySelector('.cp-panel-badge').textContent, document.getElementById('ws-tab-vars').hidden, getComputedStyle(pyEditor.getWrapperElement()).display, practiceCode() === syntaC.code()]"), ["main.c", "C", true, "none", true]);
  await click("#run-btn");
  await waitFor(consoleHas("Exécution réussie"), "empty main runs", 120000);
  await shot("7-c-desktop");
  const runC = async (code, text) => { await evaluate("syntaC.editor().setValue(" + JSON.stringify(code) + ")"); await click("#run-btn"); if (text) { await waitFor(consoleHas(text), text, 40000); await waitFor("!document.getElementById('run-btn').disabled", "button back"); } };
  const text = () => evaluate("document.getElementById('py-console').textContent");

  await runC('#include <stdio.h>\nint main(){\n  int n, i, t[50]; float s = 0;\n  printf("Combien ? "); scanf("%d", &n);\n  for (i = 0; i < n; i++) { printf("t[%d] = ", i); scanf("%d", &t[i]); s += t[i]; }\n  printf("Moyenne %.2f\\n", s / n);\n  return 0;\n}');
  await waitFor("document.getElementById('input-modal-overlay').classList.contains('show')", "scanf", 40000);
  assert.equal(await evaluate("document.getElementById('input-modal-prompt').textContent"), "Combien ?");
  for (const value of ["3", "10", "20", "15"]) { await answer(value); await wait(500); }
  await waitFor(consoleHas("Moyenne 15.00"), "scanf loop");
  assert.match(await text(), /^Combien \? 3\nt\[0\] = 10\nt\[1\] = 20\nt\[2\] = 15\nMoyenne 15\.00\n/, "nothing printed twice");
  await shot("8-c-scanf");

  await runC('#include <stdio.h>\n#include <stdlib.h>\n#include <string.h>\n#include <math.h>\ntypedef struct Noeud { int v; struct Noeud *suiv; } Noeud;\nvoid echange(int *a, int *b) { int t = *a; *a = *b; *b = t; }\nint fact(int n) { return n <= 1 ? 1 : n * fact(n - 1); }\nint main() { Noeud *l = NULL; for (int i = 0; i < 4; i++) { Noeud *n = malloc(sizeof(Noeud)); n->v = i; n->suiv = l; l = n; }\n while (l) { printf("%d ", l->v); Noeud *x = l; l = l->suiv; free(x); }\n int a = 1, b = 2; echange(&a, &b); char s[20] = "syn"; strcat(s, "ta"); printf("%d%d %s %d %.3f é\\n", a, b, s, fact(5), sqrt(2)); return 0; }', "3 2 1 0 21 synta 120 1.414 é");
  await runC('#include <stdio.h>\n#include <conio.h>\n#include <stdlib.h>\nvoid main() { printf("vieux style\\n"); getch(); system("pause"); }', "vieux style");
  await waitFor(consoleHas("Exécution réussie"), "void main");
  await runC('#include <stdio.h>\nint main() {\n  int x = 5\n  printf("%d", y);\n  return 0;\n}', "Ligne 3 : il manque un point-virgule");
  await shot("9-c-error");
  await runC('#include <stdio.h>\nint main() {\n  int n = 2;\n  printf("%d", n;\n  primtf("a");\n  return 0;\n}', "Ligne 5 : la fonction « primtf » n’est pas connue");
  await runC('#include <stdio.h>\nint main() {\n  int n = 1;\n  if (n = 2) printf("oui");\n  return 0;\n}', "Pour comparer, écris « == »");
  await runC('int main() { int t[3]; int i = 5; t[i] = 1; return 0; }', "case qui n’existe pas");
  await runC('int main() { int a = 0; return 4 / a; }', "Division par zéro");
  await runC('int f(int x) { return f(x + 1) + 1; }\nint main() { return f(1); }', "s’appelle elle-même sans s’arrêter");
  await runC('#include <stdio.h>\nint main() { while (1) printf("a\\n"); }', "la boucle ne s’arrête pas");
  await runC('int main() { int i = 0; while (i < 10) { } return 0; }', "la boucle ne s’arrête pas");
  await runC('int f() { return 1; }', "Il manque le programme principal");

  // Back to Python: untouched. The C program comes back after a reload, and « Vider » gives int main() again.
  await runC('#include <stdio.h>\nint main() { puts("gardé"); return 0; }', "gardé");
  await click("#cp-lang [data-lang=python]");
  assert.deepEqual(await evaluate("[pyEditor.getValue(), document.getElementById('python-filename').textContent, document.getElementById('ws-tab-vars').hidden, practiceCode() === pyEditor.getValue()]"), [python, "main.py", false, true]);
  await click("#cp-lang [data-lang=algo]");
  await click("#cp-lang [data-lang=c]");
  assert.equal(await evaluate("!document.querySelector('.algo-on') && document.querySelectorAll('#cp-lang [aria-pressed=true]').length"), 1);
  await visit("/qa/faculte", 375);
  await waitFor("syntaC.on()", "C after reload");
  assert.match(await evaluate("syntaC.code()"), /gardé/);
  await evaluate("clearEditor()");
  assert.match(await evaluate("syntaC.code()"), /int main\(\) \{\n {4}\n {4}return 0;/);
  assert.equal(await evaluate("document.querySelector('.c-pane .CodeMirror').offsetHeight > 200 && document.documentElement.scrollWidth <= innerWidth"), true);
  await shot("10-c-phone");
}));

test("Duo for faculty students: Algorithme and C", { skip: !process.env.TIMED_QA_CHROME, timeout: 240000 }, () => withPage(async ({ evaluate, wait, waitFor, shot, visit, state, click, type, consoleHas, answer }) => {
  await visit("/app/code-pratique");
  assert.equal(await evaluate("!window.SyntaAlgo.toC && document.getElementById('cp-duo').title"), "Voir l’algorithme et le Python ensemble", "lycée students keep Python and load nothing more");
  await visit("/qa/faculte");
  await evaluate("localStorage.clear()"); await visit("/qa/faculte");
  await evaluate("window.asked = []; window.answerYes = false; window.confirm = text => { asked.push(text); return answerYes; }");
  const python = await evaluate("pyEditor.getValue()");
  const c = async () => (await state()).c;
  const screen = "[!!document.querySelector('.algo-pane').offsetHeight, !!document.querySelector('.c-pane').offsetHeight, !!pyEditor.getWrapperElement().offsetHeight, [...document.querySelectorAll('.algo-tab')].filter(b => b.offsetHeight).map(b => b.textContent).join()]";

  // An empty start: int main() beside an empty algorithm, nothing asked.
  await click("#cp-duo");
  assert.deepEqual(await evaluate(screen), [true, true, false, "Algorithme,C"]);
  assert.deepEqual([(await state()).algo, await c(), await evaluate("asked.length")], ["", "#include <stdio.h>\n\nint main() {\n    \n    return 0;\n}\n", 0]);

  // Typing the algorithm writes the C, and Exécuter runs that C.
  await evaluate("syntaAlgo.editor().focus()");
  await type("n, s, i : entier\nDébut\nÉcrire(\"n : \")\nLire(n)\ns <- 0\nPour i de 1 à n Faire\ns ← s + i\nFin Pour\nÉcrire(\"somme = \", s, \" moyenne = \", s / n)\nFin");
  await waitFor("syntaAlgo.state().c.includes('moyenne')", "typed algorithm");
  assert.equal(await c(), '#include <stdio.h>\n\nint main() {\n    int n, s, i;\n\n    printf("n : ");\n    scanf("%d", &n);\n    s = 0;\n    for (i = 1; i <= n; i++) {\n        s = s + i;\n    }\n    printf("somme = %d moyenne = %f\\n", s, (float) s / n);\n    return 0;\n}\n');
  await click("#run-btn");
  await waitFor("document.getElementById('input-modal-overlay').classList.contains('show')", "scanf", 120000);
  assert.equal(await evaluate("document.getElementById('input-modal-prompt').textContent"), "n :");
  await answer("4");
  await waitFor(consoleHas("somme = 10 moyenne = 2.500000"), "the C runs");
  await shot("11-duo-c");

  // Typing C writes the algorithm; what the student chose in C stays when the algorithm changes.
  await evaluate("syntaC.editor().setValue('#include <stdio.h>\\nint main() {\\n    float x = 1;\\n    \\n    return 0;\\n}\\n'); syntaC.editor().focus(); syntaC.editor().setCursor(3, 4)");
  await type('while (x < 5) x = x * 2;\nprintf("x = %.1f\\n", x);');
  await waitFor("syntaAlgo.state().algo.includes('Écrire(\"x = \", x)')", "typed C");
  assert.match((await state()).algo, /x ← 1\n {4}Tant que x < 5 Faire\n {8}x ← x \* 2\n {4}Fin Tant que/);
  await evaluate("syntaAlgo.editor().setValue(syntaAlgo.editor().getValue().replace('* 2', '* 3'))");
  await waitFor("/x \\* 3/.test(syntaAlgo.state().c)", "algorithm changed");
  assert.match(await c(), /printf\("x = %\.1f\\n", x\);/);

  // Mistakes: the other side waits; an algorithm with a mistake is explained, C without an equivalent still runs.
  await evaluate("syntaAlgo.editor().setValue('x ← 5\\ny = 3')");
  await waitFor("!document.querySelector('.algo-status').hidden && syntaC.editor().getOption('readOnly')", "mistake");
  await click("#run-btn");
  await waitFor(consoleHas("Algorithme, ligne 2"), "run with a mistake");
  await shot("12-duo-c-mistake");
  await evaluate("syntaC.editor().setValue('#include <stdio.h>\\nint main() {\\n  int a = 3, *p = &a;\\n  printf(\"%d\", *p + 39);\\n}')");
  await waitFor("/^C, ligne 3 : Les pointeurs/.test(document.querySelector('.algo-status').textContent) && syntaAlgo.editor().getOption('readOnly') && !syntaC.editor().getOption('readOnly')", "pointer");
  await click("#run-btn");
  await waitFor(consoleHas("42"), "C without an equivalent runs", 40000);

  // Alone again, both programs are free, the Python was never touched; linking two different programs asks first.
  await click("#cp-lang [data-lang=algo]");
  await evaluate("syntaAlgo.editor().setValue('x ← 3\\nÉcrire(x)')");
  await click("#cp-duo");
  assert.deepEqual([await evaluate("asked[0]"), (await state()).mode, /\*p/.test(await c())], ["Ton programme C sera remplacé par la traduction de ton algorithme. Continuer ?", "algo", true]);
  await evaluate("answerYes = true"); await click("#cp-duo");
  assert.match(await c(), /x = 3;/);
  await click("#cp-lang [data-lang=c]");
  assert.deepEqual([(await state()).mode, await evaluate("syntaC.editor().getOption('readOnly')")], ["c", false]);
  await evaluate("syntaC.editor().setValue(syntaC.code().replace('x = 3', 'x = 4'))");
  await click("#cp-duo");
  assert.match((await state()).algo, /x ← 4/, "from C, the C leads");
  await click("#cp-lang [data-lang=python]");
  assert.deepEqual(await evaluate("[pyEditor.getValue(), document.getElementById('python-filename').textContent, practiceCode() === pyEditor.getValue()]"), [python, "main.py", true]);
  await click("#cp-duo");

  // Whole programs, compiled for real.
  const runs = [...ALGO_PROGRAMS.map(p => ["algo", ...p]), ...C_PROGRAMS.map(p => ["c", ...p])];
  for (const [side, text, values, end] of runs) for (const through of side === "c" ? ["c", "algo"] : ["algo"]) {
    await evaluate(`(${side === "c" ? "syntaC" : "syntaAlgo"}).editor().setValue(${JSON.stringify(text)})`); await wait(400);
    assert.equal((await state()).problem, null);
    if (through !== side) { await evaluate("syntaAlgo.editor().replaceRange('# suite\\n', { line: 0, ch: 0 })"); await wait(400); assert.notEqual(await c(), text); } // the C written again from the algorithm
    await click("#run-btn");
    for (const value of values) { await waitFor("document.getElementById('input-modal-overlay').classList.contains('show')", "question " + value, 60000); await answer(value); await wait(350); }
    await waitFor(consoleHas("Exécution réussie"), "ran " + text.slice(0, 30), 60000);
    const shown = await evaluate("document.getElementById('py-console').textContent");
    assert.ok(shown.split("✓")[0].trimEnd().endsWith(end), shown + "\n---\n" + await c());
    assert.doesNotMatch(shown, /⚠/, "no warning from the compiler");
    await waitFor("!document.getElementById('run-btn').disabled", "button back");
  }

  // After a reload, on a phone: one side at a time, « Algorithme » and « C » choose it; « Effacer » empties both.
  const kept = await state();
  await visit("/qa/faculte", 375);
  await waitFor("syntaAlgo.state()?.mode === 'duo'", "Duo after reload");
  assert.deepEqual([(await state()).algo, await c()], [kept.algo, kept.c]);
  const one = "[!!document.querySelector('.algo-pane').offsetHeight, !!document.querySelector('.c-pane').offsetHeight, !!pyEditor.getWrapperElement().offsetHeight, document.querySelector('.st-key').textContent, [...document.querySelectorAll('#cp-lang [aria-pressed=true]')].map(b => b.dataset.lang).join(), document.documentElement.scrollWidth <= innerWidth]";
  await click("#cp-lang [data-lang=algo]");
  assert.deepEqual(await evaluate(one), [true, false, false, "←", "algo", true]);
  await click("#cp-lang [data-lang=c]");
  assert.deepEqual(await evaluate(one), [false, true, false, "{", "c", true]);
  await shot("13-duo-c-phone");
  await evaluate("clearEditor()"); await wait(400);
  assert.deepEqual([(await state()).algo, await evaluate("syntaC.started()"), (await state()).mode], ["", false, "duo"]);
  await click("#cp-lang [data-lang=python]");
  assert.equal((await state()).mode, "python", "Python leaves Duo");
}));
