// =====================================================
// SyntaAvatar — the single avatar renderer for the student app.
// Used by the header, the profile page and social notifications; designed for later reuse in
// Camarades lists, Code Pratique rooms, study groups, leaderboards and challenges.
//
//   SyntaAvatar.create(view, { size: 'sm'|'md'|'lg', label, eager })  → <span class="sa-avatar">
//   SyntaAvatar.updateSelf(view, label)   updates every [data-avatar-self] element (no reload)
//   SyntaAvatar.hydrate(root)             recovers images that failed before this script loaded
//
// view = { kind: 'image'|'initials', url?, initials, tone } exactly as returned by the API
// (avatarView() in services/social/profiles.js). Image URLs are versioned by content hash, so the
// browser cache serves repeated avatars without new requests. Markup matches partials/avatar.ejs.
// Loaded only while Camarades or personal avatars (SOCIAL_AVATARS_ENABLED) are enabled for the current student.
// =====================================================
(function () {
  'use strict';
  if (window.SyntaAvatar) return;
  var SIZES = { sm: 32, md: 48, lg: 96 };
  // Camarades (/api/social/avatars) or the private personal avatar API (/api/avatars); nothing else is ever rendered.
  var SAFE_URL = /^\/api\/(social\/)?avatars\/[0-9a-f-]{36}\/image(\?v=[0-9a-z]{1,16})?$/i;

  function fallback(img) {
    var root = img.closest('.sa-avatar');
    if (root) root.classList.add('is-fallback');
    img.remove();
  }

  function fill(root, view, size, label, eager) {
    var safe = view && typeof view === 'object' ? view : { kind: 'initials', initials: '?', tone: 0 };
    var tone = Number.isInteger(safe.tone) ? Math.abs(safe.tone) % 8 : 0;
    root.className = 'sa-avatar sa-avatar--' + (SIZES[size] ? size : 'md') + ' sa-avatar--tone-' + tone;
    root.textContent = '';
    if (label) {
      root.setAttribute('role', 'img');
      root.setAttribute('aria-label', label);
      root.removeAttribute('aria-hidden');
    } else {
      root.removeAttribute('role');
      root.removeAttribute('aria-label');
      root.setAttribute('aria-hidden', 'true');
    }
    var initials = document.createElement('span');
    initials.className = 'sa-avatar__initials';
    initials.setAttribute('aria-hidden', 'true');
    initials.textContent = String(safe.initials || '?').slice(0, 2);
    root.appendChild(initials);
    if (safe.kind === 'image' && typeof safe.url === 'string' && SAFE_URL.test(safe.url)) {
      var img = document.createElement('img');
      var px = SIZES[size] || SIZES.md;
      img.className = 'sa-avatar__img';
      img.alt = '';
      img.width = px;
      img.height = px;
      img.decoding = 'async';
      if (!eager) img.loading = 'lazy';
      img.addEventListener('error', function () { fallback(img); }, { once: true });
      img.src = safe.url;
      root.appendChild(img);
    }
    return root;
  }

  function create(view, options) {
    var opts = options || {};
    return fill(document.createElement('span'), view, opts.size, opts.label, opts.eager);
  }

  function sizeOf(element) {
    var match = /sa-avatar--(sm|md|lg)\b/.exec(element.className);
    return match ? match[1] : 'md';
  }

  /** Replaces the current student's avatar everywhere on the page (header, profile, previews). */
  function updateSelf(view, label) {
    document.querySelectorAll('[data-avatar-self]').forEach(function (element) {
      var keepLabel = element.hasAttribute('aria-label');
      fill(element, view, sizeOf(element), keepLabel ? (label || element.getAttribute('aria-label')) : '', true);
    });
    // The header button shows the generic icon until the profile exists; swap it in once.
    var button = document.querySelector('.header-top .profile-picture');
    if (button && !button.querySelector('[data-avatar-self]') && view) {
      var avatar = create(view, { size: 'sm', eager: true });
      avatar.setAttribute('data-avatar-self', '');
      button.textContent = '';
      button.classList.add('has-avatar');
      button.appendChild(avatar);
    }
  }

  /** After a social opt-out: the header returns to the generic account icon. */
  function clearSelf() {
    var button = document.querySelector('.header-top .profile-picture');
    if (button && button.querySelector('[data-avatar-self]')) {
      button.classList.remove('has-avatar');
      button.innerHTML = '<i class="fas fa-user" aria-hidden="true"></i>';
    }
  }

  function hydrate(root) {
    (root || document).querySelectorAll('img.sa-avatar__img').forEach(function (img) {
      if (img.complete && img.naturalWidth === 0) fallback(img);
      else img.addEventListener('error', function () { fallback(img); }, { once: true });
    });
  }

  // Server-rendered images that fail after this point (capture: error events do not bubble).
  document.addEventListener('error', function (event) {
    var target = event.target;
    if (target && target.matches && target.matches('img.sa-avatar__img')) fallback(target);
  }, true);

  window.SyntaAvatar = { create: create, updateSelf: updateSelf, clearSelf: clearSelf, hydrate: hydrate, SIZES: SIZES };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { hydrate(); });
  else hydrate();
})();
