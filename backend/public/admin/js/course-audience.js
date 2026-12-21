// « Public cible » of a course in the admin course editor (migration 202612030001), plus the shared school-level
// picker used by the « Matières & formations » page.
// Cours scolaire = one or more school levels + one matière; Formation libre = every learner + training categories;
// « À classer » = not classified yet (keeps the previous offer-based visibility).
// A matière can be linked to school levels (STI → Bac Info): the course editor then only offers the matières taught
// in every ticked level, and the server refuses any other combination.
(function () {
    const CLASSES = [['1ere', '1ère année'], ['2eme', '2ème'], ['3eme', '3ème'], ['bac', 'Bac']];
    const BRANCHES = [['informatique', 'Info'], ['sciences', 'Sciences'], ['mathematiques', 'Math'], ['technique', 'Technique'], ['economie', 'Éco'], ['lettres', 'Lettres']];
    const CLASS_LABEL = Object.fromEntries(CLASSES);
    const BRANCH_LABEL = Object.fromEntries(BRANCHES);
    const KIND = { subject: { many: 'matières', add: 'Nouvelle matière (ex. Anglais)' }, training: { many: 'catégories de formation', add: 'Nouvelle catégorie (ex. Marketing)' } };
    let state = { ready: false, categories: [] };
    let managing = null;
    let programs = [];
    let picker;
    const $ = id => document.getElementById(id);
    const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const byKind = kind => state.categories.filter(item => item.kind === kind);

    function levelLabel(entry) {
        if (entry.class === '1ere') return '1ère';
        return CLASS_LABEL[entry.class] + ' ' + (entry.branch ? BRANCH_LABEL[entry.branch] : '(toutes sections)');
    }

    /** Same rule as the server: a matière without levels fits everything; otherwise each course level must be covered. */
    function subjectFits(subject, levels) {
        const linked = subject.levels || [];
        if (!linked.length || !levels.length) return true;
        return levels.every(level => linked.some(s => s.class === level.class && (!s.branch || s.branch === level.branch)));
    }

    // ── Shared school-level picker (course levels and matière levels) ──
    function renderLevelPicker(container, selected) {
        const has = (klass, branch) => (selected || []).some(entry => entry.class === klass && (entry.branch || null) === branch);
        container.innerHTML = CLASSES.map(([klass, label]) => {
            if (klass === '1ere') {
                return `<div class="audience-level-row"><span class="audience-level-name">${label}</span><div class="audience-pills">
                    <label class="audience-pill"><input type="checkbox" data-level-class="1ere" data-level-branch="" ${has('1ere', null) ? 'checked' : ''}> Toutes</label></div></div>`;
            }
            const all = has(klass, null);
            return `<div class="audience-level-row"><span class="audience-level-name">${label}</span><div class="audience-pills">
                <label class="audience-pill is-all"><input type="checkbox" data-level-class="${klass}" data-level-branch="" ${all ? 'checked' : ''}> Toutes sections</label>
                ${BRANCHES.map(([branch, name]) => `<label class="audience-pill"><input type="checkbox" data-level-class="${klass}" data-level-branch="${branch}" ${has(klass, branch) || all ? 'checked' : ''} ${all ? 'disabled' : ''}> ${name}</label>`).join('')}
            </div></div>`;
        }).join('');
        if (!container.dataset.levelPicker) {
            container.dataset.levelPicker = '1';
            container.addEventListener('change', event => {
                const input = event.target.closest('input[data-level-class]');
                if (!input || input.dataset.levelBranch !== '' || input.dataset.levelClass === '1ere') return;
                // « Toutes sections » covers every section of that year (stored once, branch NULL).
                container.querySelectorAll(`input[data-level-class="${input.dataset.levelClass}"]:not([data-level-branch=""])`).forEach(box => {
                    box.checked = input.checked; box.disabled = input.checked;
                });
            });
        }
    }

    function readLevels(container) {
        return [...container.querySelectorAll('input[data-level-class]:checked:not(:disabled)')]
            .map(input => ({ class: input.dataset.levelClass, branch: input.dataset.levelBranch || null }));
    }

    function levelsSummary(levels) {
        return levels?.length ? levels.map(levelLabel).join(', ') : 'Toutes les classes';
    }

    /** One line for the admin course table. */
    function summary(course) {
        if (!state.ready) return null;
        if (course.audience_type === 'faculty') return { kind: 'faculty', text: 'Faculté · ' + course.faculty_labels.join(', ') };
        if (course.audience_type === 'academic') {
            const subject = state.categories.find(item => item.id === course.subject_id);
            return { kind: 'academic', text: 'Scolaire' + (subject ? ' – ' + subject.label : '') + ' : ' + (course.audiences || []).map(levelLabel).join(', ') };
        }
        if (course.audience_type === 'general') {
            const ids = new Set(course.training_category_ids || []);
            return { kind: 'general', text: 'Formation libre : ' + state.categories.filter(item => ids.has(item.id)).map(item => item.label).join(', ') };
        }
        return { kind: 'unclassified', text: 'Public cible à classer' };
    }

    // ── Course editor ──
    function renderSubjects(selectedId) {
        const levels = readLevels($('audienceLevels'));
        const subjects = byKind('subject');
        const fitting = subjects.filter(item => subjectFits(item, levels));
        const current = subjects.find(item => item.id === selectedId);
        // An already chosen matière that no longer fits stays visible (flagged) so nothing changes silently.
        const options = current && !fitting.includes(current) ? [...fitting, current] : fitting;
        $('audienceSubject').innerHTML = '<option value="">-- Choisir la matière --</option>' +
            options.map(item => `<option value="${esc(item.id)}" ${item.id === selectedId ? 'selected' : ''}>${esc(item.label)}${fitting.includes(item) ? '' : ' (pas enseignée à ces niveaux)'}</option>`).join('');
        $('audienceSubjectHint').textContent = !subjects.length
            ? 'Aucune matière : créez-en une avec « Gérer les matières ».'
            : !fitting.length ? 'Aucune matière n’est liée à tous ces niveaux. Liez-en une dans la page « Matières & formations ».'
            : levels.length ? 'Seules les matières enseignées à tous les niveaux cochés sont proposées.' : '';
    }

    function renderTraining(selectedIds) {
        const selected = new Set(selectedIds || []);
        const items = byKind('training');
        $('audienceTraining').innerHTML = items.length
            ? items.map(item => `<label class="audience-pill"><input type="checkbox" name="training_category_ids" value="${esc(item.id)}" ${selected.has(item.id) ? 'checked' : ''}> ${esc(item.label)}</label>`).join('')
            : '<span class="offer-picker-hint">Aucune catégorie : créez-en une avec « Gérer les catégories ».</span>';
    }

    function showType(type) {
        $('audienceFaculty').hidden = type !== 'faculty';
        $('audienceAcademic').hidden = type !== 'academic';
        $('audienceGeneral').hidden = type !== 'general';
        $('audienceUnclassifiedHint').hidden = type !== '';
    }

    function currentType() {
        return document.querySelector('input[name="audience_type"]:checked')?.value ?? '';
    }

    function fill(course) {
        // The new structure replaces the old fixed « Catégorie » list once the migration is applied (value kept as is).
        const legacyCategory = $('category')?.closest('.form-group');
        if (legacyCategory) legacyCategory.hidden = state.ready;
        $('audienceBlock').hidden = !state.ready;
        if (!state.ready) return;
        picker ??= window.createFacultyPicker();
        picker.fill(programs, course?.faculty_program_codes || []);
        const type = course?.audience_type || '';
        document.querySelectorAll('input[name="audience_type"]').forEach(input => { input.checked = input.value === type; });
        renderLevelPicker($('audienceLevels'), course?.audiences || []);
        renderSubjects(course?.subject_id || '');
        renderTraining(course?.training_category_ids || []);
        closeManager();
        showType(type);
    }

    /** Fields added to the save payload; nothing at all before the migration (server keeps the stored audience). */
    function collect() {
        if (!state.ready) return {};
        const type = currentType();
        if (type === 'faculty') return { audience_type: type, faculty_program_codes: picker.selectedPrograms() };
        if (type === 'academic') {
            return { audience_type: 'academic', audiences: readLevels($('audienceLevels')), subject_id: $('audienceSubject').value || null };
        }
        if (type === 'general') {
            return { audience_type: 'general', training_category_ids: [...document.querySelectorAll('#audienceTraining input:checked')].map(input => input.value) };
        }
        return { audience_type: null };
    }

    /** Client-side check with the same rules as the server, so the admin sees the problem before saving. */
    function validate() {
        const payload = collect();
        if (payload.audience_type === 'faculty' && !payload.faculty_program_codes.length) return 'Choisissez au moins une licence.';
        if (payload.audience_type === 'academic') {
            if (!payload.audiences.length) return 'Choisissez au moins un niveau scolaire.';
            if (!payload.subject_id) return 'Choisissez la matière du cours scolaire.';
            const subject = state.categories.find(item => item.id === payload.subject_id);
            if (subject && !subjectFits(subject, payload.audiences)) return `« ${subject.label} » n’est pas enseignée à tous les niveaux cochés.`;
        }
        if (payload.audience_type === 'general' && !payload.training_category_ids.length) return 'Choisissez au moins une catégorie de formation.';
        return null;
    }

    // ── Quick management inside the course editor (full page: « Matières & formations ») ──
    function closeManager() {
        managing = null;
        if ($('audienceManager')) $('audienceManager').hidden = true;
    }

    function renderManager() {
        if (!managing) return closeManager();
        const items = byKind(managing);
        const levels = managing === 'subject' ? readLevels($('audienceLevels')) : [];
        $('audienceManager').hidden = false;
        $('audienceManager').innerHTML = `
            <div class="audience-manager-head"><strong>Gérer les ${KIND[managing].many}</strong>
                <button type="button" class="btn-icon" data-manager-close aria-label="Fermer"><i class="fas fa-times" aria-hidden="true"></i></button></div>
            <ul class="audience-manager-list">${items.map(item => `
                <li data-category-id="${esc(item.id)}">
                    <input type="text" value="${esc(item.label)}" maxlength="60" aria-label="Nom" data-category-rename>
                    <span class="offer-picker-hint">${managing === 'subject' ? esc(levelsSummary(item.levels)) + ' – ' : ''}${item.course_count} cours</span>
                    <button type="button" class="btn-icon danger" data-category-delete ${item.course_count ? 'disabled title="Utilisée par un cours"' : 'title="Supprimer"'} aria-label="Supprimer ${esc(item.label)}"><i class="fas fa-trash" aria-hidden="true"></i></button>
                </li>`).join('') || '<li class="offer-picker-hint">Aucune pour le moment.</li>'}</ul>
            <div class="audience-manager-add"><input type="text" maxlength="60" placeholder="${KIND[managing].add}" data-category-new aria-label="${KIND[managing].add}">
                <button type="button" class="btn btn-primary" data-category-create><i class="fas fa-plus" aria-hidden="true"></i> Ajouter</button></div>
            ${managing === 'subject' ? `<p class="offer-picker-hint">${levels.length ? 'La nouvelle matière sera liée aux niveaux cochés : ' + esc(levelsSummary(levels)) + '.' : 'Sans niveau coché, la nouvelle matière sera proposée pour toutes les classes.'}
                Pour lier une matière à d’autres classes : <a href="matieres.html" data-open-matieres>page « Matières &amp; formations »</a>.</p>` : ''}`;
    }

    async function categoryRequest(method, path, body) {
        const response = await fetch('/api/admin/course-categories' + path, {
            method, credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.success) throw new Error(data.error || 'Erreur serveur');
        return data;
    }

    async function managerRequest(method, path, body) {
        const data = await categoryRequest(method, path, body);
        // Keep the form selection while lists refresh.
        const keep = collect();
        state.categories = data.categories || state.categories;
        renderSubjects(keep.subject_id || $('audienceSubject').value);
        renderTraining(keep.training_category_ids || []);
        renderManager();
        return data;
    }

    function wireCourseEditor() {
        if (!$('audienceBlock')) return;
        document.querySelectorAll('input[name="audience_type"]').forEach(input => input.addEventListener('change', () => showType(currentType())));
        // Ticking levels narrows the matière list (after the picker's own « Toutes sections » handling).
        $('audienceLevels').addEventListener('change', () => queueMicrotask(() => { renderSubjects($('audienceSubject').value); if (managing === 'subject') renderManager(); }));
        document.querySelectorAll('[data-manage-kind]').forEach(button => button.addEventListener('click', () => {
            managing = managing === button.dataset.manageKind ? null : button.dataset.manageKind;
            renderManager();
        }));
        $('audienceManager').addEventListener('click', async event => {
            const link = event.target.closest('[data-open-matieres]');
            if (link && window.parent !== window && typeof window.parent.loadAdminPage === 'function') {
                event.preventDefault();
                window.parent.loadAdminPage('matieres');
                return;
            }
            const target = event.target.closest('button');
            if (!target) return;
            try {
                if (target.matches('[data-manager-close]')) return closeManager();
                if (target.matches('[data-category-create]')) {
                    const input = $('audienceManager').querySelector('[data-category-new]');
                    if (!input.value.trim()) return input.focus();
                    const body = { kind: managing, label: input.value };
                    if (managing === 'subject') body.levels = readLevels($('audienceLevels'));
                    const data = await managerRequest('POST', '', body);
                    if (managing === 'subject') renderSubjects(data.category.id);
                    window.showToast?.('Ajoutée', 'success');
                }
                if (target.matches('[data-category-delete]')) {
                    const id = target.closest('[data-category-id]').dataset.categoryId;
                    if (!confirm('Supprimer définitivement cette entrée ?')) return;
                    await managerRequest('DELETE', '/' + encodeURIComponent(id));
                    window.showToast?.('Supprimée', 'success');
                }
            } catch (error) { window.showToast?.('Erreur: ' + error.message, 'error'); }
        });
        $('audienceManager').addEventListener('change', async event => {
            const input = event.target.closest('[data-category-rename]');
            if (!input) return;
            try {
                await managerRequest('PATCH', '/' + encodeURIComponent(input.closest('[data-category-id]').dataset.categoryId), { label: input.value });
                window.showToast?.('Renommée', 'success');
            } catch (error) { window.showToast?.('Erreur: ' + error.message, 'error'); renderManager(); }
        });
        $('audienceManager').addEventListener('keydown', event => {
            if (event.key === 'Enter' && event.target.matches('[data-category-new]')) {
                event.preventDefault();
                $('audienceManager').querySelector('[data-category-create]').click();
            }
        });
    }

    window.CourseAudience = {
        setPrograms(rows) { programs = rows; },
        setCatalog(catalog) { state = { ready: Boolean(catalog?.ready), categories: catalog?.categories || [] }; },
        isReady: () => state.ready,
        categories: kind => byKind(kind),
        fill, collect, validate, summary,
        // Shared with the « Matières & formations » page.
        renderLevelPicker, readLevels, levelLabel, levelsSummary, categoryRequest, CLASSES, BRANCHES,
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wireCourseEditor); else wireCourseEditor();
})();
