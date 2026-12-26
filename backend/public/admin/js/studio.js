// Synta Studio: one chapter (`modules` row) with everything attached to it.
// Reads /api/admin/studio/*; edits reuse the existing chapter endpoints. Text is always set with textContent.
(() => {
    const $ = id => document.getElementById(id);
    const root = document.querySelector('.studio');
    const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'Africa/Tunis' });
    // « Espace enseignant » embeds this page with ?teacher=1: own courses only, without offers, activities or course links.
    const teacher = new URLSearchParams(location.search).has('teacher');
    const pageUrl = id => '?' + new URLSearchParams({ ...(teacher && { teacher: 1 }), ...(id && { chapter: id }) });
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
        const row = chapter => {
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
            item.className = 'chapter-row';
            item.append(button, actions);
            if (teacher) return item; // teacherList() adds the order buttons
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
            return item;
        };
        list.replaceChildren(...(teacher ? teacherList(visible, row, Boolean(query)) : visible.map(row)));
        $('list-status').textContent = !chapters.length
            ? teacher && !courses.length ? 'Aucun cours ne vous est attribué pour le moment. Contactez l’équipe Synta.'
                : 'Aucun chapitre. Créez le premier avec « Nouveau chapitre ».'
            : visible.length ? '' : 'Aucun chapitre ne correspond à cette recherche.';
    }

    // Teacher list: chapters in the order students see them, course by course, with buttons to change that order.
    const placeIn = (chapter, courseId) => chapter.courses.find(course => String(course.id) === courseId);
    const chaptersOf = courseId => chapters.filter(chapter => placeIn(chapter, courseId))
        .sort((a, b) => placeIn(a, courseId).order_index - placeIn(b, courseId).order_index || a.title.localeCompare(b.title, 'fr'));
    function teacherList(visible, row, filtered) {
        return courses.flatMap(course => {
            const ordered = chaptersOf(course.id);
            const rows = ordered.filter(chapter => visible.includes(chapter)).map(chapter => {
                const item = row(chapter);
                if (filtered || ordered.length < 2) return item;
                const index = ordered.indexOf(chapter);
                for (const [step, iconName, label] of [[-1, 'fa-arrow-up', 'Monter'], [1, 'fa-arrow-down', 'Descendre']]) {
                    const move = button('', iconName, 'studio-icon', () => moveChapter(course.id, ordered, index, step), label + ' « ' + chapter.title + ' »');
                    move.disabled = !ordered[index + step];
                    item.lastChild.append(move);
                }
                return item;
            });
            if (!rows.length && (filtered || !chapters.length)) return [];
            return [node('li', course.label, 'chapter-group'), ...(rows.length ? rows : [node('li', 'Aucun chapitre pour le moment.', 'chapter-none')])];
        });
    }
    let movingChapter = false;
    async function moveChapter(courseId, ordered, index, step) {
        if (movingChapter) return;
        movingChapter = true;
        [ordered[index], ordered[index + step]] = [ordered[index + step], ordered[index]];
        try {
            for (const [position, chapter] of ordered.entries()) {
                if (placeIn(chapter, courseId).order_index === position) continue;
                await request(`/api/admin/courses/${encodeURIComponent(courseId)}/modules/${encodeURIComponent(chapter.id)}`,
                    { method: 'PATCH', body: JSON.stringify({ orderIndex: position }) });
            }
            toast('Ordre enregistré.');
        } catch (error) { toast(error.message, 'error'); }
        movingChapter = false;
        await loadChapters();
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
                teacher ? { data: [] } : request('/api/admin/offers').catch(() => ({ data: [] }))
            ]);
            const offers = offerData.data || [];
            courses = teacher ? CourseLabels.byClass(data.data || []).map(course => ({ ...course, id: String(course.id), kind: 'course' })) : (data.data || []).map(course => {
                const info = CourseLabels.describe(course, offers);
                const label = info.kind === 'course'
                    ? course.title + ' — ' + (info.classText || 'classe à définir')
                    : course.title + (info.unclassified ? ' (public à classer)' : '');
                return { id: String(course.id), title: course.title, kind: info.kind, rank: info.rank, classText: info.classText, label };
            }).sort((a, b) => a.title.localeCompare(b.title, 'fr') || a.rank - b.rank || a.label.localeCompare(b.label, 'fr'));
        } catch { courses = []; }
        const form = $('new-chapter-form');
        fillCoursePickers(form.elements.courseId, form.elements.formationId, new Set());
        if (teacher && courses.length === 1) form.elements.courseId.value = courses[0].id;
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
        const locked = teacher && chapter.locked;
        root.classList.toggle('is-locked', locked);
        $('chapter-locked').hidden = !locked;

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

        // Chapter content (shared by every linked course): its lessons, each with mini-défis and files
        renderLessons(chapter);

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

    // ── Chapter content: lessons with their mini-défis and files ──
    // A mini-défi is a quiz lesson of the chapter; it belongs to the lesson it follows in the chapter order
    // (no schema change). Moving a lesson or adding a mini-défi rewrites order_index of the chapter's lessons.
    function groupLessons(lessons) {
        const leading = []; // quizzes placed before the first lesson
        const groups = [];
        for (const lesson of lessons) {
            if (lesson.type === 'quiz') (groups.at(-1)?.quizzes || leading).push(lesson);
            else groups.push({ lesson, quizzes: [] });
        }
        return { leading, groups };
    }
    const flatten = ({ leading, groups }) => [...leading, ...groups.flatMap(group => [group.lesson, ...group.quizzes])];

    async function saveOrder(sequence) {
        for (const [index, lesson] of sequence.entries()) {
            if (lesson.order_index === index) continue;
            await request('/api/admin/lessons/' + encodeURIComponent(lesson.id), { method: 'PATCH', body: JSON.stringify({ orderIndex: index }) });
            lesson.order_index = index;
        }
    }

    const fileSize = bytes => !bytes ? '' : bytes >= 1048576
        ? (bytes / 1048576).toFixed(1).replace('.', ',') + ' Mo' : Math.max(1, Math.round(bytes / 1024)) + ' Ko';
    const hasFiles = lesson => lesson.has_document || lesson.resources.length > 0;
    const hasMain = lesson => lesson.type === 'video' ? lesson.has_video : hasFiles(lesson);
    const isComplete = group => hasMain(group.lesson) && group.quizzes.length > 0 && hasFiles(group.lesson);

    function button(label, iconName, className, onClick, ariaLabel) {
        const item = node('button', undefined, className);
        item.type = 'button';
        if (iconName) item.append(icon(iconName));
        if (label) item.append(document.createTextNode((iconName ? ' ' : '') + label));
        if (ariaLabel) { item.setAttribute('aria-label', ariaLabel); item.title = ariaLabel; }
        item.addEventListener('click', onClick);
        return item;
    }

    // Teachers open their videos and files from here (admins use the student preview).
    function openLink(text, url) {
        if (!teacher) return node('span', text);
        const link = node('a', text, 'open-link');
        link.href = url;
        link.target = '_blank';
        link.rel = 'noopener';
        return link;
    }

    function quizRow(quiz) {
        const row = node('li', undefined, 'quiz-row');
        const name = node('span', quiz.title, 'quiz-name');
        name.dir = 'auto';
        const meta = node('span', plural(quiz.questions, 'question', 'questions') + (quiz.is_preview ? ', gratuit' : ''), 'quiz-meta');
        row.append(icon('fa-bolt'), name, meta,
            button('Modifier', 'fa-pen', 'studio-ghost compact', () => LessonTools.openQuizBuilder({
                moduleId: current.id, lesson: quiz, onSaved: () => refresh('Mini-défi enregistré.') })),
            button('', 'fa-trash', 'studio-icon danger', () => deleteLessonItems([quiz], 'Supprimer le mini-défi « ' + quiz.title + ' » ?'),
                'Supprimer le mini-défi « ' + quiz.title + ' »'));
        return row;
    }

    function part(label, content, action) {
        const box = node('div', undefined, 'lesson-part');
        box.append(node('span', label, 'part-label'), content);
        if (action) box.append(action);
        return box;
    }

    function lessonBlock(group, index, layout) {
        const { lesson, quizzes } = group;
        const item = node('li', undefined, 'lesson-block' + (isComplete(group) ? ' is-complete' : ''));
        const head = node('div', undefined, 'lesson-head');
        const heading = node('div', undefined, 'lesson-heading');
        const title = node('strong', lesson.title);
        title.dir = 'auto';
        const facts = [lesson.type === 'video' ? 'Vidéo' : 'Document', minutes(Number(lesson.duration) || 0)].filter(Boolean).join(', ');
        const meta = node('span', facts, 'lesson-meta');
        if (lesson.type === 'video' && !lesson.has_video) meta.append(node('span', 'Vidéo manquante', 'warn'));
        if (teacher && lesson.type === 'video' && lesson.has_video) meta.append(openLink('Voir la vidéo', '/api/teacher/lessons/' + encodeURIComponent(lesson.id) + '/video'));
        if (lesson.is_preview) meta.append(node('span', 'Gratuite', 'free'));
        heading.append(title, meta);
        const tools = node('div', undefined, 'lesson-tools');
        const up = button('', 'fa-arrow-up', 'studio-icon', () => moveLesson(layout, index, -1), 'Monter « ' + lesson.title + ' »');
        const down = button('', 'fa-arrow-down', 'studio-icon', () => moveLesson(layout, index, 1), 'Descendre « ' + lesson.title + ' »');
        up.disabled = index === 0;
        down.disabled = index === layout.groups.length - 1;
        tools.append(up, down,
            button('Modifier', 'fa-pen', 'studio-ghost', () => openLessonDialog(lesson)),
            button('', 'fa-trash', 'studio-icon danger', () => deleteLessonItems([lesson, ...quizzes],
                'Supprimer la leçon « ' + lesson.title + ' »' + (quizzes.length ? ' et ' + plural(quizzes.length, 'son mini-défi', 'ses mini-défis') : '')
                + ' ? Elle disparaîtra de tous les cours qui utilisent ce chapitre.'), 'Supprimer « ' + lesson.title + ' »'));
        head.append(node('span', String(index + 1), 'lesson-number'), heading, tools);

        const quizList = node('ul', undefined, 'quiz-list');
        quizList.append(...quizzes.map(quizRow));
        if (!quizzes.length) quizList.append(node('li', 'Aucun mini-défi pour cette leçon.', 'part-empty'));
        const addQuiz = button('Mini-défi', 'fa-plus', 'studio-ghost compact' + (teacher ? '' : ' is-primary'), () => LessonTools.openQuizBuilder({
            moduleId: current.id, context: 'Après la leçon « ' + lesson.title + ' »',
            onSaved: async ({ created, lesson: saved }) => {
                if (created) {
                    quizzes.push({ id: saved.id, order_index: -1 });
                    await saveOrder(flatten(layout)).catch(error => toast(error.message, 'error'));
                }
                await refresh('Mini-défi ajouté.');
            } }));

        const fileList = node('ul', undefined, 'file-chips');
        if (lesson.has_document) {
            const chip = node('li', undefined, 'file-chip');
            chip.append(icon('fa-file-pdf'), openLink('Document du cours', '/api/teacher/lessons/' + encodeURIComponent(lesson.id) + '/document'));
            fileList.append(chip);
        }
        fileList.append(...lesson.resources.map(resource => {
            const chip = node('li', undefined, 'file-chip');
            const name = openLink(resource.file_name || resource.title, '/api/teacher/resources/' + encodeURIComponent(resource.id));
            name.dir = 'auto';
            chip.append(icon(fileIcon(resource.file_name)), name, node('small', fileSize(Number(resource.file_size))),
                button('', 'fa-xmark', 'chip-remove', () => deleteResource(resource), 'Supprimer ' + (resource.file_name || resource.title)));
            return chip;
        }));
        if (!hasFiles(lesson)) fileList.append(node('li', 'Aucun document ni série.', 'part-empty'));
        const addFiles = button(teacher ? 'Ajouter un fichier' : 'Fichiers', 'fa-plus', 'studio-ghost compact is-primary', () => openLessonDialog(lesson, { focusFiles: true }));

        const parts = node('div', undefined, 'lesson-parts');
        parts.append(part('Mini-défis', quizList, addQuiz), part('Documents et séries', fileList, addFiles));
        item.append(head, parts);
        return item;
    }

    function fileIcon(name = '') {
        const extension = name.toLowerCase().split('.').pop();
        if (extension === 'pdf') return 'fa-file-pdf';
        if (['py', 'js', 'html', 'css', 'c', 'cpp', 'java', 'pas', 'alg', 'algo', 'json'].includes(extension)) return 'fa-file-code';
        if (['doc', 'docx', 'odt', 'rtf'].includes(extension)) return 'fa-file-word';
        if (['ppt', 'pptx', 'odp'].includes(extension)) return 'fa-file-powerpoint';
        if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'].includes(extension)) return 'fa-file-image';
        if (extension === 'zip') return 'fa-file-zipper';
        return 'fa-file-lines';
    }

    function renderLessons(chapter) {
        const layout = groupLessons(chapter.lessons);
        const total = layout.groups.length;
        const complete = layout.groups.filter(isComplete).length;
        $('ready-count').textContent = total ? complete + '/' + total + ' leçons complètes' : 'Aucune leçon';
        $('ready-fill').style.width = (total ? complete / total * 100 : 0) + '%';
        const items = [];
        if (layout.leading.length) {
            const lead = node('li', undefined, 'lesson-block is-leading');
            const quizList = node('ul', undefined, 'quiz-list');
            quizList.append(...layout.leading.map(quizRow));
            lead.append(part('Mini-défis avant la première leçon', quizList));
            items.push(lead);
        }
        items.push(...layout.groups.map((group, index) => lessonBlock(group, index, layout)));
        if (!total && !layout.leading.length) items.push(node('li', 'Ce chapitre est vide. Ajoutez sa première leçon avec « ' + (teacher ? 'Ajouter une leçon' : 'Nouvelle leçon') + ' ».', 'lesson-empty'));
        $('lesson-list').replaceChildren(...items);
    }

    async function moveLesson(layout, index, step) {
        const target = index + step;
        [layout.groups[index], layout.groups[target]] = [layout.groups[target], layout.groups[index]];
        try {
            await saveOrder(flatten(layout));
            await refresh('Ordre enregistré.');
        } catch (error) {
            toast(error.message, 'error');
            await refresh();
        }
    }

    async function deleteLessonItems(items, question) {
        if (!confirm(question)) return;
        try {
            for (const item of items) await request('/api/admin/lessons/' + encodeURIComponent(item.id), { method: 'DELETE' });
            await refresh(items.length > 1 || items[0].type !== 'quiz' ? 'Leçon supprimée.' : 'Mini-défi supprimé.');
        } catch (error) {
            toast(error.message, 'error');
            await refresh();
        }
    }

    async function deleteResource(resource) {
        if (!confirm('Supprimer « ' + (resource.file_name || resource.title) + ' » ?')) return false;
        try {
            await request('/api/admin/resources/' + encodeURIComponent(resource.id), { method: 'DELETE' });
            await refresh('Fichier supprimé.');
            return true;
        } catch (error) { toast(error.message, 'error'); return false; }
    }

    // ── Lesson dialog: create or edit a lesson, its video and its files, with upload progress ──
    const lessonDialog = $('lesson-dialog');
    const lessonForm = $('lesson-form');
    let editing = null; // { lesson (null until created), video, removeVideo, files: [], busy, changed }

    function uploadRow(item, onRemove) {
        const row = node('li', undefined, 'upload-row');
        const badge = node('span', undefined, 'upload-icon');
        badge.append(icon(item.kind === 'video' ? 'fa-file-video' : fileIcon(item.name)));
        const text = node('div', undefined, 'upload-text');
        const name = node('strong', item.name);
        name.dir = 'auto';
        const status = node('span', '', 'upload-status');
        text.append(name, status);
        const remove = button('', 'fa-xmark', 'studio-icon upload-remove', onRemove, 'Retirer ' + item.name);
        const bar = node('div', undefined, 'upload-bar');
        const fill = node('span');
        bar.append(fill);
        const percent = node('span', '', 'upload-percent');
        row.append(badge, text, remove, bar, percent);
        item.ui = { row, status, fill, percent, remove };
        paintUpload(item);
        return row;
    }

    function paintUpload(item) {
        if (!item.ui) return;
        const { row, status, fill, percent, remove } = item.ui;
        const value = Math.round((item.progress || 0) * 100);
        row.dataset.state = item.state;
        fill.style.width = value + '%';
        percent.textContent = item.state === 'stored' ? '' : value + ' %';
        status.textContent = {
            stored: item.detail || 'En ligne',
            queued: [fileSize(item.size), 'prêt à envoyer'].filter(Boolean).join(', '),
            uploading: fileSize(item.size) + ', envoi en cours',
            thumbnail: 'Création de la miniature…',
            done: 'Envoyé',
            error: item.error || 'Échec de l’envoi'
        }[item.state] || '';
        remove.hidden = item.state === 'done' || item.state === 'thumbnail';
        remove.setAttribute('aria-label', (item.state === 'uploading' ? 'Annuler l’envoi de ' : 'Retirer ') + item.name);
    }

    function renderUploads() {
        const lesson = editing.lesson;
        const videoList = lessonForm.querySelector('[data-video-list]');
        const videoItems = [];
        if (editing.video) {
            videoItems.push(uploadRow(editing.video, () => {
                if (editing.video.state === 'uploading') return editing.video.controller.abort();
                editing.video = null;
                renderUploads();
            }));
        } else if (lesson?.has_video && !editing.removeVideo) {
            videoItems.push(uploadRow({ kind: 'video', name: 'Vidéo actuelle', state: 'stored', detail: 'En ligne. Déposez une autre vidéo pour la remplacer.' }, () => {
                editing.removeVideo = true;
                renderUploads();
            }));
        } else if (editing.removeVideo) {
            const undo = node('li', undefined, 'upload-note');
            undo.append(document.createTextNode('La vidéo actuelle sera retirée à l’enregistrement. '),
                button('Annuler', '', 'link-button', () => { editing.removeVideo = false; renderUploads(); }));
            videoItems.push(undo);
        }
        videoList.replaceChildren(...videoItems);

        const fileList = lessonForm.querySelector('[data-file-list]');
        const stored = [];
        if (lesson?.has_document) stored.push(uploadRow({ kind: 'file', name: 'Document du cours', state: 'stored', detail: 'PDF de la leçon' }, () => {}));
        if (stored[0]) stored[0].querySelector('.upload-remove').hidden = true;
        for (const resource of lesson?.resources || []) {
            stored.push(uploadRow({ kind: 'file', name: resource.file_name || resource.title, state: 'stored', detail: fileSize(Number(resource.file_size)) }, async () => {
                if (await deleteResource(resource)) {
                    lesson.resources = lesson.resources.filter(item => item.id !== resource.id);
                    renderUploads();
                }
            }));
        }
        fileList.replaceChildren(...stored, ...editing.files.map(item => uploadRow(item, () => {
            if (item.state === 'uploading') return item.controller.abort();
            editing.files = editing.files.filter(other => other !== item);
            renderUploads();
        })));
    }

    function syncTypeFields() {
        lessonForm.querySelector('[data-video-block]').hidden = lessonForm.elements.type.value !== 'video';
    }

    function openLessonDialog(lesson = null, { focusFiles = false } = {}) {
        editing = { lesson, video: null, removeVideo: false, files: [], busy: false, changed: false };
        lessonForm.reset();
        $('lesson-dialog-title').textContent = lesson ? 'Modifier la leçon' : 'Nouvelle leçon';
        $('lesson-dialog-context').textContent = 'Chapitre « ' + current.title + ' »';
        lessonForm.querySelector('[data-lesson-save]').textContent = lesson ? 'Enregistrer' : 'Créer la leçon';
        lessonForm.querySelector('[data-lesson-error]').textContent = '';
        if (lesson) {
            lessonForm.elements.title.value = lesson.title;
            lessonForm.elements.description.value = lesson.description || '';
            lessonForm.elements.type.value = lesson.type;
            const total = Math.round((Number(lesson.duration) || 0) / 60);
            lessonForm.elements.minutes.value = total || '';
            lessonForm.elements.isPreview.checked = Boolean(lesson.is_preview);
        }
        syncTypeFields();
        renderUploads();
        lessonDialog.showModal();
        if (focusFiles) lessonForm.querySelector('[data-drop="files"]').focus();
        else lessonForm.elements.title.focus();
    }

    function addFiles(kind, files) {
        if (editing.busy || !files.length) return;
        if (kind === 'video') {
            const file = files[0];
            const ok = /\.(mp4|webm)$/i.test(file.name) || ['video/mp4', 'video/webm'].includes(file.type);
            editing.video = { kind: 'video', file, name: file.name, size: file.size, progress: 0,
                state: ok ? 'queued' : 'error', error: ok ? '' : 'Format non pris en charge : MP4 ou WebM.' };
            editing.removeVideo = false;
        } else {
            for (const file of files) {
                const tooBig = file.size > 25 * 1024 * 1024;
                editing.files.push({ kind: 'file', file, name: file.name, size: file.size, progress: 0,
                    state: tooBig ? 'error' : 'queued', error: tooBig ? 'Plus de 25 Mo : réduisez le fichier.' : '' });
            }
        }
        renderUploads();
    }

    for (const zone of lessonForm.querySelectorAll('[data-drop]')) {
        const kind = zone.dataset.drop;
        const choose = async () => addFiles(kind, await LessonTools.pickFiles(kind === 'video'
            ? { accept: LessonTools.VIDEO_ACCEPT, label: 'Choisir la vidéo' }
            : { multiple: true, label: 'Choisir des fichiers' }));
        zone.addEventListener('click', choose);
        zone.addEventListener('keydown', event => {
            if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(); }
        });
        zone.addEventListener('dragover', event => { event.preventDefault(); zone.classList.add('is-over'); });
        zone.addEventListener('dragleave', () => zone.classList.remove('is-over'));
        zone.addEventListener('drop', event => {
            event.preventDefault();
            zone.classList.remove('is-over');
            addFiles(kind, [...(event.dataTransfer?.files || [])]);
        });
    }
    lessonForm.elements.type.addEventListener('change', syncTypeFields);

    function setBusy(state, busy) {
        state.busy = busy;
        if (state !== editing) return; // dialog closed meanwhile
        for (const field of lessonForm.querySelectorAll('input, textarea, select')) field.disabled = busy;
        lessonForm.querySelectorAll('[data-drop]').forEach(zone => zone.classList.toggle('is-disabled', busy));
        const save = lessonForm.querySelector('[data-lesson-save]');
        save.disabled = busy;
        save.textContent = busy ? 'Enregistrement…' : (state.lesson ? 'Enregistrer' : 'Créer la leçon');
    }

    async function uploadItem(item, run) {
        item.controller = new AbortController();
        item.state = 'uploading';
        item.progress = 0;
        paintUpload(item);
        try {
            await run({ signal: item.controller.signal, onProgress: value => { item.progress = value; paintUpload(item); } });
            item.state = 'done';
            item.progress = 1;
        } catch (error) {
            item.state = 'error';
            item.error = error.message;
        }
        paintUpload(item);
        return item.state === 'done';
    }

    lessonForm.addEventListener('submit', async event => {
        event.preventDefault();
        const state = editing;
        if (state.busy) return;
        const errorBox = lessonForm.querySelector('[data-lesson-error]');
        const title = lessonForm.elements.title.value.trim();
        if (!title) {
            errorBox.textContent = 'Donnez un titre à la leçon.';
            return lessonForm.elements.title.focus();
        }
        errorBox.textContent = '';
        const type = lessonForm.elements.type.value;
        const body = { title, type, description: lessonForm.elements.description.value.trim(),
            duration: Math.max(0, Number(lessonForm.elements.minutes.value) || 0) * 60,
            isPreview: lessonForm.elements.isPreview.checked };
        const created = !state.lesson;
        setBusy(state, true);
        let failed = false;
        try {
            if (created) {
                const data = await request('/api/admin/modules/' + encodeURIComponent(current.id) + '/lessons', { method: 'POST', body: JSON.stringify(body) });
                state.lesson = { ...data.data, has_video: false, has_document: false, resources: [] };
            } else {
                await request('/api/admin/lessons/' + encodeURIComponent(state.lesson.id), { method: 'PATCH', body: JSON.stringify(body) });
            }
            state.changed = true;
            const lessonId = state.lesson.id;
            if (type === 'video' && state.removeVideo && !state.video) {
                await LessonTools.removeLessonVideo(lessonId);
                state.lesson.has_video = false;
                state.removeVideo = false;
            }
            const video = type === 'video' && state.video?.state === 'queued' ? state.video : null;
            if (video) {
                let thumbnailError = null;
                const sent = await uploadItem(video, options => LessonTools.uploadLessonVideo(lessonId, video.file, stage => {
                    if (stage === 'thumbnail') { video.state = 'thumbnail'; paintUpload(video); }
                }, options).then(result => { thumbnailError = result.thumbnailError; }));
                if (sent) state.lesson.has_video = true;
                else failed = true;
                if (thumbnailError) toast('Vidéo enregistrée, mais la miniature n’a pas pu être créée : ' + thumbnailError.message, 'error');
            }
            for (const item of state.files.filter(file => file.state === 'queued')) {
                if (state.stopped) break;
                if (!await uploadItem(item, options => LessonTools.uploadPracticeFile({ lessonId }, item.file, options))) failed = true;
            }
        } catch (error) {
            failed = true;
            errorBox.textContent = error.message;
        }
        setBusy(state, false);
        if (state.stopped) return;
        if (failed || state.files.some(item => item.state === 'error') || state.video?.state === 'error') {
            $('lesson-dialog-title').textContent = 'Modifier la leçon';
            if (!errorBox.textContent) errorBox.textContent = 'Certains fichiers n’ont pas été envoyés. Retirez-les ou ajoutez-les à nouveau, puis enregistrez.';
            return;
        }
        lessonDialog.close();
        toast(created ? 'Leçon créée.' : 'Leçon enregistrée.');
    });

    function closeLessonDialog() {
        if (editing?.busy) {
            if (!confirm('Des fichiers sont en cours d’envoi. Arrêter et fermer ?')) return;
            editing.stopped = true;
            editing.video?.controller?.abort();
            editing.files.forEach(item => item.controller?.abort());
        }
        lessonDialog.close();
    }
    lessonForm.querySelectorAll('[data-lesson-close]').forEach(item => item.addEventListener('click', closeLessonDialog));
    lessonDialog.addEventListener('cancel', event => { event.preventDefault(); closeLessonDialog(); });
    lessonDialog.addEventListener('close', () => {
        if (editing?.changed && current) refresh();
        editing = null;
    });
    $('new-lesson').addEventListener('click', () => openLessonDialog(null));

    let opening; // the last chapter asked for: a slower, older answer must not replace it
    async function openChapter(id, push) {
        opening = id;
        root.dataset.view = 'detail';
        if (push) history.pushState({ chapter: id }, '', pageUrl(id));
        $('chapter-title').textContent = 'Chargement…';
        try {
            const { chapter } = await request('/api/admin/studio/chapters/' + encodeURIComponent(id));
            if (opening !== id) return;
            renderChapter(chapter);
            $('chapter-view').hidden = false;
            $('studio-back').focus({ preventScroll: true });
        } catch (error) {
            if (opening !== id) return;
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
                if (new URLSearchParams(location.search).get('chapter')) history.replaceState(null, '', teacher ? pageUrl() : location.pathname);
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
            if (!courses.length) toast(teacher ? 'Aucun cours ne vous est attribué pour le moment.' : 'Créez d’abord un cours dans Gestion des cours.', 'error');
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
            if (teacher && courses.length === 1) form.elements.courseId.value = courses[0].id;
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

    if (teacher) {
        document.body.classList.add('is-teacher');
        $('studio-list-heading').textContent = 'Mes cours';
        $('studio-list-intro').textContent = 'Vos chapitres, dans l’ordre vu par les élèves.';
        // One obvious action: add a lesson to the open chapter.
        $('new-lesson').className = 'studio-primary';
        $('new-lesson').lastChild.textContent = ' Ajouter une leçon';
        $('new-chapter').className = 'studio-ghost';
        document.querySelector('#workspace-empty p').textContent = 'Choisissez un chapitre pour voir ses leçons et ses fichiers.';
    }

    (async () => {
        const meta = teacher ? null : request('/api/admin/learning/meta')
            .then(data => { learningTypes = (data.types || []).map(type => type.type); })
            .catch(() => {});
        await Promise.all([loadChapters(), loadCourses(), meta]);
        const id = new URLSearchParams(location.search).get('chapter');
        // Teachers on a wide screen start on their first chapter instead of an empty panel (phones start on the list).
        const first = teacher && matchMedia('(min-width: 901px)').matches && document.querySelector('.chapter-item')?.dataset.chapterId;
        if (id || (first && !opening)) openChapter(id || first, false);
    })();
})();
