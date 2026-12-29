// =====================================================
// Code Pratique « Algo ». The student chooses: Python alone (the page as it always was), the algorithm alone, or both.
// Alone, each side is its own program: writing an algorithm never changes the Python, and Exécuter runs its translation.
// « Algo + Python » links them: typing on one side rewrites the other through algo-python.js. While the side being typed has a
// mistake the other side is dimmed and read-only, so nothing is replaced by a wrong translation. Linking two different
// programs replaces one of them, so the student is asked first.
// Solo only (not embed, not Ensemble); hidden while a « Défi de code » is open.
// The switch also has « C » for faculty students: js/c-mode.js, with its own editor.
// =====================================================
(function () {
  'use strict';
  if (window.syntaAlgo) { window.syntaAlgo.boot(); return; }

  var KEYS = ['←', '≠', '≤', '≥', '∈'];
  var KEY_NAMES = { '←': 'affecter', '≠': 'différent', '≤': 'inférieur ou égal', '≥': 'supérieur ou égal', '∈': 'appartient à' };
  var st = null; // state of the mounted page

  function readDraft() { try { return JSON.parse(readCodeDraft('algo', 'null')) || {}; } catch (_) { return {}; } }
  function el(tag, className, text) { var n = document.createElement(tag); n.className = className; if (text) n.textContent = text; return n; }

  function defineMode() {
    if (CodeMirror.modes['synta-algo']) return;
    var words = /^(?:algorithme|d[ée]but|fin(?:si|pour|tantque|selon)?|si|alors|sinon|pour|de|[àa](?=\s)|pas|faire|tant|que|r[ée]p[ée]ter|selon|fonction|proc[ée]dure|retourner|et|ou|non|div|mod|tdo|tdnt|constante|tableau|entiers?|r[ée]els?|bool[ée]ens?|caract[èe]res?|cha[îi]nes?)$/i;
    var builtins = /^(?:[ée]crire|lire|long|pos|sous_?cha[îi]ne|effacer|majus|convch|valeur|estnum|ord|chr|ent|arrondi|abs|racine_?carr[ée]e?|al[ée]a|vrai|faux)$/i;
    CodeMirror.defineMode('synta-algo', function () {
      return { token: function (s) {
        if (s.eatSpace()) return null;
        if (s.match(/^(?:#|\/\/).*/)) return 'comment';
        if (s.match(/^jusqu\s*['’]?\s*[àa]/i)) return 'keyword';
        if (s.match(/^"[^"]*"?/) || s.match(/^'[^']*'?/)) return 'string';
        if (s.match(/^\d+(?:\.\d+)?/)) return 'number';
        var m = s.match(/^[\p{L}_][\p{L}\p{N}_]*/u);
        if (m) return words.test(m[0]) ? 'keyword' : builtins.test(m[0]) ? 'builtin' : 'variable';
        s.next();
        return 'operator';
      }, lineComment: '#' };
    });
  }

  // Enter keeps the blocks aligned: deeper after « Alors », and « Fin Si » goes back under its « Si ».
  var OPEN = /^(?:si|pour|tant\s*que|r[ée]p[ée]ter|selon|d[ée]but)(?![\p{L}\p{N}_])/iu;
  var CLOSE = /^(?:fin(?:\s|_)?(?:si|pour|tant\s*que|selon)?|jusqu\s*['’]?\s*[àa].*)\s*$/i;
  var MIDDLE = /^sinon(?![\p{L}\p{N}_])/iu;
  function enter(cm) {
    var at = cm.getCursor(), text = cm.getLine(at.line), word = text.trim(), indent = /^\s*/.exec(text)[0].length;
    if (cm.somethingSelected() || at.ch < text.trimEnd().length) { cm.replaceSelection('\n' + ' '.repeat(Math.min(indent, at.ch))); return; }
    if (CLOSE.test(word) || MIDDLE.test(word)) {
      for (var i = at.line - 1, depth = 0; i >= 0; i--) {
        var above = cm.getLine(i), w = above.trim();
        if (CLOSE.test(w)) depth++;
        else if (OPEN.test(w) && !/fin\s*_?si\s*$/i.test(w) && depth-- === 0) {
          var target = /^\s*/.exec(above)[0].length;
          if (target !== indent) { cm.replaceRange(' '.repeat(target), { line: at.line, ch: 0 }, { line: at.line, ch: indent }); indent = target; }
          break;
        }
      }
    }
    var deeper = /(?:alors|faire|:)\s*$/i.test(word) || /^(?:sinon|r[ée]p[ée]ter|d[ée]but|selon\b.*)$/i.test(word);
    cm.replaceSelection('\n' + ' '.repeat(indent + (deeper ? 4 : 0)));
  }

  function build() {
    defineMode();
    var host = st.host;
    st.tabs = {};
    [['algo', 'Algorithme'], ['python', 'Python']].forEach(function (pair) {
      var b = el('button', 'algo-tab algo-tab--' + pair[0], pair[1]);
      b.type = 'button';
      b.addEventListener('click', function () { show(pair[0]); (pair[0] === 'algo' ? st.algo : st.py).focus(); });
      host.appendChild(b);
      st.tabs[pair[0]] = b;
    });
    var keys = el('div', 'algo-keys');
    keys.setAttribute('role', 'group');
    keys.setAttribute('aria-label', 'Symboles');
    KEYS.forEach(function (sign) {
      var b = el('button', 'algo-key', sign);
      b.type = 'button';
      b.title = KEY_NAMES[sign];
      b.setAttribute('aria-label', KEY_NAMES[sign]);
      b.addEventListener('pointerdown', function (event) { event.preventDefault(); }); // the phone keyboard stays open
      b.addEventListener('click', function () { if (!st.algo.getOption('readOnly')) st.algo.replaceSelection(sign); st.algo.focus(); });
      keys.appendChild(b);
    });
    host.appendChild(keys);
    var pane = el('div', 'algo-pane');
    host.appendChild(pane);
    st.status = el('p', 'algo-status');
    st.status.setAttribute('role', 'status');
    st.status.hidden = true;
    host.appendChild(st.status);
    st.algo = CodeMirror(pane, {
      value: '', mode: 'synta-algo', theme: 'synta', lineNumbers: true, matchBrackets: true, autoCloseBrackets: '()[]""',
      placeholder: 'Écris ton algorithme ici…', indentUnit: 4, tabSize: 4, lineWrapping: true, inputStyle: st.py.getOption('inputStyle'),
      extraKeys: { 'Ctrl-Enter': function () { runPython(); }, Enter: enter, Tab: function (cm) { if (cm.somethingSelected()) cm.indentSelection('add'); else cm.replaceSelection('    '); }, 'Shift-Tab': 'indentLess' },
    });
    st.algo.getInputField().setAttribute('aria-label', 'Algorithme');
    st.algo.on('change', function () { if (!st.busy) typed('algo'); });
    st.algo.on('focus', function () { st.pane = 'algo'; });
    if (window.ResizeObserver) new ResizeObserver(refresh).observe(host);
  }

  var queued = false;
  function refresh() {
    if (queued || !st || !st.on) return;
    queued = true;
    requestAnimationFrame(function () { queued = false; if (st && st.on) { st.algo.refresh(); st.py.refresh(); } });
  }

  function show(pane) { // phones show one side at a time
    st.pane = pane;
    st.host.dataset.algoPane = pane;
    Object.keys(st.tabs).forEach(function (key) { st.tabs[key].setAttribute('aria-pressed', String(key === pane)); });
    refresh();
  }

  function typed(source) {
    st.source = source;
    clearTimeout(st.timer);
    st.timer = setTimeout(sync, 250);
  }

  function put(cm, text) {
    if (cm.getValue() === text) return;
    var top = cm.getScrollInfo().top;
    st.busy = true;
    try { cm.setValue(text); } finally { st.busy = false; }
    cm.scrollTo(null, top);
  }

  function sync() {
    clearTimeout(st.timer);
    st.timer = null;
    if (!st.duo) st.source = 'algo';
    var fromAlgo = st.source === 'algo', from = fromAlgo ? st.algo : st.py, to = fromAlgo ? st.py : st.algo;
    var result = fromAlgo ? SyntaAlgo.toPython(from.getValue()) : SyntaAlgo.toAlgo(from.getValue());
    if (st.mark) { st.mark.cm.removeLineClass(st.mark.handle, 'wrap', 'algo-bad-line'); st.mark = null; }
    clearTimeout(st.late);
    st.problem = result.ok ? null : (fromAlgo ? 'Algorithme' : 'Python') + ', ligne ' + result.line + ' : ' + result.message;
    from.setOption('readOnly', false);
    to.setOption('readOnly', st.duo && !result.ok);
    st.host.dataset.algoLocked = result.ok || !st.duo ? '' : fromAlgo ? 'python' : 'algo';
    st.code = fromAlgo && result.ok ? result.code : null;
    if (result.ok) { if (st.duo) put(to, result.code); st.status.hidden = true; st.status.textContent = ''; }
    else st.late = setTimeout(function () { // a half-typed line is not a mistake yet
      if (!st.on || !st.problem) return;
      st.status.textContent = st.problem;
      st.status.hidden = false;
      var handle = from.getLineHandle(result.line - 1);
      if (handle) { from.addLineClass(handle, 'wrap', 'algo-bad-line'); st.mark = { cm: from, handle: handle }; }
    }, st.quick ? 0 : 700);
    // pair + python: the last linked version of both sides. Alone, only the algorithm itself moves on.
    var algo = st.algo.getValue();
    saveCodeDraft('algo', JSON.stringify(st.duo ? { algo: algo, pair: algo, python: st.py.getValue(), source: st.source, broken: !result.ok } : Object.assign(readDraft(), { algo: algo })));
  }
  function flush() { if (st.timer) sync(); }

  /** Both sides already show the same program (the last linked pair, unchanged since). */
  function linked() { var draft = readDraft(); return typeof draft.algo === 'string' && draft.algo === draft.pair && draft.python === st.py.getValue() ? draft : null; }

  /** Which side starts the link, or null when the student keeps the two programs apart. */
  function startLink() {
    var draft = readDraft(), algo = (draft.algo || '').trim() ? draft.algo : '', python = st.py.getValue();
    var fromAlgo = st.on ? Boolean(algo) : !python.trim() && Boolean(algo);
    var result = fromAlgo ? SyntaAlgo.toPython(algo) : SyntaAlgo.toAlgo(python);
    if (!result.ok) {
      clearConsole();
      appendConsole('<span class="console-hint">' + escapeHtml((fromAlgo ? 'Algorithme' : 'Python') + ', ligne ' + result.line + ' : ' + result.message) + '</span>\n<span class="console-comment">Corrige cette ligne pour voir les deux ensemble.</span>\n');
      showPythonResultOnMobile();
      return null;
    }
    var other = fromAlgo ? python : algo;
    var older = !draft.broken && (fromAlgo ? python === draft.python : algo === draft.pair); // the same program, before the last changes
    if (other.trim() && !older && other !== result.code && !(fromAlgo && other === CP_FIRST_USE_CODE) &&
      !confirm(fromAlgo ? 'Ton programme Python sera remplacé par la traduction de ton algorithme. Continuer ?' : 'Ton algorithme sera remplacé par la traduction de ton Python. Continuer ?')) return null;
    return fromAlgo ? 'algo' : 'python';
  }

  function enable(duo, source) {
    if (!st.algo) build();
    var draft = readDraft(), pane = duo && !st.on ? 'python' : 'algo';
    st.on = true;
    st.duo = duo;
    st.host.classList.add('algo-on');
    st.host.classList.toggle('algo-solo', !duo);
    if (typeof draft.algo === 'string') put(st.algo, draft.algo);
    st.source = source || 'algo';
    st.quick = true;
    sync();
    st.quick = false;
    show(pane);
  }
  function disable() {
    if (!st.on) return;
    flush();
    clearTimeout(st.late);
    st.on = st.duo = false;
    st.host.classList.remove('algo-on', 'algo-solo');
    st.py.setOption('readOnly', false);
    if (st.mark) { st.mark.cm.removeLineClass(st.mark.handle, 'wrap', 'algo-bad-line'); st.mark = null; }
    st.py.refresh();
  }

  function label(on) { // the window names what is on screen
    var name = document.getElementById('python-filename'), badge = document.querySelector('.cp-panel[data-mobile-pane="editor"] .cp-panel-badge');
    if (on === Boolean(st.before)) return;
    if (on) st.before = { name: name.textContent, badge: badge.textContent };
    name.textContent = on ? 'algorithme' : st.before.name;
    badge.textContent = on ? 'Algo' : st.before.badge;
    if (!on) st.before = null;
    var save = document.querySelector('.cp-export-btn[onclick]');
    save.title = on ? 'Exporter l’algorithme' : 'Exporter en .py';
    save.setAttribute('aria-label', save.title);
  }

  // mode: 'python' | 'algo' | 'duo' (both, linked) | 'c'
  function setMode(mode, remember) {
    if (!st) return;
    if (mode === 'c' && !window.syntaC) mode = 'python';
    if (st.on) flush();
    var source = null;
    if (mode === 'duo') {
      if (st.duo) return;
      var pair = linked();
      if (pair && remember && pair.broken && pair.source !== 'algo') pair = null; // Python without an equivalent: say why again
      source = pair ? pair.source || 'algo' : remember ? startLink() : null;
      if (!source) { if (remember) return; mode = 'python'; }
    }
    label(false);
    if (window.syntaC) { window.syntaC.boot(); window.syntaC.set(mode === 'c'); }
    if (mode === 'duo') enable(true, source);
    else if (mode === 'algo') { if (st.duo) disable(); if (!st.on) enable(false); }
    else disable();
    label(mode === 'algo');
    st.mode = mode;
    st.nav.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.lang === mode || (mode === 'duo' && b.dataset.lang !== 'c'))); });
    if (st.both) { st.both.hidden = mode === 'c' || st.nav.hidden; st.both.setAttribute('aria-pressed', String(mode === 'duo')); }
    if (remember) saveCodeDraft('langage', mode);
  }

  function boot() {
    var nav = document.getElementById('cp-lang'), host = document.getElementById('py-editor-body');
    var editor = typeof pyEditor !== 'undefined' ? pyEditor : null;
    if (!nav || !host || !editor || !host.contains(editor.getWrapperElement())) { if (!nav) st = null; return; }
    if (st && st.py === editor) return;
    st = { nav: nav, both: document.getElementById('cp-duo'), host: host, py: editor, algo: null, on: false, duo: false, mode: 'python', before: null, code: null, source: 'python', pane: 'algo', busy: false, problem: null };
    var mine = st;
    editor.on('change', function () { if (st === mine && st.duo && !st.busy) typed('python'); });
    editor.on('focus', function () { if (st === mine) st.pane = 'python'; });
    nav.addEventListener('click', function (event) {
      var b = event.target.closest('button[data-lang]');
      if (!b) return;
      setMode(b.dataset.lang, true);
      (b.dataset.lang === 'c' ? window.syntaC.editor() : st.on ? st.algo : st.py).focus();
    });
    if (st.both) st.both.addEventListener('click', function () { // again: back to the side the student was on
      if (st !== mine) return;
      setMode(st.duo ? st.pane : 'duo', true);
      (st.on && st.pane === 'algo' ? st.algo : st.py).focus();
    });
    if (nav.hidden) return;
    var last = readCodeDraft('langage', 'python');
    if (last !== 'python') setMode(last);
  }

  window.syntaAlgo = {
    boot: boot,
    setMode: function (mode) { setMode(mode, true); },
    /** Called by Exécuter: { problem } when the algorithm has a mistake, { code } to run an algorithm written alone, else null. */
    beforeRun: function () {
      if (!st || !st.on) return null;
      flush();
      if (st.source === 'algo' && st.problem) return { problem: st.problem };
      return st.duo ? null : { code: st.code || '' };
    },
    /** The algorithm when it is alone on screen, else null: export and Bugi use what the student sees. */
    code: function () { return st && st.on && !st.duo ? st.algo.getValue() : null; },
    clear: function () { st.algo.setValue(''); st.algo.focus(); },
    /** A runtime error counts the lines of the Python, which is not on screen. */
    afterError: function () { if (st && st.on && !st.duo) appendConsole('<span class="console-comment">Le numéro de ligne est celui du Python. Clique sur « Algo + Python » pour le voir.</span>\n'); },
    /** « Copier » takes the side the student is working on. */
    copyText: function () { return st && st.on && st.pane === 'algo' ? st.algo.getValue() : null; },
    /** A « Défi de code » is solved in Python, in its own draft. */
    setChallenge: function (open) {
      var nav = document.getElementById('cp-lang');
      if (!nav || nav.hidden === open) return;
      nav.hidden = open;
      if (!st) return;
      setMode(open ? 'python' : readCodeDraft('langage', 'python'));
    },
    state: function () { return st && { on: st.on, mode: st.mode, source: st.source, problem: st.problem, algo: st.algo && st.algo.getValue(), python: st.py.getValue() }; },
    editor: function () { return st && st.algo; },
  };
  document.addEventListener('turbo:load', boot);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
