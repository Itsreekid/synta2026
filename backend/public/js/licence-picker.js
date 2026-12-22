// Keep the native select as the source of truth for form submission and validation.
window.createLicencePicker = function (licence, desktopSearch) {
  'use strict';
  var licenceButton, expand, results;
  function focusLicence() {
    (licenceButton && licenceButton.clientWidth ? licenceButton : licence).focus();
  }
  {
    var picker = document.createElement('div');
    picker.className = 'pf-picker';
    picker.innerHTML = '<button type="button" id="pf-choice" aria-expanded="false" aria-controls="pf-options"><span></span><i aria-hidden="true"></i></button>' +
      '<div id="pf-options" hidden><input type="search" placeholder="Rechercher une licence…" aria-label="Rechercher une licence">' +
      '<div class="pf-results"></div><p role="status" hidden>Aucun résultat. Essaie un autre mot.</p></div>';
    licence.after(picker);
    licenceButton = picker.querySelector('button');
    if (licence.hasAttribute('aria-describedby')) licenceButton.setAttribute('aria-describedby', licence.getAttribute('aria-describedby'));
    var panel = picker.querySelector('#pf-options');
    var search = picker.querySelector('input');
    results = picker.querySelector('.pf-results');
    var label = licence.labels[0];
    var mobile = window.matchMedia('(max-width: 768px)');
    function resetDesktopFilter() {
      if (!desktopSearch?.value) return;
      desktopSearch.value = '';
      desktopSearch.dispatchEvent(new Event('input'));
    }
    function layout() {
      label.htmlFor = mobile.matches ? 'pf-choice' : licence.id;
      if (desktopSearch) {
        desktopSearch.closest('.form-group').hidden = mobile.matches;
        if (mobile.matches) resetDesktopFilter();
      }
      picker.hidden = !mobile.matches;
      licence.hidden = mobile.matches;
    }
    layout();
    mobile.addEventListener('change', layout);
    function normalize(text) {
      return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    }
    function filter() {
      var terms = normalize(search.value.trim()).split(/\s+/);
      var count = 0;
      Array.from(results.children).forEach(function (row) {
        row.hidden = !terms.every(function (term) { return normalize(row.textContent).includes(term); });
        if (!row.hidden) count++;
      });
      results.scrollTop = 0;
      picker.querySelector('p').hidden = count > 0;
    }
    expand = function (on) {
      if (on) resetDesktopFilter();
      panel.hidden = !on;
      licenceButton.setAttribute('aria-expanded', String(on));
      if (on) {
        search.value = '';
        filter();
        search.focus();
      }
    };
    licenceButton.onclick = function () { expand(panel.hidden); };
    search.oninput = filter;
    picker.onkeydown = function (event) {
      if (event.key === 'Escape') { expand(false); focusLicence(); }
      if (event.target === search && event.key === 'Enter') event.preventDefault();
    };
    Array.from(licence.options).slice(1).forEach(function (option) {
      var row = document.createElement('button');
      row.type = 'button';
      row.value = option.value;
      var parts = option.text.split(' — ');
      row.textContent = parts[0];
      if (parts.length > 1) {
        var track = document.createElement('strong');
        track.textContent = parts.slice(1).join(' — ');
        row.append(track);
      }
      row.onclick = function () {
        licence.value = option.value;
        licence.dispatchEvent(new Event('change', { bubbles: true }));
        focusLicence();
      };
      results.append(row);
    });
  }
  function refresh() {
    expand(false);
    licenceButton.querySelector('span').textContent = (licence.selectedOptions[0] || licence.options[0]).text;
    Array.from(results.children).forEach(function (row) {
      row.setAttribute('aria-pressed', String(row.value === licence.value));
    });
  }
  licence.addEventListener('change', refresh);
  refresh();
  return { focus: focusLicence, refresh: refresh };
};
