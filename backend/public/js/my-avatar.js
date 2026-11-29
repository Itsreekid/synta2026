// =====================================================
// « Mon avatar » — private personal avatar on /app/profile (SOCIAL_AVATARS_ENABLED), independent of Camarades.
// GET /api/avatars → { current: { avatarId, avatar }, avatars: [...] }; PUT /api/avatars/me { avatarId | null }.
// Every rule is enforced server-side; this file only presents the catalog and sends the choice.
// Uses window.SyntaAvatar (/js/avatar.js) and window.SyntaAvatarPicker (/js/avatar-picker.js).
// =====================================================
(function () {
  'use strict';
  var root = document.getElementById('mon-avatar');
  if (!root || root.dataset.ready || !window.SyntaAvatarPicker || !window.SyntaAvatar) return;
  root.dataset.ready = '1';

  var state = { current: { avatarId: null, avatar: { kind: 'initials', initials: '?', tone: 0 } }, avatars: null, promise: null };
  var saveButton = root.querySelector('[data-avatar-save]');
  var picker = null;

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
    if (result.status === 429) return 'Trop de tentatives. Patiente un peu avant de réessayer.';
    return (result.body && result.body.error) || fallback || 'Une erreur est survenue. Réessaie.';
  }
  // A disabled feature answers a bare 404: the section disappears instead of showing an error.
  function featureGone(result) {
    if (result.status !== 404 || (result.body && result.body.code)) return false;
    root.remove();
    return true;
  }
  function toast(text, type) {
    if (typeof window.showMessage === 'function') window.showMessage(text, type || 'success');
    var live = root.querySelector('[data-avatar-live]');
    if (live) { live.textContent = ''; setTimeout(function () { live.textContent = text; }, 30); }
  }
  function base() { return state.current.avatar || { kind: 'initials', initials: '?', tone: 0 }; }
  function initialsView() { return { kind: 'initials', initials: base().initials || '?', tone: base().tone || 0 }; }
  function imageView(avatar) { return { kind: 'image', url: avatar.url, initials: base().initials || '?', tone: base().tone || 0 }; }
  function viewFor(id) {
    if (!id) return initialsView();
    var item = (state.avatars || []).find(function (avatar) { return avatar.id === id; });
    if (item) return imageView(item);
    return id === state.current.avatarId ? state.current.avatar : initialsView();
  }

  function load(force) {
    if (force) state.promise = null;
    state.promise = state.promise || api('GET', '/api/avatars').then(function (result) {
      if (!result.ok) { state.promise = null; throw result; }
      state.current = result.body.current || state.current;
      state.avatars = Array.isArray(result.body.avatars) ? result.body.avatars : [];
      if (picker) picker.reset(state.current.avatarId, state.current.avatar);
      return state.avatars;
    });
    return state.promise;
  }

  function syncButton() { saveButton.disabled = !picker || !picker.changed(); }

  function save() {
    if (!picker || !picker.changed()) return;
    var label = saveButton.textContent;
    saveButton.disabled = true;
    saveButton.textContent = 'Enregistrement…';
    api('PUT', '/api/avatars/me', { avatarId: picker.value() || null }).then(function (result) {
      saveButton.textContent = label;
      if (featureGone(result)) return;
      if (!result.ok) {
        toast(messageOf(result, 'Impossible d’enregistrer l’avatar.'), 'error');
        if (result.body && result.body.code === 'AVATAR_UNAVAILABLE') picker.load(true);
        syncButton();
        return;
      }
      state.current = result.body;
      picker.reset(state.current.avatarId, state.current.avatar);
      window.SyntaAvatar.updateSelf(state.current.avatar, 'Ton avatar');
      // Back to initials: the header button returns to the account icon (as before any choice).
      if (state.current.avatar.kind !== 'image') window.SyntaAvatar.clearSelf();
      syncButton();
      toast('Avatar enregistré.');
    });
  }

  picker = window.SyntaAvatarPicker.create(root.querySelector('[data-picker="personal"]'), {
    currentId: '', currentView: null,
    load: load,
    avatars: function () { return state.avatars; },
    viewFor: viewFor, imageView: imageView, initialsView: initialsView,
    onSelect: syncButton,
    onError: featureGone,
    errorMessage: function (result) { return messageOf(result, 'Impossible de charger les avatars.'); },
  });
  saveButton.addEventListener('click', save);

  // Deep link from the header menu (« Mes avatars » → /app/profile#mon-avatar), including same-page Turbo clicks.
  function openFromHash() {
    if (window.location.hash !== '#mon-avatar') return;
    root.scrollIntoView({ block: 'start' });
    var target = root.querySelector('input[type="radio"]:checked') || root.querySelector('input[type="radio"]');
    if (target) target.focus({ preventScroll: true });
  }
  window.addEventListener('hashchange', openFromHash);
  document.addEventListener('click', function (event) {
    var link = event.target.closest && event.target.closest('a[href="/app/profile#mon-avatar"]');
    if (link && window.location.pathname === '/app/profile') setTimeout(openFromHash, 60);
  });
  picker.load().then(openFromHash);
})();
