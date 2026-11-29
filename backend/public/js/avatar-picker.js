// =====================================================
// SyntaAvatarPicker — the shared avatar picker (category filter, keyboard-native radio grid, preview, « Actuel »).
// Used by the private personal avatar section (/js/my-avatar.js) and by Camarades (/js/social-profile.js).
// It only presents choices: every rule (active, free, image present; locked Légendes) is enforced server-side.
//
//   SyntaAvatarPicker.create(container, {
//     currentId, currentView,            the saved choice ('' = initials) and its view
//     load(force) → Promise<avatars[]>,  catalog [{ id, name, category, url }]; rejects with an API result
//     avatars() → avatars[],             the loaded catalog
//     viewFor(id) → view,                preview view for a selection ('' = initials)
//     imageView(avatar) → view, initialsView() → view,
//     onSelect(id), onError(result) → true when handled, errorMessage(result) → string
//   }) → { load, value, changed, refreshPreview, reset }
// Requires window.SyntaAvatar (/js/avatar.js).
// =====================================================
(function () {
  'use strict';
  if (window.SyntaAvatarPicker) return;

  // Shared labels (/js/avatar-categories.js: « garcons » → « Garçons »); humanized fallback if the file is absent.
  function categoryLabel(id) {
    if (window.SyntaAvatarCategories) return window.SyntaAvatarCategories.label(id);
    var text = String(id).replace(/-/g, ' '); return text.charAt(0).toUpperCase() + text.slice(1);
  }
  function avatarElement(view, size, label) { return window.SyntaAvatar.create(view, { size: size, label: label || '' }); }

  function create(container, options) {
    var name = 'avatar-' + container.dataset.picker;
    var selected = options.currentId || '';
    var category = '';
    var avatars = function () { return options.avatars() || []; };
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

    function labelOf(id) {
      var item = avatars().find(function (avatar) { return avatar.id === id; });
      if (item) return item.name;
      return id && id === options.currentId ? 'Avatar actuel' : '';
    }
    function renderPreview() {
      preview.innerHTML = '';
      var label = selected ? (labelOf(selected) || 'Avatar sélectionné') : 'Initiales';
      preview.append(avatarElement(options.viewFor(selected), 'lg', 'Aperçu de ton avatar : ' + label));
      var text = document.createElement('div');
      text.className = 'social-picker__preview-text';
      var strong = document.createElement('strong');
      strong.textContent = label;
      var small = document.createElement('span');
      small.textContent = selected === (options.currentId || '') ? 'Avatar actuel' : 'Nouvelle sélection';
      text.append(strong, small);
      preview.append(text);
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
      var list = avatars();
      if (!category) grid.append(option('', 'Initiales', options.initialsView()));
      // A current avatar that left the catalog stays visible (and keepable) but cannot be picked again elsewhere.
      var listed = list.some(function (avatar) { return avatar.id === options.currentId; });
      if (options.currentId && !listed && !category && options.currentView && options.currentView.kind === 'image') {
        grid.append(option(options.currentId, 'Avatar actuel', options.currentView, 'Plus proposé'));
      }
      list.filter(function (avatar) { return !category || avatar.category === category; }).forEach(function (avatar) {
        grid.append(option(avatar.id, avatar.name, options.imageView(avatar)));
      });
      if (!grid.querySelector('input:checked')) {
        var first = grid.querySelector('input');
        if (first) first.tabIndex = 0;
      }
    }
    function renderFilters() {
      filters.innerHTML = '';
      var categories = Array.from(new Set(avatars().map(function (avatar) { return avatar.category; }).filter(Boolean))).sort();
      filters.hidden = categories.length < 2;
      [''].concat(categories).forEach(function (value) {
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'social-chip';
        button.textContent = value ? categoryLabel(value) : 'Tous';
        button.setAttribute('aria-pressed', String(value === category));
        button.addEventListener('click', function () {
          category = value;
          Array.prototype.forEach.call(filters.querySelectorAll('.social-chip'), function (chip) { chip.setAttribute('aria-pressed', String(chip === button)); });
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
      return options.load(force).then(function () {
        grid.removeAttribute('aria-busy');
        renderFilters();
        renderGrid();
        renderPreview();
        if (!avatars().length) {
          status.innerHTML = '<div class="sa-empty social-empty"><span class="sa-empty__icon" aria-hidden="true"><i class="fas fa-palette"></i></span><p class="sa-empty__title">Les avatars arrivent bientôt</p><p class="sa-hint">En attendant, tes initiales sont utilisées. Tu pourras choisir un avatar plus tard.</p></div>';
        }
      }, function (result) {
        grid.removeAttribute('aria-busy');
        grid.innerHTML = '';
        if (options.onError && options.onError(result)) return;
        status.innerHTML = '';
        var alert = document.createElement('div');
        alert.className = 'sa-alert sa-alert--danger social-alert';
        alert.setAttribute('role', 'alert');
        alert.textContent = options.errorMessage ? options.errorMessage(result) : 'Impossible de charger les avatars.';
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
      refreshPreview: function () { renderPreview(); if (options.avatars()) renderGrid(); },
      reset: function (currentId, currentView) { options.currentId = currentId || ''; options.currentView = currentView; selected = options.currentId; category = ''; renderFilters(); renderGrid(); renderPreview(); },
    };
  }

  window.SyntaAvatarPicker = { create: create, categoryLabel: categoryLabel };
})();
