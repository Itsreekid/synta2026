// =====================================================
// CAMARADES — profile section of /app/profile (optional activation, avatar, privacy, blocks, opt-out).
// Loaded only while the social feature is enabled for this student (see partials/social-profile-section.ejs).
// Every rule is enforced server-side (/api/social/*); this file only presents state and sends choices.
// Avatars render through window.SyntaAvatar (/js/avatar.js), the shared component.
// =====================================================
(function () {
  'use strict';
  var root = document.getElementById('camarades-profile');
  if (!root || root.dataset.ready) return;
  root.dataset.ready = '1';

  var USERNAME = /^[a-z0-9][a-z0-9._]{1,18}[a-z0-9]$/;
  var CLASS_LABELS = { '1ere': '1ère année', '2eme': '2ème année', '3eme': '3ème année', bac: 'Bac' };
  var BRANCH_LABELS = { lettres: 'Lettres', mathematiques: 'Mathématiques', informatique: 'Informatique', sciences: 'Sciences expérimentales', technique: 'Technique', economie: 'Économie et gestion' };
  var SETTINGS = [
    { key: 'discoverability', on: 'classmates', off: 'nobody', label: 'Apparaître dans les suggestions de mes camarades de classe', hint: 'Si tu désactives cette option, personne ne peut te trouver.' },
    { key: 'requestPermission', on: 'classmates', off: 'nobody', label: 'Autoriser les demandes de camarades', hint: 'Seuls les élèves de ton niveau qui partagent un cours avec toi.' },
    { key: 'presenceVisibility', on: 'connections', off: 'nobody', label: 'Montrer à mes camarades quand je suis en ligne', hint: 'Indication approximative, jamais en temps réel.' },
    { key: 'invitationPermission', on: 'connections', off: 'nobody', label: 'Recevoir des invitations de mes camarades', hint: 'Pour les futures séances de révision à plusieurs.' },
    { key: 'showAcademicInfo', on: true, off: false, label: 'Afficher ma branche', hint: 'Ton niveau scolaire est toujours visible par tes camarades.' },
  ];
  var DEFAULT_SETTINGS = { discoverability: 'classmates', requestPermission: 'classmates', presenceVisibility: 'connections', invitationPermission: 'connections', showAcademicInfo: true };
  var account = window.__SYNTA_PROFILE__ || {};

  var state = { me: null, avatars: null, avatarsPromise: null, step: 1, tone: 0, usernameCheck: 0 };
  var $ = function (selector, scope) { return (scope || root).querySelector(selector); };
  var $$ = function (selector, scope) { return Array.prototype.slice.call((scope || root).querySelectorAll(selector)); };

  // ── API ──────────────────────────────────────────────────────────────────
  function api(method, path, body) {
    var options = { method: method, credentials: 'include', headers: { Accept: 'application/json' } };
    if (body !== undefined) {
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }
    return fetch(path, options).then(function (response) {
      return response.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
        return { ok: response.ok, status: response.status, body: data || {} };
      });
    }, function () { return { ok: false, status: 0, body: { error: 'Connexion impossible. Vérifie ta connexion et réessaie.' } }; });
  }
  function messageOf(result, fallback) {
    if (result.status === 429 && !(result.body && result.body.code === 'USERNAME_COOLDOWN')) return 'Trop de tentatives. Patiente un peu avant de réessayer.';
    return (result.body && result.body.error) || fallback || 'Une erreur est survenue. Réessaie.';
  }
  // A disabled feature answers 404: the section disappears instead of showing an error.
  function featureGone(result) {
    if (result.status !== 404 || (result.body && result.body.code)) return false;
    root.remove();
    return true;
  }

  // ── Small helpers ─────────────────────────────────────────────────────────
  function announce(text) { var live = $('[data-social-live]'); live.textContent = ''; setTimeout(function () { live.textContent = text; }, 30); }
  function toast(text, type) { if (typeof window.showMessage === 'function') window.showMessage(text, type || 'success'); else announce(text); }
  function show(view) {
    $$('[data-view]').forEach(function (element) { element.hidden = element.dataset.view !== view; });
    root.setAttribute('aria-busy', view === 'loading' ? 'true' : 'false');
  }
  function setBusy(button, busy, label) {
    if (!button) return;
    if (busy) { button.dataset.label = button.textContent; button.textContent = label || 'Enregistrement…'; button.disabled = true; }
    else { if (button.dataset.label) button.textContent = button.dataset.label; button.disabled = false; }
  }
  function fieldError(scope, name, text) {
    var element = $('[data-error-for="' + name + '"]', scope);
    if (element) element.textContent = text || '';
    var input = scope.querySelector('[name="' + name + '"]');
    if (input) { if (text) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid'); }
  }
  function initialsOf(name) {
    var words = String(name || '').normalize('NFKC').trim().split(/\s+/).filter(function (word) { return /\p{L}/u.test(word); });
    var letters = words.slice(0, 2).map(function (word) { return Array.from(word.replace(/[^\p{L}]/gu, ''))[0] || ''; }).join('');
    return (letters || '?').toUpperCase();
  }
  function validDisplayName(value) {
    var length = Array.from(String(value || '').normalize('NFKC').replace(/\s+/g, ' ').trim()).length;
    return length >= 2 && length <= 30;
  }
  function avatarFor(avatarId, displayName) {
    var initials = initialsOf(displayName);
    var item = avatarId && (state.avatars || []).find(function (avatar) { return avatar.id === avatarId; });
    if (item) return { kind: 'image', url: item.url, initials: initials, tone: state.tone };
    var current = state.me && state.me.profile && state.me.profile.avatar;
    if (avatarId && current && current.kind === 'image' && current.id === avatarId) return { kind: 'image', url: current.url, initials: initials, tone: state.tone };
    return { kind: 'initials', initials: initials, tone: state.tone };
  }
  function computeTone() {
    // Same tone as the server (first SHA-256 byte of the account id, mod 8); 0 when unavailable.
    if (!account.id || !window.crypto || !crypto.subtle) return Promise.resolve(0);
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(account.id)))
      .then(function (digest) { return new Uint8Array(digest)[0] % 8; }, function () { return 0; });
  }
  // Shared labels (/js/avatar-categories.js: « garcons » → « Garçons »); humanized fallback if the file is absent.
  function categoryLabel(id) {
    if (window.SyntaAvatarCategories) return window.SyntaAvatarCategories.label(id);
    var text = String(id).replace(/-/g, ' '); return text.charAt(0).toUpperCase() + text.slice(1);
  }
  function avatarElement(view, size, label) { return window.SyntaAvatar.create(view, { size: size, label: label || '' }); }

  // ── Avatar catalog (fetched once per page) ────────────────────────────────
  function loadAvatars(force) {
    if (force) state.avatarsPromise = null;
    state.avatarsPromise = state.avatarsPromise || api('GET', '/api/social/avatars').then(function (result) {
      if (!result.ok) { state.avatarsPromise = null; throw result; }
      state.avatars = Array.isArray(result.body.avatars) ? result.body.avatars : [];
      return state.avatars;
    });
    return state.avatarsPromise;
  }

  /**
   * Avatar picker: category filter, radio grid (keyboard-native), selected preview, current indicator.
   * options: { currentId, currentView, displayName(), onSelect(id) }. value(): '' = initials.
   */
  function createPicker(container, options) {
    var name = 'avatar-' + container.dataset.picker;
    var selected = options.currentId || '';
    var category = '';
    container.innerHTML = '';
    container.classList.add('social-picker');
    var preview = document.createElement('div');
    preview.className = 'social-picker__preview';
    var filters = document.createElement('div');
    filters.className = 'social-picker__filters';
    filters.setAttribute('role', 'group');
    filters.setAttribute('aria-label', 'Filtrer par catégorie');
    var grid = document.createElement('div');
    grid.className = 'social-picker__grid';
    grid.setAttribute('role', 'radiogroup');
    grid.setAttribute('aria-label', 'Avatars disponibles');
    var status = document.createElement('div');
    status.className = 'social-picker__status';
    container.append(preview, filters, status, grid);

    function renderPreview() {
      preview.innerHTML = '';
      var label = selected ? (labelOf(selected) || 'Avatar sélectionné') : 'Initiales';
      preview.append(avatarElement(avatarFor(selected, options.displayName()), 'lg', 'Aperçu de ton avatar : ' + label));
      var text = document.createElement('div');
      text.className = 'social-picker__preview-text';
      var strong = document.createElement('strong');
      strong.textContent = label;
      var small = document.createElement('span');
      small.textContent = selected === (options.currentId || '') ? 'Avatar actuel' : 'Nouvelle sélection';
      text.append(strong, small);
      preview.append(text);
    }
    function labelOf(id) {
      var item = (state.avatars || []).find(function (avatar) { return avatar.id === id; });
      if (item) return item.name;
      return id && id === options.currentId ? 'Avatar actuel' : '';
    }
    function option(id, label, view, extra) {
      var wrapper = document.createElement('label');
      wrapper.className = 'social-avatar-option';
      var input = document.createElement('input');
      input.type = 'radio';
      input.name = name;
      input.value = id;
      input.checked = id === selected;
      input.addEventListener('change', function () { selected = id; renderPreview(); if (options.onSelect) options.onSelect(id); });
      var caption = document.createElement('span');
      caption.className = 'social-avatar-option__name';
      caption.textContent = label;
      wrapper.append(input, avatarElement(view, 'md'), caption);
      if (id === (options.currentId || '')) {
        var badge = document.createElement('span');
        badge.className = 'social-avatar-option__current';
        badge.textContent = 'Actuel';
        wrapper.append(badge);
      }
      if (extra) {
        var note = document.createElement('span');
        note.className = 'social-avatar-option__note';
        note.textContent = extra;
        wrapper.append(note);
      }
      return wrapper;
    }
    function renderGrid() {
      grid.innerHTML = '';
      var list = state.avatars || [];
      if (!category) grid.append(option('', 'Initiales', { kind: 'initials', initials: initialsOf(options.displayName()), tone: state.tone }));
      // A current avatar that left the catalog stays visible (and keepable) but cannot be picked again elsewhere.
      var listed = list.some(function (avatar) { return avatar.id === options.currentId; });
      if (options.currentId && !listed && !category && options.currentView && options.currentView.kind === 'image') {
        grid.append(option(options.currentId, 'Avatar actuel', options.currentView, 'Plus proposé'));
      }
      list.filter(function (avatar) { return !category || avatar.category === category; }).forEach(function (avatar) {
        grid.append(option(avatar.id, avatar.name, { kind: 'image', url: avatar.url, initials: initialsOf(options.displayName()), tone: state.tone }));
      });
      if (!grid.querySelector('input:checked')) {
        var first = grid.querySelector('input');
        if (first) first.tabIndex = 0;
      }
    }
    function renderFilters() {
      filters.innerHTML = '';
      var categories = Array.from(new Set((state.avatars || []).map(function (avatar) { return avatar.category; }).filter(Boolean))).sort();
      filters.hidden = categories.length < 2;
      [''].concat(categories).forEach(function (value) {
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'social-chip';
        button.textContent = value ? categoryLabel(value) : 'Tous';
        button.setAttribute('aria-pressed', String(value === category));
        button.addEventListener('click', function () {
          category = value;
          $$('.social-chip', filters).forEach(function (chip) { chip.setAttribute('aria-pressed', String(chip === button)); });
          renderGrid();
        });
        filters.append(button);
      });
    }
    function load(force) {
      status.innerHTML = '';
      grid.innerHTML = '<span class="sa-skeleton social-tile-skeleton"></span><span class="sa-skeleton social-tile-skeleton"></span><span class="sa-skeleton social-tile-skeleton"></span><span class="sa-skeleton social-tile-skeleton"></span>';
      grid.setAttribute('aria-busy', 'true');
      renderPreview();
      return loadAvatars(force).then(function () {
        grid.removeAttribute('aria-busy');
        renderFilters();
        renderGrid();
        renderPreview();
        if (!state.avatars.length) {
          status.innerHTML = '<div class="sa-empty social-empty"><span class="sa-empty__icon" aria-hidden="true"><i class="fas fa-palette"></i></span><p class="sa-empty__title">Les avatars arrivent bientôt</p><p class="sa-hint">En attendant, tes initiales sont utilisées. Tu pourras choisir un avatar plus tard.</p></div>';
        }
      }, function (result) {
        grid.removeAttribute('aria-busy');
        grid.innerHTML = '';
        if (featureGone(result)) return;
        status.innerHTML = '';
        var alert = document.createElement('div');
        alert.className = 'sa-alert sa-alert--danger social-alert';
        alert.setAttribute('role', 'alert');
        alert.textContent = messageOf(result, 'Impossible de charger les avatars.');
        var retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'sa-btn sa-btn--secondary sa-btn--sm';
        retry.textContent = 'Réessayer';
        retry.addEventListener('click', function () { load(true); });
        status.append(alert, retry);
      });
    }
    return {
      load: load,
      value: function () { return selected; },
      changed: function () { return selected !== (options.currentId || ''); },
      refreshPreview: function () { renderPreview(); if (state.avatars) renderGrid(); },
      reset: function (currentId, currentView) { options.currentId = currentId || ''; options.currentView = currentView; selected = options.currentId; category = ''; renderFilters(); renderGrid(); renderPreview(); },
    };
  }

  // ── Privacy settings + preview ────────────────────────────────────────────
  function renderSettings(container, values) {
    container.innerHTML = '';
    container.classList.add('social-settings');
    SETTINGS.forEach(function (setting) {
      var id = 'social-' + container.dataset.settings + '-' + setting.key;
      var row = document.createElement('div');
      row.className = 'social-setting';
      row.innerHTML = '<input type="checkbox" class="social-switch" role="switch"><span class="social-setting__text"><label></label><span class="sa-hint"></span></span>';
      var input = row.querySelector('input');
      input.id = id;
      input.name = setting.key;
      input.checked = values[setting.key] === setting.on;
      input.setAttribute('aria-describedby', id + '-hint');
      row.querySelector('label').htmlFor = id;
      row.querySelector('label').textContent = setting.label;
      row.querySelector('.sa-hint').id = id + '-hint';
      row.querySelector('.sa-hint').textContent = setting.hint;
      container.append(row);
    });
  }
  function readSettings(container) {
    var values = {};
    SETTINGS.forEach(function (setting) { values[setting.key] = container.querySelector('[name="' + setting.key + '"]').checked ? setting.on : setting.off; });
    return values;
  }
  function renderPreview(container, data) {
    container.innerHTML = '';
    var card = document.createElement('div');
    card.className = 'social-preview';
    var text = document.createElement('div');
    text.className = 'social-preview__text';
    var nameLine = document.createElement('strong');
    nameLine.textContent = data.displayName || 'Nom affiché';
    var userLine = document.createElement('span');
    userLine.textContent = '@' + (data.username || 'pseudo');
    var academic = document.createElement('span');
    academic.className = 'social-preview__meta';
    var parts = [CLASS_LABELS[account.user_class]].concat(data.showAcademicInfo && BRANCH_LABELS[account.user_branch] ? [BRANCH_LABELS[account.user_branch]] : []).filter(Boolean);
    academic.textContent = parts.join(' · ');
    text.append(nameLine, userLine, academic);
    card.append(avatarElement(data.avatar, 'md'), text);
    if (data.discoverability === 'nobody') {
      var hidden = document.createElement('p');
      hidden.className = 'sa-hint social-preview__hidden';
      hidden.textContent = 'Tu n’apparais pas dans les suggestions. Tes camarades actuels te voient toujours.';
      container.append(card, hidden);
    } else container.append(card);
  }

  // ── Intro / blockers ──────────────────────────────────────────────────────
  function renderIntro() {
    var me = state.me;
    var blockers = me.blockers || [];
    var box = $('[data-blockers]');
    var list = $('[data-blocker-list]');
    list.innerHTML = '';
    blockers.forEach(function (blocker) {
      var item = document.createElement('li');
      item.textContent = blocker.message;
      if (blocker.code === 'EMAIL_NOT_VERIFIED' && document.getElementById('email-verification-reminder')) {
        var link = document.createElement('a');
        link.href = '#email-verification-reminder';
        link.className = 'social-link';
        link.textContent = 'Confirmer mon e-mail';
        item.append(' ', link);
      }
      list.append(item);
    });
    box.hidden = blockers.length === 0;
    var start = $('[data-action="start"]');
    start.disabled = !me.eligible;
    box.id = 'camarades-blockers';
    if (blockers.length) start.setAttribute('aria-describedby', 'camarades-blockers');
    else start.removeAttribute('aria-describedby');
    $('[data-social-status]').hidden = true;
    show('intro');
  }

  // ── Onboarding ────────────────────────────────────────────────────────────
  var form = $('[data-view="onboarding"]');
  var onboardingPicker = null;
  function onboardingValues() {
    return {
      displayName: form.elements.displayName.value,
      username: form.elements.username.value.trim().toLowerCase(),
    };
  }
  function refreshOnboardingPreview() {
    var values = onboardingValues();
    var settings = readSettings($('[data-settings="onboarding"]'));
    renderPreview($('[data-preview="onboarding"]'), {
      displayName: values.displayName.trim(), username: values.username, showAcademicInfo: settings.showAcademicInfo,
      discoverability: settings.discoverability, avatar: avatarFor(onboardingPicker ? onboardingPicker.value() : '', values.displayName),
    });
  }
  function goToStep(step) {
    state.step = step;
    $$('[data-step]', form).forEach(function (fieldset) { fieldset.hidden = Number(fieldset.dataset.step) !== step; });
    $$('[data-step-dot]', form).forEach(function (dot) {
      var number = Number(dot.dataset.stepDot);
      if (number === step) dot.setAttribute('aria-current', 'step'); else dot.removeAttribute('aria-current');
      dot.classList.toggle('is-done', number < step);
    });
    $('[data-action="back"]', form).hidden = step === 1;
    $('[data-action="next"]', form).hidden = step === 3;
    $('[data-action="activate"]', form).hidden = step !== 3;
    if (step === 2) {
      if (!onboardingPicker) onboardingPicker = createPicker($('[data-picker="onboarding"]'), { currentId: '', displayName: function () { return form.elements.displayName.value; } });
      onboardingPicker.load();
    }
    if (step === 3) refreshOnboardingPreview();
    var legend = $('[data-step="' + step + '"] legend', form);
    announce('Étape ' + step + ' sur 3 : ' + (legend ? legend.textContent : ''));
    var focusTarget = $('[data-step="' + step + '"] input', form);
    if (focusTarget) focusTarget.focus({ preventScroll: false });
  }
  function startOnboarding() {
    form.reset();
    $('[data-form-error]', form).hidden = true;
    var suggestions = state.me.suggestions || {};
    form.elements.displayName.value = suggestions.displayName && suggestions.displayName !== 'Élève' ? suggestions.displayName : '';
    form.elements.username.value = (suggestions.usernames || [])[0] || '';
    var box = $('[data-suggestions]', form);
    $$('button', box).forEach(function (button) { button.remove(); });
    (suggestions.usernames || []).forEach(function (value) {
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'social-chip';
      chip.textContent = '@' + value;
      chip.addEventListener('click', function () { form.elements.username.value = value; checkUsername(true); });
      box.append(chip);
    });
    box.hidden = !(suggestions.usernames || []).length;
    renderSettings($('[data-settings="onboarding"]'), DEFAULT_SETTINGS);
    fieldError(form, 'displayName', '');
    $('[data-username-status]', form).textContent = '';
    if (onboardingPicker) onboardingPicker.reset('', null);
    show('onboarding');
    goToStep(1);
    if (form.elements.username.value) checkUsername(true);
  }
  function cancelOnboarding() {
    // No request was sent: the account stays exactly as it was.
    form.reset();
    renderIntro();
    $('[data-action="start"]').focus();
    announce('Activation annulée. Rien n’a été modifié.');
  }
  var usernameTimer = null;
  function checkUsername(immediate) {
    var status = $('[data-username-status]', form);
    var value = form.elements.username.value.trim().toLowerCase();
    clearTimeout(usernameTimer);
    status.className = 'social-field-status';
    if (!value) { status.textContent = ''; return Promise.resolve(false); }
    if (!USERNAME.test(value) || /[._]{2}/.test(value) || /^[0-9]+$/.test(value)) {
      status.textContent = '3 à 20 caractères : lettres minuscules, chiffres, « . » ou « _ » (pas au début ni à la fin).';
      status.classList.add('is-error');
      return Promise.resolve(false);
    }
    var ticket = ++state.usernameCheck;
    return new Promise(function (resolve) {
      usernameTimer = setTimeout(function () {
        status.textContent = 'Vérification…';
        api('GET', '/api/social/username-available?u=' + encodeURIComponent(value)).then(function (result) {
          if (ticket !== state.usernameCheck) return resolve(false);
          if (featureGone(result)) return resolve(false);
          if (!result.ok) { status.textContent = messageOf(result, 'Vérification impossible pour le moment.'); status.classList.add('is-error'); return resolve(null); }
          if (result.body.available) { status.textContent = '@' + value + ' est disponible.'; status.classList.add('is-ok'); return resolve(true); }
          status.textContent = result.body.code === 'USERNAME_RESERVED' ? 'Ce pseudo n’est pas disponible.' : result.body.code === 'USERNAME_FORMAT' ? 'Format de pseudo invalide.'
            : result.body.code === 'USERNAME_SIMILAR' ? 'Ce pseudo ressemble trop à un pseudo existant.' : 'Ce pseudo est déjà pris.';
          status.classList.add('is-error');
          resolve(false);
        });
      }, immediate ? 0 : 500);
    });
  }
  function validateStep1() {
    var ok = true;
    if (!validDisplayName(form.elements.displayName.value)) { fieldError(form, 'displayName', 'Le nom affiché doit contenir 2 à 30 caractères.'); ok = false; }
    else fieldError(form, 'displayName', '');
    return checkUsername(true).then(function (available) {
      // null = the check itself failed (e.g. limit reached): the server decides at activation.
      if (available === false) { ok = false; form.elements.username.setAttribute('aria-invalid', 'true'); }
      else form.elements.username.removeAttribute('aria-invalid');
      if (!ok) (form.querySelector('[aria-invalid="true"]') || form.elements.displayName).focus();
      return ok;
    });
  }
  function nextStep() {
    if (state.step === 1) validateStep1().then(function (ok) { if (ok) goToStep(2); });
    else if (state.step === 2) goToStep(3);
  }
  function activate(event) {
    event.preventDefault();
    var accept = $('[data-accept-rules]', form);
    if (!accept.checked) { fieldError(form, 'acceptRules', 'Coche la case pour accepter les règles.'); accept.focus(); return; }
    fieldError(form, 'acceptRules', '');
    var errorBox = $('[data-form-error]', form);
    errorBox.hidden = true;
    var button = $('[data-action="activate"]', form);
    setBusy(button, true, 'Activation…');
    var values = onboardingValues();
    var avatarId = onboardingPicker ? onboardingPicker.value() : '';
    api('POST', '/api/social/me/activate', {
      displayName: values.displayName, username: values.username, avatarId: avatarId || null,
      acceptRules: true, rulesVersion: state.me.rulesVersion, settings: readSettings($('[data-settings="onboarding"]')),
    }).then(function (result) {
      setBusy(button, false);
      if (featureGone(result)) return;
      if (!result.ok) {
        var code = result.body.code;
        if (code === 'USERNAME_TAKEN' || /^USERNAME_|^DISPLAY_NAME_/.test(code || '')) {
          goToStep(1);
          if (/^DISPLAY_NAME_/.test(code)) fieldError(form, 'displayName', messageOf(result));
          else { var status = $('[data-username-status]', form); status.textContent = messageOf(result); status.className = 'social-field-status is-error'; form.elements.username.focus(); }
          return;
        }
        if (code === 'AVATAR_UNAVAILABLE' || code === 'AVATAR_INVALID') {
          loadAvatars(true);
          goToStep(2);
        }
        if (result.status === 403 && result.body.blockers) { state.me.eligible = false; state.me.blockers = result.body.blockers.map(function (c) { return { code: c, message: result.body.error }; }); }
        errorBox.textContent = messageOf(result, 'L’activation a échoué. Réessaie.');
        errorBox.hidden = false;
        return;
      }
      state.me = result.body;
      // Pages that only host the onboarding (e.g. /app/camarades) take over from here.
      var activated = new CustomEvent('synta:camarades-activated', { cancelable: true, detail: state.me });
      if (!document.dispatchEvent(activated)) return;
      if (window.SyntaAvatar) {
        swapProfilePicture();
        window.SyntaAvatar.updateSelf(state.me.profile.avatar, 'Ton avatar Camarades');
      }
      document.dispatchEvent(new CustomEvent('synta:social-profile', { detail: state.me.profile }));
      renderProfile();
      toast('Ton profil Camarades est activé.');
      announce('Profil Camarades activé.');
      root.scrollIntoView({ block: 'start' });
    });
  }
  // The profile page's own picture becomes the shared avatar once the profile exists.
  function swapProfilePicture() {
    var picture = document.getElementById('profile-picture');
    if (!picture) return;
    var slot = document.createElement('div');
    slot.className = 'profile-avatar-slot';
    var avatar = window.SyntaAvatar.create(state.me.profile.avatar, { size: 'lg', label: 'Ton avatar Camarades', eager: true });
    avatar.setAttribute('data-avatar-self', '');
    var initial = document.createElement('span');
    initial.id = 'profile-initial';
    initial.hidden = true;
    slot.append(avatar, initial);
    picture.replaceWith(slot);
  }

  // ── Activated profile ─────────────────────────────────────────────────────
  var profilePicker = null;
  function renderProfile() {
    var me = state.me;
    var profile = me.profile;
    var badge = $('[data-social-status]');
    badge.hidden = false;
    badge.className = 'sa-badge social-card__badge ' + (profile.status === 'active' ? 'sa-badge--success' : 'sa-badge--warning');
    badge.textContent = profile.status === 'active' ? 'Activé' : profile.status === 'restricted' ? 'Restreint' : 'Masqué';
    var summaryAvatar = $('[data-summary-avatar]');
    summaryAvatar.innerHTML = '';
    var avatar = avatarElement(profile.avatar, 'md');
    avatar.setAttribute('data-avatar-self', '');
    summaryAvatar.append(avatar);
    $('[data-summary-name]').textContent = profile.displayName;
    $('[data-summary-username]').textContent = '@' + profile.username;
    var editable = profile.status === 'active';
    var restricted = $('[data-restricted]');
    restricted.hidden = editable;
    $('[data-restricted-message]').textContent = profile.status === 'restricted'
      ? 'Ton profil est temporairement restreint par l’équipe Synta' + (profile.restrictedUntil ? ' jusqu’au ' + new Date(profile.restrictedUntil).toLocaleDateString('fr-FR') : '') + '. Tu peux toujours modifier ta confidentialité, bloquer un élève ou quitter Camarades.'
      : 'Ton profil est masqué par l’équipe Synta. Tu peux toujours modifier ta confidentialité, bloquer un élève ou quitter Camarades.';
    var nameForm = $('[data-form="displayName"]');
    var userForm = $('[data-form="username"]');
    nameForm.elements.displayName.value = profile.displayName;
    userForm.elements.username.value = profile.username;
    $$('input, button', nameForm).concat($$('input, button', userForm), [$('[data-action="change-avatar"]')]).forEach(function (element) { element.disabled = !editable; });
    var hint = $('[data-username-hint]');
    var nextChange = profile.usernameChangeAvailableAt && new Date(profile.usernameChangeAvailableAt);
    hint.textContent = nextChange && nextChange > new Date()
      ? 'Prochain changement de pseudo possible le ' + nextChange.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }) + '.'
      : 'Tu peux changer de pseudo une fois tous les 30 jours.';
    fieldError(nameForm, 'displayName', '');
    fieldError(userForm, 'username', '');
    renderSettings($('[data-settings="profile"]'), me.settings);
    refreshProfilePreview();
    $('[data-picker="profile"]').hidden = true;
    $('[data-action="change-avatar"]').setAttribute('aria-expanded', 'false');
    show('profile');
    loadBlocks();
  }
  function refreshProfilePreview() {
    var me = state.me;
    var settings = readSettings($('[data-settings="profile"]'));
    renderPreview($('[data-preview="profile"]'), {
      displayName: me.profile.displayName, username: me.profile.username, showAcademicInfo: settings.showAcademicInfo,
      discoverability: settings.discoverability, avatar: me.profile.avatar,
    });
  }
  function applyProfile(next, message) {
    state.me = next;
    if (window.SyntaAvatar) window.SyntaAvatar.updateSelf(next.profile.avatar, 'Ton avatar Camarades');
    document.dispatchEvent(new CustomEvent('synta:social-profile', { detail: next.profile }));
    renderProfile();
    if (message) { toast(message); announce(message); }
  }
  function openAvatarEditor() {
    var container = $('[data-picker="profile"]');
    var toggle = $('[data-action="change-avatar"]');
    if (!container.hidden) { container.hidden = true; toggle.setAttribute('aria-expanded', 'false'); return; }
    container.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    var profile = state.me.profile;
    profilePicker = createPicker(container, { currentId: profile.avatarId || '', currentView: profile.avatar, displayName: function () { return state.me.profile.displayName; } });
    var actions = document.createElement('div');
    actions.className = 'social-actions social-actions--end';
    actions.innerHTML = '<button type="button" class="sa-btn sa-btn--secondary" data-picker-cancel>Annuler</button><button type="button" class="sa-btn sa-btn--primary" data-picker-save>Enregistrer l’avatar</button>';
    var error = document.createElement('p');
    error.className = 'social-form-error';
    error.setAttribute('role', 'alert');
    error.hidden = true;
    container.append(error, actions);
    actions.querySelector('[data-picker-cancel]').addEventListener('click', function () {
      container.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
      toggle.focus();
    });
    actions.querySelector('[data-picker-save]').addEventListener('click', function (event) {
      if (!profilePicker.changed()) { container.hidden = true; toggle.setAttribute('aria-expanded', 'false'); toggle.focus(); return; }
      var button = event.currentTarget;
      setBusy(button, true);
      error.hidden = true;
      api('PATCH', '/api/social/me', { avatarId: profilePicker.value() || null }).then(function (result) {
        setBusy(button, false);
        if (featureGone(result)) return;
        if (!result.ok) {
          error.textContent = messageOf(result, 'Impossible d’enregistrer cet avatar.');
          error.hidden = false;
          if (result.body.code === 'AVATAR_UNAVAILABLE') profilePicker.load(true);
          return;
        }
        applyProfile(result.body, 'Avatar mis à jour.');
        toggle.focus();
      });
    });
    profilePicker.load();
  }
  function submitDisplayName(event) {
    event.preventDefault();
    var scope = event.currentTarget;
    var value = scope.elements.displayName.value;
    if (!validDisplayName(value)) { fieldError(scope, 'displayName', 'Le nom affiché doit contenir 2 à 30 caractères.'); scope.elements.displayName.focus(); return; }
    var button = scope.querySelector('button[type="submit"]');
    setBusy(button, true);
    api('PATCH', '/api/social/me', { displayName: value }).then(function (result) {
      setBusy(button, false);
      if (featureGone(result)) return;
      if (!result.ok) { fieldError(scope, 'displayName', messageOf(result)); scope.elements.displayName.focus(); return; }
      applyProfile(result.body, 'Nom affiché mis à jour.');
    });
  }
  function submitUsername(event) {
    event.preventDefault();
    var scope = event.currentTarget;
    var value = scope.elements.username.value.trim().toLowerCase();
    if (value === state.me.profile.username) { fieldError(scope, 'username', ''); return; }
    if (!USERNAME.test(value) || /[._]{2}/.test(value) || /^[0-9]+$/.test(value)) { fieldError(scope, 'username', 'Le pseudo doit contenir 3 à 20 caractères : lettres minuscules, chiffres, « . » ou « _ ».'); scope.elements.username.focus(); return; }
    var button = scope.querySelector('button[type="submit"]');
    setBusy(button, true);
    api('PATCH', '/api/social/me/username', { username: value }).then(function (result) {
      setBusy(button, false);
      if (featureGone(result)) return;
      if (!result.ok) {
        var text = messageOf(result);
        if (result.body.code === 'USERNAME_COOLDOWN' && result.body.availableAt) text = 'Tu pourras changer de pseudo à partir du ' + new Date(result.body.availableAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }) + '.';
        fieldError(scope, 'username', text);
        scope.elements.username.focus();
        return;
      }
      applyProfile(result.body, 'Pseudo mis à jour.');
    });
  }
  function submitSettings(event) {
    event.preventDefault();
    var scope = event.currentTarget;
    var button = scope.querySelector('button[type="submit"]');
    setBusy(button, true);
    api('PATCH', '/api/social/me', readSettings($('[data-settings="profile"]'))).then(function (result) {
      setBusy(button, false);
      if (featureGone(result)) return;
      if (!result.ok) { toast(messageOf(result), 'error'); return; }
      applyProfile(result.body, 'Préférences enregistrées.');
    });
  }

  // ── Blocked students ──────────────────────────────────────────────────────
  function loadBlocks() {
    var container = $('[data-blocks]');
    container.innerHTML = '<span class="sa-skeleton social-skeleton"></span>';
    api('GET', '/api/social/blocks').then(function (result) {
      if (featureGone(result)) return;
      container.innerHTML = '';
      if (!result.ok) {
        var alert = document.createElement('p');
        alert.className = 'social-form-error';
        alert.setAttribute('role', 'alert');
        alert.textContent = messageOf(result, 'Impossible de charger la liste.');
        var retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'sa-btn sa-btn--secondary sa-btn--sm';
        retry.textContent = 'Réessayer';
        retry.addEventListener('click', loadBlocks);
        container.append(alert, retry);
        return;
      }
      var items = result.body.items || [];
      if (!items.length) {
        container.innerHTML = '<p class="social-muted">Tu n’as bloqué aucun élève.</p>';
        return;
      }
      var list = document.createElement('ul');
      list.className = 'social-blocks';
      items.forEach(function (item) {
        var row = document.createElement('li');
        row.className = 'social-block';
        var text = document.createElement('span');
        text.className = 'social-block__text';
        var strong = document.createElement('strong');
        strong.textContent = item.displayName;
        text.append(strong);
        if (item.username) { var small = document.createElement('span'); small.textContent = '@' + item.username; text.append(small); }
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'sa-btn sa-btn--secondary sa-btn--sm';
        button.textContent = 'Débloquer';
        button.setAttribute('aria-label', 'Débloquer ' + item.displayName);
        button.addEventListener('click', function () {
          setBusy(button, true, 'Déblocage…');
          api('DELETE', '/api/social/blocks/' + encodeURIComponent(item.id)).then(function (res) {
            if (featureGone(res)) return;
            if (!res.ok) { setBusy(button, false); toast(messageOf(res), 'error'); return; }
            announce(item.displayName + ' est débloqué.');
            loadBlocks();
          });
        });
        row.append(avatarElement(item.avatar, 'sm'), text, button);
        list.append(row);
      });
      container.append(list);
    });
  }

  // ── Opt-out ───────────────────────────────────────────────────────────────
  function optOut() {
    var dialog = $('[data-dialog="optout"]');
    if (typeof dialog.showModal !== 'function') { if (window.confirm('Quitter Camarades ?')) confirmOptOut(); return; }
    dialog.returnValue = '';
    dialog.showModal();
    dialog.addEventListener('close', function onClose() {
      if (dialog.open) return; // queued close event of an earlier opening
      dialog.removeEventListener('close', onClose);
      if (dialog.returnValue === 'confirm') confirmOptOut();
      else $('[data-action="optout"]').focus();
    });
  }
  function confirmOptOut() {
    var button = $('[data-action="optout"]');
    setBusy(button, true, 'Suppression…');
    api('DELETE', '/api/social/me', { confirm: 'DESACTIVER' }).then(function (result) {
      setBusy(button, false);
      if (featureGone(result)) return;
      if (!result.ok) { toast(messageOf(result), 'error'); return; }
      if (window.SyntaAvatar) {
        window.SyntaAvatar.updateSelf({ kind: 'initials', initials: String(account.initial || '?').slice(0, 1), tone: 0 }, 'Ton profil');
        window.SyntaAvatar.clearSelf();
      }
      toast('Tu as quitté Camarades. Ton compte n’a pas changé.');
      load();
    });
  }

  // ── Wiring ────────────────────────────────────────────────────────────────
  root.addEventListener('click', function (event) {
    var action = event.target.closest('[data-action]');
    if (!action || !root.contains(action)) return;
    var name = action.dataset.action;
    if (name === 'retry') load();
    else if (name === 'start') startOnboarding();
    else if (name === 'cancel') cancelOnboarding();
    else if (name === 'back') goToStep(Math.max(1, state.step - 1));
    else if (name === 'next') nextStep();
    else if (name === 'change-avatar') openAvatarEditor();
    else if (name === 'optout') optOut();
  });
  form.addEventListener('submit', activate);
  form.addEventListener('keydown', function (event) {
    // Enter in a text field advances instead of submitting the whole onboarding early.
    if (event.key === 'Enter' && event.target.matches('input[type="text"], input:not([type])') && state.step < 3) { event.preventDefault(); nextStep(); }
  });
  form.elements.username.addEventListener('input', function () { checkUsername(false); });
  form.elements.displayName.addEventListener('input', function () { if (onboardingPicker) onboardingPicker.refreshPreview(); });
  form.addEventListener('change', function (event) { if (state.step === 3 && event.target.closest('[data-settings]')) refreshOnboardingPreview(); });
  $('[data-form="displayName"]').addEventListener('submit', submitDisplayName);
  $('[data-form="username"]').addEventListener('submit', submitUsername);
  $('[data-form="settings"]').addEventListener('submit', submitSettings);
  $('[data-form="settings"]').addEventListener('change', refreshProfilePreview);

  function load() {
    show('loading');
    return Promise.all([api('GET', '/api/social/me'), computeTone()]).then(function (results) {
      var result = results[0];
      state.tone = results[1];
      if (featureGone(result)) return;
      if (!result.ok) {
        $('[data-error-message]').textContent = messageOf(result, 'Impossible de charger Camarades pour le moment.');
        show('error');
        return;
      }
      state.me = result.body;
      if (state.me.activated) {
        state.tone = state.me.profile.avatar && Number.isInteger(state.me.profile.avatar.tone) ? state.me.profile.avatar.tone : state.tone;
        renderProfile();
      } else renderIntro();
      openFromHash();
    });
  }

  // Deep links from the header profile menu: #camarades-avatar opens the avatar picker, #camarades-privacy the
  // privacy settings. Before activation both lead to the optional onboarding (never forced).
  function openFromHash() {
    var hash = window.location.hash;
    if (hash !== '#camarades-avatar' && hash !== '#camarades-privacy') return;
    if (!state.me) return;
    if (!state.me.activated) {
      root.scrollIntoView({ block: 'start' });
      var start = $('[data-action="start"]');
      if (start && !start.disabled) start.focus({ preventScroll: true });
      return;
    }
    if (hash === '#camarades-avatar') {
      if ($('[data-picker="profile"]').hidden && !$('[data-action="change-avatar"]').disabled) openAvatarEditor();
      $('#camarades-avatar').scrollIntoView({ block: 'start' });
      var focusTarget = $('[data-picker="profile"] input[type="radio"]:checked') || $('[data-action="change-avatar"]');
      focusTarget.focus({ preventScroll: true });
    } else {
      $('#camarades-privacy').scrollIntoView({ block: 'start' });
      var first = $('#camarades-privacy .social-switch');
      if (first) first.focus({ preventScroll: true });
    }
  }
  window.addEventListener('hashchange', openFromHash);
  // Same-page menu links may be handled by Turbo without a hashchange event.
  document.addEventListener('click', function (event) {
    var link = event.target.closest && event.target.closest('a[href^="/app/profile#camarades-"]');
    if (link && window.location.pathname === '/app/profile') setTimeout(openFromHash, 60);
  });
  window.SyntaCamarades = { reload: load };
  load();
})();
