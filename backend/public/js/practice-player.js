// =====================================================
// « Entraînement » — student practice page (learning engine Phase 1)
// Programmes → activities → an activity sheet. URLs stay deep-linkable:
//   /app/entrainement?programme=<id>                 a programme's activities
//   /app/entrainement?programme=<id>&activite=<id>   an open activity (the sheet is a history entry: back closes it)
// The server picks the version, grades the answer and returns the correction; this page never sees an answer first.
// =====================================================
(function () {
  var root = document.getElementById('practice-root');
  if (!root || root.dataset.ready) return;
  root.dataset.ready = '1';

  var programmesBox = document.getElementById('practice-programmes');
  var programmeBox = document.getElementById('practice-programme');
  var activitiesList = document.getElementById('practice-activities');
  var sheet = document.getElementById('practice-sheet');
  var sheetBody = document.getElementById('practice-sheet-body');
  var sheetTitle = document.getElementById('practice-sheet-title');
  var sheetKind = document.getElementById('practice-sheet-kind');
  var submitButton = document.getElementById('practice-submit');
  var errorBox = document.getElementById('practice-error');

  var state = { programmes: null, programme: null, activities: [], attempt: null, renderer: null, opener: null };

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  /** Purchase entry point, kept in one place so a store build (TWA) can hide it by clearing data-offer-link. */
  function practiceOfferLink() {
    return root.dataset.offerLink || null;
  }

  function api(method, url, body) {
    return fetch(url, {
      method: method,
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (data) {
        if (response.status === 401) { window.location.href = '/login?next=' + encodeURIComponent(location.pathname + location.search); }
        if (!response.ok || data.success === false) {
          var error = new Error(data.error || 'Connexion impossible. Vérifie ta connexion et réessaie.');
          error.status = response.status; error.data = data;
          throw error;
        }
        return data;
      });
    }, function () {
      throw new Error('Connexion impossible. Vérifie ta connexion et réessaie.');
    });
  }

  function params() { return new URLSearchParams(location.search); }
  function urlFor(programmeId, activityId) {
    var query = new URLSearchParams();
    if (programmeId) query.set('programme', programmeId);
    if (activityId) query.set('activite', activityId);
    var text = query.toString();
    return location.pathname + (text ? '?' + text : '');
  }

  function difficulty(level) {
    var dots = el('span', 'px-difficulty');
    dots.setAttribute('aria-label', 'Difficulté ' + level + ' sur 5');
    for (var i = 1; i <= 5; i += 1) dots.appendChild(el('span', i <= level ? 'is-on' : ''));
    return dots;
  }

  function minutes(seconds) {
    var value = Math.max(1, Math.round(seconds / 60));
    return value + ' min';
  }

  // ── Programmes ──
  function programmeRow(programme, discover) {
    var item = el('li', 'px-track' + (discover ? ' is-discover' : ''));
    var text = el('div', 'px-track-text');
    text.appendChild(el('h3', '', programme.title));
    var meta = [programme.kind === 'academic' ? 'Programme de ta classe' : 'Programme libre'];
    if (programme.subject) meta.push(programme.subject);
    meta.push(programme.activity_count + (programme.activity_count > 1 ? ' exercices' : ' exercice'));
    text.appendChild(el('p', 'px-sub', meta.join(', ')));
    if (programme.description && discover) text.appendChild(el('p', 'px-track-desc', programme.description));
    item.appendChild(text);
    if (discover) {
      var join = el('button', 'px-secondary', 'Rejoindre');
      join.type = 'button';
      join.addEventListener('click', function () {
        join.disabled = true;
        api('POST', '/api/learning/programmes/' + programme.id + '/join', {}).then(function () {
          return loadProgrammes();
        }).catch(function (error) { join.disabled = false; flash(error.message); });
      });
      item.appendChild(join);
    } else {
      var total = Math.max(programme.activity_count, 0);
      var done = Math.min(programme.solved_count, total);
      var bar = el('div', 'px-progress');
      bar.setAttribute('role', 'progressbar');
      bar.setAttribute('aria-valuemin', '0');
      bar.setAttribute('aria-valuemax', String(total));
      bar.setAttribute('aria-valuenow', String(done));
      bar.setAttribute('aria-label', done + ' exercices réussis sur ' + total);
      var fill = el('span');
      fill.style.width = (total ? Math.round(done / total * 100) : 0) + '%';
      bar.appendChild(fill);
      var count = el('span', 'px-progress-count', done + ' / ' + total);
      var open = el('a', 'px-track-link');
      open.href = urlFor(programme.id);
      open.setAttribute('aria-label', 'Ouvrir ' + programme.title);
      open.addEventListener('click', function (event) {
        event.preventDefault();
        history.pushState({ practice: 'programme' }, '', urlFor(programme.id));
        route();
      });
      item.appendChild(bar);
      item.appendChild(count);
      item.appendChild(open);
    }
    return item;
  }

  function flash(message) {
    var note = programmesBox.querySelector('.px-flash') || el('p', 'px-flash');
    note.setAttribute('role', 'alert');
    note.textContent = message;
    programmesBox.prepend(note);
  }

  function renderProgrammes(data) {
    programmesBox.textContent = '';
    if (data.level) document.getElementById('practice-level').textContent = 'Classe : ' + data.level + '. Des exercices courts, corrigés tout de suite.';
    var mine = el('section', 'px-group');
    mine.appendChild(el('h2', '', 'Mes programmes'));
    if (data.following.length) {
      var list = el('ul', 'px-tracks');
      data.following.forEach(function (programme) { list.appendChild(programmeRow(programme, false)); });
      mine.appendChild(list);
    } else {
      mine.appendChild(el('p', 'px-empty', 'Aucun programme pour ta classe pour le moment. Rejoins un programme libre ci-dessous ou reviens bientôt.'));
    }
    programmesBox.appendChild(mine);
    if (data.discover.length) {
      var other = el('section', 'px-group');
      other.appendChild(el('h2', '', 'Programmes libres'));
      other.appendChild(el('p', 'px-sub', 'Ouverts à tous, en plus de ta classe. Tu peux les quitter quand tu veux.'));
      var discover = el('ul', 'px-tracks');
      data.discover.forEach(function (programme) { discover.appendChild(programmeRow(programme, true)); });
      other.appendChild(discover);
      programmesBox.appendChild(other);
    }
  }

  function loadProgrammes() {
    return api('GET', '/api/learning/programmes').then(function (data) {
      state.programmes = data;
      renderProgrammes(data);
    }).catch(function (error) {
      programmesBox.textContent = '';
      programmesBox.appendChild(el('p', 'px-error', error.message));
    });
  }

  // ── One programme ──
  function activityRow(activity) {
    var item = el('li', 'px-activity' + (activity.locked ? ' is-locked' : '') + (activity.solved ? ' is-solved' : ''));
    var status = el('span', 'px-activity-status');
    status.innerHTML = activity.locked ? '<i class="fas fa-lock" aria-hidden="true"></i>'
      : activity.solved ? '<i class="fas fa-check" aria-hidden="true"></i>' : '';
    status.setAttribute('aria-label', activity.locked ? 'Verrouillé' : activity.solved ? 'Réussi' : 'À faire');
    status.setAttribute('role', 'img');
    item.appendChild(status);
    var text = el('div', 'px-activity-text');
    text.appendChild(el('h3', '', activity.title));
    var meta = el('p', 'px-activity-meta');
    meta.appendChild(el('span', '', activity.typeLabel));
    meta.appendChild(difficulty(activity.difficulty));
    meta.appendChild(el('span', '', minutes(activity.estimated_seconds)));
    text.appendChild(meta);
    item.appendChild(text);
    if (activity.locked) {
      var lock = el('div', 'px-locked');
      lock.appendChild(el('span', '', 'Inclus dans une offre Premium'));
      var link = practiceOfferLink();
      if (link) {
        var offer = el('a', 'px-offer-link', 'Découvrir l’offre');
        offer.href = link;
        lock.appendChild(offer);
      }
      item.appendChild(lock);
    } else {
      var open = el('button', 'px-activity-open');
      open.type = 'button';
      open.setAttribute('aria-label', (activity.solved ? 'Refaire ' : 'Commencer ') + activity.title);
      open.addEventListener('click', function () {
        state.opener = open;
        history.pushState({ practice: 'sheet' }, '', urlFor(state.programme.id, activity.id));
        route();
      });
      item.appendChild(open);
    }
    return item;
  }

  function showProgramme(programmeId) {
    programmesBox.hidden = true;
    programmeBox.hidden = false;
    if (state.programme && state.programme.id === programmeId) return Promise.resolve();
    document.getElementById('practice-programme-title').textContent = 'Chargement…';
    document.getElementById('practice-programme-meta').textContent = '';
    activitiesList.textContent = '';
    return api('GET', '/api/learning/programmes/' + encodeURIComponent(programmeId) + '/activities').then(function (data) {
      state.programme = data.programme;
      state.activities = data.activities;
      document.getElementById('practice-programme-title').textContent = data.programme.title;
      var solved = data.activities.filter(function (activity) { return activity.solved; }).length;
      document.getElementById('practice-programme-meta').textContent = solved + ' réussi' + (solved > 1 ? 's' : '') + ' sur ' + data.activities.length;
      var actions = document.getElementById('practice-programme-actions');
      if (actions) actions.remove();
      if (data.programme.kind === 'independent') {
        actions = el('p', 'px-programme-actions');
        actions.id = 'practice-programme-actions';
        var leave = el('button', 'px-text-btn', 'Quitter ce programme');
        leave.type = 'button';
        leave.addEventListener('click', function () {
          if (!window.confirm('Quitter « ' + data.programme.title + ' » ? Tes exercices réussis restent enregistrés.')) return;
          api('POST', '/api/learning/programmes/' + data.programme.id + '/leave', {}).then(function () {
            state.programme = null;
            history.pushState({}, '', urlFor());
            route();
          }).catch(function (error) { window.alert(error.message); });
        });
        actions.appendChild(leave);
        document.querySelector('.px-programme-head').appendChild(actions);
      }
      if (!data.activities.length) {
        activitiesList.appendChild(el('li', 'px-empty', 'Les exercices de ce programme arrivent bientôt.'));
      }
      data.activities.forEach(function (activity) { activitiesList.appendChild(activityRow(activity)); });
    }).catch(function (error) {
      state.programme = null;
      document.getElementById('practice-programme-title').textContent = 'Programme indisponible';
      activitiesList.appendChild(el('li', 'px-error', error.message));
    });
  }

  function showHome() {
    programmeBox.hidden = true;
    programmesBox.hidden = false;
    if (!state.programmes) return loadProgrammes();
    return loadProgrammes();
  }

  // ── Activity sheet ──
  function setError(message) {
    errorBox.hidden = !message;
    errorBox.textContent = message || '';
  }

  function openSheet(activityId) {
    var activity = state.activities.filter(function (item) { return item.id === activityId; })[0];
    sheet.hidden = false;
    document.documentElement.classList.add('px-sheet-open');
    sheetKind.textContent = activity ? activity.typeLabel : '';
    sheetTitle.textContent = activity ? activity.title : 'Chargement…';
    sheetBody.textContent = '';
    sheetBody.appendChild(el('p', 'px-loading', 'Préparation de l’exercice…'));
    setError('');
    submitButton.hidden = false;
    submitButton.disabled = true;
    submitButton.textContent = 'Vérifier';
    submitButton.dataset.mode = 'submit';
    state.attempt = null;
    api('POST', '/api/learning/attempts', { activityId: activityId, programmeId: state.programme.id }).then(function (data) {
      state.attempt = data;
      sheetTitle.textContent = data.activity.title;
      state.renderer = window.SyntaPractice.render(sheetBody, data.activity);
      if (data.attemptKind !== 'first') {
        sheetBody.prepend(el('p', 'px-note', data.attemptKind === 'revision' ? 'Tu as déjà réussi cet exercice : c’est une révision.' : 'Nouvel essai.'));
      }
      submitButton.disabled = false;
      var first = sheetBody.querySelector('input, select, textarea, button');
      if (first && window.matchMedia('(pointer: fine)').matches) first.focus();
      else document.getElementById('practice-close').focus();
    }).catch(function (error) {
      sheetBody.textContent = '';
      var message = el('div', 'px-sheet-message');
      message.appendChild(el('p', '', error.message));
      var link = practiceOfferLink();
      if (error.data && error.data.locked && link) {
        var offer = el('a', 'px-offer-link', 'Découvrir l’offre');
        offer.href = link;
        message.appendChild(offer);
      }
      sheetBody.appendChild(message);
      submitButton.hidden = true;
    });
  }

  function closeSheet() {
    sheet.hidden = true;
    document.documentElement.classList.remove('px-sheet-open');
    sheetBody.textContent = '';
    state.attempt = null; state.renderer = null;
    if (state.opener && document.contains(state.opener)) state.opener.focus();
  }

  function submit() {
    if (submitButton.dataset.mode === 'next') { history.back(); return; }
    if (!state.attempt || !state.renderer) return;
    var response = state.renderer.response();
    if (!response) { setError('Réponds avant de vérifier.'); return; }
    setError('');
    submitButton.disabled = true;
    submitButton.textContent = 'Vérification…';
    api('POST', '/api/learning/attempts/' + state.attempt.attemptId + '/submit', { response: response }).then(function (result) {
      state.renderer.reveal(result.correction, result);
      var verdict = el('div', 'px-verdict ' + (result.isCorrect ? 'is-right' : 'is-wrong'));
      verdict.setAttribute('role', 'status');
      verdict.appendChild(el('p', 'px-verdict-title', result.isCorrect ? 'Bonne réponse' : 'Pas encore'));
      if (!result.isCorrect && result.maxScore && result.score > 0) {
        verdict.appendChild(el('p', '', Math.round(result.score / result.maxScore * 100) + ' % juste. Compare avec la correction.'));
      } else if (!result.isCorrect) {
        verdict.appendChild(el('p', '', 'Lis la correction, puis réessaie plus tard.'));
      }
      // XP (Phase 2): present only when the server awarded something (or the daily objective is reached).
      if (result.isCorrect && window.SyntaXP) {
        var xpLine = window.SyntaXP.inline(result.xp, { already: !result.firstSolve });
        if (xpLine) verdict.appendChild(xpLine);
        window.SyntaXP.reward(result.xp);
      }
      sheetBody.prepend(verdict);
      sheetBody.scrollTop = 0;
      var row = state.activities.filter(function (item) { return item.id === state.attempt.activity.id || item.id === params().get('activite'); })[0];
      if (row && result.isCorrect) row.solved = true;
      submitButton.disabled = false;
      submitButton.textContent = 'Continuer';
      submitButton.dataset.mode = 'next';
      submitButton.focus();
      if (result.isCorrect) state.programme = Object.assign({}, state.programme, { stale: true });
    }).catch(function (error) {
      submitButton.disabled = false;
      submitButton.textContent = 'Vérifier';
      setError(error.message);
    });
  }

  // ── Router (URL = state; popstate closes the sheet on Android back) ──
  function route() {
    var query = params();
    var programmeId = query.get('programme');
    var activityId = query.get('activite');
    if (!programmeId) { if (!sheet.hidden) closeSheet(); return showHome(); }
    var refresh = state.programme && state.programme.stale && !activityId;
    if (refresh) state.programme = null;
    return showProgramme(programmeId).then(function () {
      if (activityId && state.programme) openSheet(activityId);
      else if (!sheet.hidden) closeSheet();
    });
  }

  document.getElementById('practice-back').addEventListener('click', function () {
    history.pushState({}, '', urlFor());
    route();
  });
  document.getElementById('practice-close').addEventListener('click', function () {
    if (history.state && history.state.practice === 'sheet') history.back();
    else { history.replaceState({}, '', urlFor(state.programme && state.programme.id)); closeSheet(); route(); }
  });
  submitButton.addEventListener('click', submit);
  sheet.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') document.getElementById('practice-close').click();
  });
  window.addEventListener('popstate', route);

  route();
})();
