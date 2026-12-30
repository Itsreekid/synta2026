// « Synta Studio » (Code Pratique: inside the site, or the whole screen with ?plein=1) in real headless Chrome: phones from 320 px, the simulated phone keyboard, symbols,
// automatic spacing after « : », menu, results and input(), Duo and console dividers, several tabs, full screen, tablet and desktop.
// These are simulated screens, not real phones. Needs TIMED_QA_CHROME (network for the CDNs). Optional ALGO_SHOTS=<directory>.
import assert from "node:assert/strict";
import test from "node:test";
import { withPage } from "./code-page-browser.js";

const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36";
const PHONES = [[320, 568], [360, 800], [375, 812], [390, 844], [412, 915], [430, 932]];
const WIDE = [[768, 1024], [1024, 768], [1280, 720], [1366, 768], [1440, 900], [1920, 1080]];
const box = selector => `(() => { const e = [...document.querySelectorAll(${JSON.stringify(selector)})].find(x => x.getClientRects().length); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; })()`;
// Every visible control: inside the screen, not on top of another one.
const CONTROLS = `(() => { const all = [...document.querySelectorAll('.ide-ribbon :is(a, button), .st-bar button, .st-keys, .ws-dock-bar button')].filter(e => e.offsetParent && !e.closest('.st-menu-items')).map(e => [e.id || e.textContent.trim() || e.className, e.getBoundingClientRect()]); const bad = [];
  for (const [n, r] of all) if (r.left < -0.5 || r.right > innerWidth + 0.5 || r.top < -0.5 || r.bottom > innerHeight + 0.5) bad.push(n + ' outside');
  for (const [n, a] of all) for (const [m, b] of all) if (n !== m && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) bad.push(n + '/' + m);
  if (document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight + 1) bad.push('page scrolls'); return bad; })()`;

