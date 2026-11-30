// =====================================================
// CAMARADES PAGE (/app/camarades) — lists, discovery, profile sheet and the connection workflow.
// Loaded only while the social feature is enabled for this student. Every decision is taken by the server
// (/api/social/*, relationship state machine): the page disables a card while its request runs, then renders
// the state the server returns; on any refusal it reloads the affected list instead of guessing.
// Avatars always render through window.SyntaAvatar (/js/avatar.js).
// =====================================================
(function () {
  'use strict';
  var app = document.getElementById('camarades-app');
  if (!app || app.dataset.ready) return;
  app.dataset.ready = '1';

  var $ = function (selector, scope) { return (scope || app).querySelector(selector); };
  var $$ = function (selector, scope) { return Array.prototype.slice.call((scope || app).querySelectorAll(selector)); };
  var toastTimer = null;
  function toast(text, kind) {
    var box = $('[data-toast]');
    box.textContent = text;
    box.className = 'cam-toast' + (kind === 'error' ? ' is-error' : '');
    box.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { box.hidden = true; }, 4500);
  }

  // Not opted in yet: the shared onboarding runs here; once activated, reload into the full page.
  if (app.dataset.activated !== 'true') {
    document.addEventListener('synta:camarades-activated', function (event) {
      event.preventDefault();
      toast('Ton profil Camarades est activé.');
      window.location.replace('/app/camarades?tab=decouvrir');
    });
    return;
  }

  // ── API ──────────────────────────────────────────────────────────────────
  function api(method, path, body) {
    var options = { method: method, credentials: 'include', headers: { Accept: 'application/json' } };
    if (body !== undefined) { options.headers['Content-Type'] = 'application/json'; options.body = JSON.stringify(body); }
    return fetch(path, options).then(function (response) {
      return response.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
        return { ok: response.ok, status: response.status, body: data || {} };
      });
    }, function () { return { ok: false, status: 0, body: { error: 'Connexion impossible. Vérifie ta connexion et réessaie.' } }; });
  }
  function messageOf(result, fallback) {
    if (result.status === 429) return result.body.error || 'Trop d’actions en peu de temps. Patiente un peu.';
    return result.body.error || fallback || 'Une erreur est survenue. Réessaie.';
  }
  // The feature was switched off while the page was open: leave quietly.
  function featureGone(result) {
    if (result.status === 404 && !(result.body && result.body.code)) { window.location.replace('/dashboard'); return true; }
    return false;
  }

  // ── Presentation helpers ────────────────────────────────────────────────
  var PRESENCE = { online: 'Actif récemment', recent: 'Actif dans les dernières 24 h' };
  var STATE_LABEL = { connected: 'Camarade', outgoing: 'Demande envoyée', incoming: 'Te demande en camarade' };
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }
  function button(label, className, action, extra) {
    var node = el('button', 'sa-btn ' + className, label);
    node.type = 'button';
    node.dataset.action = action;
    if (extra) Object.keys(extra).forEach(function (key) { node.setAttribute(key, extra[key]); });
    return node;
  }
  function meta(student) {
    var wrap = el('span', 'cam-card__meta');
    // « Bac Informatique », « 2ème Informatique »; the year alone keeps « année ».
    var academic = student.academic ? (student.academic.branchLabel && student.academic.classLabel
      ? student.academic.classLabel.replace(' année', '') + ' ' + student.academic.branchLabel
      : student.academic.classLabel || student.academic.branchLabel || '') : '';
    if (academic) wrap.append(el('span', 'cam-chip', academic));
    if (student.presence && PRESENCE[student.presence.state]) {
      var presence = el('span', 'cam-presence cam-presence--' + student.presence.state);
      presence.append(el('span', 'cam-presence__dot'), el('span', null, PRESENCE[student.presence.state]));
      presence.title = 'Indication approximative, pas en temps réel';
      wrap.append(presence);
    }
    return wrap;
  }
  function actionsFor(student, compact) {
    var row = el('div', 'cam-card__actions');
    var state = student.relationship.state;
    var name = student.displayName;
    if (state === 'none') row.append(button('Ajouter', 'sa-btn--primary', 'send', { 'aria-label': 'Ajouter ' + name + ' comme camarade' }));
    if (state === 'incoming') {
      row.append(button('Accepter', 'sa-btn--primary', 'accept', { 'aria-label': 'Accepter la demande de ' + name }));
      row.append(button('Refuser', 'sa-btn--secondary', 'decline', { 'aria-label': 'Refuser la demande de ' + name }));
    }
    if (state === 'outgoing') {
      row.append(el('span', 'cam-state cam-state--pending', 'Demande envoyée'));
      row.append(button('Annuler', 'sa-btn--secondary', 'cancel', { 'aria-label': 'Annuler la demande envoyée à ' + name }));
    }
    if (state === 'connected') {
      row.append(el('span', 'cam-state cam-state--connected', 'Camarade'));
      if (!compact) row.append(button('Retirer', 'sa-btn--secondary', 'remove', { 'aria-label': 'Retirer ' + name + ' de mes camarades' }));
    }
    var more = button('', 'sa-btn--secondary cam-more', 'menu', { 'aria-label': 'Plus d’options pour ' + name, 'aria-haspopup': 'true', 'aria-expanded': 'false' });
    more.innerHTML = '<span class="cam-more__dots" aria-hidden="true">⋯</span>';
    row.append(more);
    return row;
  }
  function card(student) {
    var node = el('article', 'cam-card');
    node.dataset.id = student.id;
    node.dataset.state = student.relationship.state;
    var open = el('button', 'cam-card__identity');
    open.type = 'button';
    open.dataset.action = 'profile';
    open.setAttribute('aria-label', 'Voir le profil de ' + student.displayName + ' (@' + student.username + ')');
    var text = el('span', 'cam-card__text');
    text.append(el('strong', 'cam-card__name', student.displayName), el('span', 'cam-card__username', '@' + student.username));
    open.append(window.SyntaAvatar.create(student.avatar, { size: 'md' }), text);
    node.append(open, meta(student), actionsFor(student, false));
    return node;
  }

  // ── Lists ────────────────────────────────────────────────────────────────
  var LISTS = {
    mes: { path: '/api/social/connections', empty: ['Pas encore de camarades', 'Découvre les élèves de ton niveau qui suivent les mêmes cours que toi.', 'decouvrir'] },
    decouvrir: { path: '/api/social/discover', empty: ['Aucun élève à découvrir pour le moment', 'Les élèves de ton niveau qui partagent un cours avec toi apparaîtront ici dès qu’ils activent Camarades.'] },
    recues: { path: '/api/social/requests/incoming', empty: ['Aucune invitation reçue', 'Quand un élève t’ajoute, sa demande apparaît ici.'] },
    envoyees: { path: '/api/social/requests/outgoing', empty: ['Aucune invitation envoyée', 'Ajoute des camarades depuis l’onglet Découvrir.', 'decouvrir'] },
  };
  var lists = {};
  Object.keys(LISTS).forEach(function (key) { lists[key] = { items: [], cursor: null, loaded: false, loading: false, stale: false, q: '', ticket: 0 }; });
  var busy = new Set();

  function container(key) { return $('[data-list="' + key + '"]'); }
  function skeleton(key) {
    var box = container(key);
    box.setAttribute('aria-busy', 'true');
    box.innerHTML = '';
    for (var i = 0; i < 3; i++) {
      var sk = el('div', 'cam-card cam-card--skeleton');
      sk.innerHTML = '<span class="sa-skeleton cam-sk-avatar"></span><span class="cam-sk-lines"><span class="sa-skeleton"></span><span class="sa-skeleton"></span></span>';
      box.append(sk);
    }
  }
  function render(key) {
    var list = lists[key];
    var box = container(key);
    box.removeAttribute('aria-busy');
    box.innerHTML = '';
    if (!list.items.length) {
      var config = LISTS[key].empty;
      var empty = el('div', 'sa-empty cam-empty');
      empty.append(el('span', 'cam-empty__art'), el('p', 'sa-empty__title', key === 'decouvrir' && list.q ? 'Aucun résultat pour « ' + list.q + ' »' : config[0]),
        el('p', 'cam-hint', key === 'decouvrir' && list.q ? 'Vérifie l’orthographe ou essaie le @pseudo.' : config[1]));
      empty.querySelector('.cam-empty__art').innerHTML = '<i class="fas fa-user-astronaut" aria-hidden="true"></i>';
      if (config[2]) empty.append(button('Découvrir des camarades', 'sa-btn--primary', 'goto', { 'data-tab-target': config[2] }));
      box.append(empty);
    } else {
      var grid = el('div', 'cam-grid');
      list.items.forEach(function (student) { grid.append(card(student)); });
      box.append(grid);
    }
    if (list.cursor) box.append(button('Voir plus', 'sa-btn--secondary cam-load-more', 'more'));
    if (key === 'recues') updateIncomingCount();
  }
  function renderError(key, result) {
    var box = container(key);
    box.removeAttribute('aria-busy');
    box.innerHTML = '';
    var alert = el('div', 'sa-alert sa-alert--danger cam-error-box');
    alert.setAttribute('role', 'alert');
    alert.append(el('span', null, messageOf(result, 'Impossible de charger cette liste.')));
    box.append(alert, button('Réessayer', 'sa-btn--secondary', 'retry'));
  }
  function load(key, append) {
    var list = lists[key];
    var ticket = ++list.ticket;
    if (!append) { list.items = []; list.cursor = null; skeleton(key); }
    list.loading = true;
    var params = new URLSearchParams();
    if (append && list.cursor) params.set('cursor', list.cursor);
    if (key === 'decouvrir' && list.q) params.set('q', list.q);
    var query = params.toString();
    return api('GET', LISTS[key].path + (query ? '?' + query : '')).then(function (result) {
      if (ticket !== list.ticket) return; // a newer search or reload superseded this one
      list.loading = false;
      if (featureGone(result)) return;
      if (!result.ok) { renderError(key, result); return; }
      var seen = new Set(list.items.map(function (item) { return item.id; }));
      (result.body.items || []).forEach(function (item) { if (!seen.has(item.id)) list.items.push(item); });
      list.cursor = result.body.nextCursor || null;
      list.loaded = true;
      list.stale = false;
      render(key);
    });
  }
  function updateIncomingCount() {
    var badge = $('[data-count="recues"]');
    var list = lists.recues;
    if (!list.loaded) return;
    var count = list.items.length;
    badge.hidden = count === 0;
    badge.textContent = list.cursor ? count + '+' : String(count);
    badge.setAttribute('aria-label', count + (list.cursor ? ' ou plus' : '') + ' invitation(s) reçue(s)');
  }

  // ── Tabs ─────────────────────────────────────────────────────────────────
  var current = null;
  function selectTab(key, focus) {
    if (!LISTS[key]) key = 'mes';
    current = key;
    $$('[data-tab]').forEach(function (tab) {
      var active = tab.dataset.tab === key;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      tab.classList.toggle('is-active', active);
      if (active && focus) tab.focus();
    });
    $$('[data-panel]').forEach(function (panel) { panel.hidden = panel.dataset.panel !== key; });
    var url = new URL(window.location.href);
    url.searchParams.set('tab', key);
    history.replaceState(history.state, '', url.pathname + url.search);
    var list = lists[key];
    if (!list.loaded || list.stale) load(key);
  }
  $$('[data-tab]').forEach(function (tab) {
    tab.addEventListener('click', function () { selectTab(tab.dataset.tab); });
    tab.addEventListener('keydown', function (event) {
      var tabs = $$('[data-tab]');
      var index = tabs.indexOf(tab);
      var next = event.key === 'ArrowRight' ? index + 1 : event.key === 'ArrowLeft' ? index - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : null;
      if (next === null) return;
      event.preventDefault();
      selectTab(tabs[(next + tabs.length) % tabs.length].dataset.tab, true);
    });
  });

  // ── Search (bounded server-side: 2–30 characters, rate-limited) ──────────
  var searchTimer = null;
  var searchInput = $('#cam-search-input');
  function runSearch() {
    var value = searchInput.value.trim();
    if (value && Array.from(value.replace(/^@/, '')).length < 2) return;
    if (value === lists.decouvrir.q && lists.decouvrir.loaded) return;
    lists.decouvrir.q = value;
    load('decouvrir');
  }
  searchInput.addEventListener('input', function () { clearTimeout(searchTimer); searchTimer = setTimeout(runSearch, 400); });
  $('[data-search]').addEventListener('submit', function (event) { event.preventDefault(); clearTimeout(searchTimer); runSearch(); });

  // ── Connection workflow (server-authoritative) ───────────────────────────
  function findStudent(id) {
    for (var key in lists) {
      var found = lists[key].items.find(function (item) { return item.id === id; });
      if (found) return found;
    }
    return sheetStudent && sheetStudent.id === id ? sheetStudent : null;
  }
  function setCardsBusy(id, value) {
    $$('.cam-card[data-id="' + id + '"] button, [data-sheet-body][data-id="' + id + '"] button').forEach(function (node) {
      if (node.dataset.action !== 'profile') node.disabled = value;
    });
    $$('.cam-card[data-id="' + id + '"]').forEach(function (node) { node.classList.toggle('is-busy', value); });
  }
  function removeEverywhere(id) {
    Object.keys(lists).forEach(function (key) {
      var before = lists[key].items.length;
      lists[key].items = lists[key].items.filter(function (item) { return item.id !== id; });
      if (lists[key].items.length !== before && lists[key].loaded) render(key);
    });
  }
  /** Applies the server's relationship state to every place the student appears. */
  function applyState(id, state) {
    var student = findStudent(id);
    if (student) student.relationship = { state: state };
    lists.recues.items = lists.recues.items.filter(function (item) { return item.id !== id || state === 'incoming'; });
    lists.envoyees.items = lists.envoyees.items.filter(function (item) { return item.id !== id || state === 'outgoing'; });
    lists.mes.items = lists.mes.items.filter(function (item) { return item.id !== id || state === 'connected'; });
    lists.decouvrir.items.forEach(function (item) { if (item.id === id) item.relationship = { state: state }; });
    // Lists that gain this student are refreshed from the server the next time they are shown.
    if (state === 'connected') lists.mes.stale = true;
    if (state === 'outgoing') lists.envoyees.stale = true;
    Object.keys(lists).forEach(function (key) { if (lists[key].loaded) render(key); });
    if (sheetStudent && sheetStudent.id === id) { sheetStudent.relationship = { state: state }; renderSheet(sheetStudent); }
  }
  /** After a refusal, the server's view wins: reload what may be outdated. */
  function resync() {
    Object.keys(lists).forEach(function (key) { lists[key].stale = true; });
    load(current);
    if (current !== 'recues') load('recues');
  }
  var ENDPOINT = {
    send: function (id) { return ['POST', '/api/social/connections', { targetId: id }]; },
    accept: function (id) { return ['POST', '/api/social/connections/' + id + '/accept']; },
    decline: function (id) { return ['POST', '/api/social/connections/' + id + '/decline']; },
    cancel: function (id) { return ['DELETE', '/api/social/connections/' + id]; },
    remove: function (id) { return ['DELETE', '/api/social/connections/' + id]; },
  };
  var SUCCESS = {
    send: function (state, name) { return state === 'connected' ? name + ' et toi êtes maintenant camarades.' : 'Demande envoyée à ' + name + '.'; },
    accept: function (state, name) { return name + ' et toi êtes maintenant camarades.'; },
    decline: function () { return 'Demande refusée. L’élève n’est pas prévenu.'; },
    cancel: function () { return 'Demande annulée.'; },
    remove: function (state, name) { return name + ' ne fait plus partie de tes camarades.'; },
  };
  function relationshipAction(action, id) {
    if (busy.has(id)) return; // one request per student at a time (no double submission)
    var student = findStudent(id);
    var name = student ? student.displayName : 'Cet élève';
    busy.add(id);
    setCardsBusy(id, true);
    var call = ENDPOINT[action](encodeURIComponent(id));
    api(call[0], call[1], call[2]).then(function (result) {
      busy.delete(id);
      setCardsBusy(id, false);
      if (featureGone(result)) return;
      if (!result.ok) {
        toast(messageOf(result), 'error');
        if (result.status === 404) removeEverywhere(id);
        resync();
        return;
      }
      applyState(id, result.body.state);
      toast(result.body.changed === false && action === 'send' && result.body.state === 'outgoing' ? 'Demande déjà envoyée.' : SUCCESS[action](result.body.state, name));
      if (action === 'accept' || action === 'decline' || (action === 'send' && result.body.state === 'connected')) {
        if (typeof window.updateNotificationBadge === 'function') window.updateNotificationBadge();
      }
    });
  }

  // ── Confirmation, block, report ──────────────────────────────────────────
  var confirmPending = null;
  function confirmDialog(title, text, okLabel) {
    var dialog = $('[data-confirm]');
    $('[data-confirm-title]').textContent = title;
    $('[data-confirm-text]').textContent = text;
    $('[data-confirm-ok]').textContent = okLabel;
    // A previous confirmation that is still waiting for its (queued) close event was answered « Annuler »:
    // settle it now so it can never be confirmed by this new dialog.
    if (confirmPending) {
      dialog.removeEventListener('close', confirmPending.listener);
      confirmPending.resolve(false);
      confirmPending = null;
    }
    return new Promise(function (resolve) {
      if (typeof dialog.showModal !== 'function') { resolve(window.confirm(text)); return; }
      var entry = { resolve: resolve };
      entry.listener = function () {
        if (dialog.open) return; // stale close event of an earlier dialog
        dialog.removeEventListener('close', entry.listener);
        if (confirmPending === entry) confirmPending = null;
        resolve(dialog.returnValue === 'confirm');
      };
      confirmPending = entry;
      dialog.returnValue = '';
      dialog.addEventListener('close', entry.listener);
      dialog.showModal();
    });
  }
  function removeConnection(id) {
    var student = findStudent(id);
    var name = student ? student.displayName : 'cet élève';
    confirmDialog('Retirer ' + name + ' ?', name + ' ne sera plus dans tes camarades. Il ou elle n’est pas prévenu(e).', 'Retirer')
      .then(function (ok) { if (ok) relationshipAction('remove', id); });
  }
  function block(id) {
    var student = findStudent(id);
    var name = student ? student.displayName : 'cet élève';
    confirmDialog('Bloquer ' + name + ' ?', 'Vous ne pourrez plus vous trouver ni vous envoyer de demande, et votre lien de camarades est supprimé. ' + name + ' n’est pas prévenu(e). Tu peux débloquer depuis ton profil.', 'Bloquer')
      .then(function (ok) {
        if (!ok || busy.has(id)) return;
        busy.add(id);
        setCardsBusy(id, true);
        api('POST', '/api/social/blocks', { targetId: id }).then(function (result) {
          busy.delete(id);
          setCardsBusy(id, false);
          if (featureGone(result)) return;
          if (!result.ok) { toast(messageOf(result), 'error'); return; }
          closeSheet();
          removeEverywhere(id);
          toast(name + ' est bloqué(e).');
          if (typeof window.updateNotificationBadge === 'function') window.updateNotificationBadge();
        });
      });
  }
  var reportTarget = null;
  function openReport(id) {
    var student = findStudent(id);
    reportTarget = id;
    var dialog = $('[data-report]');
    var form = $('[data-report-form]');
    form.reset();
    $('[data-report-error]').hidden = true;
    $('[data-report-name]').textContent = student ? student.displayName : 'cet élève';
    closeSheet();
    if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
  }
  $('[data-report-cancel]').addEventListener('click', function () { $('[data-report]').close(); });
  $('[data-report-form]').addEventListener('submit', function (event) {
    event.preventDefault();
    var form = event.currentTarget;
    var error = $('[data-report-error]');
    var reason = form.querySelector('input[name="reason"]:checked');
    if (!reason) { error.textContent = 'Choisis un motif.'; error.hidden = false; form.querySelector('input[name="reason"]').focus(); return; }
    var submit = $('[data-report-submit]');
    if (submit.disabled) return;
    submit.disabled = true;
    var details = form.elements.details.value.trim();
    var alsoBlock = form.elements.block.checked;
    api('POST', '/api/social/reports', { targetId: reportTarget, reason: reason.value, details: details || null, block: alsoBlock }).then(function (result) {
      submit.disabled = false;
      if (featureGone(result)) return;
      if (!result.ok) { error.textContent = messageOf(result); error.hidden = false; return; }
      $('[data-report]').close();
      if (alsoBlock) removeEverywhere(reportTarget);
      toast('Merci. L’équipe Synta va examiner ton signalement.');
    });
  });

  // ── Profile sheet ────────────────────────────────────────────────────────
  var sheetStudent = null;
  var menuOpen = null;
  function renderSheet(student) {
    var body = $('[data-sheet-body]');
    body.dataset.id = student.id;
    body.innerHTML = '';
    var close = button('', 'cam-sheet__close', 'close-sheet', { 'aria-label': 'Fermer' });
    close.innerHTML = '<span aria-hidden="true">×</span>';
    var head = el('div', 'cam-sheet__head');
    var title = el('h2', 'cam-sheet__name', student.displayName);
    title.id = 'cam-sheet-name';
    head.append(window.SyntaAvatar.create(student.avatar, { size: 'lg', label: 'Avatar de ' + student.displayName, eager: true }), title,
      el('p', 'cam-sheet__username', '@' + student.username));
    var state = student.relationship.state;
    var info = el('div', 'cam-sheet__info');
    info.append(meta(student));
    if (STATE_LABEL[state]) info.append(el('span', 'cam-state cam-state--' + (state === 'connected' ? 'connected' : 'pending'), STATE_LABEL[state]));
    var actions = actionsFor(student, true);
    actions.classList.add('cam-sheet__actions');
    actions.querySelector('[data-action="menu"]').remove();
    if (state === 'connected') actions.append(button('Retirer', 'sa-btn--secondary', 'remove'));
    var safety = el('div', 'cam-sheet__safety');
    safety.append(button('Bloquer', 'sa-btn--secondary cam-btn-quiet', 'block'), button('Signaler', 'sa-btn--secondary cam-btn-quiet', 'report'));
    var note = el('p', 'cam-hint', 'Les camarades ne voient jamais ton nom complet, ton e-mail, ton téléphone, tes paiements ni tes résultats.');
    body.append(close, head, info, actions, safety, note);
  }
  function openSheet(id) {
    var student = findStudent(id);
    if (!student) return;
    var dialog = $('[data-sheet]');
    sheetStudent = student;
    renderSheet(student);
    if (typeof dialog.showModal === 'function' && !dialog.open) dialog.showModal();
    // Refresh from the server: relationship and presence may have changed since the list was loaded.
    api('GET', '/api/social/profiles/' + encodeURIComponent(student.username)).then(function (result) {
      if (!dialog.open || !sheetStudent || sheetStudent.id !== id) return;
      if (featureGone(result)) return;
      if (result.status === 404) {
        closeSheet();
        removeEverywhere(id);
        toast('Ce profil n’est plus disponible.', 'error');
        return;
      }
      if (!result.ok) return;
      Object.assign(sheetStudent, result.body);
      renderSheet(sheetStudent);
    });
  }
  function closeSheet() {
    var dialog = $('[data-sheet]');
    if (dialog.open) dialog.close();
    sheetStudent = null;
  }
  $('[data-sheet]').addEventListener('click', function (event) {
    if (event.target === event.currentTarget) closeSheet(); // click on the backdrop
  });

  // Small per-card menu (profile, block, report).
  function closeMenu() {
    if (!menuOpen) return;
    menuOpen.menu.remove();
    menuOpen.button.setAttribute('aria-expanded', 'false');
    menuOpen = null;
  }
  function openMenu(trigger, id) {
    if (menuOpen && menuOpen.button === trigger) { closeMenu(); return; }
    closeMenu();
    var menu = el('div', 'cam-menu');
    menu.setAttribute('role', 'menu');
    [['profile', 'Voir le profil'], ['block', 'Bloquer'], ['report', 'Signaler']].forEach(function (entry) {
      var item = button(entry[1], 'cam-menu__item', entry[0]);
      item.setAttribute('role', 'menuitem');
      item.className = 'cam-menu__item';
      menu.append(item);
    });
    trigger.parentElement.append(menu);
    trigger.setAttribute('aria-expanded', 'true');
    menuOpen = { menu: menu, button: trigger };
    menu.querySelector('button').focus();
  }
  document.addEventListener('click', function (event) { if (menuOpen && !menuOpen.menu.contains(event.target) && event.target.closest('[data-action="menu"]') !== menuOpen.button) closeMenu(); });
  document.addEventListener('keydown', function (event) { if (event.key === 'Escape' && menuOpen) { var trigger = menuOpen.button; closeMenu(); trigger.focus(); } });

  // ── Event delegation ─────────────────────────────────────────────────────
  app.addEventListener('click', function (event) {
    var target = event.target.closest('[data-action]');
    if (!target || !app.contains(target)) return;
    var action = target.dataset.action;
    var holder = target.closest('[data-id]');
    var id = holder ? holder.dataset.id : null;
    if (action === 'retry') { load(target.closest('[data-list]').dataset.list); return; }
    if (action === 'more') { target.disabled = true; load(target.closest('[data-list]').dataset.list, true); return; }
    if (action === 'goto') { selectTab(target.dataset.tabTarget, true); return; }
    if (action === 'close-sheet') { closeSheet(); return; }
    if (!id) return;
    if (action === 'menu') { openMenu(target, id); return; }
    closeMenu();
    if (action === 'profile') openSheet(id);
    else if (action === 'remove') removeConnection(id);
    else if (action === 'block') block(id);
    else if (action === 'report') openReport(id);
    else if (ENDPOINT[action]) relationshipAction(action, id);
  });

  // ── Approximate presence: one coalesced ping while the page is visible, at most every 4 minutes ──
  var presenceTimer = null;
  function ping() { if (document.visibilityState === 'visible') api('POST', '/api/social/presence/ping'); }
  function schedulePresence() {
    clearInterval(presenceTimer);
    if (document.visibilityState !== 'visible') return;
    ping();
    presenceTimer = setInterval(ping, 4 * 60 * 1000);
  }
  document.addEventListener('visibilitychange', schedulePresence);
  schedulePresence();

  // ── Start ────────────────────────────────────────────────────────────────
  var requested = new URL(window.location.href).searchParams.get('tab');
  var initial = LISTS[requested] ? requested : 'mes';
  selectTab(initial);
  if (initial !== 'recues') load('recues'); // badge count for received invitations
  window.SyntaCamaradesPage = { reload: resync, state: lists };
})();
