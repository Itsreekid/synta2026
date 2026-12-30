// =====================================================
// Code Pratique — « Synta Studio » layout: the split workspace, the visible area above the phone keyboard, full screen.
// Layout only: it moves the existing Solo panels into a split workspace (challenge brief | editor over a tabbed
// Console / Tests / Variables dock), adds the dividers, and on a phone one view at a time (Énoncé / Code / Résultats)
// with the views and Exécuter in one bar at the bottom. It never recreates CodeMirror, never touches the run engines,
// drafts or verification. The site navigation is hidden by css/code-studio.css. js/code-studio.js has the symbols and menu.
// Ensemble keeps its own panel layout. Preferences: localStorage synta:cp-workspace.
// =====================================================
(function () {
  'use strict';
  if (window.syntaWorkspace) { window.syntaWorkspace.boot(); return; }

  var KEY = 'synta:cp-workspace';
  var DEFAULTS = { brief: 32, editor: 72, duo: 50, collapsed: false, editorMax: false, dockMax: false };
  var BRIEF_MIN = 22, BRIEF_MAX = 55, EDITOR_MIN = 25, EDITOR_MAX = 85, DUO_MIN = 28, DUO_MAX = 72;
  var phone = window.matchMedia('(max-width: 767px), (max-height: 500px) and (max-width: 1023px)'); // a phone, upright or on its side
  var ws = null; // the mounted workspace of this page visit

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }
  function icon(name) { var i = el('i', 'fas fa-' + name); i.setAttribute('aria-hidden', 'true'); return i; }
  function iconButton(className, name, label) {
    var b = el('button', className);
    b.type = 'button';
    b.title = label;
    b.setAttribute('aria-label', label);
    b.appendChild(icon(name));
    return b;
  }
  function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }
  function editor() { // the editor on screen
    var shown = window.syntaAlgo && window.syntaAlgo.active();
    if (window.syntaC && window.syntaC.on() && !(shown && shown.algo)) return window.syntaC.editor();
    return shown ? shown.cm : typeof pyEditor !== 'undefined' && pyEditor ? pyEditor : null;
  }

  var refreshQueued = false;
  function refreshEditor() {
    if (refreshQueued) return;
    refreshQueued = true;
    requestAnimationFrame(function () { refreshQueued = false; var cm = editor(); if (cm) cm.refresh(); });
  }

  function readPrefs() {
    var prefs = {};
    try { prefs = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (_) { prefs = {}; }
    return {
      brief: clamp(Number(prefs.brief) || DEFAULTS.brief, BRIEF_MIN, BRIEF_MAX),
      editor: clamp(Number(prefs.editor) || DEFAULTS.editor, EDITOR_MIN, EDITOR_MAX),
      duo: clamp(Number(prefs.duo) || DEFAULTS.duo, DUO_MIN, DUO_MAX),
      collapsed: prefs.collapsed === true, editorMax: prefs.editorMax === true, dockMax: prefs.dockMax === true,
    };
  }
  function savePrefs() {
    if (!ws) return;
    try { localStorage.setItem(KEY, JSON.stringify(ws.prefs)); } catch (_) {}
  }

  // ── Split workspace (Solo) ──────────────────────────────────────────────────────────────────────────────────
  function mount() {
    if (ws && document.body.contains(ws.root)) return ws;
    var page = document.querySelector('.cp-page');
    var root = page && page.querySelector('.cp-workspace');
    var py = document.getElementById('mode-python');
    if (!root || !py || document.body.classList.contains('cp-embed') || document.getElementById('cp-room-editor')) return null;
    var editorPanel = py.querySelector('.cp-panel[data-mobile-pane="editor"]');
    var consolePanel = py.querySelector('.cp-panel[data-mobile-pane="console"]');
    var varsPanel = py.querySelector('.cp-panel[data-mobile-pane="visualizer"]');
    if (!editorPanel || !consolePanel || !varsPanel) return null;
    // The page's phone tabs may already have hidden panes: the workspace decides visibility from now on.
    [editorPanel, consolePanel, varsPanel].forEach(function (panel) { panel.classList.remove('mobile-hidden'); panel.removeAttribute('aria-hidden'); });

    ws = { root: root, py: py, prefs: readPrefs(), challenge: 'off', tab: 'console', view: 'code', tests: null };

    // Brief (challenge statement, or the catalogue drawer): the existing #cc-panel moves in.
    var brief = el('aside', 'ws-brief');
    brief.id = 'cp-brief';
    brief.setAttribute('aria-label', 'Énoncé du défi');
    var cc = document.getElementById('cc-panel');
    if (cc) brief.appendChild(cc);
    var gutterV = el('div', 'ws-gutter ws-gutter--v');
    gutterV.setAttribute('role', 'separator');
    gutterV.setAttribute('aria-orientation', 'vertical');
    gutterV.setAttribute('aria-label', 'Largeur de l’énoncé');
    gutterV.setAttribute('aria-valuemin', String(BRIEF_MIN));
    gutterV.setAttribute('aria-valuemax', String(BRIEF_MAX));
    gutterV.tabIndex = 0;

    var main = el('div', 'ws-main');
    var gutterH = el('div', 'ws-gutter ws-gutter--h');
    gutterH.setAttribute('role', 'separator');
    gutterH.setAttribute('aria-orientation', 'horizontal');
    gutterH.setAttribute('aria-label', 'Hauteur de l’éditeur');
    gutterH.setAttribute('aria-valuemin', String(EDITOR_MIN));
    gutterH.setAttribute('aria-valuemax', String(EDITOR_MAX));
    gutterH.tabIndex = 0;

    // Dock: one bar with the tabs and the console actions, the existing panels below it.
    var dock = el('section', 'ws-dock cp-code-window');
    dock.setAttribute('aria-label', 'Résultats');
    var bar = el('div', 'ws-dock-bar');
    var tabs = el('div', 'ws-tabs');
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', 'Résultats');
    var testsPanel = el('div', 'ws-tests');
    testsPanel.id = 'ws-tests';
    var panels = { console: consolePanel, tests: testsPanel, vars: varsPanel };
    var tabButtons = {};
    [['console', 'terminal', 'Console'], ['tests', 'list-check', 'Tests'], ['vars', 'list-ul', 'Variables']].forEach(function (spec) {
      var b = el('button', 'ws-tab');
      b.type = 'button';
      b.id = 'ws-tab-' + spec[0];
      b.dataset.tab = spec[0];
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-controls', spec[0] === 'console' ? 'ws-panel-console' : spec[0] === 'vars' ? 'ws-panel-vars' : 'ws-tests');
      b.appendChild(icon(spec[1]));
      b.appendChild(el('span', 'ws-tab-label', spec[2]));
      if (spec[0] === 'tests') { var badge = el('span', 'ws-tab-badge'); badge.hidden = true; b.appendChild(badge); }
      b.addEventListener('click', function () { showTab(spec[0], true); });
      tabs.appendChild(b);
      tabButtons[spec[0]] = b;
    });
    tabs.addEventListener('keydown', function (event) {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft' && event.key !== 'Home' && event.key !== 'End') return;
      var visible = Array.prototype.filter.call(tabs.children, function (b) { return !b.hidden; });
      var at = visible.indexOf(document.activeElement);
      var next = event.key === 'Home' ? 0 : event.key === 'End' ? visible.length - 1 : (at + (event.key === 'ArrowRight' ? 1 : -1) + visible.length) % visible.length;
      event.preventDefault();
      visible[next].focus();
      visible[next].click();
    });
    bar.appendChild(tabs);
    var actions = el('div', 'ws-dock-actions');
    var consoleActions = consolePanel.querySelector('.cp-panel-header .cp-ai-btn, .cp-panel-header .cp-clear-btn') && consolePanel.querySelectorAll('.cp-panel-header .cp-ai-btn, .cp-panel-header .cp-clear-btn');
    if (consoleActions) Array.prototype.forEach.call(consoleActions, function (b) { actions.appendChild(b); });
    var expand = iconButton('ws-icon-btn ws-expand', 'up-right-and-down-left-from-center', 'Agrandir la console');
    expand.addEventListener('click', function () { setDockMax(!ws.prefs.dockMax); });
    actions.appendChild(expand);
    var maxEditor = iconButton('ws-icon-btn ws-max-editor', 'chevron-down', 'Réduire la console');
    maxEditor.addEventListener('click', function () { setEditorMax(!ws.prefs.editorMax); });
    actions.appendChild(maxEditor);
    bar.appendChild(actions);
    dock.appendChild(bar);
    var body = el('div', 'ws-dock-body');
    consolePanel.id = 'ws-panel-console';
    varsPanel.id = 'ws-panel-vars';
    [['console', consolePanel], ['tests', testsPanel], ['vars', varsPanel]].forEach(function (pair) {
      var panel = pair[1];
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', 'ws-tab-' + pair[0]);
      panel.removeAttribute('aria-label');
      panel.classList.add('ws-pane');
      body.appendChild(panel);
    });
    dock.appendChild(body);

    // Header: brief toggle (challenge). Menu: default layout.
    var briefToggle = iconButton('ws-icon-btn ws-brief-toggle', 'book-open', 'Masquer l’énoncé');
    briefToggle.addEventListener('click', function () { setCollapsed(!ws.prefs.collapsed); });
    var slot = document.getElementById('st-run'), footer = editorPanel.querySelector('.cp-editor-footer');
    slot.appendChild(briefToggle);
    var reset = el('button', 'ws-reset st-wide', 'Disposition par défaut');
    reset.type = 'button';
    reset.insertBefore(icon('table-cells-large'), reset.firstChild);
    reset.addEventListener('click', resetLayout);
    document.querySelector('#st-menu-items [data-act="restart"]').before(reset);

    // Phone views. The old pane tabs stay in the DOM (hidden) for the page's own scripts.
    var views = el('nav', 'ws-views');
    views.setAttribute('aria-label', 'Vue de l’espace de travail');
    var viewButtons = {};
    [['brief', 'file-lines', 'Énoncé'], ['code', 'code', 'Code'], ['results', 'terminal', 'Résultats']].forEach(function (spec) {
      var b = el('button', 'ws-view');
      b.type = 'button';
      b.dataset.view = spec[0];
      b.appendChild(icon(spec[1]));
      b.appendChild(el('span', '', spec[2]));
      b.addEventListener('click', function () { setView(spec[0]); });
      views.appendChild(b);
      viewButtons[spec[0]] = b;
    });

    main.appendChild(editorPanel);
    main.appendChild(gutterH);
    main.appendChild(dock);
    py.insertBefore(brief, py.firstChild);
    py.insertBefore(gutterV, brief.nextSibling);
    py.insertBefore(main, gutterV.nextSibling);
    var foot = el('div', 'st-foot'), bar2 = el('div', 'st-bar');
    bar2.appendChild(views);
    foot.appendChild(bar2);
    root.appendChild(foot);
    root.classList.add('ws-on');
    page.classList.add('ws-page');

    Object.assign(ws, { brief: brief, main: main, dock: dock, gutterV: gutterV, gutterH: gutterH, panels: panels, tabButtons: tabButtons,
      viewButtons: viewButtons, briefToggle: briefToggle, maxEditor: maxEditor, expand: expand, testsPanel: testsPanel, editorPanel: editorPanel,
      slot: slot, footer: footer, bar: bar2, foot: foot });

    dragGutter(gutterV, 'x', { key: 'brief', min: BRIEF_MIN, max: BRIEF_MAX, box: function () { return ws.py; } });
    dragGutter(gutterH, 'y', { key: 'editor', min: EDITOR_MIN, max: EDITOR_MAX, box: function () { return ws.main; } });
    // « Exécuter » (button or Ctrl + Entrée) brings the console forward; Vérifier is handled by code-challenges.js.
    page.addEventListener('click', function (event) { if (event.target.closest && event.target.closest('#run-btn')) showTab('console'); }, true);
    root.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && event.target.closest && event.target.closest('.CodeMirror')) showTab('console');
    }, true);
    applyAll();
    return ws;
  }

  function applyAll() {
    var p = ws.prefs;
    // One Exécuter button: in the header, or in the bottom bar of a phone.
    var place = phone.matches ? ws.bar : ws.slot;
    if (ws.footer.parentNode !== place) place.appendChild(ws.footer);
    ws.root.style.setProperty('--ws-duo-a', p.duo + 'fr');
    ws.root.style.setProperty('--ws-duo-b', (100 - p.duo) + 'fr');
    ws.root.style.setProperty('--ws-brief', p.brief + '%');
    var editorShare = p.dockMax && !p.editorMax ? 24 : p.editor; // « Agrandir la console » keeps a short editor with Exécuter
    ws.root.style.setProperty('--ws-editor-grow', String(editorShare));
    ws.root.style.setProperty('--ws-dock-grow', String(100 - editorShare));
    ws.gutterV.setAttribute('aria-valuenow', String(Math.round(p.brief)));
    ws.gutterH.setAttribute('aria-valuenow', String(Math.round(p.editor)));
    var challenge = ws.challenge === 'challenge';
    ws.root.classList.toggle('ws-challenge', challenge);
    ws.root.classList.toggle('ws-drawer', ws.challenge === 'catalogue');
    ws.root.classList.toggle('ws-brief-collapsed', challenge && p.collapsed);
    ws.root.classList.toggle('ws-editor-max', p.editorMax);
    ws.root.classList.toggle('ws-dock-max', p.dockMax && !p.editorMax);
    ws.briefToggle.hidden = !challenge;
    ws.briefToggle.setAttribute('aria-expanded', String(!p.collapsed));
    setButton(ws.briefToggle, p.collapsed ? 'book' : 'book-open', p.collapsed ? 'Afficher l’énoncé' : 'Masquer l’énoncé');
    ws.maxEditor.setAttribute('aria-pressed', String(p.editorMax));
    setButton(ws.maxEditor, p.editorMax ? 'chevron-up' : 'chevron-down', p.editorMax ? 'Afficher la console' : 'Réduire la console');
    ws.expand.setAttribute('aria-pressed', String(p.dockMax && !p.editorMax));
    setButton(ws.expand, p.dockMax && !p.editorMax ? 'down-left-and-up-right-to-center' : 'up-right-and-down-left-from-center', p.dockMax && !p.editorMax ? 'Taille normale' : 'Agrandir la console');
    ws.tabButtons.tests.hidden = !challenge;
    ws.viewButtons.brief.hidden = !challenge;
    if (!challenge && ws.tab === 'tests') ws.tab = 'console';
    if (!challenge && ws.view === 'brief') ws.view = 'code';
    var collapseInBrief = ws.brief.querySelector('.cc-collapse');
    if (collapseInBrief) collapseInBrief.hidden = true; // the editor's own toggle replaces it
    renderTab();
    renderView();
    refreshEditor();
  }

  function setButton(button, name, label) {
    button.title = label;
    button.setAttribute('aria-label', label);
    var i = button.querySelector('i');
    if (i) i.className = 'fas fa-' + name;
  }

  function renderTab() {
    Object.keys(ws.panels).forEach(function (name) {
      var on = name === ws.tab;
      ws.panels[name].classList.toggle('ws-pane-hidden', !on);
      ws.tabButtons[name].setAttribute('aria-selected', String(on));
      ws.tabButtons[name].tabIndex = on ? 0 : -1;
    });
  }

  function renderView() {
    ws.root.dataset.wsView = ws.view;
    Object.keys(ws.viewButtons).forEach(function (name) {
      var on = name === ws.view;
      ws.viewButtons[name].classList.toggle('is-active', on);
      if (on) ws.viewButtons[name].setAttribute('aria-current', 'true'); else ws.viewButtons[name].removeAttribute('aria-current');
    });
  }

  /** Bring a dock tab forward. On a phone it also opens the Résultats view. */
  function showTab(name, fromUser) {
    if (!ws) return;
    if (name === 'tests' && ws.challenge !== 'challenge') name = 'console';
    ws.tab = name;
    if (ws.prefs.editorMax) { ws.prefs.editorMax = false; savePrefs(); applyAll(); }
    renderTab();
    if (phone.matches && !fromUser) { ws.view = 'results'; renderView(); }
  }

  function setView(name) {
    if (!ws) return;
    ws.view = name === 'brief' && ws.challenge !== 'challenge' ? 'code' : name;
    renderView();
    if (ws.view === 'code') refreshEditor();
  }

  function setCollapsed(on) { ws.prefs.collapsed = on; savePrefs(); applyAll(); }
  function setEditorMax(on) { ws.prefs.editorMax = on; if (on) ws.prefs.dockMax = false; savePrefs(); applyAll(); if (!on) refreshEditor(); }
  function setDockMax(on) { ws.prefs.dockMax = on; if (on) ws.prefs.editorMax = false; savePrefs(); applyAll(); }
  function resetLayout() {
    ws.prefs = Object.assign({}, DEFAULTS);
    try { localStorage.removeItem(KEY); } catch (_) {}
    applyAll();
  }

  // spec: { key: the preference in percent, min, max, box(): the element it divides, after() }
  function dragGutter(gutter, axis, spec) {
    var box = null;
    function value(event) {
      if (axis === 'x') return (event.clientX - box.left) / box.width * 100;
      return (event.clientY - box.top) / box.height * 100;
    }
    function set(v) {
      if (!ws) return;
      ws.prefs[spec.key] = clamp(v, spec.min, spec.max);
      if (spec.key === 'editor') { ws.prefs.dockMax = false; ws.prefs.editorMax = false; }
      applyAll();
      gutter.setAttribute('aria-valuenow', String(Math.round(ws.prefs[spec.key])));
      if (spec.after) spec.after();
    }
    gutter.addEventListener('pointerdown', function (event) {
      if (event.button !== 0 || !ws) return;
      box = spec.box().getBoundingClientRect();
      gutter.setPointerCapture(event.pointerId);
      gutter.classList.add('is-dragging');
      ws.root.classList.add('ws-resizing');
      event.preventDefault();
    });
    gutter.addEventListener('pointermove', function (event) { if (box) set(value(event)); });
    function end(event) {
      if (!box) return;
      box = null;
      gutter.classList.remove('is-dragging');
      ws.root.classList.remove('ws-resizing');
      if (gutter.hasPointerCapture && gutter.hasPointerCapture(event.pointerId)) gutter.releasePointerCapture(event.pointerId);
      savePrefs();
      refreshEditor();
    }
    gutter.addEventListener('pointerup', end);
    gutter.addEventListener('pointercancel', end);
    gutter.addEventListener('dblclick', function () { set(DEFAULTS[spec.key]); savePrefs(); });
    gutter.addEventListener('keydown', function (event) {
      var step = event.shiftKey ? 10 : 3;
      var current = ws ? ws.prefs[spec.key] : 0;
      var keys = axis === 'x' ? { ArrowLeft: -step, ArrowRight: step } : { ArrowUp: -step, ArrowDown: step };
      if (event.key === 'Home') current = spec.min;
      else if (event.key === 'End') current = spec.max;
      else if (keys[event.key] !== undefined) current += keys[event.key];
      else return;
      event.preventDefault();
      set(current);
      savePrefs();
    });
  }

  /** Between the algorithm and the Python in « Duo ». */
  function duoDivider(gutter, host, after) {
    gutter.setAttribute('role', 'separator');
    gutter.setAttribute('aria-orientation', 'vertical');
    gutter.setAttribute('aria-label', 'Largeur de l’algorithme');
    gutter.setAttribute('aria-valuemin', String(DUO_MIN));
    gutter.setAttribute('aria-valuemax', String(DUO_MAX));
    gutter.setAttribute('aria-valuenow', String(Math.round(ws ? ws.prefs.duo : DEFAULTS.duo)));
    gutter.tabIndex = 0;
    dragGutter(gutter, 'x', { key: 'duo', min: DUO_MIN, max: DUO_MAX, box: function () { return host; }, after: after });
  }

  // Challenge state, set by code-challenges.js: 'off' | 'catalogue' | 'loading' | 'challenge'.
  function setChallenge(mode) {
    if (!mount()) return;
    var next = mode === 'loading' ? 'challenge' : mode;
    var entering = next === 'challenge' && ws.challenge !== 'challenge';
    ws.challenge = next;
    if (window.syntaAlgo) window.syntaAlgo.setChallenge(next === 'challenge');
    if (next !== 'challenge') {
      ws.testsPanel.textContent = '';
      setTestsBadge(null);
    }
    if (entering && phone.matches) ws.view = 'brief';
    applyAll();
    if (next === 'catalogue') {
      var first = ws.brief.querySelector('.cc-close');
      if (first) setTimeout(function () { if (ws && ws.challenge === 'catalogue' && first.isConnected) first.focus({ preventScroll: true }); }, 0);
    }
  }

  function setTestsBadge(text, state) {
    if (!ws) return;
    var badge = ws.tabButtons.tests.querySelector('.ws-tab-badge');
    badge.hidden = !text;
    badge.textContent = text || '';
    badge.className = 'ws-tab-badge' + (state ? ' is-' + state : '');
  }

  // Phone panes: the page's own switcher maps to the workspace views while the workspace is on.
  function hookPagePanes() {
    var originalSwitch = window.switchMobilePane;
    if (typeof originalSwitch === 'function' && !originalSwitch.wsHooked) {
      var hooked = function (pane, button) {
        if (ws && document.body.contains(ws.root)) {
          // The page asks for 'editor' only to reset its old tabs (boot, mode, rotation): the workspace keeps its view.
          if (pane === 'console') showTab('console');
          else if (pane === 'visualizer') showTab('vars');
          return;
        }
        return originalSwitch.apply(this, arguments);
      };
      hooked.wsHooked = true;
      window.switchMobilePane = hooked;
    }
    var originalResult = window.showPythonResultOnMobile;
    if (typeof originalResult === 'function' && !originalResult.wsHooked) {
      var result = function () {
        if (ws && document.body.contains(ws.root)) { showTab('console'); return; }
        return originalResult.apply(this, arguments);
      };
      result.wsHooked = true;
      window.showPythonResultOnMobile = result;
    }
  }

  // ── Visible area and full screen ──────────────────────────────────────────────────────────────────────────────────────────────
  var focus = { on: false, native: false, button: null };
  function fullscreenElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function canFullscreen() {
    var root = document.documentElement;
    return Boolean((root.requestFullscreen || root.webkitRequestFullscreen) && (document.fullscreenEnabled !== false || document.webkitFullscreenEnabled));
  }

  // The page is exactly as high as what the student sees: address bar and phone keyboard included.
  var area = { width: 0, full: 0, height: 0, top: 0, keyboard: false };
  var touch = window.matchMedia('(pointer: coarse)');
  function syncViewport() {
    if (!document.body || !document.body.classList.contains('cp-studio')) return;
    var vv = window.visualViewport, root = document.documentElement;
    if (vv && vv.scale > 1.02) return; // zoomed with two fingers: the layout stays as it is
    var height = Math.round(vv ? vv.height : window.innerHeight), top = Math.round(vv ? vv.offsetTop : 0);
    if (area.width !== window.innerWidth) { area.width = window.innerWidth; area.full = 0; }
    area.full = Math.max(area.full, height, window.innerHeight);
    var field = document.activeElement;
    var typing = Boolean(field && (field.isContentEditable || /^(?:TEXTAREA|INPUT)$/.test(field.tagName)));
    var keyboard = typing && (touch.matches || phone.matches) && area.full - height > 120;
    if (height === area.height && top === area.top && keyboard === area.keyboard) return;
    area.height = height; area.top = top; area.keyboard = keyboard;
    root.style.setProperty('--cp-focus-vh', height + 'px');
    root.style.setProperty('--st-top', top + 'px');
    root.classList.toggle('st-kb', keyboard);
    root.classList.toggle('st-short', height < 440);
    root.classList.toggle('st-tiny', height < 300);
    refreshEditor();
    requestAnimationFrame(function () { // the line being typed stays in sight
      var cm = editor();
      if (keyboard && cm && cm.hasFocus()) cm.scrollIntoView(null, 30);
    });
  }
  function clearViewport() {
    area = { width: 0, full: 0, height: 0, top: 0, keyboard: false };
    var root = document.documentElement;
    root.classList.remove('st-kb', 'st-short', 'st-tiny');
    root.style.removeProperty('--cp-focus-vh');
    root.style.removeProperty('--st-top');
  }

  function renderFocus() {
    document.documentElement.classList.toggle('cp-focus', focus.on);
    if (focus.button) {
      focus.button.setAttribute('aria-pressed', String(focus.on));
      setButton(focus.button, focus.on ? 'compress' : 'expand', focus.on ? 'Quitter le plein écran' : 'Plein écran');
      focus.button.hidden = !focus.on && !canFullscreen(); // iPhone: no full screen for a page
    }
    syncViewport();
    refreshEditor();
    setTimeout(refreshEditor, 120); // after the fullscreen resize settles
  }

  function enterFocus() {
    if (focus.on) return;
    focus.on = true;
    focus.native = false;
    renderFocus();
    if (canFullscreen()) {
      var root = document.documentElement;
      try {
        var request = (root.requestFullscreen || root.webkitRequestFullscreen).call(root, { navigationUI: 'hide' });
        focus.native = true;
        if (request && request.catch) request.catch(function () { focus.native = false; }); // refused by the browser: nothing else changes
      } catch (_) { focus.native = false; }
    }
  }

  function exitFocus() {
    if (!focus.on) return;
    focus.on = false;
    var wasNative = focus.native;
    focus.native = false;
    renderFocus();
    if (wasNative && fullscreenElement()) {
      var exit = document.exitFullscreen || document.webkitExitFullscreen;
      try { var done = exit && exit.call(document); if (done && done.catch) done.catch(function () {}); } catch (_) {}
    }
  }

  function onFullscreenChange() {
    // Leaving fullscreen through the browser (Esc, gesture, F11) restores the normal layout.
    if (!fullscreenElement() && focus.on && focus.native) { focus.native = false; exitFocus(); }
    else { syncViewport(); refreshEditor(); }
  }

  function mountFocus() {
    var toolbar = document.querySelector('.cp-page .cp-toolbar');
    if (!toolbar || document.body.classList.contains('cp-embed')) return;
    var existing = toolbar.querySelector('.cp-focus-btn');
    if (existing) { focus.button = existing; renderFocus(); return; }
    var b = iconButton('cp-btn-toolbar cp-focus-btn', 'expand', 'Plein écran');
    b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', function () { if (focus.on) exitFocus(); else enterFocus(); });
    toolbar.insertBefore(b, document.getElementById('st-menu'));
    focus.button = b;
    renderFocus();
  }

  document.addEventListener('fullscreenchange', onFullscreenChange);
  document.addEventListener('webkitfullscreenchange', onFullscreenChange);
  if (window.visualViewport) { window.visualViewport.addEventListener('resize', syncViewport); window.visualViewport.addEventListener('scroll', syncViewport); }
  window.addEventListener('resize', syncViewport);
  document.addEventListener('focusin', syncViewport);
  document.addEventListener('focusout', function () { setTimeout(syncViewport, 0); });
  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    var modal = document.getElementById('input-modal-overlay');
    if (modal && modal.classList.contains('show')) return; // Escape belongs to the input() prompt
    if (ws && ws.challenge === 'catalogue' && document.body.contains(ws.root)) {
      var close = ws.brief.querySelector('.cc-close');
      if (close) { event.preventDefault(); close.click(); return; }
    }
    if (focus.on && !focus.native) { event.preventDefault(); exitFocus(); }
  });
  // Leaving the page (Turbo keeps <html>) never carries full screen to another page.
  document.addEventListener('turbo:before-visit', function () { exitFocus(); });
  phone.addEventListener ? phone.addEventListener('change', function () { if (ws) applyAll(); }) : phone.addListener(function () { if (ws) applyAll(); });

  function boot() {
    if (!document.querySelector('.cp-page')) { exitFocus(); clearViewport(); ws = null; return; }
    syncViewport();
    mountFocus();
    hookPagePanes();
    mount();
  }

  window.syntaWorkspace = {
    boot: boot,
    mount: function () { return Boolean(mount()); },
    setChallenge: setChallenge,
    showTab: showTab,
    setTestsBadge: setTestsBadge,
    testsHost: function () { return mount() ? ws.testsPanel : null; },
    editor: editor,
    foot: function () { return mount() ? ws.foot : null; },
    duoDivider: duoDivider,
    enterFocus: enterFocus,
    exitFocus: exitFocus,
    state: function () { return ws ? { challenge: ws.challenge, tab: ws.tab, view: ws.view, prefs: Object.assign({}, ws.prefs), focus: focus.on, nativeFocus: focus.native } : { focus: focus.on }; },
  };
  document.addEventListener('turbo:load', boot);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
