// Synta Studio: one chapter (`modules` row) with everything attached to it.
// Reads /api/admin/studio/*; edits reuse the existing chapter endpoints. Text is always set with textContent.
(() => {
    const $ = id => document.getElementById(id);
    const root = document.querySelector('.studio');
    const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'Africa/Tunis' });
    let chapters = [];
    let courses = [];
    let current = null;
    let learningTypes = null; // activity types of the Banque d'activités (null until known or when disabled)

    function node(tag, text, className) {
        const item = document.createElement(tag);
        if (text !== undefined && text !== null) item.textContent = text;
        if (className) item.className = className;
        return item;
    }
    function icon(name) {
        const item = node('i', undefined, 'fas ' + name);
        item.setAttribute('aria-hidden', 'true');
        return item;
    }
    const plural = (count, one, many) => count + ' ' + (count === 1 ? one : many);

    let toastTimer;
    function toast(message, kind = 'success') {
        const box = $('studio-toast');
        box.textContent = message;
        box.className = 'studio-toast show ' + kind;
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { box.className = 'studio-toast'; }, 3500);
    }

    async function request(url, options = {}) {
        const response = await fetch(url, {
            credentials: 'include', cache: 'no-store', ...options,
            headers: options.body ? { 'Content-Type': 'application/json' } : undefined
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || data.success === false) throw new Error(data.error || 'Action impossible. Réessayez.');
        return data;
    }

    // Opens another admin page in the shell (keeps the sidebar in sync) or directly when standalone.
    function openAdminPage(page, query = '') {
        if (window.parent !== window && typeof window.parent.loadAdminPage === 'function') {
            window.parent.loadAdminPage(page, '', query);
        } else {
            location.href = '/admin/pages/' + page + '.html' + (query ? '?' + query : '');
        }
    }

    // ── Chapter list ──
    function renderList() {
        const query = $('chapter-search').value.trim().toLocaleLowerCase('fr');
        const list = $('chapter-list');
        const visible = chapters.filter(chapter => !query || (chapter.title + ' ' + chapter.courses.map(courseLabel).join(' '))
            .toLocaleLowerCase('fr').includes(query));
        list.replaceChildren(...visible.map(chapter => {
            const item = node('li');
            const button = node('button', undefined, 'chapter-item');
            button.type = 'button';
            button.dataset.chapterId = chapter.id;
            if (current?.id === chapter.id) button.setAttribute('aria-current', 'true');
            const title = node('strong', chapter.title);
            title.dir = 'auto';
            const counts = [
                chapter.videos && plural(chapter.videos, 'leçon', 'leçons'),
                chapter.quizzes && plural(chapter.quizzes, 'mini-défi', 'mini-défis'),
                chapter.documents && plural(chapter.documents, 'document', 'documents'),
                chapter.files && plural(chapter.files, 'fichier', 'fichiers')
            ].filter(Boolean).join(' · ') || 'Aucun contenu';
            const linked = chapter.courses.length
                ? chapter.courses.map(courseLabel).join(', ')
                : 'Associé à aucun cours';
            const courseLine = node('span', linked, 'chapter-courses' + (chapter.courses.length ? '' : ' is-orphan'));
            courseLine.dir = 'auto';
            button.append(title, node('span', counts, 'chapter-counts'), courseLine);
            button.addEventListener('click', () => openChapter(chapter.id, true));
            const actions = node('div', undefined, 'chapter-actions');
            const rename = node('button', undefined, 'studio-icon');
            rename.type = 'button';
            rename.title = 'Renommer';
            rename.setAttribute('aria-label', 'Renommer « ' + chapter.title + ' »');
            rename.append(icon('fa-pen'));
            rename.addEventListener('click', () => renameChapter(chapter));
            const remove = node('button', undefined, 'studio-icon danger');
            remove.type = 'button';
            remove.title = 'Supprimer';
            remove.setAttribute('aria-label', 'Supprimer « ' + chapter.title + ' »');
            remove.append(icon('fa-trash'));
            remove.addEventListener('click', () => deleteChapter(chapter));
            actions.append(rename, remove);
            item.className = 'chapter-row';
            item.append(button, actions);
            return item;
        }));
        $('list-status').textContent = !chapters.length
            ? 'Aucun chapitre. Créez le premier avec « Nouveau chapitre ».'
            : visible.length ? '' : 'Aucun chapitre ne correspond à cette recherche.';
    }

    async function loadChapters() {
        try {
            chapters = (await request('/api/admin/studio/chapters')).chapters;
            renderList();
        } catch (error) {
            $('list-status').textContent = 'Impossible de charger les chapitres. Rechargez la page.';
        }
    }

    // Courses always show their class (several courses share a title); formations are listed apart.
    async function loadCourses() {
        try {
            const [data, offerData] = await Promise.all([
                request('/api/admin/courses'),
                request('/api/admin/offers').catch(() => ({ data: [] }))
            ]);
            const offers = offerData.data || [];
            courses = (data.data || []).map(course => {
                const info = CourseLabels.describe(course, offers);
                const label = info.kind === 'course'
                    ? course.title + ' — ' + (info.classText || 'classe à définir')
                    : course.title + (info.unclassified ? ' (public à classer)' : '');
                return { id: String(course.id), title: course.title, kind: info.kind, rank: info.rank, classText: info.classText, label };
            }).sort((a, b) => a.title.localeCompare(b.title, 'fr') || a.rank - b.rank || a.label.localeCompare(b.label, 'fr'));
        } catch { courses = []; }
        const form = $('new-chapter-form');
        fillCoursePickers(form.elements.courseId, form.elements.formationId, new Set());
        renderList(); // chapter rows show course labels with their class
    }
    const courseLabel = course => courses.find(item => item.id === String(course.id))?.label || course.title;

    // Fills a « Cours » and a « Formation » select, leaving out the ids in `exclude`.
    function fillCoursePickers(courseSelect, formationSelect, exclude) {
        for (const [select, kind, empty, none] of [
            [courseSelect, 'course', 'Choisir un cours…', 'Aucun autre cours'],
            [formationSelect, 'formation', 'Choisir une formation…', 'Aucune autre formation']
        ]) {
            const options = courses.filter(course => course.kind === kind && !exclude.has(course.id));
            select.replaceChildren(new Option(options.length ? empty : none, ''), ...options.map(course => new Option(course.label, course.id)));
            select.disabled = !options.length;
        }
    }
    const pickedCourses = (...selects) => selects.map(select => select.value).filter(Boolean);

    // ── One chapter ──
    // items: [label, meta, needsWork, onClick?]; action: one { label, iconName, run, disabledNote? } or a list of them.
    function section({ key, iconName, title, summary, ready, items, empty, action, disabledNote }) {
        const box = node('details', undefined, 'studio-section' + (ready ? ' is-ready' : ''));
        box.dataset.section = key;
        const head = node('summary');
        const badge = node('span', undefined, 'section-icon');
        badge.append(icon(iconName));
        const text = node('span', undefined, 'section-text');
        text.append(node('strong', title), node('span', summary, 'section-summary'));
        const state = node('span', undefined, 'section-state');
        state.append(icon(ready ? 'fa-circle-check' : 'fa-circle-plus'));
        state.setAttribute('aria-label', ready ? 'Préparé' : 'À compléter');
        head.append(badge, text, state);
        const body = node('div', undefined, 'section-body');
        if (items.length) {
            const list = node('ul', undefined, 'section-items');
            list.append(...items.map(([label, meta, warn, onClick]) => {
                const row = node('li', undefined, warn ? 'needs-work' : '');
                const name = node(onClick ? 'button' : 'span', label, 'item-label' + (onClick ? ' item-link' : ''));
                name.dir = 'auto';
                if (onClick) {
                    name.type = 'button';
                    name.title = 'Modifier';
                    name.addEventListener('click', onClick);
                }
                row.append(name);
                if (meta) row.append(node('span', meta, 'item-meta'));
                return row;
            }));
            body.append(list);
        } else {
            body.append(node('p', empty, 'studio-note'));
        }
        const actions = [].concat(action || []);
        if (actions.length) {
            const bar = node('div', undefined, 'section-actions');
            const notes = [];
            for (const item of actions) {
                const button = node('button', undefined, item.primary ? 'studio-ghost is-primary' : 'studio-ghost');
                button.type = 'button';
                button.append(icon(item.iconName || 'fa-pen'), document.createTextNode(' ' + item.label));
                const blocked = item.disabledNote ?? disabledNote;
                button.disabled = Boolean(blocked);
                if (blocked && !notes.includes(blocked)) notes.push(blocked);
                button.addEventListener('click', item.run);
                bar.append(button);
            }
            body.append(bar, ...notes.map(note => node('p', note, 'studio-note')));
        }
        box.append(head, body);
        return box;
    }

    function minutes(seconds) {
        const total = Math.round(seconds / 60);
        return total ? total + ' min' : '';
    }

    function renderChapter(chapter) {
        current = chapter;
        $('workspace-empty').hidden = true;
        $('chapter-view').hidden = false;
        $('chapter-title').textContent = chapter.title;
        $('chapter-title').dir = 'auto';
        $('chapter-description').textContent = chapter.description || '';

        // Linked courses and the shared-chapter tree
        const linked = chapter.courses;
        $('courses-count').textContent = plural(linked.length, 'cours', 'cours');
        const tree = $('share-tree');
        tree.replaceChildren();
        if (linked.length) {
            const top = node('div', undefined, 'tree-chapter');
            top.append(icon('fa-book-open'), node('span', chapter.title));
            const branches = node('div', undefined, 'tree-courses');
            branches.style.setProperty('--branches', String(Math.min(linked.length, 4)));
            branches.append(...linked.slice(0, 4).map(course => {
                const leaf = node('div', undefined, 'tree-course');
                const known = courses.find(item => item.id === String(course.id));
                const text = node('span', undefined, 'tree-text');
                text.title = courseLabel(course);
                text.append(node('span', course.title));
                const tag = known && (known.kind === 'formation' ? 'Formation' : known.classText || 'Classe à définir');
                if (tag) text.append(node('small', tag));
                leaf.append(icon('fa-graduation-cap'), text);
                return leaf;
            }));
            if (linked.length > 4) branches.append(node('div', '+' + (linked.length - 4), 'tree-course tree-more'));
            tree.append(top, branches);
        }
        $('course-links').replaceChildren(...linked.map(course => {
            const row = node('li');
            const title = node('span', courseLabel(course), 'course-name');
            title.dir = 'auto';
            const state = node('span', course.is_published ? 'Publié' : 'Brouillon', 'course-state' + (course.is_published ? ' is-live' : ''));
            const open = node('button', undefined, 'studio-icon');
            open.type = 'button';
            open.setAttribute('aria-label', 'Ouvrir les chapitres de ' + courseLabel(course));
            open.title = 'Ouvrir dans Gestion des cours';
            open.append(icon('fa-arrow-up-right-from-square'));
            open.addEventListener('click', () => openAdminPage('courses', 'chapters=' + encodeURIComponent(course.id)));
            const unlink = node('button', undefined, 'studio-icon danger');
            unlink.type = 'button';
            unlink.setAttribute('aria-label', 'Retirer le chapitre de ' + courseLabel(course));
            unlink.title = 'Retirer de ce cours';
            unlink.append(icon('fa-link-slash'));
            unlink.addEventListener('click', () => unlinkCourse(course));
            row.append(title, state, open, unlink);
            return row;
        }));
        if (!linked.length) $('course-links').append(node('li', 'Ce chapitre n’est visible dans aucun cours. Associez-le à un cours.', 'is-empty'));
        const linkedIds = new Set(linked.map(course => String(course.id)));
        fillCoursePickers($('link-course-select'), $('link-formation-select'), linkedIds);
        $('link-course-form').hidden = courses.every(course => linkedIds.has(course.id));

        // Chapter content: shared by every linked course
        const lessons = chapter.lessons;
        const videos = lessons.filter(lesson => lesson.type === 'video');
        const documents = lessons.filter(lesson => lesson.type === 'pdf' || (lesson.type !== 'quiz' && lesson.has_document));
        const quizzes = lessons.filter(lesson => lesson.type === 'quiz');
        const files = lessons.flatMap(lesson => lesson.resources.map(file => ({ file, lesson })));
        const editCourse = linked[0];
        const edit = {
            label: 'Modifier dans Gestion des cours',
            run: () => openAdminPage('courses', 'chapters=' + encodeURIComponent(editCourse.id))
        };
        const noCourse = editCourse ? '' : 'Associez d’abord le chapitre à un cours pour ajouter du contenu.';
        const videoSeconds = videos.reduce((sum, lesson) => sum + (Number(lesson.duration) || 0), 0);
        const questionCount = quizzes.reduce((sum, lesson) => sum + lesson.questions, 0);
        const parts = [
            section({ key: 'videos', iconName: 'fa-circle-play', title: 'Cours et notions',
                summary: videos.length ? [plural(videos.length, 'leçon', 'leçons'), minutes(videoSeconds)].filter(Boolean).join(' · ') : 'Aucune leçon vidéo',
                ready: videos.length > 0, empty: 'Ajoutez une leçon vidéo depuis le chapitre.',
                items: videos.map(lesson => [lesson.title,
                    [lesson.has_video ? minutes(Number(lesson.duration) || 0) : 'Vidéo manquante', lesson.is_preview ? 'Aperçu gratuit' : ''].filter(Boolean).join(' · '),
                    !lesson.has_video]),
                action: edit, disabledNote: noCourse }),
            section({ key: 'documents', iconName: 'fa-file-lines', title: 'Fiches de révision',
                summary: documents.length ? plural(documents.length, 'document', 'documents') : 'Aucun document',
                ready: documents.length > 0, empty: 'Ajoutez une leçon « Document » ou joignez une fiche à une leçon.',
                items: documents.map(lesson => [lesson.title, lesson.has_document ? 'Document joint' : 'Document manquant', !lesson.has_document]),
                action: edit, disabledNote: noCourse }),
            section({ key: 'quizzes', iconName: 'fa-bolt', title: 'Mini-défis',
                summary: quizzes.length ? plural(quizzes.length, 'mini-défi', 'mini-défis') + ' · ' + plural(questionCount, 'question', 'questions') : 'Aucun mini-défi',
                ready: quizzes.length > 0, empty: 'Ajoutez un quiz interactif de 3 questions au chapitre.',
                items: quizzes.map(lesson => [lesson.title, plural(lesson.questions, 'question', 'questions')]),
                action: edit, disabledNote: noCourse }),
            section({ key: 'files', iconName: 'fa-paperclip', title: 'Séries d’exercices et fichiers',
                summary: files.length ? plural(files.length, 'fichier', 'fichiers') : 'Aucun fichier',
                ready: files.length > 0, empty: 'Joignez des séries ou des fichiers de code aux leçons du chapitre.',
                items: files.map(({ file, lesson }) => [file.file_name || file.title, 'dans « ' + lesson.title + ' »']),
                action: edit, disabledNote: noCourse })
        ];
        const ready = parts.filter(part => part.classList.contains('is-ready')).length;
        $('ready-count').textContent = ready + '/' + parts.length + ' sections préparées';
        $('ready-fill').style.width = (ready / parts.length * 100) + '%';
        $('chapter-sections').replaceChildren(...parts);

        // Course-level content
        const activities = chapter.activities;
        const bankNote = activities === null ? 'La Banque d’activités n’est pas encore activée sur ce serveur.' : '';
        const practice = (activities || []).filter(item => item.type !== 'code_challenge');
        const challenges = (activities || []).filter(item => item.type === 'code_challenge');
        const statusLabel = { published: 'Publiée', draft: 'Brouillon' };
        const activityItems = list => list.map(item => [item.title || 'Sans titre',
            [statusLabel[item.status] || item.status, item.difficulty ? 'Niveau ' + item.difficulty : ''].filter(Boolean).join(' · '),
            item.status !== 'published', () => openActivityEditor({ edit: item.id })]);
        const courseIds = linked.map(course => course.id);
        const bankLink = { label: 'Banque d’activités', iconName: 'fa-layer-group', run: () => openAdminPage('learning-bank') };
        const linkFirst = linked.length ? null : 'Associez d’abord le chapitre à un cours.';
        const practiceActions = [
            { label: 'Nouvelle activité', iconName: 'fa-plus', primary: true, disabledNote: linkFirst,
                run: () => openActivityEditor({ courseIds }) },
            bankLink
        ];
        const challengeActions = [
            { label: 'Nouveau défi de code', iconName: 'fa-plus', primary: true,
                disabledNote: linkFirst || (learningTypes && !learningTypes.includes('code_challenge')
                    ? 'Les défis de code ne sont pas encore activés sur ce serveur.' : null),
                run: () => openActivityEditor({ type: 'code_challenge', courseIds }) },
            bankLink
        ];
        const replays = chapter.sessions.filter(session => session.has_replay);
        const upcoming = chapter.sessions.filter(session => Date.parse(session.scheduled_at) > Date.now());
        const noLinks = linked.length ? '' : 'Associez le chapitre à un cours pour voir ces éléments.';
        $('course-sections').replaceChildren(
            section({ key: 'practice', iconName: 'fa-brain', title: 'Entraînement',
                summary: activities === null ? 'Non activé' : plural(practice.length, 'activité', 'activités'),
                ready: practice.length > 0, empty: noLinks || bankNote || 'Aucune activité liée à ces cours.',
                items: activityItems(practice),
                action: activities === null ? null : practiceActions }),
            section({ key: 'challenges', iconName: 'fa-code', title: 'Défis de code',
                summary: activities === null ? 'Non activé' : plural(challenges.length, 'défi', 'défis'),
                ready: challenges.length > 0, empty: noLinks || bankNote || 'Aucun défi de code lié à ces cours.',
                items: activityItems(challenges),
                action: activities === null ? null : challengeActions }),
            section({ key: 'replays', iconName: 'fa-video', title: 'Replays et séances',
                summary: [plural(replays.length, 'replay', 'replays'), upcoming.length ? plural(upcoming.length, 'séance à venir', 'séances à venir') : ''].filter(Boolean).join(' · '),
                ready: replays.length > 0, empty: noLinks || 'Aucune séance pour ces cours.',
                items: chapter.sessions.slice(0, 30).map(session => [session.title,
                    dateFormat.format(new Date(session.scheduled_at)) + ' · ' + (session.has_replay ? 'Replay publié'
                        : Date.parse(session.scheduled_at) > Date.now() ? 'À venir' : 'Sans replay'),
                    !session.has_replay && Date.parse(session.scheduled_at) <= Date.now()]),
                action: { label: 'Gérer les séances', iconName: 'fa-video', run: () => openAdminPage('sessions') } })
        );
        renderList();
    }

    async function openChapter(id, push) {
        root.dataset.view = 'detail';
        if (push) history.pushState({ chapter: id }, '', '?chapter=' + encodeURIComponent(id));
        $('chapter-title').textContent = 'Chargement…';
        try {
            renderChapter((await request('/api/admin/studio/chapters/' + encodeURIComponent(id))).chapter);
            $('chapter-view').hidden = false;
            $('studio-back').focus({ preventScroll: true });
        } catch (error) {
            toast(error.message, 'error');
            showList();
        }
    }

    function showList() {
        root.dataset.view = 'list';
        if (!current) return;
        document.querySelector(`[data-chapter-id="${CSS.escape(current.id)}"]`)?.focus({ preventScroll: true });
    }

    async function refresh(message) {
        await loadChapters();
        if (current) await openChapter(current.id, false);
        if (message) toast(message);
    }

    async function unlinkCourse(course) {
        if (current.courses.length === 1 && !confirm('Ce chapitre ne sera plus visible dans aucun cours. Continuer ?')) return;
        if (current.courses.length > 1 && !confirm('Retirer ce chapitre de « ' + courseLabel(course) + ' » ? Il reste dans les autres cours.')) return;
        try {
            await request(`/api/admin/courses/${encodeURIComponent(course.id)}/modules/${encodeURIComponent(current.id)}`, { method: 'DELETE' });
            await refresh('Chapitre retiré de « ' + courseLabel(course) + ' ».');
        } catch (error) { toast(error.message, 'error'); }
    }

    $('link-course-form').addEventListener('submit', async event => {
        event.preventDefault();
        const ids = pickedCourses($('link-course-select'), $('link-formation-select'));
        if (!ids.length) return toast('Choisissez un cours ou une formation.', 'error');
        const added = [];
        try {
            for (const courseId of ids) {
                await linkToCourse(courseId, { moduleId: current.id });
                added.push(courseLabel({ id: courseId }));
            }
            await refresh('Chapitre ajouté à « ' + added.join(' » et « ') + ' ».');
        } catch (error) {
            if (added.length) await refresh();
            toast(error.message, 'error');
        }
    });

    // Adds a chapter at the end of a course's chapter list (reorder it from Gestion des cours).
    // body: { moduleId } to link an existing chapter, or { title } to create one there.
    async function linkToCourse(courseId, body) {
        const path = `/api/admin/courses/${encodeURIComponent(courseId)}/modules`;
        const order = (await request(path)).data.length;
        return request(path, { method: 'POST', body: JSON.stringify({ ...body, orderIndex: order }) });
    }

    // chapter: a list entry or the open chapter ({ id, title, description? })
    async function renameChapter(chapter) {
        const title = prompt('Titre du chapitre (modifié dans tous ses cours)', chapter.title);
        if (title === null || !title.trim() || title.trim() === chapter.title) return;
        try {
            await request(`/api/admin/modules/${encodeURIComponent(chapter.id)}`, {
                method: 'PATCH', body: JSON.stringify({ title: title.trim(), description: chapter.description || '' })
            });
            await refresh('Chapitre renommé.');
        } catch (error) { toast(error.message, 'error'); }
    }

    async function deleteChapter(chapter) {
        const lessons = chapter.videos + chapter.documents + chapter.quizzes;
        const lines = ['Supprimer définitivement le chapitre « ' + chapter.title + ' » ?'];
        if (chapter.courses.length) lines.push('Il disparaîtra de ' + plural(chapter.courses.length, 'cours', 'cours') + ' : ' + chapter.courses.map(c => c.title).join(', ') + '.');
        if (lessons || chapter.files) lines.push('Ses leçons, quiz et fichiers seront supprimés, avec la progression des élèves sur ces leçons.');
        lines.push('Cette action est irréversible.');
        if (!confirm(lines.join('\n\n'))) return;
        try {
            await request(`/api/admin/studio/chapters/${encodeURIComponent(chapter.id)}`, { method: 'DELETE' });
            if (current?.id === chapter.id) {
                current = null;
                $('chapter-view').hidden = true;
                $('workspace-empty').hidden = false;
                if (new URLSearchParams(location.search).get('chapter')) history.replaceState(null, '', location.pathname);
                root.dataset.view = 'list';
            }
            await loadChapters();
            toast('Chapitre « ' + chapter.title + ' » supprimé.');
        } catch (error) { toast(error.message, 'error'); }
    }

    $('rename-chapter').addEventListener('click', () => renameChapter(current));
    $('delete-chapter').addEventListener('click', () => {
        const entry = chapters.find(chapter => chapter.id === current.id);
        if (entry) deleteChapter(entry);
    });

    const form = $('new-chapter-form');
    $('new-chapter').addEventListener('click', () => {
        form.hidden = !form.hidden;
        if (!form.hidden) {
            if (!courses.length) toast('Créez d’abord un cours dans Gestion des cours.', 'error');
            form.elements.title.focus();
        }
    });
    form.querySelector('[data-cancel]').addEventListener('click', () => { form.reset(); form.hidden = true; });
    form.addEventListener('submit', async event => {
        event.preventDefault();
        const [firstId, secondId] = pickedCourses(form.elements.courseId, form.elements.formationId);
        const title = form.elements.title.value.trim();
        if (!title) return;
        if (!firstId) return toast('Choisissez un cours ou une formation.', 'error');
        let created = null;
        try {
            created = await linkToCourse(firstId, { title });
            if (secondId) await linkToCourse(secondId, { moduleId: created.moduleId });
            form.reset();
            form.hidden = true;
            toast('Chapitre créé.');
        } catch (error) { toast(error.message, 'error'); }
        if (created) {
            await loadChapters();
            await openChapter(created.moduleId, true);
        }
    });

    // ── Activity editor (Banque d'activités, embedded) ──
    const activityDialog = $('activity-dialog');
    const activityFrame = $('activity-frame');
    let activityChanged = false;
    // target: { edit: activityId } or { type?, courseIds } for a new activity linked to the chapter's courses.
    function openActivityEditor(target) {
        const params = new URLSearchParams({ embed: '1' });
        if (target.edit) params.set('edit', target.edit);
        else {
            if (target.type) params.set('new', target.type);
            params.set('courses', target.courseIds.join(','));
        }
        activityChanged = false;
        activityFrame.style.visibility = 'hidden'; // no flash of the previous editor while the new one loads
        activityFrame.src = '/admin/pages/learning-bank.html?' + params;
        activityDialog.showModal();
    }
    activityFrame.addEventListener('load', () => { activityFrame.style.visibility = ''; });
    window.addEventListener('message', event => {
        if (event.origin !== location.origin || event.source !== activityFrame.contentWindow) return;
        if (event.data?.source !== 'synta-activity-editor' || !activityDialog.open) return;
        if (event.data.event === 'saved') activityChanged = true;
        if (event.data.event === 'closed') activityDialog.close();
    });
    activityDialog.addEventListener('close', () => {
        if (activityChanged && current) refresh('Activité enregistrée.');
        activityChanged = false;
    });

    $('chapter-search').addEventListener('input', renderList);
    $('studio-back').addEventListener('click', () => {
        if (history.state?.chapter) history.back(); else showList();
    });
    // Android/browser back closes the chapter on phones (real history entries).
    window.addEventListener('popstate', () => {
        const id = new URLSearchParams(location.search).get('chapter');
        if (id) openChapter(id, false); else showList();
    });

    (async () => {
        const meta = request('/api/admin/learning/meta')
            .then(data => { learningTypes = (data.types || []).map(type => type.type); })
            .catch(() => {});
        await Promise.all([loadChapters(), loadCourses(), meta]);
        const id = new URLSearchParams(location.search).get('chapter');
        if (id) openChapter(id, false);
    })();
})();
