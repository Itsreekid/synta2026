// « Demander un changement » on /app/profile (Informations tab).
// The class/branch selects stay locked; this script unlocks them only while a request is being written, sends it to
// POST /api/user/academic-request and shows its status. The account itself changes only after an admin approves.
(function () {
  'use strict';
  var root = document.querySelector('[data-academic]');
  var classSelect = document.getElementById('user-class');
  var branchSelect = document.getElementById('user-branch');
  if (!root || !classSelect || !branchSelect) return;
  var API = '/api/user/academic-request';
  var ALLOWED_CLASSES = ['1ere', '2eme', '3eme', 'bac'];
  var status = root.querySelector('[data-academic-status]');
  var form = root.querySelector('[data-academic-form]');
  var message = document.getElementById('academic-message');
  var error = root.querySelector('[data-academic-error]');
  var hint = root.querySelector('[data-academic-hint]');
  var originalHint = hint.textContent;
  var licence = document.getElementById('academic-licence');
  var buttons = {};
  root.querySelectorAll('[data-academic-action]').forEach(function (button) { buttons[button.dataset.academicAction] = button; });
  var schoolFields = [classSelect.closest('.sa-field'), branchSelect.closest('.sa-field')];
  var faculty = schoolFields.every(function (field) { return field && field.hidden; });
  var original = { userClass: classSelect.value, branch: branchSelect.value };
  var busy = false;

  function toast(text, type) {
    if (typeof window.showMessage === 'function') window.showMessage(text, type || 'success');
  }
  function showError(text) { error.textContent = text || ''; error.hidden = !text; }

  // 1ère année has no branch; every later year needs one. « Autre » is not offered in a request.
  function syncBranch() {
    var firstYear = classSelect.value === '1ere';
    branchSelect.disabled = firstYear || !editing();
    if (firstYear) branchSelect.value = '';
  }
  function editing() { return !form.hidden; }
  function setOptionsForRequest(on) {
    [classSelect, branchSelect].forEach(function (select) {
      Array.prototype.forEach.call(select.options, function (option) {
        var allowed = option.value === '' ? select === branchSelect
          : select === classSelect ? ALLOWED_CLASSES.indexOf(option.value) !== -1 : option.value !== 'other';
        option.hidden = on && !allowed;
        option.disabled = on && !allowed;
      });
    });
  }

  var picker = licence && window.createLicencePicker?.(licence);
  function focusLicence() { (picker || licence).focus(); }
  if (licence) licence.onchange = function () {
    schoolFields.forEach(function (field) { field.hidden = licence.value !== '_school'; });
    classSelect.disabled = licence.value !== '_school';
    syncBranch();
    if (classSelect.disabled) branchSelect.disabled = true;
  };
  function open() {
    form.hidden = false;
    showError('');
    setOptionsForRequest(true);
    if (faculty) schoolFields.forEach(function (field) { field.hidden = false; });
    classSelect.disabled = false;
    if (ALLOWED_CLASSES.indexOf(classSelect.value) === -1) classSelect.value = '';
    syncBranch();
    hint.textContent = 'Choisis ton nouveau niveau et ta branche, puis envoie la demande. L’équipe Synta la vérifie avant tout changement.';
    buttons.open.hidden = true;
    buttons.close.hidden = false;
    buttons.send.hidden = false;
    if (licence) {
      licence.value = '';
      licence.onchange();
      picker?.refresh();
      hint.textContent = originalHint;
      focusLicence();
    } else classSelect.focus();
  }
  function close() {
    form.hidden = true;
    message.value = '';
    showError('');
    setOptionsForRequest(false);
    classSelect.value = original.userClass;
    branchSelect.value = original.branch;
    if (faculty) schoolFields.forEach(function (field) { field.hidden = true; });
    classSelect.disabled = true;
    branchSelect.disabled = true;
    hint.textContent = originalHint;
    buttons.close.hidden = true;
    buttons.send.hidden = true;
  }

  function notice(kind, icon, title, text) {
    var box = document.createElement('div');
    box.className = 'pf-notice pf-notice--' + kind;
    var i = document.createElement('i');
    i.className = 'fas ' + icon;
    i.setAttribute('aria-hidden', 'true');
    var body = document.createElement('div');
    var heading = document.createElement('p');
    heading.className = 'pf-notice__title';
    heading.textContent = title;
    var line = document.createElement('p');
    line.className = 'pf-notice__text';
    line.textContent = text;
    body.append(heading, line);
    box.append(i, body);
    return box;
  }

  function render(state) {
    original = { userClass: state.current.userClass, branch: state.current.branch };
    status.replaceChildren();
    if (state.pending) {
      status.append(notice('pending', 'fa-hourglass-half', 'Demande en attente de validation',
        state.pending.currentLabel + ' → ' + state.pending.requestedLabel));
    } else if (state.latest) {
      var ok = state.latest.status === 'approved';
      status.append(notice(ok ? 'ok' : 'no', ok ? 'fa-circle-check' : 'fa-circle-xmark', ok ? 'Changement accepté' : 'Demande refusée',
        state.latest.requestedLabel + (state.latest.adminNote ? ' — ' + state.latest.adminNote : '')));
    }
    status.hidden = !status.children.length;
    close();
    buttons.open.hidden = Boolean(state.pending);
    buttons.withdraw.hidden = !state.pending;
  }

  async function call(method, body) {
    var response = await fetch(API, {
      method: method, credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    var data = {};
    try { data = await response.json(); } catch (ignored) { /* empty body */ }
    if (!response.ok) throw new Error(data.error || 'La demande n’a pas pu être envoyée. Réessaie.');
    return data;
  }

  async function run(button, work) {
    if (busy) return;
    busy = true;
    button.disabled = true;
    try { await work(); } catch (failure) { showError(failure.message); if (form.hidden) toast(failure.message, 'error'); }
    finally { busy = false; button.disabled = false; }
  }

  buttons.open.addEventListener('click', open);
  buttons.close.addEventListener('click', function () { close(); buttons.open.focus(); });
  classSelect.addEventListener('change', syncBranch);
  buttons.send.addEventListener('click', function () {
    showError('');
    if (licence && licence.value !== '_school') {
      if (!licence.value) { showError('Choisis une licence.'); focusLicence(); return; }
      send({ requestedLicence: licence.value, message: message.value });
      return;
    }
    if (!classSelect.value) { showError('Choisis ton niveau scolaire.'); classSelect.focus(); return; }
    if (classSelect.value !== '1ere' && !branchSelect.value) { showError('Choisis ta branche.'); branchSelect.focus(); return; }
    if (classSelect.value === original.userClass && (classSelect.value === '1ere' || branchSelect.value === original.branch)) {
      showError('C’est déjà ton niveau et ta branche actuels.'); return;
    }
    send({ requestedClass: classSelect.value, requestedBranch: branchSelect.value || null, message: message.value });
  });
  function send(payload) {
    run(buttons.send, async function () {
      var data = await call('POST', payload);
      render(data.state);
      toast('Demande envoyée. Tu seras prévenu dès qu’elle sera traitée.');
      buttons.withdraw.focus();
    });
  }
  buttons.withdraw.addEventListener('click', function () {
    run(buttons.withdraw, async function () {
      var data = await call('DELETE');
      render(data.state);
      toast('Ta demande a été annulée.', 'info');
      buttons.open.focus();
    });
  });
})();
