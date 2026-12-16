// =====================================================
// « Entraînement » — student practice hub (learning engine Phase 1 → Phase 3A)
// Hub (GET /api/learning/hub): progression hero, one recommended action, practice modes, programme cards.
// Sessions reuse the activity sheet and the existing attempt endpoints; nothing is graded or rewarded here.
// URLs stay deep-linkable and Android back works:
//   /app/entrainement?programme=<id>                 a programme's activities
//   /app/entrainement?programme=<id>&activite=<id>   an open activity (the sheet is a history entry: back closes it)
//   /app/entrainement?session=<mode>                 a practice session (one history entry; steps replace the URL)
// Session progress lives in sessionStorage so leaving and coming back resumes it; attempts, grades and XP are stored by
// the server and never depend on it. The server picks the version and grades; this page never sees an answer first.
// =====================================================
(function () {
  var root = document.getElementById('practice-root');
  if (!root || root.dataset.ready) return;
  root.dataset.ready = '1';

  var hubBox = document.getElementById('practice-hub');
  var programmeBox = document.getElementById('practice-programme');
  var activitiesList = document.getElementById('practice-activities');
  var sheet = document.getElementById('practice-sheet');
  var sheetBody = document.getElementById('practice-sheet-body');
  var sheetTitle = document.getElementById('practice-sheet-title');
  var sheetKind = document.getElementById('practice-sheet-kind');
  var submitButton = document.getElementById('practice-submit');
  var skipButton = document.getElementById('practice-skip');
  var errorBox = document.getElementById('practice-error');
  var stepLabel = document.getElementById('practice-step');
  var stepsList = document.getElementById('practice-steps');
  var cta = document.getElementById('practice-cta');
  var startButton = document.getElementById('practice-start');
  var ctaHint = document.getElementById('practice-cta-hint');
  var xpOn = root.dataset.xp === '1';

  // Per account: a shared device never offers one student another student's session.
  var STORE = 'synta.practice.session:' + (root.dataset.user || 'anonymous');
  var MODE_TEXT = {
    rapide: { title: 'Entraînement rapide', icon: 'fa-bolt', text: 'Quelques exercices variés, ceux que tu n’as pas encore réussis d’abord.' },
    competences: { title: 'Par compétence', icon: 'fa-shapes', text: 'Choisis une notion et entraîne-toi dessus.' },
    logique: { title: 'Logique algorithmique', icon: 'fa-diagram-project', text: 'Lire du code, prévoir son résultat, le compléter.' },
    erreur: { title: 'Trouve l’erreur', icon: 'fa-bug', text: 'Repère la ligne qui ne fait pas ce qu’elle devrait.' },
  };

  var state = { hub: null, programme: null, activities: [], attempt: null, renderer: null, opener: null, session: null, subject: null };

  // ── Matières (existing « Matières & formations »): a filter over the same hub data, kept in the URL (?matiere=<id>) ──
  function subjectById(hub, id) { return (hub && hub.subjects || []).filter(function (s) { return s.id === id; })[0] || null; }
  /** The plan shown under the filter: one matière, or every followed programme (« Toutes »). */
  function currentView(hub) { return subjectById(hub, state.subject) || hub; }
  function sessionPrefix() { return state.subject ? 'matiere:' + state.subject + ':' : ''; }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }
  function icon(name) {
    var node = el('i', 'fas ' + name);
    node.setAttribute('aria-hidden', 'true');
    return node;
  }
  // Essential icons are inline SVG (stroke, currentColor), so they stay visible when the icon CDN is unavailable.
  var SVG_PATHS = {
    bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z"/>',
    shapes: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><circle cx="17.5" cy="17.5" r="3.5"/>',
    code: '<path d="m8 7-5 5 5 5M16 7l5 5-5 5M13.5 4l-3 16"/>',
    bug: '<rect x="8" y="6" width="8" height="14" rx="4"/><path d="M12 10v10M9.5 3.5 11 6M14.5 3.5 13 6M3 11h5M16 11h5M4 17h4M16 17h4"/>',
    chevron: '<path d="m9 6 6 6-6 6"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  };
  function svgIcon(name, className) {
    var holder = document.createElement('span');
    holder.innerHTML = '<svg class="px-svg' + (className ? ' ' + className : '') + '" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" '
      + 'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + SVG_PATHS[name] + '</svg>';
    return holder.firstChild;
  }
  var MODE_ICON = { rapide: 'bolt', competences: 'shapes', logique: 'code', erreur: 'bug' };
  function plural(count, one, many) { return count + ' ' + (count > 1 ? many : one); }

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
    if (!programmeId && state.subject) query.set('matiere', state.subject); // back to the hub keeps the chosen matière
    var text = query.toString();
    return location.pathname + (text ? '?' + text : '');
  }
  function sessionUrl(key) { return location.pathname + '?session=' + encodeURIComponent(key); }

  function difficulty(level) {
    var dots = el('span', 'px-difficulty');
    dots.setAttribute('aria-label', 'Difficulté ' + level + ' sur 5');
    dots.setAttribute('role', 'img');
    for (var i = 1; i <= 5; i += 1) dots.appendChild(el('span', i <= level ? 'is-on' : ''));
    return dots;
  }
  function minutes(seconds) { return Math.max(1, Math.round(seconds / 60)) + ' min'; }

  function progressBar(done, total, label) {
    var bar = el('div', 'px-progress');
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', String(total));
    bar.setAttribute('aria-valuenow', String(done));
    bar.setAttribute('aria-label', label);
    var fill = el('span');
    fill.style.width = (total ? Math.round(done / total * 100) : 0) + '%';
    bar.appendChild(fill);
    return bar;
  }

  // ── Stored session (sessionStorage: survives reloads and visits to other pages in this tab) ──
  function readStored() {
    try { var value = JSON.parse(sessionStorage.getItem(STORE) || 'null'); return value && value.items && value.items.length ? value : null; } catch (e) { return null; }
  }
  function writeStored(session) {
    try { if (session) sessionStorage.setItem(STORE, JSON.stringify(session)); else sessionStorage.removeItem(STORE); } catch (e) { /* private mode: progress is still on the server */ }
  }
  /** Every step has a result: nothing is left to resume, even if the summary was never opened (sheet closed after the last answer). */
  function allAnswered(session) {
    return session.items.every(function (step) { return !!(session.results || {})[step.activityId]; });
  }

  // ── Hub ──
  function flash(message) {
    var note = hubBox.querySelector('.px-flash') || el('p', 'px-flash');
    note.setAttribute('role', 'alert');
    note.textContent = message;
    hubBox.prepend(note);
  }

  function renderHero(hub) {
    if (hub.level) document.getElementById('practice-level').textContent = 'Classe : ' + hub.level + '. Des exercices courts, corrigés tout de suite.';
    var solved = document.getElementById('practice-solved');
    if (hub.stats.available) {
      solved.hidden = false;
      solved.textContent = '';
      var strong = el('strong', '', String(hub.stats.solved));
      solved.appendChild(strong);
      solved.appendChild(document.createTextNode(' ' + (hub.stats.solved > 1 ? 'exercices réussis' : 'exercice réussi') + ' sur ' + hub.stats.available));
    } else {
      solved.hidden = true;
    }
    var stored = readStored();
    if (stored && isQuizKey(stored.key)) stored = null; // the Quiz du jour card offers its own « Continuer »
    if (stored && !stored.finished && allAnswered(stored)) { writeStored(null); stored = null; } // completed: no resume state
    var resume = stored && !stored.finished && hub.following.length > 0;
    var quick = hub.modes.filter(function (mode) { return mode.key === 'rapide'; })[0];
    if (!resume && !hub.recommendation) { cta.hidden = true; return; }
    cta.hidden = false;
    if (resume) {
      var answered = Object.keys(stored.results || {}).length;
      startButton.textContent = 'Continuer mon entraînement';
      ctaHint.textContent = stored.title + ' : ' + answered + ' sur ' + stored.items.length + ' fait' + (answered > 1 ? 's' : '') + '.';
      startButton.onclick = function () { openSession(stored.key); };
      return;
    }
    var kind = hub.recommendation.kind;
    startButton.textContent = kind === 'start' ? 'Commencer mon entraînement' : kind === 'continue' ? 'Continuer mon entraînement' : 'Réviser mes exercices';
    ctaHint.textContent = plural(quick.count, 'exercice', 'exercices') + ', environ ' + minutes(quick.seconds) + '.'
      + (kind === 'review' ? ' Tout est réussi : c’est une révision, sans nouveaux XP.' : '');
    startButton.onclick = function () { startSession('rapide'); };
  }

  // ── Quiz du jour (Phase 3B): chosen by the server for the Tunis day; status comes from today's attempts ──
  function isQuizKey(key) { return String(key || '').indexOf('quiz:') === 0; }
  function quizDate(day) {
    var text = new Date(day + 'T12:00:00Z').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  function quizCard(quiz) {
    var key = 'quiz:' + quiz.day;
    var stored = readStored();
    var local = stored && stored.key === key ? stored : null;
    var localDone = local ? Object.keys(local.results || {}).filter(function (id) { return !local.results[id].skipped; }).length : 0;
    var done = Math.max(quiz.done, localDone);
    var status = quiz.status === 'completed' ? 'completed' : done > 0 || (local && !local.finished && Object.keys(local.results || {}).length) ? 'in_progress' : 'available';
    var card = el('section', 'px-quiz is-' + status.replace('_', '-'));
    card.setAttribute('aria-labelledby', 'practice-quiz-title');
    var art = el('span', 'px-quiz-art');
    var img = el('img');
    img.src = '/source/gamification/xp-bolt.svg'; // not the level-up emblem: finishing the quiz is not a level-up
    img.alt = ''; img.width = 56; img.height = 56;
    art.appendChild(img);
    card.appendChild(art);
    var text = el('div', 'px-quiz-text');
    text.appendChild(el('p', 'px-quiz-date', quizDate(quiz.day)));
    var title = el('h2', '', status === 'completed' ? 'Quiz du jour terminé !' : 'Quiz du jour');
    title.id = 'practice-quiz-title';
    text.appendChild(title);
    var facts = el('p', 'px-quiz-facts');
    if (status === 'completed') {
      facts.textContent = plural(quiz.correct, 'bonne réponse', 'bonnes réponses') + ' sur ' + quiz.count + '. Un nouveau quiz sera prêt demain.';
    } else if (status === 'in_progress') {
      facts.textContent = done + ' question' + (done > 1 ? 's' : '') + ' sur ' + quiz.count + ' faite' + (done > 1 ? 's' : '') + '.';
    } else {
      facts.textContent = plural(quiz.count, 'question', 'questions') + ', environ ' + minutes(quiz.seconds) + '.'
        + (quiz.revision && xpOn ? ' Révision d’exercices déjà réussis, sans nouveaux XP.' : '');
    }
    text.appendChild(facts);
    if (status === 'in_progress') text.appendChild(progressBar(done, quiz.count, done + ' questions faites sur ' + quiz.count));
    card.appendChild(text);
    if (status !== 'completed') {
      var go = el('button', 'px-primary px-quiz-go', status === 'in_progress' ? 'Continuer mon quiz' : 'C’est parti !');
      go.type = 'button';
      go.addEventListener('click', function () { startSession(key); });
      card.appendChild(go);
    }
    return card;
  }

  function modeTile(mode, hub) {
    var text = MODE_TEXT[mode.key];
    var tile = el('li', 'px-mode px-mode-' + mode.key);
    var button = el('button', 'px-mode-btn');
    button.type = 'button';
    var badge = el('span', 'px-mode-icon');
    badge.appendChild(svgIcon(MODE_ICON[mode.key]));
    button.appendChild(badge);
    var body = el('span', 'px-mode-body');
    body.appendChild(el('span', 'px-mode-title', text.title));
    body.appendChild(el('span', 'px-mode-text', text.text));
    var facts = mode.key === 'competences' ? plural(mode.count, 'compétence', 'compétences')
      : plural(mode.count, 'exercice', 'exercices') + ', ' + minutes(mode.seconds) + (mode.revision ? ', révision' : '');
    body.appendChild(el('span', 'px-mode-facts', facts));
    button.appendChild(body);
    button.appendChild(svgIcon('chevron', 'px-mode-go'));
    if (mode.key === 'competences') {
      button.setAttribute('aria-expanded', 'false');
      button.setAttribute('aria-controls', 'practice-competencies');
      button.addEventListener('click', function () {
        var panel = document.getElementById('practice-competencies');
        var open = panel.hidden;
        panel.hidden = !open;
        button.setAttribute('aria-expanded', String(open));
        if (open) panel.querySelector('button, a') && panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      });
    } else {
      button.addEventListener('click', function () { startSession(sessionPrefix() + mode.key); });
    }
    tile.appendChild(button);
    return tile;
  }

  function competencyPanel(hub) {
    var panel = el('div', 'px-competencies');
    panel.id = 'practice-competencies';
    panel.hidden = true;
    var list = el('ul', 'px-competency-list');
    hub.competencies.forEach(function (competency) {
      var row = el('li', 'px-competency');
      var text = el('div', 'px-competency-text');
      text.appendChild(el('h3', '', competency.label));
      text.appendChild(el('p', 'px-sub', competency.solved + ' réussi' + (competency.solved > 1 ? 's' : '') + ' sur ' + competency.total));
      row.appendChild(text);
      row.appendChild(progressBar(competency.solved, competency.total, competency.solved + ' exercices réussis sur ' + competency.total));
      if (competency.session) {
        var go = el('button', 'px-secondary', 'S’entraîner');
        go.type = 'button';
        go.setAttribute('aria-label', 'S’entraîner : ' + competency.label);
        go.addEventListener('click', function () { startSession(sessionPrefix() + 'competence:' + competency.slug); });
        row.appendChild(go);
      } else {
        row.appendChild(el('span', 'px-competency-soon', 'Bientôt plus d’exercices'));
      }
      list.appendChild(row);
    });
    panel.appendChild(list);
    return panel;
  }

  function programmeRow(programme, discover) {
    var item = el('li', 'px-track' + (discover ? ' is-discover' : ''));
    var text = el('div', 'px-track-text');
    var kind = el('p', 'px-track-kind', programme.kind === 'academic' ? 'Programme de ta classe' : 'Programme libre');
    text.appendChild(kind);
    text.appendChild(el('h3', '', programme.title));
    var meta = [];
    if (programme.subject) meta.push(programme.subject);
    meta.push(plural(programme.activity_count, 'exercice', 'exercices'));
    text.appendChild(el('p', 'px-sub', meta.join(', ')));
    if (programme.description && discover) text.appendChild(el('p', 'px-track-desc', programme.description));
    item.appendChild(text);
    if (discover) {
      var join = el('button', 'px-secondary', 'Rejoindre');
      join.type = 'button';
      join.addEventListener('click', function () {
        join.disabled = true;
        api('POST', '/api/learning/programmes/' + programme.id + '/join', {}).then(function () {
          return loadHub();
        }).catch(function (error) { join.disabled = false; flash(error.message); });
      });
      item.appendChild(join);
      return item;
    }
    var total = Math.max(programme.activity_count, 0);
    var done = Math.min(programme.solved_count, total);
    if (total && done >= total) {
      item.classList.add('is-complete');
      text.appendChild(el('p', 'px-track-done', 'Tout est réussi : révision libre, sans nouveaux XP.'));
    }
    if (programme.competencies && programme.competencies.length) {
      var chips = el('ul', 'px-chips');
      chips.setAttribute('aria-label', 'Compétences');
      programme.competencies.forEach(function (label) { chips.appendChild(el('li', 'px-chip', label)); });
      item.appendChild(chips);
    }
    var foot = el('div', 'px-track-foot');
    foot.appendChild(progressBar(done, total, done + ' exercices réussis sur ' + total));
    foot.appendChild(el('span', 'px-progress-count', done + ' / ' + total));
    var open = el('a', 'px-track-link', !total ? 'Voir' : done === 0 ? 'Commencer' : done >= total ? 'Revoir' : 'Continuer');
    open.href = urlFor(programme.id);
    open.setAttribute('aria-label', open.textContent + ' : ' + programme.title);
    open.addEventListener('click', function (event) {
      event.preventDefault();
      history.pushState({ practice: 'programme' }, '', urlFor(programme.id));
      route();
    });
    foot.appendChild(open);
    item.appendChild(foot);
    return item;
  }

  function emptyState(title, text) {
    var box = el('div', 'px-empty-state');
    var art = el('img', 'px-empty-art');
    art.src = '/source/flying-bugi.webp'; art.alt = ''; art.width = 120; art.height = 120;
    box.appendChild(art);
    var copy = el('div');
    copy.appendChild(el('h2', '', title));
    copy.appendChild(el('p', 'px-sub', text));
    var courses = el('a', 'px-secondary px-link-btn', 'Aller à mes cours');
    courses.href = '/app/courses';
    copy.appendChild(courses);
    box.appendChild(copy);
    return box;
  }

  /** Compact matière filter, shown only when there are at least two matières with content for this student. */
  function subjectFilter(hub) {
    var nav = el('nav', 'px-subjects');
    nav.setAttribute('aria-label', 'Matières');
    var list = el('ul');
    [{ id: null, label: 'Toutes' }].concat(hub.subjects).forEach(function (subject) {
      var item = el('li');
      var link = el('a', 'px-subject' + (subject.id === state.subject ? ' is-active' : ''));
      link.href = location.pathname + (subject.id ? '?matiere=' + encodeURIComponent(subject.id) : '');
      link.appendChild(el('span', 'px-subject-label', subject.label));
      if (subject.stats) {
        var done = subject.stats.available > 0 && subject.stats.solved >= subject.stats.available;
        var count = el('span', 'px-subject-count', done ? '✓' : subject.stats.solved + '/' + subject.stats.available);
        count.setAttribute('aria-label', done ? 'tout est réussi' : subject.stats.solved + ' réussis sur ' + subject.stats.available);
        link.appendChild(count);
      }
      if (subject.id === state.subject) link.setAttribute('aria-current', 'page');
      link.addEventListener('click', function (event) {
        event.preventDefault();
        if (subject.id === state.subject) return;
        history.pushState({ practice: 'matiere' }, '', link.href);
        state.subject = subject.id;
        renderHub(state.hub);
      });
      item.appendChild(link);
      list.appendChild(item);
    });
    nav.appendChild(list);
    return nav;
  }

  function tracksList(programmes, discover) {
    var tracks = el('ul', 'px-tracks');
    programmes.forEach(function (programme) { tracks.appendChild(programmeRow(programme, discover)); });
    return tracks;
  }

  // « Défis de code » (Phase 3C): solved in Code Pratique, never in these sessions. Shown only when the selected
  // matière (or « Toutes ») has at least one challenge this student can open; the link keeps the matière.
  function codeChallengeEntry(hub, subject) {
    var counts = hub.codeChallenges;
    var count = counts ? (subject ? counts.bySubject[subject.id] || 0 : counts.total) : 0;
    if (!count) return null;
    var link = el('a', 'px-code-entry');
    link.href = '/app/code-pratique?defis=1' + (subject ? '&matiere=' + encodeURIComponent(subject.id) : '');
    var text = el('span', 'px-code-entry-text');
    text.appendChild(el('strong', '', 'Défis de code'));
    text.appendChild(el('span', '', plural(count, 'programme à écrire', 'programmes à écrire') + (subject ? ' en ' + subject.label : '') + ', vérifiés dans Code Pratique.'));
    link.appendChild(el('span', 'px-code-entry-mark', '</>'));
    link.appendChild(text);
    link.appendChild(el('span', 'px-code-entry-go', 'Ouvrir'));
    return link;
  }

  function renderHub(hub) {
    hubBox.textContent = '';
    renderHero(hub);
    if (state.subject && !subjectById(hub, state.subject)) state.subject = null; // no content any more: back to « Toutes »
    if (hub.dailyQuiz) hubBox.appendChild(quizCard(hub.dailyQuiz)); // one quiz across every matière
    if (!hub.following.length && !hub.discover.length) {
      hubBox.appendChild(emptyState('Ton entraînement arrive bientôt',
        'Tes enseignants préparent des exercices pour ta classe. En attendant, continue tes cours : tes progrès y sont déjà comptés.'));
      return;
    }
    var view = currentView(hub);
    var subject = state.subject ? view : null;
    if (hub.following.length) {
      var modes = el('section', 'px-group px-modes-group');
      modes.setAttribute('aria-labelledby', 'practice-modes-title');
      var heading = el('h2', '', subject ? 'T’entraîner en ' + subject.label : 'Choisis ta façon de t’entraîner');
      heading.id = 'practice-modes-title';
      modes.appendChild(heading);
      if ((hub.subjects || []).length >= 2) modes.appendChild(subjectFilter(hub));
      if (view.recommendation && view.recommendation.kind === 'review') {
        modes.appendChild(el('p', 'px-complete-note', (subject ? 'Tout est réussi en ' + subject.label : 'Tout est réussi')
          + ' ! Tu peux réviser librement, sans nouveaux XP. De nouveaux exercices apparaîtront ici dès qu’ils seront publiés.'));
      }
      if (view.modes.length) {
        var list = el('ul', 'px-modes');
        view.modes.forEach(function (mode) { list.appendChild(modeTile(mode, view)); });
        modes.appendChild(list);
        if (view.competencies.length) modes.appendChild(competencyPanel(view));
      } else {
        modes.appendChild(el('p', 'px-empty', view.stats.available
          ? 'Pas encore assez d’exercices ouverts pour un entraînement guidé. Ouvre ton programme ci-dessous.'
          : subject && hub.codeChallenges && hub.codeChallenges.bySubject[subject.id]
            ? 'Dans cette matière, tu t’entraînes avec les défis de code ci-dessous.'
            : 'Les exercices de tes programmes arrivent bientôt.'));
      }
      hubBox.appendChild(modes);
    }
    var codeEntry = codeChallengeEntry(hub, subject);
    if (codeEntry) hubBox.appendChild(codeEntry);
    // School programmes under their matière; the rest under « Autres programmes »; independent ones under « Programmes libres ».
    var school = hub.following.filter(function (p) { return p.kind !== 'independent'; });
    var joined = hub.following.filter(function (p) { return p.kind === 'independent'; });
    var grouped = (hub.subjects || []).map(function (s) {
      return { subject: s, programmes: school.filter(function (p) { return s.programmeIds.indexOf(p.id) >= 0; }) };
    }).filter(function (group) { return group.programmes.length && (!subject || group.subject.id === subject.id); });
    var placed = {};
    (hub.subjects || []).forEach(function (s) { s.programmeIds.forEach(function (id) { placed[id] = true; }); });
    var others = school.filter(function (p) { return !placed[p.id]; });
    var mine = el('section', 'px-group');
    if (!grouped.length && !subject) {
      mine.appendChild(el('h2', '', 'Mes programmes'));
      if (school.length) mine.appendChild(tracksList(school, false));
      else mine.appendChild(el('p', 'px-empty', 'Aucun programme pour ta classe pour le moment. Rejoins un programme libre ci-dessous ou reviens bientôt.'));
    } else {
      mine.appendChild(el('h2', '', subject ? 'Mes programmes en ' + subject.label : 'Mes matières'));
      grouped.forEach(function (group) {
        var block = el('div', 'px-subject-group');
        if (!subject) block.appendChild(el('h3', 'px-subject-title', group.subject.label));
        block.appendChild(tracksList(group.programmes, false));
        mine.appendChild(block);
      });
      if (others.length && !subject) {
        var rest = el('div', 'px-subject-group');
        rest.appendChild(el('h3', 'px-subject-title', 'Autres programmes'));
        rest.appendChild(tracksList(others, false));
        mine.appendChild(rest);
      }
    }
    hubBox.appendChild(mine);
    if ((joined.length || hub.discover.length) && !subject) {
      var other = el('section', 'px-group');
      other.appendChild(el('h2', '', 'Programmes libres'));
      other.appendChild(el('p', 'px-sub', 'Ouverts à tous, en plus de ta classe. Tu peux les quitter quand tu veux.'));
      if (joined.length) other.appendChild(tracksList(joined, false));
      if (hub.discover.length) other.appendChild(tracksList(hub.discover, true));
      hubBox.appendChild(other);
    }
  }

  function loadHub() {
    return api('GET', '/api/learning/hub').then(function (data) {
      state.hub = data;
      renderHub(data);
      return data;
    }).catch(function (error) {
      hubBox.textContent = '';
      hubBox.appendChild(el('p', 'px-error', error.message));
      return null;
    });
  }

  // ── One programme ──
  function activityRow(activity, index, next) {
    var item = el('li', 'px-activity' + (activity.locked ? ' is-locked' : '') + (activity.solved ? ' is-solved' : ''));
    var status = el('span', 'px-activity-status');
    if (activity.locked) status.appendChild(svgIcon('lock'));
    else if (activity.solved) status.appendChild(svgIcon('check'));
    else status.textContent = index + 1;
    status.setAttribute('aria-label', activity.locked ? 'Verrouillé' : activity.solved ? 'Réussi' : 'À faire');
    status.setAttribute('role', 'img');
    item.appendChild(status);
    var text = el('div', 'px-activity-text');
    if (activity === next) {
      item.classList.add('is-next');
      text.appendChild(el('span', 'px-next-label', 'Suggestion pour toi'));
    }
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
      open.appendChild(svgIcon('chevron', 'px-mode-go'));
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

  // Keep the original numbers when filtering. A suggestion never gates another exercise.
  function renderPath(programme, activities) {
    var tools = document.getElementById('practice-path-tools');
    var select = document.getElementById('practice-topic');
    var previous = select.dataset.programme === programme.id ? select.value : '';
    select.dataset.programme = programme.id;
    var topics = new Set();
    activities.forEach(function (a) { (a.competencies || []).forEach(function (t) { topics.add(t); }); });
    select.replaceChildren(new Option('Toutes les notions', ''));
    topics.forEach(function (topic) { select.add(new Option(topic, topic)); });
    select.value = topics.has(previous) ? previous : '';
    select.hidden = topics.size < 2;
    if (select.hidden) select.value = '';
    tools.hidden = !activities.length;
    function draw() {
      var suggested = null;
      activitiesList.replaceChildren();
      activities.forEach(function (a, i) {
        if (select.value && !(a.competencies || []).includes(select.value)) return;
        if (!suggested && !a.solved && !a.locked) suggested = a;
        activitiesList.appendChild(activityRow(a, i, suggested));
      });
    }
    select.onchange = draw;
    if (activities.length) draw();
  }

  /** A programme session: its open activities, not yet solved first (authored order), at most 10. */
  function programmePlan() {
    var open = state.activities.filter(function (a) { return !a.locked; });
    var ordered = open.filter(function (a) { return !a.solved; }).concat(open.filter(function (a) { return a.solved; })).slice(0, 10);
    return ordered.map(function (a) { return { activityId: a.id, programmeId: state.programme.id }; });
  }

  function showProgramme(programmeId) {
    hubBox.hidden = true;
    document.querySelector('.px-hero').hidden = true;
    programmeBox.hidden = false;
    if (state.programme && state.programme.id === programmeId) return Promise.resolve();
    document.getElementById('practice-programme-title').textContent = 'Chargement…';
    document.getElementById('practice-programme-meta').textContent = '';
    document.getElementById('practice-programme-actions')?.remove();
    document.getElementById('practice-path-tools').hidden = true;
    activitiesList.textContent = '';
    return api('GET', '/api/learning/programmes/' + encodeURIComponent(programmeId) + '/activities').then(function (data) {
      state.programme = data.programme;
      state.activities = data.activities;
      document.getElementById('practice-programme-title').textContent = data.programme.title;
      var solved = data.activities.filter(function (activity) { return activity.solved; }).length;
      var next = data.activities.find(function (a) { return !a.locked && !a.solved; });
      var meta = document.getElementById('practice-programme-meta');
      var total = data.activities.length;
      if (total) {
        meta.textContent = plural(solved, 'exercice réussi', 'exercices réussis') + ' sur ' + total;
        meta.appendChild(el('strong', '', Math.round(100 * solved / total) + ' %'));
        meta.appendChild(progressBar(solved, total, 'Progression du programme'));
      }
      var actions = el('div', 'px-programme-actions');
      actions.id = 'practice-programme-actions';
      if (programmePlan().length) {
        var run = el('button', 'px-primary', next ? (solved ? 'Continuer' : 'Commencer') : 'Réviser');
        run.type = 'button';
        run.addEventListener('click', function () { startSession('programme:' + data.programme.id); });
        actions.appendChild(run);
      }
      if (data.programme.kind === 'independent') {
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
      }
      document.querySelector('.px-programme-head').appendChild(actions);
      if (!data.activities.length) {
        activitiesList.appendChild(el('li', 'px-empty', 'Les exercices de ce programme arrivent bientôt.'));
      }
      renderPath(data.programme, data.activities);
    }).catch(function (error) {
      state.programme = null;
      document.getElementById('practice-programme-title').textContent = 'Programme indisponible';
      activitiesList.appendChild(el('li', 'px-error', error.message));
    });
  }

  function showHome() {
    programmeBox.hidden = true;
    hubBox.hidden = false;
    document.querySelector('.px-hero').hidden = false;
    return loadHub();
  }

  // ── Sheet (single activity or session step) ──
  function setError(message) {
    errorBox.hidden = !message;
    errorBox.textContent = message || '';
  }

  function openPanel() {
    sheet.hidden = false;
    document.documentElement.classList.add('px-sheet-open');
  }

  /** Starts (or resumes) the server attempt and draws the activity. Resolves to false when it cannot be opened. */
  function loadActivity(activityId, programmeId, fallbackTitle) {
    sheetTitle.textContent = fallbackTitle || 'Chargement…';
    sheetBody.textContent = '';
    sheetBody.appendChild(el('p', 'px-loading', 'Préparation de l’exercice…'));
    setError('');
    submitButton.hidden = false;
    submitButton.disabled = true;
    submitButton.textContent = 'Vérifier';
    submitButton.dataset.mode = 'submit';
    state.attempt = null;
    state.activityId = activityId; // the public activity view carries no id: remember which one was opened
    return api('POST', '/api/learning/attempts', { activityId: activityId, programmeId: programmeId }).then(function (data) {
      state.attempt = data;
      sheetTitle.textContent = data.activity.title;
      state.renderer = window.SyntaPractice.render(sheetBody, data.activity);
      if (data.attemptKind !== 'first') {
        sheetBody.prepend(el('p', 'px-note', data.attemptKind === 'revision' ? 'Tu as déjà réussi cet exercice : c’est une révision, sans nouveaux XP.' : 'Nouvel essai : prends ton temps.'));
      }
      submitButton.disabled = false;
      var first = sheetBody.querySelector('input, select, textarea, button');
      if (first && window.matchMedia('(pointer: fine)').matches) first.focus();
      else document.getElementById('practice-close').focus();
      return true;
    }).catch(function (error) {
      sheetBody.textContent = '';
      var message = el('div', 'px-sheet-message');
      message.appendChild(el('p', '', error.message));
      var link = practiceOfferLink();
      if (error.data && error.data.locked && link && !state.session) {
        var offer = el('a', 'px-offer-link', 'Découvrir l’offre');
        offer.href = link;
        message.appendChild(offer);
      }
      sheetBody.appendChild(message);
      submitButton.hidden = true;
      return false;
    });
  }

  function openSheet(activityId) {
    var activity = state.activities.filter(function (item) { return item.id === activityId; })[0];
    state.session = null;
    setSessionChrome(false);
    openPanel();
    sheetKind.textContent = activity ? activity.typeLabel : '';
    loadActivity(activityId, state.programme.id, activity ? activity.title : null);
  }

  function closeSheet() {
    sheet.hidden = true;
    document.documentElement.classList.remove('px-sheet-open');
    sheetBody.textContent = '';
    state.attempt = null; state.renderer = null; state.session = null;
    setSessionChrome(false);
    if (state.opener && document.contains(state.opener)) state.opener.focus();
  }

  function verdictFor(result) {
    var verdict = el('div', 'px-verdict ' + (result.isCorrect ? 'is-right' : 'is-wrong'));
    verdict.setAttribute('role', 'status');
    var head = el('p', 'px-verdict-title');
    head.appendChild(icon(result.isCorrect ? 'fa-circle-check' : 'fa-lightbulb'));
    head.appendChild(document.createTextNode(result.isCorrect ? ' Bonne réponse' : ' Pas encore'));
    verdict.appendChild(head);
    // Sound (Phase 3D polish): learning-sounds.js keeps only the strongest of simultaneous rewards (XP, level…).
    if (window.SyntaSound) window.SyntaSound.play(result.isCorrect ? 'answer-correct' : 'answer-incorrect');
    if (!result.isCorrect && result.maxScore && result.score > 0) {
      verdict.appendChild(el('p', '', Math.round(result.score / result.maxScore * 100) + ' % juste. Compare avec la correction ci-dessous.'));
    } else if (!result.isCorrect) {
      verdict.appendChild(el('p', '', 'Lis la correction : c’est comme ça qu’on progresse. Tu pourras le refaire, rien n’est perdu.'));
    }
    // XP (Phase 2): present only when the server awarded something, the objective is reached, or it was already earned.
    // A wrong answer can still complete the Quiz du jour and bring its one-time discovery bonus.
    if ((result.isCorrect || (result.xp && result.xp.bonus > 0)) && window.SyntaXP) {
      var xpLine = window.SyntaXP.inline(result.xp, { already: !result.firstSolve });
      if (xpLine) verdict.appendChild(xpLine);
      // In a session the inline line is the XP feedback and the summary celebrates any level or rank change once:
      // no stacked toasts. The progress bars still update through the shared helper (the award itself is unchanged).
      var shown = result.xp && state.session
        ? Object.assign({}, result.xp, { awarded: 0, status: 'shown-inline', levelUp: null, rankUp: null }) : result.xp;
      window.SyntaXP.reward(shown);
    }
    return verdict;
  }

  function submit() {
    var mode = submitButton.dataset.mode;
    if (mode === 'next') { if (state.session) nextStep(); else history.back(); return; }
    if (mode === 'finish') { leaveSession(); return; }
    if (!state.attempt || !state.renderer) return;
    var response = state.renderer.response();
    if (!response) { setError('Réponds avant de vérifier.'); return; }
    setError('');
    submitButton.disabled = true;
    skipButton.hidden = true;
    submitButton.textContent = 'Vérification…';
    var activityId = state.activityId;
    api('POST', '/api/learning/attempts/' + state.attempt.attemptId + '/submit', { response: response }).then(function (result) {
      state.renderer.reveal(result.correction, result);
      sheetBody.prepend(verdictFor(result));
      sheetBody.scrollTop = 0;
      if (state.session) {
        recordResult(activityId, { correct: !!result.isCorrect, xp: result.xp && result.xp.awarded > 0 ? result.xp.awarded : 0, first: !!result.firstSolve });
        submitButton.textContent = state.session.index >= state.session.items.length - 1 ? 'Voir mon bilan' : 'Suivant';
      } else {
        var row = state.activities.filter(function (item) { return item.id === activityId; })[0];
        if (row && result.isCorrect) row.solved = true;
        if (result.isCorrect) state.programme = Object.assign({}, state.programme, { stale: true });
        submitButton.textContent = 'Continuer';
      }
      submitButton.disabled = false;
      submitButton.dataset.mode = 'next';
      submitButton.focus();
    }).catch(function (error) {
      submitButton.disabled = false;
      submitButton.textContent = 'Vérifier';
      if (state.session) skipButton.hidden = false;
      setError(error.message);
    });
  }

  // ── Practice session ──
  function planFor(key) {
    var hub = state.hub;
    if (key.indexOf('programme:') === 0) {
      return state.programme && state.programme.id === key.slice(10)
        ? { title: state.programme.title, items: programmePlan() } : null;
    }
    if (!hub) return null;
    var scoped = /^matiere:([0-9a-f-]{36}):(.+)$/.exec(key);
    if (scoped) {
      // A mode or competency session limited to one matière: the same plans, computed by the server per matière.
      var subject = subjectById(hub, scoped[1]);
      if (!subject) return null;
      var inner = planForView(subject, scoped[2]);
      return inner ? { title: inner.title + ', ' + subject.label, items: inner.items } : null;
    }
    if (isQuizKey(key)) {
      var quiz = hub.dailyQuiz;
      if (!quiz || quiz.day !== key.slice(5)) return null; // yesterday's link: today's quiz is a different one
      // Questions already answered today (another tab or device) count as done, so « Continuer » resumes after them.
      var earlier = {};
      quiz.items.forEach(function (step) { if (step.doneToday) earlier[step.activityId] = { correct: step.correctToday, earlier: true }; });
      return { title: 'Quiz du jour', items: quiz.items.map(function (step) { return { activityId: step.activityId, programmeId: step.programmeId }; }), results: earlier };
    }
    return planForView(hub, key);
  }

  function planForView(view, key) {
    if (key.indexOf('competence:') === 0) {
      var competency = view.competencies.filter(function (c) { return c.slug === key.slice(11); })[0];
      return competency && competency.session ? { title: competency.label, items: competency.session.items } : null;
    }
    var mode = view.modes.filter(function (m) { return m.key === key; })[0];
    return mode && mode.items && MODE_TEXT[key] ? { title: MODE_TEXT[key].title, items: mode.items } : null;
  }

  function cardFor(activityId) {
    var pool = (state.hub && state.hub.activities || []).concat(state.activities.map(function (a) {
      return { id: a.id, title: a.title, typeLabel: a.typeLabel };
    }));
    return pool.filter(function (a) { return a.id === activityId; })[0] || null;
  }

  function setSessionChrome(on) {
    stepLabel.hidden = !on;
    stepsList.hidden = !on;
    skipButton.hidden = !on;
    sheet.classList.toggle('is-session', !!on);
    document.getElementById('practice-close').setAttribute('aria-label', on ? 'Quitter l’entraînement (tes réponses restent enregistrées)' : 'Fermer l’exercice');
  }

  function drawSteps() {
    var session = state.session;
    stepsList.textContent = '';
    session.items.forEach(function (step, index) {
      var result = session.results[step.activityId];
      var dot = el('li', 'px-step-dot' + (index === session.index ? ' is-current' : '') + (result ? (result.skipped ? ' is-skipped' : result.correct ? ' is-right' : ' is-wrong') : ''));
      dot.setAttribute('aria-label', 'Exercice ' + (index + 1) + (result ? (result.skipped ? ', passé' : result.correct ? ', réussi' : ', à revoir') : index === session.index ? ', en cours' : ''));
      stepsList.appendChild(dot);
    });
    stepLabel.textContent = (session.index + 1) + ' / ' + session.items.length;
  }

  function recordResult(activityId, result) {
    state.session.results[activityId] = result;
    writeStored(state.session);
    drawSteps();
  }

  function showStep() {
    var session = state.session;
    var step = session.items[session.index];
    var card = cardFor(step.activityId);
    sheetKind.textContent = session.title + (card && card.typeLabel ? ', ' + card.typeLabel.toLowerCase() : '');
    drawSteps();
    skipButton.hidden = false;
    loadActivity(step.activityId, step.programmeId, card ? card.title : null).then(function (opened) {
      if (opened) return;
      // Not available any more (class change, unpublished, premium expired): count it as passed and offer to continue.
      recordResult(step.activityId, { skipped: true });
      skipButton.hidden = true;
      submitButton.hidden = false;
      submitButton.disabled = false;
      submitButton.dataset.mode = 'next';
      submitButton.textContent = session.index >= session.items.length - 1 ? 'Voir mon bilan' : 'Suivant';
    });
  }

  function nextStep() {
    var session = state.session;
    if (session.index >= session.items.length - 1) { showSummary(); return; }
    session.index += 1;
    writeStored(session);
    history.replaceState({ practice: 'session' }, '', sessionUrl(session.key));
    showStep();
  }

  function skipStep() {
    var step = state.session.items[state.session.index];
    if (!state.session.results[step.activityId]) recordResult(step.activityId, { skipped: true });
    nextStep();
  }

  function xpSnapshot() {
    if (!xpOn) return Promise.resolve(null);
    return api('GET', '/api/learning/xp/summary').then(function (data) {
      var rank = data.progress.rank;
      return { level: data.progress.level, total: data.progress.total, rank: rank ? rank.label : null, rankKey: rank ? rank.key : null };
    }).catch(function () { return null; });
  }

  /** Builds a new session from the current plan, or resumes the stored one with the same key. */
  function startSession(key, fresh) {
    var stored = readStored();
    if (!fresh && stored && stored.key === key && !stored.finished) { openSession(key); return; }
    var plan = planFor(key);
    if (!plan || !plan.items.length) { flash('Cet entraînement n’est plus disponible. Choisis-en un autre.'); return; }
    xpSnapshot().then(function (start) {
      var session = { key: key, title: plan.title, items: plan.items, index: 0, results: plan.results || {}, start: start, finished: false, startedAt: Date.now() };
      writeStored(session);
      if (params().get('session')) history.replaceState({ practice: 'session' }, '', sessionUrl(key));
      else history.pushState({ practice: 'session' }, '', sessionUrl(key));
      route();
    });
  }

  function openSession(key) {
    if (params().get('session') !== key) { history.pushState({ practice: 'session' }, '', sessionUrl(key)); }
    route();
  }

  function enterSession(key, fromHistory) {
    var stored = readStored();
    if ((!stored || stored.key !== key) && fromHistory) {
      // Back/forward onto a session that was finished and cleared: return to the hub. A new session (a revision once
      // everything is solved) starts only from an explicit click, never from history navigation.
      history.replaceState({}, '', urlFor());
      return route();
    }
    if (!stored || stored.key !== key) {
      // Deep link without a stored plan: build it from the hub (needs the hub for every mode but programme sessions).
      var ready = state.hub ? Promise.resolve(state.hub) : loadHub();
      return ready.then(function () {
        if (key.indexOf('programme:') === 0 && (!state.programme || state.programme.id !== key.slice(10))) {
          return showProgramme(key.slice(10)).then(function () { programmeBox.hidden = true; });
        }
      }).then(function () {
        var plan = planFor(key);
        if (!plan || !plan.items.length) { history.replaceState({}, '', urlFor()); return route(); }
        return xpSnapshot().then(function (start) {
          writeStored({ key: key, title: plan.title, items: plan.items, index: 0, results: plan.results || {}, start: start, finished: false, startedAt: Date.now() });
          return enterSession(key);
        });
      });
    }
    if (isQuizKey(key)) {
      // Answers given today on another device or tab come from the server: never ask them again.
      var known = planFor(key);
      if (known) Object.keys(known.results).forEach(function (id) { if (!stored.results[id] || stored.results[id].skipped) stored.results[id] = known.results[id]; });
      writeStored(stored);
    }
    state.session = stored;
    setSessionChrome(true);
    openPanel();
    if (stored.finished) { showSummary(); return Promise.resolve(); }
    // Resume at the first step without a result (a reload after « Suivant » or a return from another page).
    for (var i = 0; i < stored.items.length; i += 1) {
      if (!stored.results[stored.items[i].activityId]) { stored.index = i; break; }
      if (i === stored.items.length - 1) { showSummary(); return Promise.resolve(); }
    }
    showStep();
    return Promise.resolve();
  }

  function showSummary() {
    var session = state.session;
    var justFinished = !session.finished; // reopening a finished session later shows the summary without a sound
    session.finished = true;
    writeStored(session);
    drawSteps();
    stepLabel.textContent = 'Bilan';
    skipButton.hidden = true;
    setError('');
    sheetKind.textContent = session.title;
    sheetTitle.textContent = isQuizKey(session.key) ? 'Quiz du jour terminé !' : 'Bien joué ! Tu as terminé ton entraînement.';
    sheetBody.textContent = '';
    var results = session.items.map(function (step) { return session.results[step.activityId]; });
    var attempted = results.filter(function (r) { return r && !r.skipped; }).length;
    var correct = results.filter(function (r) { return r && r.correct; }).length;
    var xp = results.reduce(function (sum, r) { return sum + (r && r.xp ? r.xp : 0); }, 0);
    var box = el('div', 'px-summary' + (attempted > 0 && correct === attempted ? ' is-perfect' : ''));
    if (justFinished && window.SyntaSound) window.SyntaSound.play('quiz-complete');
    var art = el('img', 'px-summary-art');
    art.alt = ''; art.width = 112; art.height = 112;
    art.src = '/source/gamification/xp-bolt.svg';
    box.appendChild(art);
    var stats = el('dl', 'px-summary-stats');
    [[String(attempted), attempted > 1 ? 'exercices faits' : 'exercice fait'],
     [String(correct), correct > 1 ? 'réussis' : 'réussi'],
     [(xp ? '+' + xp : '0'), 'XP gagnés']].forEach(function (pair, index) {
      if (index === 2 && !xpOn) return;
      var item = el('div', 'px-summary-stat');
      item.appendChild(el('dt', '', pair[1]));
      item.appendChild(el('dd', '', pair[0]));
      stats.appendChild(item);
    });
    box.appendChild(stats);
    var note = el('p', 'px-summary-note');
    var wrong = attempted - correct;
    note.textContent = attempted === 0 ? 'Aucun exercice fait cette fois. Tu peux reprendre quand tu veux.'
      : wrong === 1 ? '1 exercice reste à revoir : il reviendra en priorité dans ton prochain entraînement.'
      : wrong > 1 ? wrong + ' exercices restent à revoir : ils reviendront en priorité dans ton prochain entraînement.'
      : 'Tout est juste. Bravo !';
    if (xpOn && attempted > 0 && correct > 0 && xp === 0) {
      note.textContent += correct > 1
        ? ' Pas de nouveaux XP : ces exercices étaient déjà réussis, ou l’objectif XP du jour est atteint.'
        : ' Pas de nouveaux XP : cet exercice était déjà réussi, ou l’objectif XP du jour est atteint.';
    }
    box.appendChild(note);
    var level = el('p', 'px-summary-level');
    box.appendChild(level);
    sheetBody.appendChild(box);
    xpSnapshot().then(function (end) {
      if (!end) return;
      if (session.start && end.level > session.start.level) {
        var rankUp = end.rankKey && end.rankKey !== session.start.rankKey;
        art.src = rankUp ? '/source/gamification/rank-' + end.rankKey + '-192.webp' : '/source/gamification/level-up-192.webp';
        art.alt = rankUp ? 'Rang ' + end.rank : 'Niveau supérieur';
        level.textContent = rankUp
          ? 'Nouveau rang : ' + end.rank + '. Tu passes du niveau ' + session.start.level + ' au niveau ' + end.level + '.'
          : 'Tu passes du niveau ' + session.start.level + ' au niveau ' + end.level + '.';
        // This summary is the celebration: mark it seen so the same level-up is not announced again on the next page.
        fetch('/api/learning/xp/celebrated', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ level: end.level }) }).catch(function () {});
      } else {
        level.textContent = 'Niveau ' + end.level + ', ' + end.total.toLocaleString('fr-FR') + ' XP au total.';
      }
    });
    submitButton.hidden = false;
    submitButton.disabled = false;
    submitButton.dataset.mode = 'finish';
    submitButton.textContent = 'Terminer';
    var again = sheetBody.querySelector('.px-summary-again') || el('button', 'px-secondary px-summary-again', 'Nouvel entraînement rapide');
    again.type = 'button';
    again.onclick = function () {
      writeStored(null);
      state.hub = null;
      loadHub().then(function () { startSession('rapide', true); });
    };
    box.appendChild(again);
    submitButton.focus();
  }

  function leaveSession() {
    var stored = readStored();
    if (stored && (stored.finished || allAnswered(stored))) writeStored(null);
    if (history.state && history.state.practice === 'session') history.back();
    else { history.replaceState({}, '', urlFor()); route(); }
  }

  // ── Router (URL = state; popstate closes the sheet on Android back) ──
  function route(fromHistory) {
    var query = params();
    var sessionKey = query.get('session');
    if (sessionKey) {
      if (!state.hub && sessionKey.indexOf('programme:') !== 0) {
        programmeBox.hidden = true; hubBox.hidden = false;
        return loadHub().then(function () { return enterSession(sessionKey, fromHistory); });
      }
      return enterSession(sessionKey, fromHistory);
    }
    if (state.session || sheet.classList.contains('is-session')) {
      closeSheet();
      if (state.programme) state.programme = Object.assign({}, state.programme, { stale: true });
    }
    var programmeId = query.get('programme');
    var activityId = query.get('activite');
    if (!programmeId) {
      state.subject = query.get('matiere') || null;
      if (!sheet.hidden) closeSheet();
      return showHome();
    }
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
    if (state.session) { leaveSession(); return; }
    if (history.state && history.state.practice === 'sheet') history.back();
    else { history.replaceState({}, '', urlFor(state.programme && state.programme.id)); closeSheet(); route(); }
  });
  submitButton.addEventListener('click', submit);
  skipButton.addEventListener('click', skipStep);
  sheet.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') document.getElementById('practice-close').click();
  });
  window.addEventListener('popstate', function () { route(true); });

  route();
})();
