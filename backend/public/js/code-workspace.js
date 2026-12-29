// =====================================================
// Code Pratique — workspace layout (Phase 3C UX polish) and Focus Mode.
// Layout only: it moves the existing Solo panels into a split workspace (challenge brief | editor over a tabbed
// Console / Tests / Variables dock), adds resizers, editor and console expansion, and a phone view switcher
// (Énoncé / Code / Résultats). It never recreates CodeMirror, never touches the run engines, drafts or verification.
// Focus Mode (every non-embed mode, Ensemble included) hides the site navigation and asks for native fullscreen on
// <html>; without the Fullscreen API (older iOS Safari) the same class gives an immersive viewport.
// Ensemble keeps its own panel layout: only Focus Mode applies there. Preferences: localStorage synta:cp-workspace.
// =====================================================
(function () {
  'use strict';
  if (window.syntaWorkspace) { window.syntaWorkspace.boot(); return; }

  var KEY = 'synta:cp-workspace';
  var DEFAULTS = { brief: 32, editor: 68, collapsed: false, editorMax: false, dockMax: false };
  var BRIEF_MIN = 22, BRIEF_MAX = 55, EDITOR_MIN = 25, EDITOR_MAX = 85;
  var phone = window.matchMedia('(max-width: 700px)');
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
  function editor() { return typeof pyEditor !== 'undefined' && pyEditor ? pyEditor : null; }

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

    // Editor tools: brief toggle (challenge), maximize editor, default layout.
    var head = editorPanel.querySelector('.cp-panel-header');
    var tools = el('div', 'ws-tools');
    var briefToggle = iconButton('ws-icon-btn ws-brief-toggle', 'book-open', 'Masquer l’énoncé');
    briefToggle.addEventListener('click', function () { setCollapsed(!ws.prefs.collapsed); });
    var maxEditor = iconButton('ws-icon-btn ws-max-editor', 'window-maximize', 'Agrandir l’éditeur');
    maxEditor.addEventListener('click', function () { setEditorMax(!ws.prefs.editorMax); });
    var reset = iconButton('ws-icon-btn ws-reset', 'rotate-left', 'Disposition par défaut');
    reset.addEventListener('click', resetLayout);
    tools.appendChild(briefToggle); tools.appendChild(maxEditor); tools.appendChild(reset);
    var badge = head && head.querySelector('.cp-panel-badge');
    if (head) head.insertBefore(tools, badge || null);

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
      b.addEventListener('click', function () { setView(spec[0], true); });
      views.appendChild(b);
      viewButtons[spec[0]] = b;
    });

    main.appendChild(editorPanel);
    main.appendChild(gutterH);
    main.appendChild(dock);
    py.insertBefore(brief, py.firstChild);
    py.insertBefore(gutterV, brief.nextSibling);
    py.insertBefore(main, gutterV.nextSibling);
    root.insertBefore(views, root.firstChild);
    root.classList.add('ws-on');
    page.classList.add('ws-page');

    Object.assign(ws, { brief: brief, main: main, dock: dock, gutterV: gutterV, gutterH: gutterH, panels: panels, tabButtons: tabButtons,
      viewButtons: viewButtons, briefToggle: briefToggle, maxEditor: maxEditor, expand: expand, testsPanel: testsPanel, editorPanel: editorPanel });

    dragGutter(gutterV, 'x');
    dragGutter(gutterH, 'y');
    // « Exécuter » (button or Ctrl + Entrée) brings the console forward; Vérifier is handled by code-challenges.js.
    root.addEventListener('click', function (event) { if (event.target.closest && event.target.closest('#run-btn')) showTab('console'); }, true);
    root.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && event.target.closest && event.target.closest('.CodeMirror')) showTab('console');
    }, true);
    applyAll();
    return ws;
  }

  function applyAll() {
    var p = ws.prefs;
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
    setButton(ws.maxEditor, p.editorMax ? 'window-restore' : 'window-maximize', p.editorMax ? 'Rétablir l’éditeur' : 'Agrandir l’éditeur');
    ws.expand.setAttribute('aria-pressed', String(p.dockMax && !p.editorMax));
    setButton(ws.expand, p.dockMax && !p.editorMax ? 'down-left-and-up-right-to-center' : 'up-right-and-down-left-from-center', p.dockMax && !p.editorMax ? 'Réduire la console' : 'Agrandir la console');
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

  function setView(name, fromUser) {
    if (!ws) return;
    ws.view = name === 'brief' && ws.challenge !== 'challenge' ? 'code' : name;
    renderView();
    if (ws.view === 'code') {
      refreshEditor();
      if (fromUser) setTimeout(function () { var cm = editor(); if (cm && phone.matches) cm.refresh(); }, 40);
    }
  }

  function setCollapsed(on) { ws.prefs.collapsed = on; savePrefs(); applyAll(); }
  function setEditorMax(on) { ws.prefs.editorMax = on; if (on) ws.prefs.dockMax = false; savePrefs(); applyAll(); if (!on) refreshEditor(); }
  function setDockMax(on) { ws.prefs.dockMax = on; if (on) ws.prefs.editorMax = false; savePrefs(); applyAll(); }
  function resetLayout() {
    ws.prefs = Object.assign({}, DEFAULTS);
    try { localStorage.removeItem(KEY); } catch (_) {}
    applyAll();
  }

  function dragGutter(gutter, axis) {
    var box = null;
    function value(event) {
      if (axis === 'x') return (event.clientX - box.left) / box.width * 100;
      return (event.clientY - box.top) / box.height * 100;
    }
    function set(v) {
      if (axis === 'x') ws.prefs.brief = clamp(v, BRIEF_MIN, BRIEF_MAX);
      else { ws.prefs.editor = clamp(v, EDITOR_MIN, EDITOR_MAX); ws.prefs.dockMax = false; ws.prefs.editorMax = false; }
      applyAll();
    }
    gutter.addEventListener('pointerdown', function (event) {
      if (event.button !== 0) return;
      box = (axis === 'x' ? ws.py : ws.main).getBoundingClientRect();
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
    gutter.addEventListener('dblclick', function () {
      if (axis === 'x') ws.prefs.brief = DEFAULTS.brief; else ws.prefs.editor = DEFAULTS.editor;
      savePrefs(); applyAll();
    });
    gutter.addEventListener('keydown', function (event) {
      var step = event.shiftKey ? 10 : 3;
      var current = axis === 'x' ? ws.prefs.brief : ws.prefs.editor;
      var keys = axis === 'x' ? { ArrowLeft: -step, ArrowRight: step } : { ArrowUp: -step, ArrowDown: step };
      if (event.key === 'Home') current = axis === 'x' ? BRIEF_MIN : EDITOR_MIN;
      else if (event.key === 'End') current = axis === 'x' ? BRIEF_MAX : EDITOR_MAX;
      else if (keys[event.key] !== undefined) current += keys[event.key];
      else return;
      event.preventDefault();
      set(current);
      savePrefs();
    });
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

  // ── Focus Mode ──────────────────────────────────────────────────────────────────────────────────────────────
  var focus = { on: false, native: false, button: null };
  function fullscreenElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function canFullscreen() {
    var root = document.documentElement;
    return Boolean((root.requestFullscreen || root.webkitRequestFullscreen) && (document.fullscreenEnabled !== false || document.webkitFullscreenEnabled));
  }

  function syncViewport() {
    var vv = window.visualViewport;
    document.documentElement.style.setProperty('--cp-focus-vh', Math.round(vv ? vv.height : window.innerHeight) + 'px');
  }

  function renderFocus() {
    document.documentElement.classList.toggle('cp-focus', focus.on);
    if (focus.button) {
      focus.button.setAttribute('aria-pressed', String(focus.on));
      setButton(focus.button, focus.on ? 'compress' : 'expand', focus.on ? 'Quitter le mode focus' : 'Mode focus');
    }
    if (focus.on) syncViewport();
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
        if (request && request.catch) request.catch(function () { focus.native = false; }); // immersive CSS mode stays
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
    var b = iconButton('cp-btn-toolbar cp-focus-btn', 'expand', 'Mode focus');
    b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', function () { if (focus.on) exitFocus(); else enterFocus(); });
    toolbar.appendChild(b);
    focus.button = b;
    renderFocus();
  }

  document.addEventListener('fullscreenchange', onFullscreenChange);
  document.addEventListener('webkitfullscreenchange', onFullscreenChange);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', function () { if (focus.on) syncViewport(); });
  window.addEventListener('resize', function () { if (focus.on) syncViewport(); });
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
  // Leaving the page (Turbo keeps <html>) never carries Focus Mode to another page.
  document.addEventListener('turbo:before-visit', function () { exitFocus(); });
  phone.addEventListener ? phone.addEventListener('change', function () { if (ws) applyAll(); }) : phone.addListener(function () { if (ws) applyAll(); });

  function boot() {
    if (!document.querySelector('.cp-page')) { exitFocus(); return; }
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
    enterFocus: enterFocus,
    exitFocus: exitFocus,
    state: function () { return ws ? { challenge: ws.challenge, tab: ws.tab, view: ws.view, prefs: Object.assign({}, ws.prefs), focus: focus.on, nativeFocus: focus.native } : { focus: focus.on }; },
  };
  document.addEventListener('turbo:load', boot);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
