import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';

const origin = 'http://127.0.0.1:' + (process.env.ENSEMBLE_APP_PORT || 4460);
const chrome = process.env.TIMED_QA_CHROME;
const helperSource = await readFile(new URL('../backend/tests/timed-offer-browser.js', import.meta.url), 'utf8');
const adjusted = helperSource.replace('EXCLUDE 127.0.0.1', 'EXCLUDE 127.0.0.1, EXCLUDE localhost');
const { withTimedOfferBrowser } = await import('data:text/javascript;base64,' + Buffer.from(adjusted).toString('base64'));

const js = data => JSON.stringify(data);
async function browser(student, callback, width = 1024, room = 'room-aaaaaaaa-aaaa-4aaa-8aaa-000000000051') {
  return withTimedOfferBrowser(chrome, origin, async b => {
    await b.open('/', '', width);
    await b.evaluate("fetch('/qa-login/" + student + "', {method:'POST'}).then(r=>r.ok)");
    await b.evaluate("document.querySelector('#room').value=" + js(room) + ";document.querySelector('#join').click()");
    return callback(b);
  });
}
const content = b => b.evaluate("Array.from(document.querySelectorAll('.cm-line'), node => { const line=node.cloneNode(true); line.querySelectorAll('.cm-ySelectionCaret').forEach(c=>c.remove()); return line.textContent; }).join(String.fromCharCode(10))");
const click = (b, id) => b.evaluate("document.getElementById(" + js(id) + ").click()");
const modify = async (b, text, replace = false) => {
  await b.evaluate("document.querySelector('.cm-content').focus()");
  if (replace) {
    await b.command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', modifiers: 2, windowsVirtualKeyCode: 65 });
    await b.command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', modifiers: 2, windowsVirtualKeyCode: 65 });
  }
  await b.command('Input.insertText', { text });
};
const ready = b => b.until(() => b.evaluate("!!document.querySelector('.cm-content') && document.getElementById('status').textContent.includes('Enregistré')"), 'durable save');
const consoleContains = (b, text) => b.until(() => b.evaluate("document.getElementById('console').textContent.includes(" + js(text) + ")"), text);
const take = (b, name) => b.screenshot(new URL('./dist/' + name, import.meta.url).pathname.replace(/^\/(?=[A-Z]:)/i, '').replaceAll('%20',' '));

test('four independent Chrome clients, durable convergence, identity, undo and isolation', { timeout: 90_000 }, async () => {
  assert.ok(chrome);
  await browser(5, async b => {
    await b.until(() => b.evaluate("document.getElementById('status').textContent.includes('Accès indisponible')"), 'unauthorized student denied');
  });
  await browser(1, a => browser(2, b => browser(3, c => browser(4, async d => {
    const clients = [a,b,c,d];
    await Promise.all(clients.map(ready));
    await a.until(() => a.evaluate("document.querySelectorAll('.person').length === 4"), 'four authenticated presence identities');
    const suffix=Date.now().toString(36); const markers = ['aa_qa','bb_qa','cc_qa','dd_qa'].map(id=>id+suffix);
    await Promise.all(clients.map((client, n) => modify(client, markers[n] + ' ')));
    for (const client of clients) {
      await client.until(async () => (client.lastText = await content(client), markers.every(marker => client.lastText.includes(marker))), 'concurrent inserts converge');
    }
    const converged = await Promise.all(clients.map(content));
    assert.equal(new Set(converged).size, 1, JSON.stringify(converged));
    await Promise.all(clients.map(ready));
    await take(a, 'ensemble-four-clients.png');
    await d.command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'z', code: 'KeyZ', modifiers: 2, windowsVirtualKeyCode: 90 });
    await d.command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'z', code: 'KeyZ', modifiers: 2, windowsVirtualKeyCode: 90 });
    await a.until(async () => !(await content(a)).includes(markers[3]), 'local undo propagated');
    assert.ok(markers.slice(0,3).every(marker => converged[0].includes(marker)));
    const remaining = await content(a);
    assert.ok(markers.slice(0,3).every(marker => remaining.includes(marker)));
    await Promise.all([a,c].map(client => client.command('Input.dispatchKeyEvent', {
      type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8,
    })));
    await Promise.all(clients.map(ready));
    const afterDeletes = await Promise.all(clients.map(content));
    assert.equal(new Set(afterDeletes).size, 1);
    assert.ok(afterDeletes[0].length < remaining.length);
    await browser(1, async other => {
      await ready(other);
      assert.ok(!(await content(other)).includes(markers[0]));
      assert.equal(await other.evaluate("document.querySelectorAll('.person').length"), 1);
    }, 1024, 'room-aaaaaaaa-aaaa-4aaa-8aaa-000000000052');
  }))));
});

test('Pyodide worker supports interactive input, NumPy and hard stop in Chrome', { timeout: 110_000 }, async () => {
  await browser(1, async b => {
    await ready(b);
    const source = "import numpy as np\nx = input('Nom ? ')\nmatch x:\n    case 'Ada': print(x, int(np.array([1, 2, 3]).sum()))\n    case _: print('autre')";
    await modify(b, source, true);
    await b.until(async () => (await content(b)).includes('numpy'), 'source entered');
    const start = performance.now();
    await click(b, 'run');
    const promptBy = performance.now() + 29_000;
    for (;;) {
      const state = await b.evaluate("({ waiting: !document.getElementById('stdin').hidden, done: !document.getElementById('run').disabled, output: document.getElementById('console').textContent, frame: document.querySelector('iframe')?.src })");
      if (state.waiting) break;
      if (state.done || performance.now() >= promptBy) assert.fail(JSON.stringify({ ...state, errors: b.errors }));
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    console.log(JSON.stringify({ pythonColdToInputMs: Math.round(performance.now() - start), viewport: 390 }));
    await b.evaluate("document.getElementById('input').value='Ada';document.getElementById('stdin').requestSubmit()");
    await consoleContains(b, 'Ada 6').catch(async err => { throw new Error(err.message + ' · ' + await b.evaluate('document.getElementById("console").textContent')); });
    await consoleContains(b, 'x: str');
    await take(b, 'ensemble-python-mobile-viewport.png');
    await modify(b, 'while True:\n    pass', true);
    await click(b, 'run');
    await new Promise(resolve => setTimeout(resolve, 300));
    await click(b, 'stop');
    await consoleContains(b, 'Exécution arrêtée');
    await modify(b, "print('worker recréé')", true);
    await click(b, 'run');
    await consoleContains(b, 'worker recréé');
    await b.until(() => b.evaluate("!document.getElementById('run').disabled"), 'ready after recreation');
    const probe = [
      'import js',

      'try:',
      '    await js.fetch("' + origin + '/credential/room-aaaaaaaa-aaaa-4aaa-8aaa-000000000052")',
      '    print("network crossed")',
      'except Exception:',
      '    print("application network denied")',
    ].join('\n');
    await modify(b, probe, true);
    await click(b, 'run');
    await consoleContains(b, 'application network denied').catch(async err => { throw new Error(err.message + ' · ' + await b.evaluate('document.getElementById("console").textContent')); });
    await b.until(() => b.evaluate("!document.getElementById('run').disabled"), 'ready after isolation probe');
    assert.ok(!(await b.evaluate("document.getElementById('console').textContent")).includes('network crossed'));
    await modify(b, 'while True:\n    pass', true);
    await click(b, 'run');
    await consoleContains(b, 'Temps d’exécution dépassé');
  }, 390, 'room-aaaaaaaa-aaaa-4aaa-8aaa-000000000052');
});