test("Synta Studio on phones", { skip: !process.env.TIMED_QA_CHROME, timeout: 240000 }, () => withPage(async ({ evaluate, command, wait, waitFor, shot, visit, state, click, type, consoleHas, answer }) => {
  const rect = selector => evaluate(box(selector));
  const cursor = () => evaluate("(() => { const cm = syntaWorkspace.editor(), c = cm.getCursor(); return [c.line, c.ch]; })()");
  const code = () => evaluate("syntaWorkspace.editor().getValue()");
  await visit("/app/code-pratique?plein=1", 360, 800);
  await evaluate("localStorage.clear()");
  for (const [w, h] of PHONES) {
    await visit("/app/code-pratique?plein=1", w, h);
    await wait(150);
    const at = w + "×" + h;
    assert.deepEqual(await evaluate(CONTROLS), [], "controls fit " + at);
    assert.deepEqual(await evaluate("[...document.querySelectorAll('#app-header-top, #app-sidebar, .cp-panel-dots, .algo-keys')].filter(e => e.offsetParent).length + document.querySelectorAll('#run-btn').length"), 1, "no site navigation, one Exécuter " + at);
    const first = await evaluate("pyEditor.charCoords({ line: 0, ch: 0 }, 'window').top");
    assert.ok(first <= 110, `first line at ${first} px ${at}`);
    const [editor, run, header] = [await rect("#py-editor-body .CodeMirror"), await rect("#run-btn"), await rect(".st-back")];
    assert.ok(editor.w === w && editor.x === 0, "edge to edge " + at);
    assert.ok(run.h >= 48 && run.h <= 52 && header.h >= 44, "targets " + at);
    assert.ok(editor.h >= h * 0.6, "the code takes the screen " + at);
    assert.equal(await evaluate("getComputedStyle(pyEditor.getWrapperElement()).fontSize"), "16px");
    assert.equal(await evaluate("[...document.querySelectorAll('.cp-lang button, .cp-duo, .st-key, .ws-view, .cp-btn-toolbar')].filter(e => e.offsetParent).every(e => e.offsetHeight >= 36 && e.getAttribute('aria-label') + e.textContent.trim())"), true, "names and sizes " + at);
    if (w === 320 || w === 390) await shot("studio-phone-python-" + w);
  }

  // Several visits with C, « Ensemble » and « Défis »: the header stays on two rows.
  for (const w of [320, 390]) { await visit("/qa/faculte-ensemble", w, 700); await wait(100); assert.deepEqual(await evaluate(CONTROLS), [], "faculty header " + w); }

  // Symbols: at the cursor, around a selection, over a sign already there; undo and focus kept.
  await visit("/app/code-pratique?plein=1", 360, 800);
  await evaluate("pyEditor.setValue('print'); pyEditor.focus(); pyEditor.setCursor(0, 5)");
  const key = sign => evaluate(`[...document.querySelectorAll('.st-key')].find(b => b.dataset.sign === ${JSON.stringify(sign)}).click()`);
  await key("("); await key('"'); await type("a"); await key('"'); await key(")"); await key(":");
  assert.deepEqual([await code(), await cursor(), await evaluate("pyEditor.hasFocus()")], ['print("a"):', [0, 11], true]);
  await evaluate("pyEditor.setSelection({ line: 0, ch: 6 }, { line: 0, ch: 9 })"); await key("[");
  assert.equal(await code(), 'print(["a"]):');
  await evaluate("pyEditor.undo()");
  assert.equal(await code(), 'print("a"):');
  await evaluate("pyEditor.redo(); pyEditor.setValue('x'); pyEditor.setCursor(0, 0)"); await key("⇥");
  assert.equal(await code(), "    x");

  // Language, results and rotation: nothing is lost, each side keeps its cursor and its undo.
  await evaluate("pyEditor.setValue('a = 1\\nb = 2\\nprint(a + b)'); pyEditor.replaceRange('0', { line: 0, ch: 5 }); pyEditor.setCursor(1, 3)");
  const kept = "({ value: pyEditor.getValue(), cursor: pyEditor.getCursor().line + ':' + pyEditor.getCursor().ch, undo: pyEditor.historySize().undo })";
  const before = await evaluate(kept);
  await evaluate("document.activeElement.blur()");
  await click("#cp-lang [data-lang=algo]");
  assert.equal(await evaluate("document.querySelector('.st-keys').textContent"), '←≠≤≥∈()"', "algorithm symbols");
  assert.equal(await evaluate("document.activeElement === document.body || !!document.activeElement.closest('button')"), true, "the keyboard does not open by itself");
  await evaluate("syntaAlgo.editor().focus()"); await wait(80); await type("x ");
  await key("←");
  assert.equal(await code(), "x ←");
  await shot("studio-phone-algo");
  await click(".ws-view[data-view=results]"); await click(".ws-view[data-view=code]");
  await command("Emulation.setDeviceMetricsOverride", { width: 800, height: 360, deviceScaleFactor: 1, mobile: true }); await wait(300);
  assert.deepEqual(await evaluate(CONTROLS), [], "on its side");
  assert.ok((await rect(".algo-pane .CodeMirror")).h > 200, "room for the code on its side");
  await shot("studio-phone-landscape");
  await command("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 1, mobile: true }); await wait(300);
  await click("#cp-lang [data-lang=python]");
  assert.deepEqual(await evaluate(kept), before, "Python as it was left");

  // Duo on a phone: one side at a time, « Algorithme » and « Python » choose it.
  await evaluate("window.confirm = () => true");
  await click("#cp-duo");
  assert.equal((await state()).mode, "duo");
  const sides = "[!!document.querySelector('.algo-pane').offsetHeight, !!pyEditor.getWrapperElement().offsetHeight, document.getElementById('cp-duo').getAttribute('aria-pressed'), [...document.querySelectorAll('#cp-lang [aria-pressed=true]')].map(b => b.dataset.lang).join()]";
  await click("#cp-lang [data-lang=algo]");
  assert.deepEqual(await evaluate(sides), [true, false, "true", "algo"]);
  await click("#cp-lang [data-lang=python]");
  assert.deepEqual([await evaluate(sides), (await state()).mode], [[false, true, "true", "python"], "duo"]);
  await click("#cp-duo");
  assert.equal((await state()).mode, "python");

  // Results, errors and input(): the question is on screen, the code is never touched.
  await evaluate("pyEditor.setValue('nom = input(\"Ton nom ? \")\\nprint(\"Salut\", nom)')");
  await click("#run-btn");
  await waitFor("document.getElementById('input-modal-overlay').classList.contains('show')", "question");
  await wait(150);
  assert.equal(await evaluate("document.activeElement.id"), "input-modal-field");
  await command("Emulation.setDeviceMetricsOverride", { width: 360, height: 470, deviceScaleFactor: 1, mobile: true }); await wait(300);
  const field = await rect("#input-modal-ok"), prompt = await rect("#input-modal-prompt");
  assert.ok(field.b <= 470 && prompt.y >= 0, "question and answer above the keyboard");
  await shot("studio-phone-input");
  await answer("Amira");
  await command("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  await waitFor(consoleHas("Salut Amira"), "answered");
  assert.equal(await evaluate("syntaWorkspace.state().view"), "results");
  await click(".ws-view[data-view=code]"); await click(".ws-view[data-view=results]");
  assert.equal(await evaluate(consoleHas("Salut Amira")), true, "output kept");
  await evaluate("pyEditor.setValue('print(1 / 0)')");
  await waitFor("!document.getElementById('run-btn').disabled", "ready");
  await click("#run-btn"); await waitFor(consoleHas("Erreur"), "error"); await shot("studio-phone-error");
  assert.equal(await evaluate("pyEditor.getValue()"), "print(1 / 0)");

  // Menu: inside the screen, asks before erasing, Escape closes it.
  await click("#st-more");
  const menu = await rect("#st-menu-items");
  assert.ok(menu.x >= 0 && menu.r <= 360 && menu.b <= 800);
  assert.equal(await evaluate("[...document.querySelectorAll('#st-menu-items > *')].filter(e => e.offsetParent).every(e => e.offsetHeight >= 44)"), true);
  await shot("studio-phone-menu");
  await command("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  assert.equal(await evaluate("document.getElementById('st-menu-items').hidden"), true);
  await evaluate("window.asked = []; window.confirm = t => { asked.push(t); return false; }");
  await click("#st-more"); await click("[data-act=clear]");
  assert.deepEqual(await evaluate("[asked, pyEditor.getValue()]"), [["Effacer tout ton code ?"], "print(1 / 0)"]);
  await evaluate("window.confirm = () => true"); await click("[data-act=clear]");
  assert.equal(await evaluate("pyEditor.getValue()"), "");
  await click("[data-act=clear]");
  // Bugi: a button of the header, its window stays on the screen.
  await click("#ai-launcher");
  const bugi = await rect("#ai-drawer");
  assert.ok(bugi.x >= 0 && bugi.r <= 360 && bugi.y >= 0 && bugi.b <= 800);
}));

test("Phone keyboard and spacing after « : »", { skip: !process.env.TIMED_QA_CHROME, timeout: 240000 }, () => withPage(async ({ evaluate, command, wait, shot, visit, click, type, waitFor }) => {
  const rect = selector => evaluate(box(selector));
  const code = async () => { await wait(120); return evaluate("syntaWorkspace.editor().getValue()"); }; // a phone editor reads the last word 80 ms later
  const press = async (key, vk) => { await command("Input.dispatchKeyEvent", { type: "rawKeyDown", key, code: key, windowsVirtualKeyCode: vk }); await command("Input.dispatchKeyEvent", { type: "keyUp", key, code: key, windowsVirtualKeyCode: vk }); };
  for (const agent of ["", ANDROID]) { // a computer, then the editor as phones get it
    await command("Emulation.setUserAgentOverride", { userAgent: agent || await evaluate("navigator.userAgent") });
    await visit("/app/code-pratique?plein=1", agent ? 390 : 1280);
    await evaluate("localStorage.clear()"); await visit("/app/code-pratique?plein=1", agent ? 390 : 1280);
    assert.equal(await evaluate("pyEditor.getOption('inputStyle')"), agent ? "contenteditable" : "textarea");
    await evaluate("pyEditor.setValue(''); pyEditor.focus()"); await wait(80);
    await type("for i in range(3):  # trois fois\nif i > 1:\nprint(i)");
    assert.equal(await code(), "for i in range(3):  # trois fois\n    if i > 1:\n        print(i)");
    await type("\nelse:\nprint(0)");
    assert.equal(await code(), "for i in range(3):  # trois fois\n    if i > 1:\n        print(i)\n    else:\n        print(0)", "« else » goes back under its « if »");
    await type("\n"); await press("Backspace", 8); await press("Backspace", 8); await type("t = [1, 2]\nx = t[0:");
    assert.match(await code(), /\n {8}print\(0\)\nt = \[1, 2\]\nx = t\[0:/, "Backspace leaves one level at a time");
    await evaluate("pyEditor.setValue('while x:'); pyEditor.setCursor(0, 8)"); await press("Enter", 13); await press("Tab", 9);
    assert.equal(await code(), "while x:\n        ", "Tab writes spaces");
    await click("#cp-lang [data-lang=algo]");
    await evaluate("syntaAlgo.editor().setValue(''); syntaAlgo.editor().focus()"); await wait(80);
    await type("Pour i de 1 à 3 Faire\nÉcrire(i)\nFin Pour\nPour i de 1 à 3 :  # encore\nÉcrire(i)");
    assert.equal(await code(), "Pour i de 1 à 3 Faire\n    Écrire(i)\nFin Pour\nPour i de 1 à 3 :  # encore\n    Écrire(i)");
    await click("#cp-lang [data-lang=python]");
  }
  // Android composes each word: a symbol, « Exécuter » or another language in the middle of a word keeps it.
  const compose = text => command("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
  await evaluate("pyEditor.setValue('x = 1\\n'); pyEditor.focus(); pyEditor.setCursor(1, 0)"); await wait(80);
  await compose("print");
  await click(".st-key[data-sign='(']");
  await wait(120); await compose("x");
  await click("#run-btn");
  await waitFor("document.getElementById('py-console').textContent.includes('1')", "run in the middle of a word");
  assert.equal(await code(), "x = 1\nprint(x)");
  await click(".ws-view[data-view=code]"); await evaluate("pyEditor.focus(); pyEditor.setCursor(1, 8)"); await wait(80);
  await compose("  # fin");
  await click("#cp-lang [data-lang=algo]"); await click("#cp-lang [data-lang=python]");
  assert.equal(await code(), "x = 1\nprint(x)  # fin");

  // A keyboard that adds the new line itself, with no Enter key for the page.
  await evaluate("pyEditor.setValue('if True:'); pyEditor.focus(); pyEditor.setCursor(0, 8); pyEditor.replaceSelection('\\n', 'end', '+input')");
  assert.deepEqual([await code(), await evaluate("pyEditor.getCursor().ch")], ["if True:\n    ", 4]);

  // Most Android keyboards erase without a Backspace key for the page: same result, one level at a time, even when typing fast.
  const erase = (n = 1) => evaluate(`for (let i = 0; i < ${n}; i++) document.execCommand('delete')`);
  for (const lang of ["python", "algo"]) {
    await click("#cp-lang [data-lang=" + lang + "]");
    const put = async (text, line, ch) => { await evaluate(`(() => { const cm = syntaWorkspace.editor(); cm.setValue(${JSON.stringify(text)}); cm.focus(); cm.setCursor(${line}, ${ch}); })()`); await wait(80); };
    await put("a\n        ", 1, 8);
    await erase(); assert.equal(await code(), "a\n    ", lang + ": one level");
    await erase(); await command("Input.insertText", { text: "b" });
    assert.equal(await code(), "a\nb", lang + ": the start, and the next letter there");
    await erase(); assert.equal(await code(), "a\n", lang + ": a letter is erased alone");
    await put("a\n        b", 1, 8); await erase(2); assert.equal(await code(), "a\nb", lang + ": twice, before a word");
    await put("a\nb  c  ", 1, 6); await erase(); assert.equal(await code(), "a\nb  c ", lang + ": spaces after a word stay normal");
  }
  await click("#cp-lang [data-lang=python]");

  // The keyboard takes the bottom of what is visible (Android and iPhone: the page itself does not shrink; the iPhone also moves it).
  await evaluate("pyEditor.setValue(Array.from({ length: 60 }, (_, i) => 'ligne' + i + ' = ' + i).join('\\n')); pyEditor.setCursor(40, 5)");
  await evaluate(`(() => { const vv = window.visualViewport; window.__vv = { h: null, t: 0 }; for (const [k, v] of [['height', () => __vv.h ?? innerHeight], ['offsetTop', () => __vv.t], ['scale', () => 1]]) Object.defineProperty(vv, k, { configurable: true, get: v }); })()`);
  const keyboard = async (h, t = 0) => { await evaluate(`__vv.h = ${h}; __vv.t = ${t}; visualViewport.dispatchEvent(new Event('resize'))`); await wait(250); };
  const visible = "(() => { const cm = pyEditor, c = cm.cursorCoords(null, 'window'), r = cm.getWrapperElement().getBoundingClientRect(); return c.top >= r.top - 1 && c.bottom <= r.bottom + 1; })()";
  for (const [w, full, h, t] of [[390, 844, 510, 0], [390, 844, 500, 60], [320, 568, 308, 0], [800, 360, 190, 0]]) {
    await command("Emulation.setDeviceMetricsOverride", { width: w, height: full, deviceScaleFactor: 1, mobile: true });
    await keyboard(null); await evaluate("pyEditor.focus()"); await keyboard(h, t);
    const at = `${w}×${full}, ${h} left`;
    assert.equal(await evaluate("document.documentElement.classList.contains('st-kb')"), true, at);
    const [editor, keys, run] = [await rect("#py-editor-body .CodeMirror"), await rect(".st-keys"), await rect("#run-btn")];
    assert.ok(keys && run && Math.abs(Math.max(keys.b, run.b) - (h + t)) <= 12, "symbols and Exécuter just above the keyboard " + at);
    assert.ok(editor.b <= keys.y + 1 && editor.h >= (h < 250 ? 110 : 150), `the code between them, ${editor.h} px, ${at}`);
    assert.equal(await evaluate(visible), true, "the line being typed is visible " + at);
    await shot(`studio-keyboard-${w}-${h}`);
  }
  await command("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await evaluate("document.activeElement.blur()"); await keyboard(null);
  assert.deepEqual(await evaluate("[document.documentElement.classList.contains('st-kb'), document.querySelector('.content-wrapper').getBoundingClientRect().height, pyEditor.getCursor().line]"), [false, 844, 40], "back to the whole screen");
  await waitFor("true", "end");
}));

test("Synta Studio on tablet and desktop, and in several tabs", { skip: !process.env.TIMED_QA_CHROME, timeout: 240000 }, () => withPage(async ({ evaluate, command, wait, waitFor, shot, visit, state, click, type, consoleHas }) => {
  const rect = selector => evaluate(box(selector));
  const drag = async (selector, dx, dy) => {
    const r = await rect(selector), x = r.x + r.w / 2, y = r.y + r.h / 2, mouse = (type, px, py) => command("Input.dispatchMouseEvent", { type, x: px, y: py, button: "left", buttons: 1, clickCount: 1 });
    await mouse("mousePressed", x, y); await mouse("mouseMoved", x + dx / 2, y + dy / 2); await mouse("mouseMoved", x + dx, y + dy); await mouse("mouseReleased", x + dx, y + dy); await wait(80);
  };
  await visit("/qa/faculte-ensemble"); await evaluate("localStorage.clear()");
  for (const [w, h] of WIDE) {
    await visit("/qa/faculte-ensemble", w, h); await evaluate("syntaAlgo.setMode('duo')"); await wait(200);
    const at = w + "×" + h;
    assert.deepEqual(await evaluate(CONTROLS), [], "controls fit " + at);
    const [header, algo, beside, dock] = [await rect(".ide-ribbon"), await rect(".algo-pane .CodeMirror"), await rect(".c-pane .CodeMirror"), await rect(".ws-dock")];
    assert.ok(header.h >= 52 && header.h <= 60, "header " + at);
    assert.ok(Math.abs(algo.w - beside.w) < 4 && Math.abs(beside.r - w) < 1 && algo.x === 0, "half and half " + at);
    assert.ok(Math.abs(dock.b - h) < 1 && dock.h / (h - header.h) >= 0.24 && dock.h / (h - header.h) <= 0.31, `console ${dock.h} ${at}`);
    if (w === 1366 || w === 768) await shot("studio-duo-" + w);
  }
  // Dividers: both programs stay, both sides keep a usable width.
  await visit("/app/code-pratique?plein=1", ...WIDE.at(-1)); await evaluate("syntaAlgo.setMode('duo')"); await wait(200);
  const programs = await state();
  await drag(".algo-gutter", 200, 0);
  assert.ok((await rect(".algo-pane .CodeMirror")).w > 1100, "wider algorithm");
  await drag(".algo-gutter", 900, 0);
  assert.ok((await rect("#py-editor-body > .CodeMirror")).w >= 240);
  await drag(".ws-gutter--h", 0, -200);
  assert.ok((await rect(".ws-dock")).h > 400, "taller console");
  await click(".ws-max-editor");
  assert.ok((await rect(".ws-dock")).h < 60, "console folded");
  await click("#run-btn");
  assert.ok((await rect(".ws-dock")).h > 400, "Exécuter opens it again");
  await waitFor("document.getElementById('input-modal-overlay').classList.contains('show')", "question");
  await evaluate("document.getElementById('input-modal-field').value = 'Ali'; document.getElementById('input-modal-ok').click()");
  await waitFor(consoleHas("Ali"), "ran");
  await click("#run-btn"); // again while the button still says « ✓ »
  await waitFor("document.getElementById('input-modal-overlay').classList.contains('show')", "second question");
  await evaluate("document.getElementById('input-modal-field').focus(); document.getElementById('input-modal-field').value = 'Zed'; document.getElementById('input-modal-ok').click()");
  await waitFor(consoleHas("Zed"), "ran again");
  await waitFor("document.getElementById('run-btn').textContent.trim() === 'Exécuter' && document.activeElement.id !== 'input-modal-field'", "button and cursor back");
  await evaluate("document.querySelector('.ws-reset').click()");
  const after = await state();
  assert.deepEqual([after.algo, after.python], [programs.algo, programs.python]);

  // Ctrl + Entrée, back link, one shortcut set.
  await evaluate("pyEditor.setValue('print(6 * 7)'); pyEditor.focus()"); await wait(400);
  await command("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 2 });
  await waitFor(consoleHas("42"), "Ctrl + Entrée");
  assert.equal(await evaluate("document.querySelector('.st-back').getAttribute('href')"), "/dashboard");

  // Another tab saved a newer program: this one takes it instead of writing its old one over it.
  await click("#cp-lang [data-lang=python]");
  const other = (name, value) => evaluate(`localStorage.setItem('synta:code-pratique:draft:' + ${JSON.stringify(name)}, ${JSON.stringify(value)}); window.dispatchEvent(new Event('storage'))`);
  await other("python", "x = 'autre onglet'\nprint(x)");
  assert.equal(await evaluate("pyEditor.getValue()"), "x = 'autre onglet'\nprint(x)");
  await evaluate("pyEditor.focus(); pyEditor.setCursor(1, 8)"); await wait(80); await type(" # suite");
  assert.equal(await evaluate("readCodeDraft('python')"), "x = 'autre onglet'\nprint(x) # suite");
  await click("#cp-lang [data-lang=algo]");
  await other("algo", JSON.stringify({ algo: "Écrire(3)" }));
  assert.equal((await state()).algo, "Écrire(3)");
  await visit("/qa/faculte-ensemble", 1366, 768);
  await click("#cp-lang [data-lang=c]");
  await other("c", "int main() { return 3; }");
  assert.equal(await evaluate("syntaC.code()"), "int main() { return 3; }");
  await evaluate("syntaAlgo.setMode('python'); window.confirm = () => true"); await click("#cp-duo"); await wait(300);
  assert.equal((await state()).mode, "duo");
  await other("c", "int main() { return 4; }"); await wait(50);
  assert.deepEqual(await evaluate("[syntaAlgo.state().mode, syntaC.code()]"), ["c", "int main() { return 4; }"], "two different programs are never linked by accident");

  // The lesson page keeps its own small editor.
  await visit("/qa/embed");
  assert.equal(await evaluate("!document.body.classList.contains('cp-studio') && !window.syntaStudio && !document.querySelector('link[href*=code-studio]')"), true);
}));

test("Studio links: the same tab, a new one with the arrow on a computer, and nothing is lost on the way", { skip: !process.env.TIMED_QA_CHROME, timeout: 240000 }, () => withPage(async ({ evaluate, command, wait, waitFor, visit, state, click, shot }) => {
  const studios = async () => (await command("Target.getTargets")).targetInfos.filter(t => t.type === "page" && t.url.includes("/app/code-pratique"));
  const home = async (path, w, h) => {
    await command("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 500 });
    await command("Emulation.setTouchEmulationEnabled", { enabled: w < 500 });
    await command("Page.navigate", { url: await evaluate("location.origin === 'null' ? '' : location.origin") + path });
    await waitFor("location.pathname === '/dashboard' && document.readyState === 'complete'", path);
  };
  const press = async selector => { // a real click: the browser itself decides about the new tab
    const at = await evaluate(`(() => { const n = document.querySelector(${JSON.stringify(selector)}); n.scrollIntoView({ block: "center" }); const r = n.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await command("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
  };
  const opened = async (selector, label) => {
    await press(selector);
    let found = []; for (let i = 0; i < 60 && !found.length; i++) { await wait(100); found = await studios(); }
    assert.equal(found.length, 1, label + ": one new tab");
    assert.equal(found[0].canAccessOpener, false, label + ": noopener");
    assert.match(found[0].url, /\?plein=1$/, label + ": the whole screen");
    assert.equal(await evaluate("location.pathname"), "/dashboard", label + ": the dashboard stays");
    await wait(1500);
    await command("Target.closeTarget", { targetId: found[0].targetId });
    for (let i = 0; i < 40 && (await studios()).length; i++) await wait(50);
  };
  await visit("/app/code-pratique"); await evaluate("localStorage.clear(); sessionStorage.clear()");

  await home("/dashboard", 1366, 768);
  const icon = "getComputedStyle(document.querySelector('#app-sidebar .nav-new-tab')).display";
  assert.equal(await evaluate(icon), "flex");
  await shot("nav-desktop");
  await opened("#app-sidebar .nav-new-tab", "arrow");
  const here = async (selector, label) => { // the Studio takes the place of the dashboard, in the only tab
    await press(selector);
    await waitFor("location.pathname === '/app/code-pratique' && !!window.syntaStudio && !!document.querySelector('.cp-toolbar #ai-launcher')", label);
    assert.equal((await command("Target.getTargets")).targetInfos.filter(t => t.type === "page").length, 1, label + ": no new tab");
    assert.deepEqual(await evaluate("[!!document.getElementById('app-sidebar').offsetWidth, !!document.getElementById('app-header-top').offsetHeight]"), [true, true], label + ": menu and top bar");
    assert.match(await evaluate("document.querySelector('.st-back').getAttribute('href')"), /^\/dashboard/, label);
  };
  await here("#app-sidebar .nav-studio > a:first-child", "sidebar");
  await home("/dashboard", 1366, 768); await here(".quick-btn[href='/app/code-pratique']", "quick access");
  await home("/dashboard?welcome=1", 1366, 768);
  await waitFor("!!document.querySelector('#welcome-sheet[open]')", "welcome");
  await here("[data-welcome-bugi]", "welcome sheet");
  assert.equal(await evaluate("localStorage.getItem('synta:open-bugi')"), null, "Bugi is asked once");
  await home("/dashboard", 1366, 768); await evaluate("SyntaRail.set(true)"); await wait(300);
  assert.equal(await evaluate(icon), "none", "no arrow on the icon rail"); await evaluate("SyntaRail.set(false)");

  // Phone: same tab, back to the page the student came from.
  await home("/dashboard?de=cours", 390, 844);
  assert.equal(await evaluate(icon), "none");
  await press(".quick-btn[href='/app/code-pratique']");
  await waitFor("location.pathname === '/app/code-pratique' && !!window.syntaStudio && !!document.querySelector('.st-key')", "same tab");
  assert.equal((await studios()).length, 1);
  assert.deepEqual(await evaluate("(() => { const b = document.querySelector('.st-back'); return [b.getAttribute('href'), b.title, b.getAttribute('aria-label')]; })()"), ["/dashboard?de=cours", "Retour à la plateforme", "Retour à la plateforme"]);

  // Leaving at once keeps the algorithm being typed, which is saved after a pause.
  await click("#cp-lang [data-lang=algo]");
  await evaluate("syntaAlgo.editor().setValue('Écrire(77)'); document.querySelector('.st-back').click()");
  await waitFor("location.pathname === '/dashboard'", "back");
  assert.match(await evaluate("localStorage.getItem('synta:code-pratique:draft:algo')"), /Écrire\(77\)/);
  await visit("/app/code-pratique", 390, 844);
  await evaluate("sessionStorage.setItem('synta:studio-back', '//ailleurs.test/')");
  await visit("/app/code-pratique", 390, 844);
  assert.equal(await evaluate("document.querySelector('.st-back').getAttribute('href')"), "/dashboard", "never another site");
  assert.equal((await state()).algo, "Écrire(77)");

  // The browser refuses to save: leaving asks first.
  const leaves = () => evaluate("!document.dispatchEvent(new CustomEvent('turbo:before-visit', { cancelable: true, detail: { url: '/dashboard' } }))");
  await evaluate("window.confirm = () => false");
  assert.equal(await leaves(), false);
  await evaluate("window.realSet = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new Error('plein'); }; syntaAlgo.editor().setValue('Écrire(8)')");
  assert.equal(await leaves(), true);
  await evaluate("Storage.prototype.setItem = realSet; syntaAlgo.editor().setValue('Écrire(9)')");
  assert.equal(await leaves(), false);
}));

test("Code Pratique inside the site: the menu stays, and the code is always found again", { skip: !process.env.TIMED_QA_CHROME, timeout: 240000 }, () => withPage(async ({ evaluate, command, wait, waitFor, shot, visit, state, click, type, consoleHas }) => {
  const rect = selector => evaluate(box(selector));
  const shown = "[...document.querySelectorAll('#app-sidebar, #app-header-top')].map(e => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0)";
  await visit("/app/code-pratique", 1366, 768); await evaluate("localStorage.clear(); sessionStorage.clear()");
  for (const [w, h] of [...WIDE, ...PHONES]) {
    await visit("/app/code-pratique", w, h); await wait(150);
    const at = w + "×" + h, [editor, header, bar, run] = [await rect("#py-editor-body .CodeMirror"), await rect("#app-header-top"), await rect(".ide-ribbon"), await rect("#run-btn")];
    assert.deepEqual([await evaluate(shown), await evaluate(CONTROLS)], [[true, true], []], "menu, top bar and controls " + at);
    const left = w > 1024 ? 280 : w > 768 ? 80 : 0;
    assert.ok(Math.abs(editor.x - left) < 1 && Math.abs(editor.r - w) < 1 && Math.abs(bar.y - header.b) < 1, "the Studio fills the rest " + at);
    assert.ok(run.b <= h && editor.h >= (w < 500 ? h * 0.45 : h * 0.4), `room for the code: ${editor.h} ${at}`);
    assert.equal(await evaluate("!!document.querySelector('.st-back').offsetWidth"), false, "one way to go elsewhere: the menu " + at);
    if ([1366, 1024, 390].includes(w)) await shot("in-site-" + w);
  }
  for (const w of [1100, 1280]) { await visit("/app/code-pratique", w, 768); await evaluate("syntaAlgo.setMode('duo')"); await wait(200); assert.deepEqual(await evaluate(CONTROLS), [], "Duo " + w); if (w === 1280) await shot("in-site-duo-1280"); await evaluate("syntaAlgo.setMode('python')"); }

  // The phone menu opens over the Studio; the keyboard gives its place to the code, then the top bar comes back.
  await visit("/app/code-pratique", 390, 844);
  await click(".mobile-menu-toggle"); await wait(400);
  assert.equal(await evaluate("(() => { const r = document.querySelector('#app-sidebar a[href=\"/app/calendar\"]').getBoundingClientRect(); return document.elementFromPoint(r.x + 60, r.y + 10).closest('a')?.getAttribute('href'); })()"), "/app/calendar", "the menu can be used");
  await shot("in-site-phone-menu");
  await click(".mobile-menu-toggle"); await wait(400);
  await click("#ai-launcher"); await wait(200);
  const bugi = await rect("#ai-drawer");
  assert.ok(bugi.y >= 60 && bugi.b <= 844, "Bugi under the top bar"); await click("#ai-launcher");
  await evaluate("pyEditor.focus(); Object.defineProperty(visualViewport, 'height', { configurable: true, get: () => window.kb ?? innerHeight }); window.kb = 500; visualViewport.dispatchEvent(new Event('resize'))"); await wait(200);
  assert.deepEqual([(await rect(".ide-ribbon")).y, await rect("#app-header-top")], [0, null], "keyboard open: only the Studio");
  await evaluate("document.activeElement.blur(); window.kb = null; visualViewport.dispatchEvent(new Event('resize'))"); await wait(200);
  assert.deepEqual([await evaluate(shown), (await rect(".ide-ribbon")).y], [[true, true], 60], "keyboard closed");

  // Code, another page through the menu, and back, twice: the code, and it still runs.
  for (const [w, h] of [[1366, 768], [390, 844]]) {
    await visit("/app/code-pratique", w, h);
    await evaluate("syntaAlgo.setMode('python'); pyEditor.setValue(''); pyEditor.focus()"); await wait(80);
    await type("total = 40"); await wait(120);
    for (const n of [1, 2]) {
      await click("#app-sidebar a[href='/dashboard']");
      await waitFor("location.pathname === '/dashboard' && document.readyState === 'complete' && !document.querySelector('.cp-page')", "dashboard");
      assert.deepEqual(await evaluate("[document.documentElement.className.includes('st-'), document.body.classList.contains('cp-studio')]"), [false, false]);
      await click("#app-sidebar .nav-studio > a:first-child");
      await waitFor("location.pathname === '/app/code-pratique' && document.readyState === 'complete' && !!document.querySelector('.st-key') && typeof pyEditor !== 'undefined' && !!pyEditor && document.getElementById('py-editor-body').contains(pyEditor.getWrapperElement())", "back in the Studio");
      await wait(150);
      assert.equal(await evaluate("pyEditor.getValue()"), "total = 40" + "\nprint(total + 1)".repeat(n - 1), "same code, visit " + n);
      await evaluate("pyEditor.focus(); pyEditor.execCommand('goDocEnd')"); await type("\nprint(total + 1)"); await wait(120);
      assert.equal(await evaluate("readCodeDraft('python')"), "total = 40" + "\nprint(total + 1)".repeat(n), "saved, visit " + n);
      await click("#run-btn"); await waitFor(consoleHas("41"), "runs, visit " + n);
    }
  }
  // Closed and opened another day: the last code, in the last language.
  await click("#cp-lang [data-lang=algo]"); await evaluate("syntaAlgo.editor().setValue('Écrire(5)')"); await wait(400);
  await command("Page.navigate", { url: "about:blank" }); await wait(200);
  await visit("/app/code-pratique", 1366, 768);
  assert.deepEqual([(await state()).mode, (await state()).algo, (await state()).python.startsWith("total = 40")], ["algo", "Écrire(5)", true]);

  // A course file takes the editor; the student's own program is one button away, and never replaced by an untouched file.
  const open = async code => { await evaluate(`sessionStorage.setItem('synta:practice-starter', JSON.stringify({ fileName: 'tri.py', code: ${JSON.stringify(code)} }))`); await visit("/app/code-pratique?source=lesson-file", 390, 844); };
  await evaluate("syntaAlgo.setMode('python'); pyEditor.setValue('moi = 1')");
  await open("print('A')"); await open("print('B')");
  assert.deepEqual([await evaluate("pyEditor.getValue()"), !!await rect("#practice-file-mine")], ["print('B')", true]);
  assert.deepEqual(await evaluate(CONTROLS), []); await shot("in-site-course-file");
  await click("#practice-file-mine");
  assert.deepEqual([await evaluate("pyEditor.getValue()"), await rect("#practice-file-notice"), await evaluate("readCodeDraft('avant')")], ["moi = 1", null, ""]);
  // Later, from the menu; a file the student changed takes the place of the program that comes back.
  await open("print('C')"); await evaluate("pyEditor.setValue('print(3)')");
  await visit("/app/code-pratique", 390, 844);
  await click("#st-more"); await click("[data-act=mine]");
  assert.deepEqual(await evaluate("[pyEditor.getValue(), readCodeDraft('avant')]"), ["moi = 1", "print(3)"]);

  // Full screen hides the menu and gives it back.
  await visit("/app/code-pratique", 1366, 768); await evaluate("syntaWorkspace.enterFocus()"); await wait(200);
  assert.deepEqual([(await rect("#py-editor-body .CodeMirror")).w, await rect("#app-sidebar")], [1366, null]);
  await evaluate("syntaWorkspace.exitFocus()"); await wait(200);
  assert.deepEqual(await evaluate(shown), [true, true]);
}));
