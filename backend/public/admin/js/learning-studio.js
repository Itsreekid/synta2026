// =====================================================
// Learning Studio (admin) — pages/learning-programmes.html and pages/learning-bank.html
// Talks to /api/admin/learning/* (requireAdmin + LEARNING_STUDIO_ENABLED). Text is always inserted with textContent.
// Activity content is edited as JSON per type (prefilled from the type's example); the server validates every field
// and answers with precise paths (content.options[2].text…), shown next to the form.
// =====================================================
(function () {
  'use strict';
  var API = '/api/admin/learning';
  var CLASSES = [['1ere', '1ère'], ['2eme', '2ème'], ['3eme', '3ème'], ['bac', 'Bac']];
  var BRANCHES = [['lettres', 'Lettres'], ['mathematiques', 'Maths'], ['informatique', 'Info'], ['sciences', 'Sciences'], ['technique', 'Technique'], ['economie', 'Éco-gestion']];
  var STATUS_LABEL = { draft: 'Brouillon', published: 'Publiée', archived: 'Archivée' };
  var meta = null;

  function $(id) { return document.getElementById(id); }
  function el(tag, attrs, text) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) {
      if (key === 'className') node.className = attrs[key];
      else if (key === 'dataset') Object.assign(node.dataset, attrs[key]);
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
  function alertBox(message, ok) {
    var box = $('studio-alert');
    box.textContent = '';
    if (!message) return;
    box.appendChild(el('div', { className: ok ? 'notice' : 'errors' }, message));
    if (ok) setTimeout(function () { if (box.textContent === message) box.textContent = ''; }, 4000);
  }
  function showErrors(target, error) {
    target.textContent = '';
    if (!error) return;
    var box = el('div', { className: 'errors' });
    box.appendChild(el('strong', {}, error.message));
    if (error.errors && error.errors.length) {
      var list = el('ul');
      error.errors.slice(0, 50).forEach(function (item) {
        var li = el('li');
        if (item.path) { li.appendChild(el('code', {}, item.path)); li.appendChild(document.createTextNode(' ')); }
        li.appendChild(document.createTextNode(item.message));
        list.appendChild(li);
      });
      box.appendChild(list);
    }
    target.appendChild(box);
  }
  function levelText(level) {
    var klass = CLASSES.filter(function (c) { return c[0] === level.class; })[0];
    var branch = BRANCHES.filter(function (b) { return b[0] === level.branch; })[0];
    return (klass ? klass[1] : level.class) + (level.class === '1ere' ? '' : branch ? ' ' + branch[1] : ' (toutes)');
  }
  function field(label, control, hint) {
    var wrap = el('label', { className: 'field' });
    wrap.appendChild(document.createTextNode(label));
    wrap.appendChild(control);
    if (hint) wrap.appendChild(el('span', { className: 'hint' }, hint));
    return wrap;
  }
  function input(name, value, attrs) {
    var node = el('input', Object.assign({ name: name, type: 'text' }, attrs || {}));
    node.value = value === undefined || value === null ? '' : value;
    return node;
  }
  function select(name, options, value) {
    var node = el('select', { name: name });
    options.forEach(function (option) {
      var item = el('option', { value: option[0] }, option[1]);
      if (String(option[0]) === String(value === undefined || value === null ? '' : value)) item.selected = true;
      node.appendChild(item);
    });
    return node;
  }
  function checks(name, options, selected) {
    var wrap = el('div', { className: 'checks' });
    options.forEach(function (option) {
      var label = el('label', { className: 'check' });
      var box = el('input', { type: 'checkbox', name: name, value: option[0] });
      box.checked = selected.indexOf(option[0]) >= 0;
      label.appendChild(box);
      label.appendChild(document.createTextNode(option[1]));
      wrap.appendChild(label);
    });
    return wrap;
  }
  function checked(form, name) {
    return Array.prototype.map.call(form.querySelectorAll('input[name="' + name + '"]:checked'), function (box) { return box.value; });
  }
  /** School-level picker: 1ère, then each year with « toutes sections » + branches. Values « class|branch ». */
  function levelPicker(name, levels) {
    var selected = (levels || []).map(function (level) { return level.class + '|' + (level.branch || ''); });
    var wrap = el('div');
    CLASSES.forEach(function (klass) {
      var row = el('div', { className: 'level-group' });
      row.appendChild(el('span', {}, klass[1]));
      var options = klass[0] === '1ere' ? [['1ere|', 'Tous']] : [[klass[0] + '|', 'Toutes sections']].concat(BRANCHES.map(function (b) { return [klass[0] + '|' + b[0], b[1]]; }));
      row.appendChild(checks(name, options, selected));
      wrap.appendChild(row);
    });
    return wrap;
  }
  function pickedLevels(form, name) {
    return checked(form, name).map(function (value) {
      var parts = value.split('|');
      return { class: parts[0], branch: parts[1] || null };
    });
  }
  function loadMeta() {
    return api('GET', '/meta').then(function (data) { meta = data; return data; });
  }

  // ═════════════ Programmes & competencies page ═════════════
  function programmesPage() {
    var programmes = [];
    var competencies = [];

    function drawProgrammes() {
      var body = $('programme-rows');
      body.textContent = '';
      if (!programmes.length) {
        var empty = el('tr'); empty.appendChild(el('td', { colspan: 6, className: 'muted' }, 'Aucun programme. Commence par « Bac Informatique » ou « Anglais B1 ».'));
        body.appendChild(empty);
      }
      programmes.forEach(function (programme) {
        var row = el('tr');
        var cell = el('td');
        var open = el('button', { type: 'button', className: 'row-title' }, programme.title);
        open.addEventListener('click', function () { editProgramme(programme); });
        cell.appendChild(open);
        cell.appendChild(el('div', { className: 'ext' }, programme.slug));
        row.appendChild(cell);
        row.appendChild(el('td', {}, programme.kind === 'academic' ? 'Scolaire' : 'Libre'));
        var audience = el('td');
        if (programme.kind === 'independent') audience.appendChild(el('span', { className: 'muted' }, programme.member_count + ' inscrit(s)'));
        programme.audiences.forEach(function (level) { audience.appendChild(el('span', { className: 'chip' }, levelText(level))); });
        row.appendChild(audience);
        row.appendChild(el('td', {}, programme.levels.map(function (level) { return level.label; }).join(', ') || '—'));
        row.appendChild(el('td', {}, String(programme.activity_count)));
        var status = el('td'); status.appendChild(el('span', { className: 'status status-' + programme.status }, STATUS_LABEL[programme.status]));
        row.appendChild(status);
        body.appendChild(row);
      });
    }

    function editProgramme(programme) {
      var form = $('programme-form');
      var isNew = !programme;
      programme = programme || { kind: 'academic', status: 'draft', content_locale: 'fr', audiences: [], levels: [], competency_ids: [] };
      form.textContent = '';
      form.hidden = false;
      form.appendChild(el('h3', {}, isNew ? 'Nouveau programme' : 'Modifier « ' + programme.title + ' »'));
      var errors = el('div');
      form.appendChild(errors);
      var grid = el('div', { className: 'grid' });
      grid.appendChild(field('Titre', input('title', programme.title, { required: true, maxlength: 120 })));
      grid.appendChild(field('Identifiant (slug)', input('slug', programme.slug, { required: true, maxlength: 60, pattern: '[a-z0-9-]+' }), 'ex. bac-informatique, anglais-b1'));
      var kind = select('kind', [['academic', 'Scolaire (suit la classe)'], ['independent', 'Libre (à rejoindre)']], programme.kind);
      if (!isNew) kind.disabled = true;
      grid.appendChild(field('Type', kind, isNew ? '' : 'Ne change pas après la création.'));
      grid.appendChild(field('Statut', select('status', [['draft', 'Brouillon'], ['published', 'Publié'], ['archived', 'Archivé']], programme.status)));
      // School programmes: academic matières only. Independent programmes: a matière or a formation category.
      var subjectOptions = function (programmeKind) {
        return [['', '—']].concat((meta.subjects || []).filter(function (s) { return programmeKind === 'independent' || s.kind === 'subject'; })
          .map(function (s) { return [s.id, s.kind === 'training' ? s.label + ' (formation)' : s.label]; }));
      };
      var subjectSelect = select('subjectId', subjectOptions(programme.kind), programme.subject_category_id);
      grid.appendChild(field('Matière', subjectSelect, 'Sert à ranger l’entraînement par matière ; ne donne aucun accès.'));
      kind.addEventListener('change', function () {
        var current = subjectSelect.value;
        var fresh = select('subjectId', subjectOptions(kind.value), current);
        subjectSelect.replaceWith(fresh);
        subjectSelect = fresh;
      });
      grid.appendChild(field('Langue du contenu', input('contentLocale', programme.content_locale, { maxlength: 5 }), 'fr, ar, en…'));
      grid.appendChild(field('Ordre', input('sortOrder', programme.sort_order || 0, { type: 'number' })));
      var description = el('textarea', { name: 'description', maxlength: 2000, rows: 3 });
      description.value = programme.description || '';
      description.style.fontFamily = 'inherit';
      var descriptionField = field('Description (montrée aux élèves pour un programme libre)', description);
      descriptionField.className += ' wide';
      grid.appendChild(descriptionField);
      form.appendChild(grid);
      var audienceBox = el('div', { className: 'field' });
      audienceBox.appendChild(document.createTextNode('Classes (programme scolaire)'));
      audienceBox.appendChild(levelPicker('audience', programme.audiences));
      form.appendChild(audienceBox);
      var levels = el('textarea', { name: 'levels', rows: 3 });
      levels.value = programme.levels.map(function (level) { return level.code + ': ' + level.label; }).join('\n');
      form.appendChild(field('Niveaux du programme (un par ligne « code: libellé »)', levels, 'ex. « b1: B1 » ou « bac: Bac ». Un niveau utilisé par des activités ne peut pas être retiré.'));
      var competencyBox = el('div', { className: 'field' });
      competencyBox.appendChild(document.createTextNode('Compétences du programme'));
      competencyBox.appendChild(checks('competency', competencies.filter(function (c) { return c.status === 'active'; }).map(function (c) { return [c.id, c.label]; }), programme.competency_ids || []));
      form.appendChild(competencyBox);
      var actions = el('div', { className: 'toolbar' });
      var save = el('button', { type: 'submit', className: 'btn btn-primary' }, 'Enregistrer');
      var cancel = el('button', { type: 'button', className: 'btn btn-light' }, 'Annuler');
      cancel.addEventListener('click', function () { form.hidden = true; });
      actions.appendChild(save); actions.appendChild(cancel);
      form.appendChild(actions);
      form.onsubmit = function (event) {
        event.preventDefault();
        var data = new FormData(form);
        var body = {
          title: data.get('title'), slug: data.get('slug'), kind: isNew ? data.get('kind') : programme.kind, status: data.get('status'),
          subjectId: data.get('subjectId') || null, contentLocale: data.get('contentLocale') || 'fr', sortOrder: Number(data.get('sortOrder')) || 0,
          description: data.get('description'),
          audiences: pickedLevels(form, 'audience'),
          levels: String(data.get('levels') || '').split('\n').map(function (line) { return line.trim(); }).filter(Boolean).map(function (line) {
            var index = line.indexOf(':');
            return index < 0 ? { code: line, label: line } : { code: line.slice(0, index).trim(), label: line.slice(index + 1).trim() };
          }),
          competencyIds: checked(form, 'competency'),
        };
        save.disabled = true;
        api(isNew ? 'POST' : 'PUT', '/programmes' + (isNew ? '' : '/' + programme.id), body).then(function (result) {
          programmes = result.programmes;
          form.hidden = true;
          drawProgrammes();
          alertBox((result.warnings || []).length ? 'Programme enregistré. Attention : ' + result.warnings.join(' ') : 'Programme enregistré.',
            !(result.warnings || []).length);
        }).catch(function (error) { showErrors(errors, error); }).then(function () { save.disabled = false; });
      };
      form.scrollIntoView({ behavior: 'smooth', block: 'start' });
      form.querySelector('input').focus();
    }

    function drawCompetencies() {
      var body = $('competency-rows');
      body.textContent = '';
      var query = ($('competency-search').value || '').toLowerCase();
      var list = competencies.filter(function (c) { return !query || c.label.toLowerCase().indexOf(query) >= 0 || c.slug.indexOf(query) >= 0; });
      if (!list.length) {
        var empty = el('tr'); empty.appendChild(el('td', { colspan: 5, className: 'muted' }, 'Aucune compétence.'));
        body.appendChild(empty);
      }
      var names = {};
      programmes.forEach(function (p) { names[p.id] = p.title; });
      list.forEach(function (competency) {
        var row = el('tr');
        var cell = el('td');
        var open = el('button', { type: 'button', className: 'row-title' }, competency.label);
        open.addEventListener('click', function () { editCompetency(competency); });
        cell.appendChild(open);
        row.appendChild(cell);
        row.appendChild(el('td', { className: 'ext' }, competency.slug));
        var progs = el('td');
        competency.programme_ids.forEach(function (id) { progs.appendChild(el('span', { className: 'chip' }, names[id] || id)); });
        row.appendChild(progs);
        row.appendChild(el('td', {}, String(competency.activity_count)));
        row.appendChild(el('td', {}, competency.status === 'active' ? 'Active' : 'Archivée'));
        body.appendChild(row);
      });
    }

    function editCompetency(competency) {
      var form = $('competency-form');
      var isNew = !competency;
      competency = competency || { status: 'active', programme_ids: [] };
      form.textContent = '';
      form.hidden = false;
      form.appendChild(el('h3', {}, isNew ? 'Nouvelle compétence' : 'Modifier « ' + competency.label + ' »'));
      var errors = el('div');
      form.appendChild(errors);
      var grid = el('div', { className: 'grid' });
      grid.appendChild(field('Libellé', input('label', competency.label, { required: true, maxlength: 80 })));
      grid.appendChild(field('Identifiant (slug)', input('slug', competency.slug, { required: true, maxlength: 60 }), 'ex. boucles-for — sert aux imports'));
      grid.appendChild(field('Matière', select('subjectId', [['', '—']].concat((meta.subjects || []).map(function (s) { return [s.id, s.label]; })), competency.subject_category_id)));
      grid.appendChild(field('Regrouper sous', select('parentId', [['', '— (compétence principale)']].concat(competencies.filter(function (c) { return !c.parent_id && c.id !== competency.id; }).map(function (c) { return [c.id, c.label]; })), competency.parent_id)));
      grid.appendChild(field('Statut', select('status', [['active', 'Active'], ['archived', 'Archivée']], competency.status)));
      form.appendChild(grid);
      var progs = el('div', { className: 'field' });
      progs.appendChild(document.createTextNode('Programmes'));
      progs.appendChild(checks('programme', programmes.map(function (p) { return [p.id, p.title]; }), competency.programme_ids));
      form.appendChild(progs);
      var actions = el('div', { className: 'toolbar' });
      var save = el('button', { type: 'submit', className: 'btn btn-primary' }, 'Enregistrer');
      var cancel = el('button', { type: 'button', className: 'btn btn-light' }, 'Annuler');
      cancel.addEventListener('click', function () { form.hidden = true; });
      actions.appendChild(save); actions.appendChild(cancel);
      form.appendChild(actions);
      form.onsubmit = function (event) {
        event.preventDefault();
        var data = new FormData(form);
        save.disabled = true;
        api(isNew ? 'POST' : 'PUT', '/competencies' + (isNew ? '' : '/' + competency.id), {
          label: data.get('label'), slug: data.get('slug'), subjectId: data.get('subjectId') || null, parentId: data.get('parentId') || null,
          status: data.get('status'), programmeIds: checked(form, 'programme'),
        }).then(function () {
          form.hidden = true;
          alertBox('Compétence enregistrée.', true);
          return refresh();
        }).catch(function (error) { showErrors(errors, error); }).then(function () { save.disabled = false; });
      };
      form.querySelector('input').focus();
    }

    function refresh() {
      return Promise.all([api('GET', '/programmes'), api('GET', '/competencies'), loadMeta()]).then(function (results) {
        programmes = results[0].programmes;
        competencies = results[1].competencies;
        drawProgrammes();
        drawCompetencies();
      }).catch(function (error) { alertBox(error.message); });
    }
    $('programme-new').addEventListener('click', function () { editProgramme(null); });
    $('competency-new').addEventListener('click', function () { editCompetency(null); });
    $('competency-search').addEventListener('input', drawCompetencies);
    refresh();
  }

  // ═════════════ Activity bank page ═════════════
  function bankPage() {
    var rows = [];
    var cursor = null;
    var selected = new Set();
    var current = null; // activity being edited (null = new)
    var preview = null; // renderer of the preview box
    // Embedded editor (Synta Studio): learning-bank.html?embed=1&edit=<id> or &new=<type>&courses=<id,id>.
    // Only the editor shows; the parent page is told when the activity is saved or the editor closes.
    var params = new URLSearchParams(location.search);
    var embedded = params.get('embed') === '1' && window.parent !== window;
    if (embedded) document.body.classList.add('is-embedded');
    function notifyParent(event) {
      if (embedded) window.parent.postMessage({ source: 'synta-activity-editor', event: event, id: current && current.id }, location.origin);
    }

    function fillFilters() {
      var form = $('filters');
      meta.types.forEach(function (t) { form.type.appendChild(el('option', { value: t.type }, t.label)); });
      meta.programmes.forEach(function (p) { form.programmeId.appendChild(el('option', { value: p.id }, p.title)); });
      meta.competencies.forEach(function (c) { form.competencyId.appendChild(el('option', { value: c.id }, c.label)); });
      [$('bulk-programme'), $('bulk-competency')].forEach(function (node) { node.textContent = ''; });
      meta.programmes.forEach(function (p) { $('bulk-programme').appendChild(el('option', { value: p.id }, p.title)); });
      meta.competencies.forEach(function (c) { $('bulk-competency').appendChild(el('option', { value: c.id }, c.label)); });
    }
    function query() {
      var params = new URLSearchParams();
      new FormData($('filters')).forEach(function (value, key) { if (value) params.set(key, value); });
      return params;
    }
    function load(append) {
      var params = query();
      if (append && cursor) params.set('cursor', cursor);
      params.set('limit', '50');
      return api('GET', '/activities?' + params.toString()).then(function (data) {
        rows = append ? rows.concat(data.activities) : data.activities;
        cursor = data.nextCursor;
        if (!append) selected.clear();
        draw();
        var exportParams = new URLSearchParams();
        if (params.get('programmeId')) exportParams.set('programmeId', params.get('programmeId'));
        if (params.get('status')) exportParams.set('status', params.get('status'));
        $('export-link').href = API + '/export' + (exportParams.toString() ? '?' + exportParams : '');
      }).catch(function (error) { alertBox(error.message); });
    }
    function typeLabel(type) {
      var found = meta.types.filter(function (t) { return t.type === type; })[0];
      return found ? found.label : type;
    }
    function draw() {
      var body = $('activity-rows');
      body.textContent = '';
      if (!rows.length) {
        var empty = el('tr'); empty.appendChild(el('td', { colspan: 6, className: 'muted' }, 'Aucune activité. Crée-en une ou importe un fichier JSON.'));
        body.appendChild(empty);
      }
      rows.forEach(function (activity) {
        var row = el('tr', { className: selected.has(activity.id) ? 'is-selected' : '' });
        var pick = el('td');
        var box = el('input', { type: 'checkbox', 'aria-label': 'Sélectionner ' + activity.title });
        box.checked = selected.has(activity.id);
        box.addEventListener('change', function () {
          if (box.checked) selected.add(activity.id); else selected.delete(activity.id);
          row.className = box.checked ? 'is-selected' : '';
          syncBulk();
        });
        pick.appendChild(box);
        row.appendChild(pick);
        var title = el('td');
        var open = el('button', { type: 'button', className: 'row-title' }, activity.title);
        open.addEventListener('click', function () { openEditor(activity.id); });
        title.appendChild(open);
        if (activity.external_id) title.appendChild(el('div', { className: 'ext' }, activity.external_id));
        row.appendChild(title);
        row.appendChild(el('td', {}, typeLabel(activity.type)));
        var progs = el('td');
        activity.programmes.forEach(function (p) { progs.appendChild(el('span', { className: 'chip' }, p.title)); });
        row.appendChild(progs);
        var audience = el('td');
        if (activity.audience_type === 'general') audience.appendChild(el('span', { className: 'chip' }, 'Tous'));
        activity.levels.forEach(function (level) { audience.appendChild(el('span', { className: 'chip' }, level.label)); });
        if (activity.access_level === 'premium') audience.appendChild(el('span', { className: 'chip premium' }, 'Premium'));
        row.appendChild(audience);
        var status = el('td');
        if (activity.status === 'published' && activity.releases?.length) {
          activity.releases.forEach(function (release) {
            var label = release.visible ? 'Accessible' : release.state === 'paused' ? 'En pause' :
              release.state === 'cancelled' ? 'Annulée' : 'Prévue le ' + new Date(release.release_at).toLocaleString('fr-FR', {
                timeZone: 'Africa/Tunis', dateStyle: 'short', timeStyle: 'short'
              });
            status.appendChild(el('div', { className: 'status status-' + (release.visible ? 'published' : 'draft') }, levelText(release) + ' · ' + label));
          });
        } else {
          status.appendChild(el('span', { className: 'status status-' + activity.status }, STATUS_LABEL[activity.status] + (activity.published_version ? ' v' + activity.published_version : '')));
        }
        if (activity.has_draft && activity.status !== 'draft') status.appendChild(el('div', { className: 'muted' }, 'brouillon en cours'));
        row.appendChild(status);
        body.appendChild(row);
      });
      $('load-more').hidden = !cursor;
      $('select-all').checked = rows.length > 0 && rows.every(function (a) { return selected.has(a.id); });
      syncBulk();
    }
    function syncBulk() {
      $('bulk-bar').hidden = !selected.size;
      $('bulk-count').textContent = selected.size + ' sélectionnée(s)';
      var action = $('bulk-action').value;
      $('bulk-programme').hidden = action.indexOf('programme') < 0;
      $('bulk-competency').hidden = action.indexOf('competency') < 0;
      $('bulk-export').href = API + '/export?ids=' + Array.from(selected).join(',');
    }

    // ── Editor ──
    // preset (new activity only): { type, courseIds } from Synta Studio; course links make it Premium.
    function buildForm(activity, preset) {
      var form = $('editor-form');
      form.textContent = '';
      preset = activity ? null : preset;
      var published = Boolean(activity && activity.current_version_id);
      var draft = activity ? (activity.draft || { title: activity.published_title, content: activity.published_content, solution: activity.published_solution, evaluation: activity.published_evaluation }) : null;
      var presetType = preset && meta.types.some(function (t) { return t.type === preset.type; }) ? preset.type : null;
      var type = activity ? activity.type : presetType || meta.types[0].type;
      var example = function (t) { return meta.typeCatalogue.filter(function (c) { return c.type === t; })[0].example; };
      var body = draft || example(type);

      var main = el('section', { className: 'panel' });
      main.appendChild(el('h3', {}, 'Identité'));
      var grid = el('div', { className: 'grid' });
      var titleInput = input('title', draft ? draft.title : '', { maxlength: 150 });
      var titleField = field('Titre', titleInput); titleField.className += ' wide';
      grid.appendChild(titleField);
      var typeSelect = select('type', meta.types.map(function (t) { return [t.type, t.label]; }), type);
      if (published) typeSelect.disabled = true;
      grid.appendChild(field('Type', typeSelect, published ? 'Fixé après la première publication.' : ''));
      grid.appendChild(field('externalId', input('externalId', activity && activity.external_id, { maxlength: 100 }), 'Identifiant stable pour les imports'));
      grid.appendChild(field('Matière', select('subjectId', [['', '—']].concat(meta.subjects.map(function (s) { return [s.id, s.label]; })), activity && activity.subject_category_id)));
      grid.appendChild(field('Langue du contenu', input('contentLocale', activity ? activity.content_locale : 'fr', { maxlength: 5 })));
      grid.appendChild(field('Langage de programmation', input('programmingLanguage', activity ? activity.programming_language : 'python', { maxlength: 20 }), 'vide si aucun'));
      grid.appendChild(field('Difficulté (1 à 5)', input('difficulty', activity ? activity.difficulty : 2, { type: 'number', min: 1, max: 5 })));
      grid.appendChild(field('Durée estimée (secondes)', input('estimatedSeconds', activity ? activity.estimated_seconds : 60, { type: 'number', min: 10, max: 7200 })));
      main.appendChild(grid);
      form.appendChild(main);

      var assoc = el('section', { className: 'panel' });
      assoc.appendChild(el('h3', {}, 'Public, accès et programmes'));
      var audGrid = el('div', { className: 'grid' });
      audGrid.appendChild(field('Public', select('audienceType', [['general', 'Tout le monde (général)'], ['academic', 'Classes précises (scolaire)']], activity ? activity.audience_type : 'academic')));
      var presetCourses = preset && preset.courseIds && preset.courseIds.length ? preset.courseIds : null;
      audGrid.appendChild(field('Accès', select('access', [['free', 'Gratuit'], ['premium', 'Premium (lié à des cours)']], activity ? activity.access_level : presetCourses ? 'premium' : 'free')));
      assoc.appendChild(audGrid);
      var levelsField = el('div', { className: 'field', id: 'levels-field' });
      levelsField.appendChild(document.createTextNode('Classes'));
      levelsField.appendChild(levelPicker('level', activity ? activity.levels : []));
      assoc.appendChild(levelsField);
      var courseField = el('div', { className: 'field', id: 'courses-field' });
      courseField.appendChild(document.createTextNode('Cours qui débloquent cette activité (Premium)'));
      courseField.appendChild(checks('course', meta.courses.map(function (c) { return [c.id, c.title + (c.is_published ? '' : ' (non publié)')]; }), activity ? activity.course_ids : presetCourses || []));
      assoc.appendChild(courseField);
      var progField = el('div', { className: 'field' });
      progField.appendChild(document.createTextNode('Programmes et ordre des exercices'));
      progField.appendChild(el('small', { className: 'hint' }, 'Les petits nombres passent en premier. Utilise 10, 20, 30 pour pouvoir insérer un exercice entre deux. À ordre égal, la difficulté puis le titre départagent les exercices.'));
      var links = activity ? activity.programmes : [];
      meta.programmes.forEach(function (programme) {
        var link = links.filter(function (l) { return l.programmeId === programme.id; })[0];
        var row = el('div', { className: 'toolbar', style: 'margin:0 0 .3rem' });
        var label = el('label', { className: 'check' });
        var box = el('input', { type: 'checkbox', name: 'programme', value: programme.id });
        box.checked = Boolean(link);
        label.appendChild(box);
        label.appendChild(document.createTextNode(programme.title + (programme.status === 'published' ? '' : ' (' + STATUS_LABEL[programme.status].toLowerCase() + ')')));
        row.appendChild(label);
        var order = input('programme-order-' + programme.id, link ? link.sortOrder : 0,
          { type: 'number', min: '-100000', max: '100000', step: '1', style: 'width:6rem' });
        order.setAttribute('aria-label', 'Ordre dans ' + programme.title);
        var orderLabel = field('Ordre', order);
        row.appendChild(orderLabel);
        if (programme.levels.length) {
          var levelSelect = select('programme-level-' + programme.id, [['', 'Niveau…']].concat(programme.levels.map(function (l) { return [l.id, l.label]; })), link && link.levelId);
          levelSelect.setAttribute('aria-label', 'Niveau dans ' + programme.title);
          row.appendChild(levelSelect);
        }
        function syncProgramme() {
          orderLabel.hidden = !box.checked;
          orderLabel.style.display = box.checked ? '' : 'none';
          order.disabled = !box.checked;
          if (levelSelect) levelSelect.hidden = !box.checked;
        }
        box.addEventListener('change', syncProgramme);
        syncProgramme();
        progField.appendChild(row);
      });
      if (!meta.programmes.length) progField.appendChild(el('p', { className: 'muted' }, 'Crée d\'abord un programme (page « Programmes & compétences »).'));
      assoc.appendChild(progField);
      var compField = el('div', { className: 'field' });
      compField.appendChild(document.createTextNode('Compétences'));
      compField.appendChild(checks('competency', meta.competencies.filter(function (c) { return c.status === 'active'; }).map(function (c) { return [c.id, c.label]; }), activity ? activity.competency_ids : []));
      assoc.appendChild(compField);
      form.appendChild(assoc);

      var contentPanel = el('section', { className: 'panel' });
      contentPanel.appendChild(el('h3', {}, 'Contenu, solution, évaluation (JSON)'));
      contentPanel.appendChild(el('p', { className: 'muted', style: 'margin-bottom:.6rem' }, 'La solution n\'est jamais envoyée à l\'élève avant sa réponse. Changer de type recharge l\'exemple du type.'));
      ['content', 'solution', 'evaluation'].forEach(function (key) {
        var area = el('textarea', { name: key, rows: key === 'evaluation' ? 3 : 9, spellcheck: 'false' });
        area.value = JSON.stringify(body[key] || {}, null, 2);
        contentPanel.appendChild(field(key, area));
      });
      form.appendChild(contentPanel);

      typeSelect.addEventListener('change', function () {
        var sample = example(typeSelect.value);
        ['content', 'solution', 'evaluation'].forEach(function (key) { form.elements[key].value = JSON.stringify(sample[key] || {}, null, 2); });
      });
      function syncAudience() {
        $('levels-field').hidden = form.elements.audienceType.value !== 'academic';
        $('courses-field').hidden = form.elements.access.value !== 'premium';
      }
      form.elements.audienceType.addEventListener('change', syncAudience);
      form.elements.access.addEventListener('change', syncAudience);
      syncAudience();
    }

    function formBody() {
      var form = $('editor-form');
      var parse = function (key) {
        var text = form.elements[key].value.trim();
        if (!text) return {};
        try { return JSON.parse(text); } catch (error) {
          var failure = new Error('JSON invalide dans « ' + key + ' » : ' + error.message);
          failure.errors = [{ path: key, message: 'JSON invalide.' }];
          throw failure;
        }
      };
      var audienceType = form.elements.audienceType.value;
      var access = form.elements.access.value;
      return {
        title: form.elements.title.value,
        type: form.elements.type.value,
        externalId: form.elements.externalId.value.trim() || null,
        subjectId: form.elements.subjectId.value || null,
        contentLocale: form.elements.contentLocale.value.trim() || 'fr',
        programmingLanguage: form.elements.programmingLanguage.value.trim() || null,
        difficulty: Number(form.elements.difficulty.value),
        estimatedSeconds: Number(form.elements.estimatedSeconds.value),
        audience: { type: audienceType, levels: audienceType === 'academic' ? pickedLevels(form, 'level') : [] },
        access: access,
        courseIds: access === 'premium' ? checked(form, 'course') : [],
        competencyIds: checked(form, 'competency'),
        programmes: checked(form, 'programme').map(function (id) {
          var level = form.elements['programme-level-' + id];
          return { programmeId: id, levelId: level && level.value ? level.value : null,
            sortOrder: Number(form.elements['programme-order-' + id].value) };
        }),
        content: parse('content'), solution: parse('solution'), evaluation: parse('evaluation'),
      };
    }

    function drawSide(activity) {
      var versions = $('versions');
      versions.textContent = '';
      if (!activity || !activity.versions.length) versions.appendChild(el('li', { className: 'muted' }, 'Jamais publiée.'));
      (activity ? activity.versions : []).forEach(function (version) {
        var item = el('li');
        item.appendChild(el('span', {}, 'v' + version.version + ' — ' + new Date(version.createdAt).toLocaleString('fr-FR') + (version.author ? ', ' + version.author : '')));
        var restore = el('button', { type: 'button', className: 'btn btn-light' }, 'Copier dans le brouillon');
        restore.addEventListener('click', function () {
          api('POST', '/activities/' + activity.id + '/restore', { version: version.version }).then(function (data) {
            current = data.activity; buildForm(current); drawSide(current);
            alertBox('Version ' + version.version + ' copiée dans le brouillon.', true);
          }).catch(function (error) { showErrors($('editor-errors'), error); });
        });
        item.appendChild(restore);
        versions.appendChild(item);
      });
      var history = $('history');
      history.textContent = '';
      if (!activity) return;
      api('GET', '/activities/' + activity.id + '/history').then(function (data) {
        data.entries.forEach(function (entry) {
          history.appendChild(el('li', {}, new Date(entry.created_at).toLocaleString('fr-FR') + ' — ' + entry.action.replace('learning.activity.', '') + (entry.admin_name ? ' — ' + entry.admin_name : '')));
        });
        if (!data.entries.length) history.appendChild(el('li', {}, 'Aucun événement.'));
      }).catch(function () {});
      if (activity.attempt_count) {
        $('editor-sub').textContent += ' — ' + activity.attempt_count + ' réponse(s) d\'élèves';
      }
    }

    function drawWarnings(activity) {
      var box = $('editor-warnings');
      box.textContent = '';
      var list = (activity && activity.warnings) || [];
      if (!list.length) return;
      var panel = el('div', { className: 'warnings' });
      panel.appendChild(el('strong', {}, 'À vérifier (n\'empêche pas la publication)'));
      var ul = el('ul');
      list.forEach(function (w) { ul.appendChild(el('li', {}, w.message)); });
      panel.appendChild(ul);
      box.appendChild(panel);
    }

    function openEditor(id, preset) {
      $('editor').hidden = false;
      showErrors($('editor-errors'), null);
      $('preview').textContent = '';
      preview = null;
      var ready = id ? api('GET', '/activities/' + id).then(function (data) { return data.activity; }) : Promise.resolve(null);
      ready.then(function (activity) {
        current = activity;
        $('editor-title').textContent = activity ? activity.title : 'Nouvelle activité';
        $('editor-sub').textContent = activity ? STATUS_LABEL[activity.status] + (activity.published_version ? ', version publiée v' + activity.published_version : '') + (activity.draft && activity.current_version_id ? ', brouillon non publié' : '') : 'Brouillon';
        $('editor-publish').hidden = !activity;
        buildForm(activity, preset);
        drawSide(activity);
        drawWarnings(activity);
        $('editor-form').querySelector('input').focus();
      }).catch(function (error) { showErrors($('editor-errors'), error); });
    }

    function save() {
      var body;
      try { body = formBody(); } catch (error) { showErrors($('editor-errors'), error); return Promise.reject(error); }
      $('editor-save').disabled = true;
      var request = current ? api('PATCH', '/activities/' + current.id, body) : api('POST', '/activities', body);
      return request.then(function (data) {
        current = data.activity;
        showErrors($('editor-errors'), null);
        $('editor-title').textContent = current.title;
        $('editor-publish').hidden = false;
        drawSide(current);
        drawWarnings(current);
        alertBox('Brouillon enregistré.', true);
        if (embedded) notifyParent('saved'); else load(false);
        return current;
      }).catch(function (error) { showErrors($('editor-errors'), error); throw error; }).finally(function () { $('editor-save').disabled = false; });
    }

    $('editor-save').addEventListener('click', function () { save().catch(function () {}); });
    $('editor-publish').addEventListener('click', function () {
      if (!current) return;
      var go = current.draft || !current.current_version_id ? save() : Promise.resolve(current);
      go.then(function () {
        return api('POST', '/activities/' + current.id + '/publish', {});
      }).then(function (data) {
        current = data.activity;
        buildForm(current); drawSide(current); drawWarnings(current);
        $('editor-sub').textContent = 'Publiée, version v' + data.version;
        alertBox('Publiée (version ' + data.version + ').', true);
        if (embedded) notifyParent('saved'); else load(false);
      }).catch(function (error) { if (error.status) showErrors($('editor-errors'), error); });
    });
    $('editor-close').addEventListener('click', function () {
      if (embedded) { notifyParent('closed'); return; }
      $('editor').hidden = true; current = null;
    });
    $('editor').addEventListener('keydown', function (event) { if (event.key === 'Escape') $('editor-close').click(); });
    $('preview-run').addEventListener('click', function () {
      if (!current) { save().then(runPreview).catch(function () {}); return; }
      ($('preview-source').value === 'draft' ? save() : Promise.resolve(current)).then(runPreview).catch(function () {});
    });
    function runPreview() {
      return api('POST', '/activities/' + current.id + '/preview', { source: $('preview-source').value }).then(function (data) {
        var box = $('preview');
        preview = window.SyntaPractice.render(box, data.activity);
        box.prepend(el('p', { className: 'muted', style: 'margin-bottom:.5rem' }, data.source === 'draft' ? 'Brouillon' : 'Version publiée'));
      }).catch(function (error) { showErrors($('preview'), error); });
    }
    $('test-run').addEventListener('click', function () {
      if (!preview || !current) { alertBox('Prévisualise d\'abord l\'activité, puis réponds.'); return; }
      var response = preview.response();
      if (!response) { alertBox('Réponds dans l\'aperçu avant de tester.'); return; }
      api('POST', '/activities/' + current.id + '/test', { source: $('preview-source').value, response: response }).then(function (data) {
        preview.reveal(data.correction, data.result);
        $('preview').prepend(el('div', { className: data.result.isCorrect ? 'notice' : 'errors' },
          (data.result.isCorrect ? 'Correct' : 'Incorrect') + ' — score ' + data.result.score + ' / ' + data.result.maxScore + ' (test, non enregistré)'));
      }).catch(function (error) { showErrors($('preview'), error); });
    });

    // ── Bulk ──
    $('select-all').addEventListener('change', function (event) {
      rows.forEach(function (a) { if (event.target.checked) selected.add(a.id); else selected.delete(a.id); });
      draw();
    });
    $('bulk-action').addEventListener('change', syncBulk);
    $('bulk-run').addEventListener('click', function () {
      var action = $('bulk-action').value;
      var body = { ids: Array.from(selected), action: action };
      if (action.indexOf('programme') >= 0) body.programmeId = $('bulk-programme').value;
      if (action.indexOf('competency') >= 0) body.competencyId = $('bulk-competency').value;
      $('bulk-run').disabled = true;
      api('POST', '/activities/bulk', body).then(function (data) {
        var failed = data.results.filter(function (r) { return !r.ok; });
        if (failed.length) {
          var error = new Error(data.done + ' réussie(s), ' + failed.length + ' refusée(s).');
          error.errors = failed.map(function (r) {
            var row = rows.filter(function (a) { return a.id === r.id; })[0];
            return { path: row ? row.title : r.id, message: r.error + (r.errors ? ' (' + r.errors.map(function (e) { return e.path + ' ' + e.message; }).join(' ; ') + ')' : '') };
          });
          showErrors($('studio-alert'), error);
        } else {
          alertBox(data.done + ' activité(s) mises à jour.', true);
        }
        return load(false);
      }).catch(function (error) { showErrors($('studio-alert'), error); }).finally(function () { $('bulk-run').disabled = false; });
    });

    // ── Import ──
    var importFile = null;
    $('open-import').addEventListener('click', function () { $('import-panel').hidden = !$('import-panel').hidden; });
    $('import-file').addEventListener('change', function (event) {
      var file = event.target.files[0];
      importFile = null;
      $('import-run').disabled = true;
      $('import-report').textContent = '';
      if (!file) { $('import-check').disabled = true; return; }
      if (file.size > 2 * 1024 * 1024) { showErrors($('import-report'), new Error('Fichier trop lourd (2 Mo au plus) : découpe-le.')); return; }
      file.text().then(function (text) {
        try { importFile = JSON.parse(text); } catch (error) { showErrors($('import-report'), new Error('Ce fichier n\'est pas du JSON valide : ' + error.message)); return; }
        $('import-check').disabled = false;
      });
    });
    function importBody() {
      var body = Object.assign({}, importFile);
      body.options = Object.assign({}, importFile.options || {}, { onExisting: $('import-existing').value, onDuplicateContent: $('import-duplicate').value });
      return body;
    }
    function drawReport(report) {
      var box = $('import-report');
      box.textContent = '';
      if (report.errors && report.errors.length) showErrors(box, Object.assign(new Error('Fichier refusé : corrige ces erreurs puis vérifie à nouveau.'), { errors: report.errors }));
      var counts = report.summary || {};
      box.appendChild(el('div', { className: report.ok ? 'notice' : 'errors' },
        (report.saved ? 'Import terminé. ' : 'Vérification : ') + Object.keys(counts).map(function (k) { return k + ' ' + counts[k]; }).join(', ')));
      var table = el('table', { className: 'list report-table' });
      var head = el('tr');
      ['#', 'externalId', 'Titre', 'Action', 'Détail'].forEach(function (h) { head.appendChild(el('th', {}, h)); });
      table.appendChild(head);
      var results = report.results || report.activities || [];
      results.forEach(function (item) {
        var row = el('tr');
        row.appendChild(el('td', {}, String(item.index)));
        row.appendChild(el('td', { className: 'ext' }, item.externalId || ''));
        row.appendChild(el('td', {}, item.title || ''));
        row.appendChild(el('td', { className: 'tag-' + item.action }, item.action));
        row.appendChild(el('td', {}, (item.errors || []).map(function (e) { return e.path + ' : ' + e.message; }).join(' ; ') || item.reason || ''));
        (item.warnings || []).forEach(function (w) { row.lastChild.appendChild(el('div', { className: 'warn-line' }, '⚠ ' + w.message)); });
        table.appendChild(row);
      });
      box.appendChild(table);
    }
    $('import-check').addEventListener('click', function () {
      $('import-check').disabled = true;
      api('POST', '/import?dryRun=1', importBody()).then(function (data) {
        drawReport(data.report);
        $('import-run').disabled = !data.report.ok;
      }).catch(function (error) { showErrors($('import-report'), error); }).finally(function () { $('import-check').disabled = false; });
    });
    $('import-run').addEventListener('click', function () {
      if (!window.confirm('Importer ce fichier ? Les nouvelles activités arrivent en brouillon.')) return;
      $('import-run').disabled = true;
      api('POST', '/import?dryRun=0', importBody()).then(function (data) {
        drawReport(data.report);
        load(false);
        return loadMeta();
      }).catch(function (error) { showErrors($('import-report'), error); });
    });

    $('activity-new').addEventListener('click', function () { openEditor(null); });
    $('load-more').addEventListener('click', function () { load(true); });
    $('filters').addEventListener('change', function () { load(false); });
    var searchTimer = null;
    $('filters').q.addEventListener('input', function () { clearTimeout(searchTimer); searchTimer = setTimeout(function () { load(false); }, 300); });
    $('filters').addEventListener('submit', function (event) { event.preventDefault(); load(false); });

    loadMeta().then(function () {
      fillFilters();
      if (!embedded && window.initLearningReleases) window.initLearningReleases({ api, meta, selected, levelText, el, load });
      if (!embedded) return load(false);
      var courseIds = (params.get('courses') || '').split(',').filter(Boolean);
      if (params.get('edit')) openEditor(params.get('edit'));
      else openEditor(null, { type: params.get('new'), courseIds: courseIds });
    }).catch(function (error) { alertBox(error.message); });
  }

  if (document.body.dataset.studioPage === 'programmes') loadMeta().then(programmesPage).catch(function (error) { alertBox(error.message); });
  if (document.body.dataset.studioPage === 'bank') bankPage();
})();
