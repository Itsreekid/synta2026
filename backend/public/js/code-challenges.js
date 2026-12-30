// =====================================================
// Code Pratique — « Défis de code » (Learning engine Phase 3C v1)
// Catalogue (?defis=1[&matiere=…]) and one challenge (?defi=<activity>&programme=<programme>) inside the existing Code
// Pratique editor. « Exécuter » keeps the normal engines (Skulpt / Pyodide, interactive input). « Vérifier ma
// solution » runs every test in a fresh, terminable worker (code-challenge-worker.js): scripted input, output cap,
// per-test and total time limits. The browser's result is saved as history only (verification 'browser'): it never
// gives XP, achievements or verified mastery.
// Drafts: each challenge has its own localStorage key; the normal Code Pratique draft is never written in a challenge.
// All activity text is set with textContent.
// =====================================================
(function () {
  if (window.syntaChallenges) { window.syntaChallenges.boot(); return; }

  var WORKER_URL = '/js/code-challenge-worker.js?v=1';
  var COMPARE_URL = '/js/code-output-compare.js?v=1';
  var DRAFT_PREFIX = 'synta:code-pratique:challenge:';
  var LOAD_LIMIT_MS = 15000;   // worker start (engine download/parse), not counted in the test time
  var TOTAL_LIMIT_MS = 30000;  // whole verification; tests after it are reported as not run
  var ALLOWED_IMPORTS = ['math', 'random'];

  var state = { mode: 'off', catalogue: null, subject: null, challenge: null, attempt: null, running: false, lastFailed: false, previousLabel: null };

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }
  function button(className, text, onClick) {
    var node = el('button', className, text);
    node.type = 'button';
    if (onClick) node.addEventListener('click', onClick);
    return node;
  }
  function icon(name) { var i = el('i', 'fas fa-' + name); i.setAttribute('aria-hidden', 'true'); return i; }
  function panel() { return document.getElementById('cc-panel'); }
  function editor() { return typeof pyEditor !== 'undefined' ? pyEditor : null; }
  /** The split workspace (code-workspace.js) when it runs on this page: brief beside the editor, results in a Tests tab. */
  function workspace() { return window.syntaWorkspace && window.syntaWorkspace.mount() ? window.syntaWorkspace : null; }
  function workspaceMode(mode) { var ws = workspace(); if (ws) ws.setChallenge(mode); }
  function badge(text, kind) { var ws = workspace(); if (ws) ws.setTestsBadge(text, kind); }

  function api(method, url, body) {
    return fetch(url, { method: method, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })
      .then(function (response) {
        return response.json().catch(function () { return {}; }).then(function (data) {
          if (!response.ok || data.success === false) { var error = new Error(data.error || 'Erreur réseau'); error.status = response.status; throw error; }
          return data;
        });
      });
  }

  // ── Drafts ──────────────────────────────────────────────────────────────────────────────────────────────────
  function readDraft(id) { try { return localStorage.getItem(DRAFT_PREFIX + id); } catch (_) { return null; } }
  function saveDraft(id, value) {
    state.draftSeen = value; // the last value this tab wrote or took
    try { localStorage.setItem(DRAFT_PREFIX + id, value); window.syntaDraftLost = false; } catch (_) { window.syntaDraftLost = true; }
  }

  /** The open challenge was continued in another tab: its newer program, else null (code-studio.js shows it). */
  function newerDraft() {
    var stored = state.mode === 'challenge' && state.challenge ? readDraft(state.challenge.id) : null;
    return stored !== null && stored !== state.draftSeen ? stored : null;
  }

  /** Called by the editor's change handler: true means « this edit belongs to the challenge, not the normal draft ». */
  function onEditorChange(value) {
    if (state.mode !== 'challenge' || !state.challenge) return false;
    saveDraft(state.challenge.id, value);
    return true;
  }

  function enterEditor(challenge, code) {
    var cm = editor();
    if (!cm) return;
    var label = document.getElementById('python-filename');
    if (state.previousLabel === null && label) state.previousLabel = label.textContent;
    if (label) label.textContent = 'defi.py';
    var notice = document.getElementById('practice-file-notice');
    if (notice) notice.hidden = true;
    cm.setValue(code); // state.mode is already 'challenge': the change handler writes the challenge draft only
    cm.clearHistory();
    cm.setCursor(0, 0);
    cm.refresh();
  }

  function leaveEditor() {
    var cm = editor();
    var wasChallenge = state.mode === 'challenge';
    state.mode = 'off';
    state.challenge = null;
    state.attempt = null;
    toggleVerify(false);
    if (!wasChallenge || !cm) return;
    var label = document.getElementById('python-filename');
    if (label && state.previousLabel !== null) label.textContent = state.previousLabel;
    state.previousLabel = null;
    // The normal draft was never touched while the challenge was open: restore it exactly.
    cm.setValue(typeof readCodeDraft === 'function' ? readCodeDraft('python', typeof CP_FIRST_USE_CODE === 'string' ? CP_FIRST_USE_CODE : '') : '');
    cm.clearHistory();
    cm.refresh();
  }

  function toggleVerify(show) {
    var verify = document.getElementById('cc-verify-btn');
    if (verify) { verify.hidden = !show; verify.disabled = false; }
  }

  // ── URL ─────────────────────────────────────────────────────────────────────────────────────────────────────
  function readUrl() {
    var params = new URLSearchParams(location.search);
    return { defis: params.get('defis') === '1', defi: params.get('defi'), programme: params.get('programme'), matiere: params.get('matiere') };
  }
  function go(params, replace) {
    var query = new URLSearchParams();
    if (new URLSearchParams(location.search).get('plein') === '1') query.set('plein', '1'); // the whole-screen tab stays so
    Object.keys(params).forEach(function (key) { if (params[key]) query.set(key, params[key]); });
    var url = location.pathname + (query.toString() ? '?' + query.toString() : '');
    history[replace ? 'replaceState' : 'pushState']({ syntaChallenges: true }, '', url);
    route();
  }

  function route() {
    var root = panel();
    if (!root || !editor()) return;
    var url = readUrl();
    state.subject = url.matiere || null;
    if (url.defi && url.programme) return openChallenge(url.defi, url.programme);
    if (state.mode === 'challenge') leaveEditor();
    if (url.defis) return showCatalogue();
    state.mode = 'off';
    root.hidden = true;
    root.textContent = '';
    setEntryCurrent(false);
    workspaceMode('off');
  }

  function setEntryCurrent(on) {
    var entry = document.getElementById('cc-entry');
    if (entry) { if (on) entry.setAttribute('aria-current', 'page'); else entry.removeAttribute('aria-current'); }
  }

  // ── Catalogue ───────────────────────────────────────────────────────────────────────────────────────────────
  function loadCatalogue() {
    if (state.catalogue) return Promise.resolve(state.catalogue);
    return api('GET', '/api/learning/challenges').then(function (data) { state.catalogue = data; return data; });
  }

  var STATUS = { passed: 'Tous les tests passent', attempted: 'En cours', 'new': 'Nouveau' };

  function difficulty(level) {
    var box = el('span', 'cc-level');
    box.setAttribute('aria-label', 'Difficulté ' + level + ' sur 5');
    box.title = 'Difficulté ' + level + ' sur 5';
    for (var i = 1; i <= 5; i++) box.appendChild(el('span', i <= level ? 'is-on' : ''));
    return box;
  }

  function showCatalogue() {
    var root = panel();
    state.mode = 'catalogue';
    setEntryCurrent(true);
    root.hidden = false;
    root.className = 'cc-panel cc-panel--catalogue';
    root.textContent = '';
    workspaceMode('catalogue');
    root.appendChild(el('p', 'cc-loading', 'Chargement des défis…'));
    loadCatalogue().then(function (data) {
      if (state.mode !== 'catalogue') return;
      root.textContent = '';
      var head = el('div', 'cc-head');
      var titles = el('div');
      titles.appendChild(el('h2', 'cc-title', 'Défis de code'));
      titles.appendChild(el('p', 'cc-lead', 'Écris un programme complet, puis vérifie-le sur des tests. Les essais sont illimités.'));
      head.appendChild(titles);
      head.appendChild(button('cc-close', '', function () { go({}); })).appendChild(icon('xmark'));
      head.lastChild.setAttribute('aria-label', 'Fermer les défis');
      root.appendChild(head);

      var subjects = data.subjects || [];
      if (state.subject && !subjects.some(function (s) { return s.id === state.subject; })) state.subject = null;
      if (subjects.length > 1) {
        var filters = el('nav', 'cc-subjects');
        filters.setAttribute('aria-label', 'Matières');
        [{ id: null, label: 'Toutes' }].concat(subjects).forEach(function (subject) {
          var link = el('a', 'cc-subject', subject.label);
          link.href = '?defis=1' + (subject.id ? '&matiere=' + encodeURIComponent(subject.id) : '');
          if ((subject.id || null) === state.subject) link.setAttribute('aria-current', 'true');
          link.addEventListener('click', function (event) { event.preventDefault(); go({ defis: '1', matiere: subject.id }); });
          filters.appendChild(link);
        });
        root.appendChild(filters);
      }

      var list = (data.challenges || []).filter(function (c) { return !state.subject || c.subjectIds.indexOf(state.subject) >= 0; });
      if (!list.length) {
        root.appendChild(el('p', 'cc-empty', state.subject ? 'Aucun défi dans cette matière pour le moment.' : 'Aucun défi pour ta classe pour le moment. Reviens bientôt !'));
        return;
      }
      var ul = el('ul', 'cc-list');
      list.forEach(function (challenge) {
        var li = el('li', 'cc-item' + (challenge.locked ? ' is-locked' : '') + ' is-' + challenge.status);
        var main = el('div', 'cc-item-main');
        main.appendChild(el('span', 'cc-item-title', challenge.title));
        var meta = el('span', 'cc-item-meta');
        meta.appendChild(difficulty(challenge.difficulty));
        if (challenge.estimatedSeconds) meta.appendChild(el('span', '', '≈ ' + Math.max(1, Math.round(challenge.estimatedSeconds / 60)) + ' min'));
        main.appendChild(meta);
        li.appendChild(main);
        if (challenge.locked) {
          var lock = el('span', 'cc-status cc-status--locked');
          lock.appendChild(icon('lock'));
          lock.appendChild(document.createTextNode(' Inclus dans une offre Premium'));
          li.appendChild(lock);
        } else {
          li.appendChild(el('span', 'cc-status cc-status--' + challenge.status, STATUS[challenge.status] || ''));
          var open = el('a', 'cc-open', challenge.status === 'new' ? 'Commencer' : 'Reprendre');
          open.href = '?defi=' + encodeURIComponent(challenge.id) + '&programme=' + encodeURIComponent(challenge.programmeId) + (state.subject ? '&matiere=' + encodeURIComponent(state.subject) : '');
          open.setAttribute('aria-label', (challenge.status === 'new' ? 'Commencer ' : 'Reprendre ') + challenge.title);
          open.addEventListener('click', function (event) { event.preventDefault(); go({ defi: challenge.id, programme: challenge.programmeId, matiere: state.subject }); });
          li.appendChild(open);
        }
        ul.appendChild(li);
      });
      root.appendChild(ul);
    }).catch(function (error) {
      if (state.mode !== 'catalogue') return;
      root.textContent = '';
      root.appendChild(el('p', 'cc-error', error.message || 'Les défis ne sont pas disponibles.'));
    });
  }

  // ── One challenge ───────────────────────────────────────────────────────────────────────────────────────────
  function startAttempt(id, programme) {
    return api('POST', '/api/learning/attempts', { activityId: id, programmeId: programme });
  }

  function openChallenge(id, programme) {
    var root = panel();
    if (state.mode === 'challenge' && state.challenge && state.challenge.id === id) return;
    // A direct link boots twice (DOMContentLoaded, then Turbo's first turbo:load): one load per challenge. Without this,
    // the second load opened another attempt and re-rendered the challenge while « Vérifier » was running, which
    // silently abandoned the verification (seen first on phones, where students tap « Vérifier » right away).
    if (state.mode === 'loading' && state.opening === id) return;
    if (state.mode === 'challenge') leaveEditor();
    state.mode = 'loading';
    state.opening = id;
    setEntryCurrent(true);
    root.hidden = false;
    root.className = 'cc-panel cc-panel--challenge';
    root.textContent = '';
    workspaceMode('loading');
    root.appendChild(el('p', 'cc-loading', 'Ouverture du défi…'));
    Promise.all([startAttempt(id, programme), loadCatalogue().catch(function () { return null; })]).then(function (results) {
      if (state.mode !== 'loading' || state.opening !== id) return; // the student went elsewhere meanwhile
      var data = results[0];
      if (!data.activity || data.activity.type !== 'code_challenge') throw new Error('Ce défi n’est pas disponible ici.');
      var listed = results[1] && (results[1].challenges || []).filter(function (c) { return c.id === id; })[0];
      state.challenge = { id: id, programme: programme, title: data.activity.title, view: data.activity.content, difficulty: listed ? listed.difficulty : null };
      state.attempt = { id: data.attemptId, open: true };
      state.lastFailed = false;
      state.mode = 'challenge';
      var draft = readDraft(id);
      enterEditor(state.challenge, draft !== null ? draft : (state.challenge.view.starterCode || ''));
      renderChallenge();
      toggleVerify(true);
    }).catch(function (error) {
      if (state.mode !== 'loading' || state.opening !== id) return;
      state.mode = 'off';
      root.textContent = '';
      root.appendChild(el('p', 'cc-error', error.message || 'Ce défi n’est pas disponible.'));
      root.appendChild(button('cc-link', 'Retour aux défis', function () { go({ defis: '1', matiere: state.subject }); }));
    });
  }

  function ioBlock(label, text) {
    var box = el('div', 'cc-io');
    box.appendChild(el('span', 'cc-io-label', label));
    var pre = el('pre', 'cc-io-text');
    pre.textContent = text === '' ? '(rien)' : text;
    if (text === '') pre.classList.add('is-empty');
    box.appendChild(pre);
    return box;
  }

  function renderChallenge() {
    var root = panel();
    var c = state.challenge;
    root.textContent = '';

    var head = el('div', 'cc-head');
    var back = button('cc-back', '', function () { go({ defis: '1', matiere: state.subject }); });
    back.appendChild(icon('arrow-left'));
    back.appendChild(document.createTextNode(' Défis'));
    head.appendChild(back);
    var titles = el('div', 'cc-head-titles');
    titles.appendChild(el('h2', 'cc-title', c.title));
    if (c.difficulty) titles.appendChild(difficulty(c.difficulty));
    head.appendChild(titles);
    // In the split workspace the editor's own « énoncé » button collapses the brief.
    var toggle = workspace() ? null : button('cc-collapse', 'Masquer l’énoncé', function () {
      var hidden = root.classList.toggle('is-collapsed');
      toggle.textContent = hidden ? 'Afficher l’énoncé' : 'Masquer l’énoncé';
      toggle.setAttribute('aria-expanded', String(!hidden));
    });
    if (toggle) { toggle.setAttribute('aria-expanded', 'true'); head.appendChild(toggle); }
    root.appendChild(head);

    var body = el('div', 'cc-body');
    var brief = el('div', 'cc-brief');
    brief.appendChild(el('p', 'cc-statement', c.view.statement));
    if (c.view.compare === 'numeric') brief.appendChild(el('p', 'cc-note cc-compare-note', 'Tu peux accompagner ton résultat d’un message. Affiche un seul nombre.'));
    var examples = el('div', 'cc-examples');
    c.view.examples.forEach(function (example, index) {
      var card = el('div', 'cc-example');
      card.appendChild(el('span', 'cc-example-title', example.label || 'Exemple ' + (index + 1)));
      card.appendChild(ioBlock('Entrée', example.input));
      card.appendChild(ioBlock('Affichage attendu', example.output));
      examples.appendChild(card);
    });
    brief.appendChild(examples);
    if (c.view.hints && c.view.hints.length) {
      var hints = el('details', 'cc-hints');
      hints.appendChild(el('summary', '', c.view.hints.length > 1 ? 'Voir les indices' : 'Voir un indice'));
      var ul = el('ul');
      c.view.hints.forEach(function (hint) { ul.appendChild(el('li', '', hint)); });
      hints.appendChild(ul);
      brief.appendChild(hints);
    }
    var tools = el('div', 'cc-tools');
    tools.appendChild(button('cc-link', 'Recommencer depuis le début', resetCode));
    brief.appendChild(tools);
    body.appendChild(brief);

    var results = el('section', 'cc-results');
    results.id = 'cc-results';
    results.setAttribute('aria-live', 'polite');
    results.setAttribute('aria-label', 'Résultats de la vérification');
    renderIdleResults(results);
    var host = workspace() && window.syntaWorkspace.testsHost();
    if (host) { host.textContent = ''; host.appendChild(results); } else body.appendChild(results);
    root.appendChild(body);
  }

  function testPips(count, outcomes) {
    var pips = el('ol', 'cc-pips');
    pips.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < count; i++) {
      var outcome = outcomes && outcomes[i];
      pips.appendChild(el('li', outcome ? (outcome.passed ? 'is-pass' : outcome.status === 'skipped' ? 'is-skip' : 'is-fail') : outcomes && i === outcomes.length ? 'is-running' : ''));
    }
    return pips;
  }

  function renderIdleResults(results) {
    var c = state.challenge;
    results.textContent = '';
    results.appendChild(testPips(c.view.tests.length, null));
    results.appendChild(el('p', 'cc-results-title', c.view.tests.length + ' tests t’attendent'));
    badge(String(c.view.tests.length));
    results.appendChild(el('p', 'cc-note', 'Teste librement avec « Exécuter », puis clique sur « Vérifier ma solution ». Chaque test donne des entrées à ton programme et compare ce qu’il affiche.'));
    results.appendChild(browserNote());
  }

  function browserNote() {
    var note = el('p', 'cc-browser-note');
    note.appendChild(icon('circle-info'));
    note.appendChild(document.createTextNode(' Vérifié dans ton navigateur : ce résultat t’aide à progresser, il ne rapporte pas d’XP.'));
    return note;
  }

  function resetCode() {
    var c = state.challenge;
    var cm = editor();
    if (!c || !cm) return;
    if (cm.getValue() !== (c.view.starterCode || '') && !window.confirm('Remplacer ton code par le code de départ ? Ton travail sur ce défi sera effacé.')) return;
    cm.setValue(c.view.starterCode || '');
    cm.focus();
  }

  // ── Verification ────────────────────────────────────────────────────────────────────────────────────────────
  // Output comparison (evaluation.compare) lives in one shared module, also used by the server's authoring checks.
  var comparer = null;
  function loadComparer() {
    if (!comparer) comparer = import(COMPARE_URL).catch(function (error) { comparer = null; throw error; });
    return comparer;
  }

  /** Features the verification engine cannot run, explained before anything starts. */
  function unsupported(code) {
    var lines = code.split('\n');
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (/^\s*match\s+[^=]+:\s*(#.*)?$/.test(line)) {
        return 'Ligne ' + (i + 1) + ' : « match / case » n’est pas encore pris en charge par la vérification. Écris la même logique avec if / elif / else, ou essaie ton code avec « Exécuter ».';
      }
      var found = /^\s*(?:import\s+([A-Za-z_][\w.]*)|from\s+([A-Za-z_][\w.]*)\s+import)/.exec(line);
      if (found) {
        var module = (found[1] || found[2]).split('.')[0];
        if (ALLOWED_IMPORTS.indexOf(module) < 0) {
          return 'Ligne ' + (i + 1) + ' : la vérification utilise le Python de base (avec math et random). « ' + module + ' » n’y est pas disponible : essaie ce code avec « Exécuter », et résous le défi sans cette bibliothèque.';
        }
      }
    }
    return null;
  }

  /** One test in a fresh worker. Never rejects. */
  function runTest(code, input, limitMs, deadline) {
    return new Promise(function (resolve) {
      var worker;
      try { worker = new Worker(WORKER_URL); } catch (_) { resolve({ status: 'unavailable' }); return; }
      var runId = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2);
      var timer = null;
      var settled = false;
      var started = false;
      function finish(result) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        worker.terminate();
        resolve(result);
      }
      timer = setTimeout(function () { finish({ status: 'unavailable' }); }, Math.min(LOAD_LIMIT_MS, Math.max(1, deadline - Date.now())));
      worker.onerror = function (event) { if (event && event.preventDefault) event.preventDefault(); finish({ status: 'unavailable' }); };
      worker.onmessage = function (event) {
        if (event.target !== worker) return;
        var data = event.data || {};
        if (data.type === 'ready' && !started) {
          started = true;
          clearTimeout(timer);
          var budget = Math.min(limitMs, Math.max(0, deadline - Date.now()));
          if (budget <= 0) { finish({ status: 'skipped' }); return; }
          timer = setTimeout(function () { finish({ status: budget < limitMs ? 'skipped' : 'timeout' }); }, budget);
          worker.postMessage({ type: 'run', runId: runId, code: code, input: input });
          return;
        }
        if (data.runId !== runId) return; // only answers to this program count
        if (data.type === 'overflow') finish({ status: 'overflow' });
        else if (data.type === 'done') finish({ status: data.error ? 'error' : 'ok', output: String(data.output || ''), error: data.error || null, missingInput: Boolean(data.missingInput) });
      };
    });
  }

  function verify() {
    var c = state.challenge;
    var cm = editor();
    if (!c || !cm || state.running) return;
    var code = cm.getValue();
    var results = document.getElementById('cc-results');
    if (!code.trim()) { showMessage(results, 'Écris ton programme avant de le vérifier.'); return; }
    var blocked = unsupported(code);
    if (blocked) { showMessage(results, blocked); return; }
    state.running = true;
    var verifyButton = document.getElementById('cc-verify-btn');
    if (verifyButton) verifyButton.disabled = true;
    var tests = c.view.tests;
    var limit = c.view.timeLimitMs || 2000;
    var deadline = Date.now() + TOTAL_LIMIT_MS;
    var outcomes = [];
    var ensureAttempt = state.attempt && state.attempt.open ? Promise.resolve() : startAttempt(c.id, c.programme).then(function (data) { state.attempt = { id: data.attemptId, open: true }; });
    showProgress(results, tests.length, outcomes);
    revealResultsOnMobile(results);

    var compareOutput = null;
    var chain = loadComparer().then(function (module) { compareOutput = module.compareOutput; }, function () { compareOutput = null; });
    tests.forEach(function (test, index) {
      chain = chain.then(function () {
        if (state.challenge !== c) return;
        // Without the comparison module nothing can be judged: report it like a verifier that did not start.
        var pending = compareOutput ? runTest(code, test.input, limit, deadline) : Promise.resolve({ status: 'unavailable' });
        return pending.then(function (run) {
          var verdict = run.status === 'ok' ? compareOutput(c.view.compare, test.output, run.output) : { passed: false, reason: null };
          outcomes.push({ index: index, test: test, run: run, passed: verdict.passed, reason: verdict.reason, status: run.status });
          showProgress(results, tests.length, outcomes);
        });
      });
    });
    chain.then(function () {
      if (state.challenge !== c) return null;
      var allPassed = outcomes.length === tests.length && outcomes.every(function (o) { return o.passed; });
      var response = { code: code, results: outcomes.map(function (o) { return { passed: o.passed }; }) };
      var unavailable = outcomes.some(function (o) { return o.status === 'unavailable'; });
      var save = unavailable ? Promise.resolve(null) : ensureAttempt.then(function () {
        return api('POST', '/api/learning/attempts/' + encodeURIComponent(state.attempt.id) + '/submit', { response: response });
      }).then(function (data) {
        state.attempt.open = false; state.catalogue = null;
        // Phase 3D: a passed challenge may unlock the personal « Premier code » (header summary + celebration). No XP.
        if (data && data.isCorrect && window.SyntaXP) window.SyntaXP.refresh({ fromAction: true });
        return data;
      }, function () { return { failed: true }; });
      return save.then(function (saved) {
        showFinal(results, outcomes, allPassed, saved, unavailable);
        if (window.SyntaSound && !unavailable) window.SyntaSound.play(allPassed ? 'answer-correct' : 'answer-incorrect');
      });
    }).then(function () {
      state.running = false;
      if (verifyButton) verifyButton.disabled = false;
    });
  }

  function showMessage(results, text) {
    if (!results) return;
    var box = el('p', 'cc-blocked', text);
    box.setAttribute('role', 'alert');
    var old = results.querySelector('.cc-blocked');
    if (old) old.remove();
    results.insertBefore(box, results.firstChild);
    revealResultsOnMobile(results);
  }

  function revealResultsOnMobile(results) {
    var ws = workspace();
    if (ws) { ws.showTab('tests'); return; } // the Tests tab (Résultats view on a phone)
    if (window.matchMedia && window.matchMedia('(max-width: 768px)').matches && results.scrollIntoView) results.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function showProgress(results, count, outcomes) {
    results.textContent = '';
    results.appendChild(testPips(count, outcomes));
    results.appendChild(el('p', 'cc-results-title', outcomes.length < count ? 'Vérification : test ' + (outcomes.length + 1) + ' sur ' + count + '…' : 'Vérification terminée'));
    badge(outcomes.length + '/' + count);
  }

  var STATUS_TEXT = {
    timeout: function (limit) { return 'Temps dépassé (' + (limit / 1000) + ' s) : ton programme ne s’arrête pas. Vérifie la condition de ta boucle.'; },
    overflow: function () { return 'Trop de texte affiché : le programme a été arrêté. Un print est peut-être dans une boucle infinie.'; },
    skipped: function () { return 'Non exécuté : la vérification a dépassé son temps total.'; },
    unavailable: function () { return 'Le vérificateur n’a pas pu démarrer. Vérifie ta connexion puis réessaie.'; },
  };

  // Why an output that ran fine does not match, per comparison mode (reasons from code-output-compare.js).
  var MISMATCH_TEXT = {
    different: 'L’affichage est différent. Compare ligne par ligne (les espaces en fin de ligne sont ignorés).',
    words: 'L’affichage est différent : compare les mots et leur ordre (les espaces entre les mots sont libres).',
    'no-number': 'Aucun nombre trouvé dans l’affichage : affiche ton résultat.',
    'several-numbers': 'Plusieurs nombres affichés : n’affiche qu’un seul nombre, ton résultat.',
    'malformed-number': 'Un nombre est mal écrit ou collé à des lettres : sépare ton résultat du texte par un espace.',
    'wrong-number': 'Le nombre affiché n’est pas le bon résultat.',
  };

  function showFinal(results, outcomes, allPassed, saved, unavailable) {
    var c = state.challenge;
    var total = c.view.tests.length;
    var passed = outcomes.filter(function (o) { return o.passed; }).length;
    results.textContent = '';
    results.classList.toggle('is-success', allPassed);
    results.appendChild(testPips(total, outcomes));
    var title = allPassed ? 'Bravo, tous les tests passent !' : passed + ' test' + (passed > 1 ? 's' : '') + ' sur ' + total + ' réussi' + (passed > 1 ? 's' : '');
    results.appendChild(el('p', 'cc-results-title', title));
    badge(passed + '/' + total, allPassed ? 'pass' : 'fail');
    if (unavailable) results.appendChild(el('p', 'cc-error', STATUS_TEXT.unavailable()));
    else if (saved && saved.failed) results.appendChild(el('p', 'cc-note', 'Résultat non enregistré (connexion). Tu peux relancer la vérification.'));

    var list = el('ol', 'cc-test-list');
    outcomes.forEach(function (o) {
      var item = el('li', 'cc-test ' + (o.passed ? 'is-pass' : 'is-fail'));
      var details = el('details');
      if (!o.passed && !list.querySelector('details[open]')) details.open = true;
      var summary = el('summary');
      summary.appendChild(icon(o.passed ? 'check' : 'xmark'));
      summary.appendChild(document.createTextNode(' ' + (o.test.label || 'Test ' + (o.index + 1)) + (o.passed ? ' réussi' : ' échoué')));
      details.appendChild(summary);
      var grid = el('div', 'cc-test-grid');
      grid.appendChild(ioBlock('Entrée', o.test.input));
      grid.appendChild(ioBlock('Attendu', o.test.output));
      if (o.status === 'ok' || o.status === 'error') grid.appendChild(ioBlock('Obtenu', o.run.output));
      details.appendChild(grid);
      var explain = null;
      if (o.status === 'error') {
        var err = o.run.error || {};
        explain = o.run.missingInput
          ? 'Ton programme lit plus d’entrées que ce test n’en donne (input() de trop ?).'
          : (err.name || 'Erreur') + (err.line ? ' ligne ' + err.line : '') + ' : ' + (err.message || '');
      } else if (STATUS_TEXT[o.status]) {
        explain = STATUS_TEXT[o.status](c.view.timeLimitMs || 2000);
      } else if (!o.passed) {
        explain = (c.view.compare === 'whitespace' && o.reason === 'different' ? MISMATCH_TEXT.words : MISMATCH_TEXT[o.reason]) || MISMATCH_TEXT.different;
      }
      if (explain) details.appendChild(el('p', 'cc-test-why', explain));
      item.appendChild(details);
      list.appendChild(item);
    });
    results.appendChild(list);

    var correction = saved && !saved.failed ? saved.correction : null;
    if (correction) {
      if (allPassed) results.appendChild(correctionBox(correction, 'Correction proposée'));
      else {
        state.lastFailed = true;
        var show = button('cc-link', 'Voir la correction', function () { show.replaceWith(correctionBox(correction, 'Correction')); });
        results.appendChild(show);
      }
    }
    results.appendChild(browserNote());
  }

  function correctionBox(correction, title) {
    var box = el('div', 'cc-correction');
    box.appendChild(el('p', 'cc-correction-title', title));
    if (correction.explanation) box.appendChild(el('p', '', correction.explanation));
    if (correction.referenceCode) {
      var pre = el('pre', 'cc-io-text');
      pre.textContent = correction.referenceCode;
      box.appendChild(pre);
    }
    return box;
  }

  // ── Boot ────────────────────────────────────────────────────────────────────────────────────────────────────
  function boot() {
    var root = panel();
    if (!root || !editor()) return;
    if (!root.dataset.ccMounted) {
      // A new page visit (Turbo) brings a fresh panel and editor: forget the previous visit's challenge.
      root.dataset.ccMounted = '1';
      state.mode = 'off'; state.challenge = null; state.attempt = null; state.previousLabel = null; state.running = false;
    }
    var entry = document.getElementById('cc-entry');
    if (entry && !entry.dataset.ccBound) {
      entry.dataset.ccBound = '1';
      entry.addEventListener('click', function (event) { event.preventDefault(); go({ defis: '1', matiere: readUrl().matiere }); });
    }
    var verifyButton = document.getElementById('cc-verify-btn');
    if (verifyButton && !verifyButton.dataset.ccBound) { verifyButton.dataset.ccBound = '1'; verifyButton.addEventListener('click', verify); }
    route();
  }

  window.addEventListener('popstate', function () { if (panel()) route(); });
  document.addEventListener('turbo:load', boot);
  window.syntaChallenges = { boot: boot, onEditorChange: onEditorChange, newerDraft: newerDraft, leave: function () { if (state.mode === 'challenge') { leaveEditor(); go({}, true); } } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
