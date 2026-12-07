// =====================================================
// « XP et niveaux » (admin) — pages/learning-xp.html. Talks to /api/admin/learning/xp/* (requireAdmin + Studio flag;
// 503 until the Phase 2 migration). Text is always inserted with textContent. Every change is audited server-side.
// =====================================================
(function () {
  'use strict';
  var API = '/api/admin/learning/xp';
  var RANK_ART = ['novice', 'learner', 'explorer', 'achiever', 'builder', 'specialist', 'expert', 'master', 'grandmaster', 'legend'];
  var overview = null;
  var student = null;

  function $(id) { return document.getElementById(id); }
  function el(tag, attrs, text) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) {
      if (key === 'className') node.className = attrs[key];
      else if (attrs[key] !== undefined && attrs[key] !== null && attrs[key] !== false) node.setAttribute(key, attrs[key] === true ? '' : attrs[key]);
    });
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }
  function api(method, path, body) {
    return fetch(API + path, {
      method: method, credentials: 'same-origin',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (data) {
        if (!response.ok || data.success === false) {
          var error = new Error(data.error || ('Erreur ' + response.status));
          error.errors = data.errors; error.status = response.status;
          throw error;
        }
        return data;
      });
    });
  }
  function say(message, ok) {
    var box = $('studio-alert');
    box.textContent = '';
    if (!message) return;
    box.appendChild(el('div', { className: ok ? 'notice' : 'errors' }, message));
    box.scrollIntoView({ block: 'nearest' });
    if (ok) setTimeout(function () { if (box.textContent === message) box.textContent = ''; }, 4000);
  }
  function fail(error) {
    var detail = (error.errors || []).map(function (item) { return item.path + ' : ' + item.message; }).join(' · ');
    say(error.message + (detail ? ' (' + detail + ')' : ''), false);
  }
  function num(value) { return Number(value || 0).toLocaleString('fr-FR'); }
  function intOf(input) { return input.value === '' ? null : Number(input.value); }
  function date(value) { return new Date(value).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }); }

  // ── État + réglages ──
  function drawStatus() {
    var s = overview.status;
    var flags = s.flags;
    var facts = [
      ['XP gagnés aujourd’hui', num(s.xp_today) + ' XP'],
      ['Événements d’apprentissage aujourd’hui', num(s.events_today)],
      ['Élèves au plafond aujourd’hui', num(s.students_at_cap_today)],
      ['Élèves avec des XP', num(s.students_with_xp)],
      ['Totaux à recalculer', s.inconsistent_totals ? num(s.inconsistent_totals) + ' (utilise « Recalculer »)' : 'Aucun'],
      ['XP élèves (LEARNING_XP_ENABLED)', flags.xp ? 'Activé' : 'Désactivé'],
      ['Mini-défis corrigés par le serveur', flags.quizServerGrading ? 'Activé' : 'Désactivé'],
      ['Preuve de visionnage des vidéos', flags.lessonEvidence ? 'Activé' : 'Désactivé'],
      ['Liste pilote', flags.pilot ? flags.pilot + ' élève(s)'
        : (flags.allStudents ? 'Aucune : tous les élèves (LEARNING_XP_ALL_STUDENTS)' : 'Aucune : XP inactifs pour les élèves')],
    ];
    $('xp-status').replaceChildren.apply($('xp-status'), facts.map(function (fact) {
      var row = el('div');
      row.append(el('dt', null, fact[0]), el('dd', null, fact[1]));
      return row;
    }));
  }
  function drawSettings() {
    var form = $('xp-settings');
    form.globalDailyCap.value = overview.settings.globalDailyCap;
    form.numerator.value = overview.settings.quizPass.numerator;
    form.denominator.value = overview.settings.quizPass.denominator;
    form.timezone.value = overview.settings.timezone;
  }

  // ── Règles ──
  function drawRules() {
    var body = $('xp-rule-rows');
    body.replaceChildren.apply(body, overview.rules.map(function (rule) {
      var row = el('tr');
      var name = el('td');
      name.append(el('strong', null, rule.label_fr), el('div', { className: 'muted' }, rule.event_type + ' · révision ' + rule.revision));
      var amount = el('input', { type: 'number', min: 0, max: 1000, value: rule.amount, 'aria-label': 'XP pour ' + rule.label_fr, className: 'xp-num' });
      var byDifficulty = el('td');
      var difficultyInputs = [];
      if (rule.amount_by_difficulty) {
        for (var level = 1; level <= 5; level++) {
          var input = el('input', { type: 'number', min: 0, max: 1000, value: rule.amount_by_difficulty[level] ?? '', 'aria-label': 'Difficulté ' + level, className: 'xp-num xp-num--small' });
          difficultyInputs.push(input);
          byDifficulty.appendChild(input);
        }
      } else byDifficulty.appendChild(el('span', { className: 'muted' }, '—'));
      var cap = el('input', { type: 'number', min: 0, max: 10000, value: rule.daily_cap ?? '', placeholder: 'aucun', 'aria-label': 'Plafond quotidien', className: 'xp-num' });
      var active = el('input', { type: 'checkbox', 'aria-label': 'Règle active' });
      active.checked = rule.active;
      var save = el('button', { type: 'button', className: 'btn btn-light' }, 'Enregistrer');
      save.addEventListener('click', function () {
        var body = { amount: intOf(amount), dailyCap: intOf(cap), active: active.checked };
        if (difficultyInputs.length) {
          body.amountByDifficulty = {};
          difficultyInputs.forEach(function (input, index) { if (input.value !== '') body.amountByDifficulty[index + 1] = Number(input.value); });
        }
        save.disabled = true;
        api('PUT', '/rules/' + encodeURIComponent(rule.event_type), body)
          .then(function () { say('Règle « ' + rule.label_fr + ' » enregistrée.', true); return load(); })
          .catch(fail).then(function () { save.disabled = false; });
      });
      var tdAmount = el('td'); tdAmount.appendChild(amount);
      var tdCap = el('td'); tdCap.appendChild(cap);
      var tdActive = el('td'); tdActive.appendChild(active);
      var tdSave = el('td'); tdSave.appendChild(save);
      row.append(name, tdAmount, byDifficulty, tdCap, tdActive, tdSave);
      return row;
    }));
  }

  // ── Niveaux ──
  function curveLevels() {
    var form = $('xp-curve');
    var a = Number(form.a.value), b = Number(form.b.value), count = Number(form.count.value);
    var levels = [];
    for (var level = 1; level <= count; level++) { var n = level - 1; levels.push({ level: level, threshold: a * n + b * n * (n - 1) }); }
    return levels;
  }
  function drawLevels(levels) {
    var table = $('xp-levels');
    var rows = [];
    var head = el('tr');
    head.appendChild(el('th', null, 'Niveaux'));
    for (var column = 0; column < 10; column++) head.appendChild(el('th', null, '+' + column));
    rows.push(head);
    for (var start = 0; start < levels.length; start += 10) {
      var row = el('tr');
      row.appendChild(el('th', null, (start + 1) + '–' + Math.min(levels.length, start + 10)));
      for (var index = start; index < start + 10; index++) row.appendChild(el('td', null, levels[index] ? num(levels[index].threshold) : ''));
      rows.push(row);
    }
    table.replaceChildren.apply(table, rows);
  }
  function sendLevels(extra) {
    return api('PUT', '/levels', Object.assign({ levels: curveLevels() }, extra));
  }

  // ── Rangs ──
  function drawRanks() {
    var body = $('xp-rank-rows');
    body.replaceChildren.apply(body, overview.ranks.map(function (rank) {
      var row = el('tr');
      var art = el('td');
      var image = el('img', { src: RANK_ART.indexOf(rank.key) >= 0 ? '/source/gamification/rank-' + rank.key + '-96.webp' : '/source/gamification/xp-shield-96.webp', width: 44, height: 44, alt: '' });
      art.appendChild(image);
      var inputs = ['fr', 'en', 'ar'].map(function (locale) {
        return el('input', { type: 'text', maxlength: 30, value: (rank.labels || {})[locale] || '', 'aria-label': 'Nom ' + locale, dir: locale === 'ar' ? 'rtl' : 'ltr' });
      });
      var save = el('button', { type: 'button', className: 'btn btn-light' }, 'Enregistrer');
      save.addEventListener('click', function () {
        save.disabled = true;
        api('PUT', '/ranks/' + rank.position, { labels: { fr: inputs[0].value, en: inputs[1].value, ar: inputs[2].value } })
          .then(function () { say('Rang enregistré.', true); return load(); })
          .catch(fail).then(function () { save.disabled = false; });
      });
      row.append(art, el('td', null, String(rank.firstLevel)));
      inputs.forEach(function (input) { var cell = el('td'); cell.appendChild(input); row.appendChild(cell); });
      var cell = el('td'); cell.appendChild(save); row.appendChild(cell);
      return row;
    }));
  }

  // ── Élèves ──
  var cursor = null;
  function openStudent(id, append) {
    return api('GET', '/students/' + id + (append && cursor ? '?before=' + cursor : '')).then(function (data) {
      student = data.student;
      cursor = data.nextCursor;
      $('xp-student').hidden = false;
      $('xp-student-name').textContent = data.student.name + ' (' + data.student.email + ')';
      var p = data.summary.progress;
      $('xp-student-summary').textContent = num(p.total) + ' XP · niveau ' + p.level + (p.rank ? ' · ' + p.rank.label : '') +
        ' · aujourd’hui ' + num(data.summary.today.earned) + ' / ' + num(data.summary.today.cap) + ' XP';
      var body = $('xp-ledger');
      if (!append) body.replaceChildren();
      data.entries.forEach(function (entry) {
        var row = el('tr');
        var detail = entry.kind === 'award'
          ? (entry.source_title || entry.source_id || '') + (entry.computation && entry.computation.cappedFrom ? ' (plafond : ' + entry.computation.cappedFrom + ' prévus)' : '') + ' · règle r' + entry.rule_revision
          : (entry.reason || '') + (entry.created_by_name ? ' · ' + entry.created_by_name : '');
        var action = el('td');
        if (entry.amount > 0 && entry.kind !== 'reversal' && !entry.reversed) {
          var undo = el('button', { type: 'button', className: 'btn btn-danger' }, 'Annuler');
          undo.addEventListener('click', function () {
            var reason = window.prompt('Motif de l’annulation (10 caractères minimum) :');
            if (!reason) return;
            api('POST', '/ledger/' + entry.id + '/reverse', { reason: reason })
              .then(function () { say('Attribution annulée.', true); return openStudent(student.id); })
              .catch(fail);
          });
          action.appendChild(undo);
        } else if (entry.reversed) action.appendChild(el('span', { className: 'muted' }, 'Annulée'));
        row.append(el('td', null, date(entry.created_at)), el('td', null, entry.label), el('td', null, (entry.amount > 0 ? '+' : '') + entry.amount), el('td', null, detail), action);
        body.appendChild(row);
      });
      if (!body.children.length) body.appendChild(el('tr', null)).appendChild(el('td', { colspan: 5, className: 'muted' }, 'Aucune entrée.'));
      $('xp-ledger-more').hidden = !cursor;
    }).catch(fail);
  }

  function load() {
    return api('GET', '').then(function (data) {
      overview = data;
      drawStatus(); drawSettings(); drawRules(); drawRanks(); drawLevels(data.levels);
    }).catch(function (error) {
      if (error.status === 503) say('XP et niveaux seront disponibles après la migration Phase 2 (202612070001_learning_xp.sql).', false);
      else fail(error);
    });
  }

  $('xp-settings').addEventListener('submit', function (event) {
    event.preventDefault();
    var form = event.currentTarget;
    api('PUT', '/settings', {
      globalDailyCap: intOf(form.globalDailyCap), timezone: form.timezone.value.trim(),
      quizPass: { numerator: intOf(form.numerator), denominator: intOf(form.denominator) },
    }).then(function () { say('Réglages enregistrés.', true); return load(); }).catch(fail);
  });
  $('xp-curve').addEventListener('input', function () { drawLevels(curveLevels()); $('xp-curve-impact').textContent = ''; });
  $('xp-curve-preview').addEventListener('click', function () {
    sendLevels({ preview: true }).then(function (result) {
      $('xp-curve-impact').textContent = result.raised + ' élève(s) monteraient de niveau, ' + result.lowered + ' descendraient.';
    }).catch(fail);
  });
  $('xp-curve').addEventListener('submit', function (event) {
    event.preventDefault();
    sendLevels({}).catch(function (error) {
      if (error.status !== 409) throw error;
      if (!window.confirm(error.message)) return null;
      return sendLevels({ confirmLower: true });
    }).then(function (result) { if (result) { say(result.count + ' niveaux enregistrés.', true); return load(); } }).catch(fail);
  });
  $('xp-recompute').addEventListener('click', function () {
    api('POST', '/recompute', {}).then(function (result) { say(result.fixed + ' total(aux) corrigé(s) depuis le registre.', true); return load(); }).catch(fail);
  });
  $('xp-search').addEventListener('submit', function (event) {
    event.preventDefault();
    var query = event.currentTarget.q.value.trim();
    api('GET', '/students?q=' + encodeURIComponent(query)).then(function (data) {
      var list = $('xp-results');
      list.replaceChildren.apply(list, data.students.map(function (item) {
        var entry = el('li');
        var button = el('button', { type: 'button', className: 'row-title' }, item.name + ' — ' + item.email);
        button.addEventListener('click', function () { cursor = null; openStudent(item.id); });
        entry.append(button, el('span', { className: 'muted' }, ' ' + num(item.total) + ' XP'));
        return entry;
      }));
      if (!data.students.length) list.appendChild(el('li', { className: 'muted' }, 'Aucun élève trouvé.'));
    }).catch(fail);
  });
  $('xp-ledger-more').addEventListener('click', function () { if (student) openStudent(student.id, true); });
  $('xp-adjust').addEventListener('submit', function (event) {
    event.preventDefault();
    if (!student) return;
    var form = event.currentTarget;
    api('POST', '/students/' + student.id + '/adjust', { amount: intOf(form.amount), reason: form.reason.value.trim() })
      .then(function (result) { form.reset(); say('Ajustement enregistré. Nouveau total : ' + num(result.total) + ' XP.', true); return openStudent(student.id); })
      .catch(fail);
  });

  load();
})();
