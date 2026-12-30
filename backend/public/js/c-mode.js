// =====================================================
// Code Pratique « C », for faculty students: a third language in the same window, console and buttons.
// The compiler and the program run in js/c-worker.js. An endless loop is stopped here and never freezes the page.
// algo-mode.js owns the Python / Algo / C switch and calls syntaC.set(); in « Duo » this editor is beside the algorithm. Loaded only when the page has the C button.
// =====================================================
(function () {
  'use strict';
  if (window.syntaC) { window.syntaC.boot(); return; }

  var TEMPLATE = '#include <stdio.h>\n\nint main() {\n    \n    return 0;\n}\n';
  var WORKER = '/js/c-worker.js?v=1';
  var RUN_LIMIT_MS = 10000;
  var FAULTS = {
    1: 'Tu utilises une case qui n’existe pas dans le tableau. Un tableau de n cases va de 0 à n - 1.',
    2: 'Tu utilises un pointeur NULL : il ne pointe sur rien. Donne-lui une adresse (& ou malloc) avant.',
    3: 'Division par zéro.',
    4: 'La fonction s’appelle elle-même sans s’arrêter. Vérifie la condition d’arrêt.',
    5: 'Le programme a touché une zone mémoire interdite. Vérifie tes pointeurs et tes tableaux.',
  };
  // The usual messages of the compiler, in plain French. Anything else is shown as the compiler wrote it.
  var FRENCH = [
    [/^expected ';'/, 'il manque un point-virgule « ; » à la fin.'],
    [/^expected '([^']+)'/, 'il manque « $1 ».'],
    [/^expected expression/, 'cette ligne n’est pas complète, ou il y a un signe en trop.'],
    [/^use of undeclared identifier '([^']+)'(?:; did you mean '([^']+)'\?)?/, 'tu utilises « $1 » sans la déclarer.', ' Tu voulais dire « $2 » ?'],
    [/^call to undeclared (?:library )?function '([^']+)'/, 'la fonction « $1 » n’est pas connue. Vérifie son nom ou ajoute le bon #include.'],
    [/^redefinition of '([^']+)'/, '« $1 » est déjà déclarée.'],
    [/^'([^']+)' file not found/, 'le fichier « $1 » n’existe pas ici.'],
    [/^missing terminating '"' character/, 'il manque un guillemet " pour fermer le texte.'],
    [/^missing terminating ' character/, 'il manque une apostrophe \' pour fermer le caractère.'],
    [/^unknown type name '([^']+)'/, 'le type « $1 » n’est pas connu.'],
    [/^too few arguments to function call/, 'il manque un paramètre dans l’appel de la fonction.'],
    [/^too many arguments to function call/, 'il y a trop de paramètres dans l’appel de la fonction.'],
    [/^incompatible (?:pointer to integer|integer to pointer|pointer types)/, 'les types ne vont pas ensemble (nombre, texte ou adresse).'],
    [/^(?:initializing|assigning to) '([^']+)'.* from incompatible type/, 'cette valeur n’est pas du type « $1 ».'],
    [/^array type '[^']+' is not assignable/, 'on ne peut pas affecter un tableau avec « = ». Pour un texte, utilise strcpy.'],
    [/^expression is not assignable/, 'on ne peut pas mettre une valeur à gauche de ce « = ».'],
    [/^no member named '([^']+)'/, 'le champ « $1 » n’existe pas dans cette structure.'],
    [/^extraneous closing brace/, 'il y a une accolade « } » en trop.'],
    [/^format specifies type '[^']+' but the argument has type '([^']+)'/, 'le format (%d, %f, %c, %s…) ne va pas avec une valeur de type « $1 ». Dans scanf, n’oublie pas le &.'],
    [/^more '%' conversions than data arguments/, 'il y a plus de % que de valeurs dans printf ou scanf.'],
    [/^data argument not used by format string/, 'il y a plus de valeurs que de % dans printf ou scanf.'],
    [/^using the result of an assignment as a condition/, '« = » donne une valeur. Pour comparer, écris « == ».'],
    [/^variable '([^']+)' is (?:used )?uninitialized/, '« $1 » n’a pas encore de valeur.'],
    [/^non-void function(?: '([^']+)')? (?:does not return|should return) a value/, 'la fonction doit retourner une valeur.'],
  ];
  var FOLLOW = /^(?:while loop has empty body|for loop has empty body|if statement has empty body)/;

  var st = null, compiler = null, runner = null, job = 0, busy = false, stopRun = null;

  function explain(log, code) {
    var errors = [], warnings = [];
    log.split('\n').forEach(function (line, at, lines) {
      var m = /^main\.c:(\d+):\d+: (fatal error|error|warning): (.*?)(?: \[-W[^\]]*\])?$/.exec(line), link = /undefined symbol: (\S+)/.exec(line);
      if (link) errors.push('La fonction « ' + link[1] + ' » est annoncée mais pas écrite.');
      if (!m) return;
      var text = m[3], number = Number(m[1]);
      for (var i = 0; i < FRENCH.length; i++) {
        var found = FRENCH[i][0].exec(text);
        if (!found) continue;
        text = FRENCH[i][1].replace('$1', function () { return found[1] || ''; }) + (found[2] ? FRENCH[i][2].replace('$2', function () { return found[2]; }) : '');
        break;
      }
      if (FOLLOW.test(m[3])) text = 'il y a un « ; » en trop juste après la condition.';
      // A missing ) or } is noticed further down: the compiler's next note says where it was opened.
      var opened = /^main\.c:(\d+):\d+: note: to match this/.exec(lines[at + 1] || '');
      if (opened) text = 'il manque « ' + m[3].split("'")[1] + ' » pour fermer celle ouverte à la ligne ' + opened[1] + '.';
      var message = 'Ligne ' + Math.min(number, code.split('\n').length) + ' : ' + text;
      var list = m[2] === 'warning' ? warnings : errors;
      if (list.indexOf(message) < 0) list.push(message);
    });
    return { errors: errors.slice(0, 5), warnings: warnings.slice(0, 5) };
  }

  function compile(code, onProgress) {
    return new Promise(function (resolve) {
      if (!compiler) compiler = new Worker(WORKER, { type: 'module' });
      var id = ++job, mine = compiler;
      function drop() { if (compiler === mine) { mine.terminate(); compiler = null; } resolve({ unavailable: true }); }
      mine.onerror = drop;
      mine.onmessage = function (event) {
        if (event.data.id !== id) return;
        if (event.data.type === 'progress') onProgress(event.data.percent);
        else if (event.data.type === 'unavailable') drop();
        else resolve(event.data);
      };
      mine.postMessage({ type: 'compile', id: id, code: code });
    });
  }

  var scrolling = false;
  function print(text) { // adds to the end without rebuilding the console: a loop can print thousands of lines
    var box = document.getElementById('py-console');
    if (!text || !box) return;
    var last = box.lastElementChild;
    if (!last || last !== box.lastChild || !last.classList.contains('c-output')) { last = document.createElement('span'); last.className = 'console-output c-output'; box.appendChild(last); }
    last.appendChild(document.createTextNode(text));
    if (scrolling) return;
    scrolling = true;
    requestAnimationFrame(function () { scrolling = false; box.scrollTop = box.scrollHeight; });
  }
  function note(text) { appendConsole('<span class="console-comment">' + escapeHtml(text) + '</span>\n'); }

  /** One pass of the program: resolves with how it ended. Output is printed as it comes. */
  function pass(run) {
    return new Promise(function (resolve) {
      var timer = null, mine = runner = new Worker(WORKER, { type: 'module' });
      function end(result) { clearTimeout(timer); mine.terminate(); if (runner === mine) runner = null; stopRun = null; resolve(result); }
      stopRun = function () { end({ reason: 'left' }); };
      mine.onerror = function () { end({ reason: 'fault', detail: 5 }); };
      mine.onmessage = function (event) {
        var data = event.data;
        if (data.type === 'started') timer = setTimeout(function () { end({ reason: 'endless' }); }, RUN_LIMIT_MS);
        else if (data.type === 'output') { run.skip += data.bytes.length; var text = run.decoder.decode(data.bytes, { stream: true }); run.tail = (run.tail + text).slice(-400); print(text); }
        else if (data.type === 'end') end(data);
      };
      mine.postMessage({ type: 'run', wasm: run.wasm, inputs: run.inputs, skip: run.skip, seed: run.seed });
    });
  }

  async function run() {
    if (busy || !st || !st.on) return;
    var here = st, code = st.cm.getValue(), plain = code.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
    clearConsole();
    showPythonResultOnMobile();
    if (!/\bmain\s*\(/.test(plain)) {
      appendPyodideError('Il manque le programme principal : int main() { … return 0; }');
      return;
    }
    busy = true;
    lastPythonRunCode = code;
    var button = document.getElementById('run-btn');
    var original = runButtonAtRest(button);
    button.disabled = true;
    button.innerHTML = '<i class="fas fa-spinner fa-spin" aria-hidden="true"></i>';
    var loading = null;
    try {
      // `void main()` is common in class; its value is never used, so it is compiled as int main().
      var result = await compile(code.replace(/\bvoid(\s+main\s*\()/, 'int$1'), function (percent) {
        if (st !== here || percent >= 100) return;
        if (!loading) { loading = document.createElement('span'); loading.className = 'console-comment'; document.getElementById('py-console').appendChild(loading); }
        loading.textContent = 'Préparation du C… ' + percent + ' %. C’est plus long la première fois.\n';
      });
      if (loading) loading.remove();
      if (st !== here) return;
      if (result.unavailable) {
        appendConsole('<span class="console-error">Le C n’a pas pu se charger. Vérifie ta connexion, puis réessaie.</span>\n');
        return;
      }
      var said = explain(result.log || '', code);
      if (!result.wasm) { appendPyodideError(said.errors.join('\n') || 'Le programme ne peut pas être compilé.'); return; }
      said.warnings.forEach(function (text) { appendConsole('<span class="console-hint">⚠ ' + escapeHtml(text) + '</span>\n'); });

      var state = { wasm: result.wasm, inputs: [], skip: 0, seed: Date.now(), decoder: new TextDecoder(), tail: '' }, end;
      for (;;) {
        end = await pass(state);
        if (st !== here || end.reason !== 'input') break;
        var question = state.tail.split('\n').pop().trim() || state.tail.trim().split('\n').pop().trim();
        state.tail = '';
        var typed = await showInputModal(question || 'Entre une valeur :', true);
        if (st !== here) break;
        print(typed + '\n'); // on the line of the question, as in a terminal
        state.inputs.push(typed);
      }
      if (st !== here || end.reason === 'left') return;
      if (end.reason === 'exit') {
        if (end.detail) note('\nLe programme s’est terminé avec le code ' + end.detail + '.');
        else appendConsole('\n<span class="console-comment" style="color:#10b981; font-weight:bold;">✓ Exécution réussie</span>\n');
      } else if (end.reason === 'fault') appendPyodideError(FAULTS[end.detail] || FAULTS[5]);
      else appendPyodideError('Programme arrêté : la boucle ne s’arrête pas. Vérifie sa condition.');
    } finally {
      busy = false;
      if (loading) loading.remove();
      if (button.isConnected) resetPythonRunButton(button, original);
    }
  }

  function build() {
    var pane = document.createElement('div');
    pane.className = 'c-pane';
    st.host.appendChild(pane);
    var draft = readCodeDraft('c', '');
    st.cm = CodeMirror(pane, {
      value: text(), mode: 'text/x-csrc', theme: 'synta', lineNumbers: true, matchBrackets: true, autoCloseBrackets: true,
      indentUnit: 4, tabSize: 4, lineWrapping: true,
      extraKeys: { 'Ctrl-Enter': function () { runPython(); }, Backspace: indentBackspace, Tab: indentTab, 'Shift-Tab': 'indentLess' },
    });
    st.cm.getInputField().setAttribute('aria-label', 'Programme en C');
    indentPhoneEnter(st.cm, function (text) { return /^\s*/.exec(text)[0] + (/\{\s*$/.test(text) ? '    ' : ''); });
    if (window.syntaStudio) window.syntaStudio.track(st.cm);
    st.cm.on('change', function (cm) { saveCodeDraft('c', cm.getValue()); });
    if (!draft.trim()) st.cm.setCursor(3, 4);
    var cm = st.cm;
    if (window.ResizeObserver) new ResizeObserver(function () { requestAnimationFrame(function () { if (st && st.cm === cm && st.on) cm.refresh(); }); }).observe(st.host);
  }

  function text() { // before the editor exists: the program it will show
    if (st && st.cm) return st.cm.getValue();
    var draft = readCodeDraft('c', '');
    return draft.trim() ? draft : TEMPLATE;
  }

  function set(on) {
    if (!st || st.on === on) return;
    if (on && !st.cm) build();
    st.on = on;
    st.host.classList.toggle('c-on', on);
    var name = document.getElementById('python-filename'), badge = document.querySelector('.cp-panel[data-mobile-pane="editor"] .cp-panel-badge');
    var save = document.querySelector('.cp-export-btn[onclick]'), vars = document.getElementById('ws-tab-vars');
    if (on) st.before = { name: name.textContent, badge: badge.textContent };
    name.textContent = on ? 'main.c' : st.before.name;
    badge.textContent = on ? 'C' : st.before.badge;
    save.title = on ? 'Exporter en .c' : 'Exporter en .py';
    save.setAttribute('aria-label', save.title);
    if (vars) { // C has no list of variables to show
      if (on && vars.getAttribute('aria-selected') === 'true') document.getElementById('ws-tab-console').click();
      vars.hidden = on;
    }
    clearConsole();
    if (on) { appendConsole('<span class="console-ready">Programme en C</span>\n'); note('Écris ton code dans main, puis clique sur « Exécuter ».'); st.cm.refresh(); }
    else { showConsoleWelcome(); st.py.refresh(); }
  }

  function boot() {
    var host = document.getElementById('py-editor-body'), editor = typeof pyEditor !== 'undefined' ? pyEditor : null;
    if (!host || !document.querySelector('#cp-lang [data-lang="c"]')) { leave(); st = null; return; }
    if (!editor || !host.contains(editor.getWrapperElement()) || (st && st.py === editor)) return;
    st = { host: host, py: editor, cm: null, on: false, before: null };
  }
  function leave() { // the compiler takes memory: it is not kept on the other pages
    if (stopRun) stopRun();
    if (compiler) { compiler.terminate(); compiler = null; }
    busy = false;
  }

  window.syntaC = {
    boot: boot,
    set: set,
    text: text,
    run: run,
    on: function () { return Boolean(st && st.on); },
    /** The C program while C is open, else null: copy, export and Bugi use it. */
    code: function () { return st && st.on ? st.cm.getValue() : null; },
    replace: function (code) { if (st && st.on) st.cm.setValue(code); },
    /** « Vider l'éditeur » goes back to int main(). */
    reset: function () { st.cm.setValue(TEMPLATE); st.cm.setCursor(3, 4); st.cm.focus(); },
    started: function () { return st.cm.getValue() !== TEMPLATE; },
    editor: function () { return st && st.cm; },
  };
  document.addEventListener('turbo:load', boot);
  document.addEventListener('turbo:before-render', leave);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
