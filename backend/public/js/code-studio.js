// =====================================================
// Code Pratique — « Synta Studio » controls: the options menu, the symbol keys above the phone keyboard, the line being
// typed, Bugi in the header, and the same workspace open in several tabs. Layout: js/code-workspace.js. Languages:
// js/algo-mode.js and js/c-mode.js. It only calls what the page already does (copy, export, clear) and never runs code.
// =====================================================
(function () {
  'use strict';
  if (window.syntaStudio) { window.syntaStudio.boot(); return; }

  var KEYS = {
    algo: ['←', '≠', '≤', '≥', '∈', '(', ')', '"', '⇥'],
    python: ['(', ')', '[', ']', ':', '=', '"', '#', '⇥'],
    c: ['{', '}', '(', ')', '[', ']', ';', '&', '*', '"', '#', '⇥'],
  };
  var NAMES = { '←': 'affecter', '≠': 'différent', '≤': 'inférieur ou égal', '≥': 'supérieur ou égal', '∈': 'appartient à', '(': 'parenthèse ouvrante', ')': 'parenthèse fermante',
    '[': 'crochet ouvrant', ']': 'crochet fermant', '{': 'accolade ouvrante', '}': 'accolade fermante', ':': 'deux-points', '=': 'égal', '"': 'guillemet', '#': 'dièse', ';': 'point-virgule', '&': 'et commercial', '*': 'étoile', '⇥': 'décaler la ligne' };
  var CLOSES = { '(': ')', '[': ']', '{': '}', '"': '"' };
  var page = null, keys = null, noteTimer = 0;

  function byId(id) { return document.getElementById(id); }
  function python() { return typeof pyEditor !== 'undefined' ? pyEditor : null; }
  function editor() { return window.syntaWorkspace ? window.syntaWorkspace.editor() : python(); }
  function inChallenge() { return Boolean(window.syntaWorkspace && window.syntaWorkspace.state().challenge === 'challenge'); }

  function note(text) {
    var box = byId('st-note');
    if (!box) return;
    box.textContent = text;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(function () { box.textContent = ''; }, 2600);
  }

  /** On phones CodeMirror 5 reads what was typed 80 ms later, and a word still being composed only once it is finished:
   *  a quick Enter, a symbol, « Exécuter » or a new size must not lose it. all: also the word being composed. */
  function settle(cm, all) {
    var input = cm.display.input, word = input.composing;
    if (!input.updateFromDOM || (word && !word.done)) {
      if (all) { input.ensurePolled(); if (input.updateFromDOM) input.readDOMTimeout = null; }
      return;
    }
    if (!input.readDOMTimeout) return;
    clearTimeout(input.readDOMTimeout);
    input.readDOMTimeout = input.composing = null;
    input.updateFromDOM();
  }

  // ── Symbol keys ─────────────────────────────────────────────────────────────────────────────────────────────
  // As typed on a keyboard: a selection goes between the two signs, and a sign already there is stepped over.
  function press(sign) {
    var cm = editor();
    if (!cm || cm.getOption('readOnly')) return;
    settle(cm, true);
    if (sign === '⇥') indentTab(cm);
    else cm.operation(function () {
      var at = cm.getCursor('to'), next = cm.getLine(at.line).charAt(at.ch), close = CLOSES[sign];
      if (cm.somethingSelected()) {
        if (close) cm.replaceSelections(cm.getSelections().map(function (text) { return sign + text + close; }), 'around', '+input');
        else cm.replaceSelection(sign, 'end', '+input');
      } else if (next === sign && /[)\]}"]/.test(sign)) cm.setCursor(at.line, at.ch + 1);
      else if (close && (!next || /[\s)\]},:;]/.test(next))) {
        cm.replaceSelection(sign + close, 'end', '+input');
        cm.setCursor(at.line, at.ch + 1);
      } else cm.replaceSelection(sign, 'end', '+input');
    });
    if (!cm.hasFocus()) cm.focus();
    cm.scrollIntoView(null, 30);
  }

  /** Called when the language on screen changes: the keys follow it. */
  function sync() {
    var foot = page && window.syntaWorkspace && window.syntaWorkspace.foot();
    if (!foot) return;
    var active = window.syntaAlgo && window.syntaAlgo.active();
    var language = active && active.algo ? 'algo' : window.syntaC && window.syntaC.on() ? 'c' : 'python';
    if (!keys || keys.parentNode !== foot) {
      keys = document.createElement('div');
      keys.className = 'st-keys';
      keys.setAttribute('role', 'group');
      keys.setAttribute('aria-label', 'Symboles');
      keys.addEventListener('mousedown', function (event) { event.preventDefault(); }); // the phone keyboard stays open
      keys.addEventListener('click', function (event) { var key = event.target.closest('.st-key'); if (key) press(key.dataset.sign); });
      foot.insertBefore(keys, foot.firstChild);
    }
    if (keys.dataset.language === language) return;
    keys.dataset.language = language;
    keys.textContent = '';
    KEYS[language].forEach(function (sign) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'st-key';
      b.dataset.sign = sign;
      b.setAttribute('aria-label', NAMES[sign]);
      if (sign === '⇥') { var i = document.createElement('i'); i.className = 'fas fa-indent'; i.setAttribute('aria-hidden', 'true'); b.appendChild(i); }
      else b.textContent = sign;
      keys.appendChild(b);
    });
    keys.scrollLeft = 0;
  }

  /** The line of the cursor is marked. */
  function track(cm) {
    if (!cm || cm.syntaTracked) return;
    cm.syntaTracked = true;
    var line = null;
    function mark() {
      var now = cm.getLineHandle(cm.getCursor().line);
      if (now === line) return;
      if (line) cm.removeLineClass(line, 'background', 'st-active-line');
      line = now;
      if (line) cm.addLineClass(line, 'background', 'st-active-line');
    }
    cm.on('keydown', function () { settle(cm); });
    ['refresh', 'setSize'].forEach(function (name) { // drawing again also erases what was not read yet
      var draw = cm[name];
      cm[name] = function () { settle(cm); return draw.apply(cm, arguments); };
    });
    cm.on('cursorActivity', mark);
    mark();
  }

  // ── Menu ────────────────────────────────────────────────────────────────────────────────────────────────────
  function menu(open, back) {
    var items = byId('st-menu-items'), button = byId('st-more');
    if (!items || items.hidden === !open) return;
    if (open) {
      var room = byId('cp-room-editor'), paste = items.querySelector('[data-act="paste"]');
      if (paste) paste.hidden = !(navigator.clipboard && navigator.clipboard.readText);
      var file = python() && python().syntaCourseFile;
      var notPython = Boolean(room || inChallenge() || (window.syntaC && window.syntaC.on()) || (window.syntaAlgo && window.syntaAlgo.code() != null));
      items.querySelector('[data-act="restart"]').hidden = notPython || !file;
      items.querySelector('[data-act="mine"]').hidden = notPython || !readCodeDraft('avant', '').trim();
      var here = new URLSearchParams(location.search);
      here.set('plein', '1');
      items.querySelector('[data-act="tab"]').href = location.pathname + '?' + here;
    }
    items.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    if (open) items.querySelector('a, button').focus({ preventScroll: true });
    else if (back) button.focus();
  }

  function clear() {
    if (byId('cp-room-editor')) { clearEditor(); return; } // it asks by itself: the document is shared
    var inC = window.syntaC && window.syntaC.on(), pair = window.syntaAlgo && window.syntaAlgo.pair();
    if ((inC ? !window.syntaC.started() : !practiceCode().trim()) && !(pair && window.syntaAlgo.state().algo.trim())) return;
    if (confirm(pair ? 'Effacer l’algorithme et le ' + (pair === 'c' ? 'C' : 'Python') + ' ?' : inC ? 'Effacer ton programme et revenir à int main() ?' : 'Effacer tout ton code ?')) clearEditor();
  }

  /** The program that a course file replaced comes back; the file takes its place when the student changed it. */
  function mine() {
    var before = readCodeDraft('avant', ''), now = python().getValue();
    if (!before.trim()) return;
    if (window.syntaAlgo && ((window.syntaC && window.syntaC.on()) || window.syntaAlgo.code() != null)) window.syntaAlgo.setMode('python');
    saveCodeDraft('avant', now.trim() && now !== readCodeDraft('fichier', '') ? now : '');
    python().setValue(before);
    byId('practice-file-notice').hidden = true;
    note('Ton code est revenu.');
  }

  var ACTIONS = {
    mine: mine,
    defis: function (event) { event.preventDefault(); byId('cc-entry').click(); }, // opens here, without loading the page again
    copy: function () { copyCode(); },
    download: function () { exportPythonCode(); },
    clear: clear,
    restart: function () { if (confirm('Remplacer ton code par le fichier du cours ?')) python().setValue(python().syntaCourseFile); },
    paste: function () {
      var cm = editor();
      navigator.clipboard.readText().then(function (text) {
        if (!cm || cm !== editor() || cm.getOption('readOnly') || !text) return;
        cm.replaceSelection(text, 'end', 'paste');
        cm.focus();
      }, function () { note('Le navigateur bloque le collage. Appuie longtemps dans le code, puis Coller.'); });
    },
  };

  // ── The same workspace in several tabs ──────────────────────────────────────────────────────────────────────
  // Every change is saved at once. A tab that finds a newer program than its own takes it, so it can never write an
  // old one over it.
  function take(cm, text) {
    if (!cm || cm.getValue() === text) return;
    var at = cm.getCursor(), top = cm.getScrollInfo().top;
    cm.setValue(text);
    cm.setCursor(at);
    cm.scrollTo(null, top);
  }
  function adopt() {
    var cm = python();
    if (!page || !page.isConnected || !cm || byId('cp-room-editor')) return;
    var fresh = {};
    ['python', 'algo', 'c'].forEach(function (name) {
      var stored = readCodeDraft(name, null);
      if (stored !== null && stored !== codeDraftSeen[name]) { fresh[name] = stored; codeDraftSeen[name] = stored; }
    });
    if (inChallenge()) { // the normal program is read again when the challenge closes
      var newer = window.syntaChallenges && window.syntaChallenges.newerDraft();
      if (newer != null) take(cm, newer);
      return;
    }
    var algo = window.syntaAlgo && window.syntaAlgo.state(), pair = window.syntaAlgo && window.syntaAlgo.pair();
    if ('python' in fresh && pair !== 'python') take(cm, fresh.python);
    if (algo && algo.on && ('algo' in fresh || (pair && pair in fresh))) window.syntaAlgo.adopt();
    if ('c' in fresh && window.syntaC && pair !== 'c') take(window.syntaC.editor(), fresh.c);
  }

  /** Leaving: save what the phone keyboard or the pause of the algorithm still holds. */
  function saveNow() {
    var cm = page && page.isConnected && !byId('cp-room-editor') && editor();
    if (!cm) return;
    settle(cm, true);
    if (window.syntaAlgo && window.syntaAlgo.flush) window.syntaAlgo.flush();
  }
  function lost() { saveNow(); return Boolean(page && page.isConnected && !byId('cp-room-editor') && window.syntaDraftLost); }

  // ── Page ────────────────────────────────────────────────────────────────────────────────────────────────────
  function boot() {
    var next = document.body.classList.contains('cp-studio') ? document.querySelector('.cp-page') : null;
    if (!next) { page = keys = null; return; }
    if (next !== page) {
      page = next;
      keys = null;
      try { // the page the student came from in this tab (partials/sidebar.ejs), else the dashboard
        var from = sessionStorage.getItem('synta:studio-back') || '';
        if (/^\/(dashboard|app\/)/.test(from)) page.querySelector('.st-back').setAttribute('href', from);
      } catch (_) { /* storage optional */ }
      var box = document.createElement('p');
      box.id = 'st-note';
      box.className = 'st-note';
      box.setAttribute('role', 'status');
      page.appendChild(box);
      byId('st-more').addEventListener('click', function () { menu(byId('st-menu-items').hidden); });
      byId('st-menu-items').addEventListener('click', function (event) {
        var item = event.target.closest('a, button');
        if (!item) return;
        menu(false, item.tagName === 'BUTTON');
        if (ACTIONS[item.dataset.act]) ACTIONS[item.dataset.act](event);
      });
      var bugi = byId('ai-launcher');
      bugi.title = 'Demander à Bugi';
      page.querySelector('.cp-toolbar').prepend(bugi);
    }
    if (python()) {
      ['python', 'algo', 'c'].forEach(function (name) { if (!(name in codeDraftSeen)) codeDraftSeen[name] = readCodeDraft(name, null); });
      track(python());
      if (window.syntaAlgo) track(window.syntaAlgo.editor());
      if (window.syntaC) track(window.syntaC.editor());
    }
    sync();
  }

  document.addEventListener('click', function (event) { // before the button acts on the code
    var cm = page && !byId('cp-room-editor') && event.target.closest('button, a') && editor();
    if (cm) settle(cm, true);
  }, true);
  document.addEventListener('pointerdown', function (event) { if (page && !event.target.closest('#st-menu')) menu(false); });
  document.addEventListener('keydown', function (event) { // before full screen, which also listens to Escape
    var items = byId('st-menu-items');
    if (event.key === 'Escape' && items && !items.hidden) { event.preventDefault(); event.stopPropagation(); menu(false, true); }
  }, true);
  window.addEventListener('storage', adopt);
  window.addEventListener('focus', adopt);
  window.addEventListener('pageshow', adopt);
  document.addEventListener('visibilitychange', function () { if (document.hidden) saveNow(); else adopt(); });
  window.addEventListener('pagehide', saveNow);
  window.addEventListener('beforeunload', function (event) { if (lost()) event.preventDefault(); }); // only when the browser refused to save
  document.addEventListener('turbo:before-visit', function (event) {
    if (lost() && !confirm('Ton code n’a pas pu être enregistré sur cet appareil. Quitter quand même ?')) event.preventDefault();
  });

  window.syntaStudio = { boot: boot, sync: sync, track: track, note: note, press: press, mine: mine };
  document.addEventListener('turbo:load', boot);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
