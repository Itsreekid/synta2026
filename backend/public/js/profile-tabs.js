// /app/profile tabs. Each tab is a real link to a section id (#account-settings, #mon-avatar, #camarades-profile),
// so every switch is a history entry (Android back returns to the previous tab) and existing deep links such as
// #camarades-privacy or #camarades-avatar open the tab that contains them. Without this script every panel shows.
(function () {
  'use strict';
  var nav = document.querySelector('[data-pf-tabs]');
  var panels = Array.prototype.slice.call(document.querySelectorAll('[data-pf-panel]'));
  if (!nav || panels.length < 2) return;
  var tabs = Array.prototype.slice.call(nav.querySelectorAll('[role="tab"]'));

  function panelFor(hash) {
    if (!hash || hash.length < 2) return null;
    var target = null;
    try { target = document.getElementById(decodeURIComponent(hash.slice(1))); } catch (error) { return null; }
    return target && target.closest ? target.closest('[data-pf-panel]') : null;
  }

  function activate(panel) {
    panels.forEach(function (item) { item.hidden = item !== panel; });
    tabs.forEach(function (tab) {
      var selected = tab.getAttribute('aria-controls') === panel.id;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      if (selected && tab.scrollIntoView && nav.scrollWidth > nav.clientWidth) tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  }

  function fromHash() { activate(panelFor(window.location.hash) || panels[0]); }
  fromHash();
  // Registered before the section scripts, so the panel is visible before they focus inside it.
  window.addEventListener('hashchange', fromHash);

  // Tab clicks: new history entry without the browser's jump to the section, tabs stay in view.
  nav.addEventListener('click', function (event) {
    var tab = event.target.closest && event.target.closest('[role="tab"]');
    if (!tab || event.defaultPrevented || event.button > 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
    var hash = tab.getAttribute('href');
    var panel = panelFor(hash);
    if (!panel) return;
    event.preventDefault();
    if (window.location.hash !== hash) history.pushState(history.state, '', hash);
    activate(panel);
    var top = nav.getBoundingClientRect().top;
    if (top < 72 || top > window.innerHeight * 0.6) nav.scrollIntoView({ block: 'start' });
  });

  // Same-page links (profile menu, « Changer d’avatar ») may be handled by Turbo without a hashchange event.
  document.addEventListener('click', function (event) {
    var link = event.target.closest && event.target.closest('a[href*="#"]');
    if (!link) return;
    var url;
    try { url = new URL(link.href, window.location.href); } catch (error) { return; }
    if (url.pathname !== window.location.pathname) return;
    var panel = panelFor(url.hash);
    if (panel) activate(panel);
  }, true);

  // Arrow keys move between tabs (WAI-ARIA tabs pattern); activation follows the link.
  nav.addEventListener('keydown', function (event) {
    var index = tabs.indexOf(document.activeElement);
    if (index < 0) return;
    var next = event.key === 'ArrowRight' ? index + 1 : event.key === 'ArrowLeft' ? index - 1
      : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    var tab = tabs[(next + tabs.length) % tabs.length];
    tab.focus();
    tab.click();
  });
})();
