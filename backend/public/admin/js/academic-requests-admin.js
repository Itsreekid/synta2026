// Admin « Demandes de changement de niveau » panel, shown on the students page above the list.
// Lists pending class/branch requests (oldest first) with Accepter / Refuser. Approval changes the student's
// class and branch, notifies the student and writes the admin audit log (server side, one transaction).
// Hidden while the feature's migration (202611300002) is not applied (API answers 503).
(function () {
  'use strict';
  var API = '/api/admin/academic-requests';
  var anchor = document.querySelector('.header');
  if (!anchor) return;

  var panel = document.createElement('section');
  panel.className = 'acr-panel';
  panel.hidden = true;
  panel.setAttribute('aria-labelledby', 'acr-title');
  panel.innerHTML = '<div class="acr-head"><h2 id="acr-title"><i class="fas fa-user-graduate" aria-hidden="true"></i> Demandes de changement de niveau <span class="acr-count" data-acr-count></span></h2>' +
    '<div class="acr-switch" role="group" aria-label="Affichage"><button type="button" class="btn acr-tab is-active" data-acr-view="pending">En attente</button>' +
    '<button type="button" class="btn acr-tab" data-acr-view="history">Historique</button></div></div>' +
    '<p class="acr-status" data-acr-status role="status"></p><div class="acr-list" data-acr-list></div>';
  anchor.insertAdjacentElement('afterend', panel);

  var style = document.createElement('style');
  style.textContent = '.acr-panel{background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:1.25rem;margin-bottom:2rem;box-shadow:0 1px 3px rgba(0,0,0,.04)}' +
    '.acr-panel[hidden],.acr-panel [hidden]{display:none!important}.acr-head{display:flex;justify-content:space-between;align-items:center;gap:1rem;flex-wrap:wrap;margin-bottom:.75rem}' +
    '.acr-head h2{margin:0;font-size:1.1rem;display:flex;align-items:center;gap:.5rem;color:#1E3448}.acr-head h2 i{color:#ff7b1a}' +
    '.acr-count{background:#fff1e6;color:#b4510a;border-radius:999px;padding:.1rem .6rem;font-size:.85rem}.acr-count:empty{display:none}' +
    '.acr-switch{display:flex;gap:.5rem}.acr-tab{min-height:40px;background:#f8fafc;border:1px solid #e2e8f0;color:#1E3448}.acr-tab.is-active{background:#1E3448;color:#fff;border-color:#1E3448}' +
    '.acr-status{margin:.25rem 0;color:#64748b}.acr-status:empty{display:none}.acr-list{display:grid;gap:.75rem}' +
    '.acr-item{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:1rem;align-items:start;border:1px solid #e2e8f0;border-radius:12px;padding:1rem}' +
    '.acr-who{font-weight:700}.acr-mail{color:#64748b;font-size:.85rem;overflow-wrap:anywhere}.acr-change{margin:.5rem 0 0;font-size:.95rem}.acr-change strong{color:#b4510a}' +
    '.acr-msg{margin:.5rem 0 0;padding:.5rem .75rem;background:#f8fafc;border-radius:8px;color:#334155;white-space:pre-wrap;overflow-wrap:anywhere}' +
    '.acr-meta{margin:.4rem 0 0;color:#94a3b8;font-size:.8rem}.acr-warn{margin:.4rem 0 0;color:#b45309;font-size:.85rem}' +
    '.acr-actions{display:flex;flex-direction:column;gap:.5rem;min-width:180px}.acr-actions .btn{min-height:42px;justify-content:center}' +
    '.acr-reject-box{display:flex;flex-direction:column;gap:.5rem}.acr-reject-box textarea{width:100%;min-height:70px;border:1px solid #cbd5e1;border-radius:8px;padding:.5rem;font-family:inherit;box-sizing:border-box}' +
    '.acr-approve{background:#16a34a;color:#fff}.acr-reject{background:#fff;color:#b42318;border:1px solid #fecdca}' +
    '.acr-badge{display:inline-block;border-radius:999px;padding:.1rem .6rem;font-size:.8rem;font-weight:700}.acr-badge--approved{background:#ecfdf3;color:#067647}.acr-badge--rejected{background:#fef3f2;color:#b42318}.acr-badge--cancelled{background:#f1f5f9;color:#475569}' +
    '@media(max-width:640px){.acr-item{grid-template-columns:1fr}.acr-actions{min-width:0}}';
  document.head.append(style);

  var list = panel.querySelector('[data-acr-list]');
  var status = panel.querySelector('[data-acr-status]');
  var count = panel.querySelector('[data-acr-count]');
  var view = 'pending';
  var STATUS_LABELS = { approved: 'Acceptée', rejected: 'Refusée', cancelled: 'Annulée par l’étudiant' };

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }
  function date(value) {
    return value ? new Date(value).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) : '';
  }

  async function request(path, options) {
    var response = await fetch(path, Object.assign({ credentials: 'same-origin' }, options || {}));
    var data = {};
    try { data = await response.json(); } catch (ignored) { /* empty */ }
    if (!response.ok) { var error = new Error(data.error || 'Action impossible. Réessayez.'); error.status = response.status; throw error; }
    return data;
  }

  function card(item) {
    var row = el('article', 'acr-item');
    var info = el('div');
    var who = el('div', 'acr-who', item.student.name || 'Étudiant');
    var mail = el('div', 'acr-mail', item.student.email || '');
    var change = el('p', 'acr-change');
    change.append(document.createTextNode(item.currentLabel + ' → '), el('strong', null, item.requestedLabel));
    info.append(who, mail, change);
    if (item.status === 'pending' && item.student.currentLabel !== item.currentLabel) {
      info.append(el('p', 'acr-warn', 'Le profil a changé depuis la demande (actuellement : ' + item.student.currentLabel + ').'));
    }
    if (item.message) info.append(el('p', 'acr-msg', item.message));
    info.append(el('p', 'acr-meta', 'Envoyée le ' + date(item.createdAt) +
      (item.status !== 'pending' ? ' · traitée le ' + date(item.resolvedAt) + (item.reviewerName ? ' par ' + item.reviewerName : '') : '')));
    if (item.status !== 'pending' && item.adminNote) info.append(el('p', 'acr-msg', 'Note : ' + item.adminNote));
    row.append(info);

    var actions = el('div', 'acr-actions');
    if (item.status === 'pending') {
      var approve = el('button', 'btn acr-approve', 'Accepter');
      approve.type = 'button';
      var reject = el('button', 'btn acr-reject', 'Refuser');
      reject.type = 'button';
      var box = el('div', 'acr-reject-box');
      box.hidden = true;
      var note = el('textarea');
      note.maxLength = 500;
      note.placeholder = 'Raison (facultatif, visible par l’étudiant)';
      note.setAttribute('aria-label', 'Raison du refus');
      var confirmReject = el('button', 'btn acr-reject', 'Confirmer le refus');
      confirmReject.type = 'button';
      box.append(note, confirmReject);
      approve.addEventListener('click', function () {
        if (!window.confirm('Accepter : ' + (item.student.name || 'cet étudiant') + ' passe en « ' + item.requestedLabel + ' » ?')) return;
        decide(item, 'approve', '', [approve, reject, confirmReject]);
      });
      reject.addEventListener('click', function () { box.hidden = !box.hidden; if (!box.hidden) note.focus(); });
      confirmReject.addEventListener('click', function () { decide(item, 'reject', note.value, [approve, reject, confirmReject]); });
      actions.append(approve, reject, box);
    } else {
      actions.append(el('span', 'acr-badge acr-badge--' + item.status, STATUS_LABELS[item.status] || item.status));
    }
    row.append(actions);
    return row;
  }

  async function decide(item, decision, note, controls) {
    controls.forEach(function (button) { button.disabled = true; });
    status.textContent = 'Enregistrement…';
    try {
      await request(API + '/' + encodeURIComponent(item.id) + '/review', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ decision: decision, note: note }),
      });
      status.textContent = decision === 'approve' ? 'Demande acceptée : le profil de l’étudiant est mis à jour.' : 'Demande refusée. L’étudiant est prévenu.';
      await load();
      if (typeof window.fetchAndRenderStudents === 'function') window.fetchAndRenderStudents();
    } catch (error) {
      status.textContent = error.message;
      controls.forEach(function (button) { button.disabled = false; });
      if (error.status === 409) load();
    }
  }

  async function load() {
    try {
      var data = await request(API + '?status=' + view);
      panel.hidden = false;
      count.textContent = data.pendingCount ? String(data.pendingCount) : '';
      list.replaceChildren.apply(list, data.requests.map(card));
      if (!data.requests.length) list.append(el('p', 'acr-status', view === 'pending' ? 'Aucune demande en attente.' : 'Aucune demande traitée pour le moment.'));
    } catch (error) {
      if (error.status === 503 || error.status === 404) { panel.hidden = true; return; }
      panel.hidden = false;
      status.textContent = error.message;
    }
  }

  panel.querySelectorAll('[data-acr-view]').forEach(function (button) {
    button.addEventListener('click', function () {
      view = button.dataset.acrView;
      panel.querySelectorAll('[data-acr-view]').forEach(function (other) { other.classList.toggle('is-active', other === button); });
      status.textContent = '';
      load();
    });
  });
  load();
})();
