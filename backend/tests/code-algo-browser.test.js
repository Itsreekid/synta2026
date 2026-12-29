// Code Pratique « Algo » and « C » (faculty) in real headless Chrome: the switch, live translation both ways, running, mistakes that lock the
// other side, drafts after a reload, phones. The real template is rendered with a made-up student, so no database is needed.
// Needs TIMED_QA_CHROME (network for the CodeMirror, Skulpt and Pyodide CDNs). Optional ALGO_SHOTS=<directory>.
import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import express from "express";
import { BUGI_MESSAGES } from "../services/bugi-character.js";

const helperSource = (await readFile(new URL("./timed-offer-browser.js", import.meta.url), "utf8")).replace(/^\s*"--host-resolver-rules=.*\r?\n/m, "");
const { withTimedOfferBrowser } = await import("data:text/javascript;base64," + Buffer.from(helperSource).toString("base64"));

async function withPage(steps) {
  const shots = process.env.ALGO_SHOTS || null;
  if (shots) await mkdir(shots, { recursive: true });
  const app = express();
  app.use(express.static(fileURLToPath(new URL("../public", import.meta.url))));
  app.set("view engine", "ejs");
  app.set("views", fileURLToPath(new URL("../views", import.meta.url)));
  const page = extra => (req, res) => res.render("pages/code/index", { user: { id: "1", role: "user" }, profile: { firstName: "Amira", name: "Amira", class: "bac", branch: "info", balance: 0 },
    bugiMessages: BUGI_MESSAGES, embed: false, ensembleAvailable: false, ensemble: false, codeChallenges: false, ...extra });
  app.get("/app/code-pratique", page({}));
  app.get("/qa/faculte", page({ cLanguage: true }));
  app.get("/qa/faculte-ensemble", page({ cLanguage: true, ensembleAvailable: true, codeChallenges: true }));
  app.get("/qa/embed", page({ embed: true }));
  app.get("/qa/ensemble", page({ ensembleAvailable: true }));
  app.use((req, res) => res.status(404).json({ error: "Route not found" }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    await withTimedOfferBrowser(process.env.TIMED_QA_CHROME, origin, async ({ evaluate, screenshot, command, errors }) => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const waitFor = async (expression, label, ms = 20000) => {
        for (const end = Date.now() + ms; Date.now() < end; await wait(80)) if (await evaluate(expression)) return;
        assert.fail("Browser timeout: " + label + " " + JSON.stringify(await evaluate("({ s: window.syntaAlgo && syntaAlgo.state(), c: document.getElementById('py-console')?.textContent })")));
      };
      const shot = async name => { if (shots) { await wait(400); await screenshot(shots + "/" + name + ".png"); } };
      const visit = async (path, w = 1280) => {
        await command("Emulation.setDeviceMetricsOverride", { width: w, height: w < 500 ? 780 : 860, deviceScaleFactor: 1, mobile: w < 500 });
        await command("Page.navigate", { url: origin + path });
        await waitFor("document.readyState === 'complete' && typeof pyEditor !== 'undefined' && !!pyEditor", path);
      };
      const state = () => evaluate("syntaAlgo.state()");
      const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
      const type = async text => { // real key events, so Enter and quotes behave as for a student
        for (const [i, line] of text.split("\n").entries()) {
          if (i) { await command("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" }); await command("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 }); }
          if (line) await command("Input.insertText", { text: line });
        }
      };
      const consoleHas = text => `document.getElementById('py-console').textContent.includes(${JSON.stringify(text)})`;
      const answer = async text => {
        await waitFor("document.getElementById('input-modal-overlay').classList.contains('show')", "input");
        await evaluate(`document.getElementById('input-modal-field').value = ${JSON.stringify(text)}; document.getElementById('input-modal-ok').click()`);
      };

      await steps({ evaluate, command, wait, waitFor, shot, visit, state, click, type, consoleHas, answer });
      const real = errors.filter(e => !/404|Failed to load|net::/.test(String(e.text || e.message || JSON.stringify(e))));
      assert.deepEqual(real, []);
    });
  } finally { server.close(); server.closeAllConnections?.(); }
}

test("Algo: both ways, live", { skip: !process.env.TIMED_QA_CHROME, timeout: 240000 }, () => withPage(async ({ evaluate, command, wait, waitFor, shot, visit, state, click, type, consoleHas, answer }) => {
  // Python alone, the algorithm alone, and both linked with « Algo + Python ».
  await visit("/app/code-pratique");
  assert.equal(await evaluate("!document.querySelector('.algo-on') && document.querySelectorAll('#cp-lang button').length"), 2);
  await evaluate(`pyEditor.setValue('ch="synta"\\nph = ch[0 :2]\\nprint(ph)')`);
  const mine = 'ch="synta"\nph = ch[0 :2]\nprint(ph)';
  const screen = () => evaluate("({ algo: !!syntaAlgo.editor() && syntaAlgo.editor().getWrapperElement().offsetHeight > 60, python: pyEditor.getWrapperElement().offsetHeight > 60, pressed: [...document.querySelectorAll('#cp-lang [aria-pressed=true]')].map(b => b.textContent).join() })");
  assert.deepEqual(await screen(), { algo: false, python: true, pressed: "Python" });
  await click("#cp-lang [data-lang=algo]");
  assert.deepEqual(await screen(), { algo: true, python: false, pressed: "Algo" });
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
  assert.deepEqual(await screen(), { algo: true, python: true, pressed: "Python,Algo" });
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

  // Phones: one side at a time, nothing sticks out, targets of 44px for the symbols.
  for (const w of [320, 375]) {
    await visit("/app/code-pratique", w);
    await waitFor("syntaAlgo.state()?.on", "Algo on a phone");
    await shot("4-phone-algo-" + w);
    assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true, "no sideways scroll " + w);
    assert.equal(await evaluate("[...document.querySelectorAll('.ide-ribbon button, .algo-key, #cp-duo')].filter(b => b.offsetParent).every(b => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.width > 30 && r.height >= 36; })"), true, "header fits " + w);
    const shown = "({ algo: document.querySelector('.algo-pane').offsetHeight > 60, python: pyEditor.getWrapperElement().offsetHeight > 60, key: document.querySelector('.algo-key').offsetHeight })";
    await click(".algo-tab--algo");
    assert.deepEqual(await evaluate(shown), { algo: true, python: false, key: 44 });
    if (w === 320) assert.equal(await evaluate("[...document.querySelectorAll('[data-mobile-pane=editor] .cp-panel-header button')].filter(b => b.offsetParent).every(b => b.getBoundingClientRect().right <= innerWidth - 8)"), true, "window bar fits");
    await click(".algo-tab--python");
    assert.deepEqual(await evaluate(shown), { algo: false, python: true, key: 0 });
    await shot("5-phone-python-" + w);
  }
  await click("#cp-lang [data-lang=algo]");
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
