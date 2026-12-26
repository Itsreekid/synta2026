// « Espace enseignant »: the two tabs and the live sessions of the teacher's own courses.
// The server decides what each teacher may see or change (routes/teacher.js). Text is always set as text, never as HTML.
(() => {
    const $ = id => document.getElementById(id);
    const dialog = $('session-dialog');
    const form = $('session-form');
    const tunis = options => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Tunis', ...options });
    const dayName = tunis({ weekday: 'long', day: 'numeric', month: 'long' });
    const hour = tunis({ hour: '2-digit', minute: '2-digit' });
    const dayKey = tunis({ year: 'numeric', month: '2-digit', day: '2-digit' });
    const isToday = date => dayKey.format(date) === dayKey.format(new Date());
    const dayLabel = date => isToday(date) ? 'aujourd’hui' : dayKey.format(date) === dayKey.format(new Date(Date.now() + 86400000)) ? 'demain' : dayName.format(date);
    const capital = text => text[0].toUpperCase() + text.slice(1);
    let courses = [];
    let sessions = [];

    function el(tag, props = {}, ...children) {
        const element = Object.assign(document.createElement(tag), props);
        element.append(...children.filter(child => child != null && child !== false));
        return element;
    }
    const button = (label, onclick, className = 'plain') => el('button', { type: 'button', className, textContent: label, onclick });
    const link = (label, href, className = 'plain') => el('a', { href, className, textContent: label, target: '_blank', rel: 'noopener' });

    let toastTimer;
    function toast(message, error = false) {
        $('toast').textContent = message;
        $('toast').className = 'toast' + (error ? ' is-error' : '');
        // A popover shown last stays above an open pop-up.
        $('toast').hidePopover?.();
        $('toast').showPopover?.();
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => $('toast').hidePopover?.(), 5000);
    }

    async function request(url, method = 'GET', body) {
        const response = await fetch(url, { method, credentials: 'same-origin', cache: 'no-store',
            headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body && JSON.stringify(body) })
            .catch(() => { throw new Error('Connexion interrompue. Vérifiez le réseau et réessayez.'); });
        if (response.status === 401) { location.assign('/login'); throw new Error('Session expirée.'); }
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'Action impossible. Réessayez.');
        return data;
    }

    // ── Tabs: real #links, so the back button works ──
    function showTab() {
        const tab = location.hash === '#cours' ? 'cours' : 'seances';
        for (const item of document.querySelectorAll('[data-tab]')) {
            if (item.dataset.tab === tab) item.setAttribute('aria-current', 'page'); else item.removeAttribute('aria-current');
        }
        const frame = $('view-cours');
        // location.replace: loading the frame must not add a history entry.
        if (tab === 'cours' && frame.dataset.src) { frame.contentWindow.location.replace(frame.dataset.src); delete frame.dataset.src; }
        frame.hidden = tab !== 'cours';
        $('view-seances').hidden = tab !== 'seances';
    }

    // ── Sessions ──
    const duration = minutes => minutes % 60 ? (minutes > 60 ? Math.floor(minutes / 60) + ' h ' + String(minutes % 60).padStart(2, '0') : minutes + ' min') : minutes / 60 + ' h';
    const launch = (session, label = 'Lancer la séance', className = 'plain launch') => link(label, '/enseignant/seances/' + session.id + '/lancer', className);

    const fileSize = bytes => bytes >= 1048576 ? (bytes / 1048576).toFixed(1).replace('.', ',') + ' Mo' : Math.max(1, Math.round((Number(bytes) || 0) / 1024)) + ' Ko';
    const isLive = session => !session.ended && new Date(session.scheduled_at) <= new Date();
    // The green button only appears on the day, so that a teacher never opens the room of another week by mistake.
    const canLaunch = session => {
        const start = new Date(session.scheduled_at);
        return session.can_host && (isLive(session) || isToday(start) || start - Date.now() < 3600000);
    };
    let filter = 'upcoming';
    const filters = {
        upcoming: [session => !session.ended, 'Aucune séance à venir. Créez la prochaine avec « Nouvelle séance ».'],
        todo: [session => session.ended && !session.has_replay, 'Aucun replay à publier.'],
        published: [session => session.ended && session.has_replay, 'Aucun replay publié pour le moment.'],
    };

    function state(session) {
        if (isLive(session)) return ['En direct', 'is-live'];
        if (!session.ended) return ['Programmée', ''];
        if (session.has_replay) return ['Replay publié', 'is-done'];
        return session.recordings ? ['Enregistrement reçu', 'is-todo'] : ['Enregistrement en attente', ''];
    }

    function card(session) {
        const start = new Date(session.scheduled_at);
        const [label, tone] = state(session);
        const chip = (textContent, className = '') => el('li', { textContent, className });
        // Every date of a free session has the campaign's title, already written above the group: the day is the useful title.
        const byDay = session.free && session.title === 'Séance gratuite · ' + session.free.title;
        return el('li', { className: tone },
            el('div', {}, el('h3', { dir: 'auto', textContent: byDay ? capital(dayLabel(start)) : session.title }),
                el('ul', { className: 'chips' }, chip(label, 'state ' + tone), !byDay && chip(dayLabel(start)),
                    chip(hour.format(start) + ', ' + duration(session.duration_minutes)),
                    session.free?.reserved > 0 && chip(session.free.reserved + (session.free.reserved > 1 ? ' réservations' : ' réservation')),
                    session.free?.paused && !session.ended && chip('Masquée aux élèves'))),
            sessionActions(session));
    }
    function sessionActions(session) {
        const manage = button('Gérer', () => openManager(session));
        manage.setAttribute('aria-label', 'Gérer la séance ' + session.title + ', ' + dayLabel(new Date(session.scheduled_at)));
        return el('div', { className: 'actions' }, canLaunch(session) && launch(session),
            session.can_finish && button('Terminer', event => finish(session, event.currentTarget), 'plain danger stop'), manage);
    }

    // The one thing a teacher opens this page for: the next session.
    function nextCard(session) {
        const start = new Date(session.scheduled_at);
        const own = coursesOf(session);
        return el('article', { className: 'next' },
            el('p', { className: 'when' }, el('span', { textContent: isLive(session) ? 'En direct depuis' : capital(dayLabel(start)) }), ' ', el('strong', { textContent: hour.format(start) }),
                ' ', el('span', { textContent: duration(session.duration_minutes) })),
            el('div', {}, el('p', { className: 'next-course', dir: 'auto' }, ...courseTags(own, !session.free)),
                el('h2', { dir: 'auto', textContent: session.free ? session.free.title : session.title }),
                !canLaunch(session) && el('p', { className: 'next-note', textContent: 'Le bouton pour la lancer apparaîtra ici le jour même.' })),
            sessionActions(session));
    }
    const courseTags = (own, withTitle = true) => own.flatMap((course, index) => [index > 0 && ' + ',
        course.free && el('span', { className: 'class-name is-free', textContent: 'Gratuite' }), course.free && ' ',
        el('span', { className: 'class-name', textContent: course.group }), withTitle && ' ' + course.title]).filter(Boolean);

    // Sessions are grouped by class and course: the same course name can exist in several classes.
    // A free session has no course: its campaign takes that place, with its own classes.
    function freeCourse({ id, title, audiences }) {
        const group = audiences.length ? CourseLabels.describe({ audience_type: 'academic', audiences }, []).classText : 'Toutes les classes';
        return { id, title, group, free: true, label: 'Séance gratuite, ' + group + ' — ' + title };
    }
    const coursesOf = session => session.free ? [freeCourse(session.free)] : courses.filter(course => session.course_ids.includes(course.id));
    const groupKey = session => session.free ? session.free.id : String(session.course_ids);
    const courseText = session => coursesOf(session).map(course => course.label).join(', ');
    function groups(list) {
        const byCourse = new Map(); // in the order of the list: the course of the next session comes first
        for (const session of list) byCourse.set(groupKey(session), [...(byCourse.get(groupKey(session)) || []), session]);
        return [...byCourse.values()].map(items => {
            const own = coursesOf(items[0]);
            return el('section', { className: 'course-group' },
                el('h2', { dir: 'auto' }, ...courseTags(own)),
                el('ul', { className: 'agenda' }, ...items.map(card)));
        });
    }

    function render() {
        const select = $('course-filter');
        const free = new Map(sessions.filter(session => session.free).map(session => [session.free.id, freeCourse(session.free)]));
        const choices = [...courses, ...free.values()];
        const picked = choices.some(course => course.id === select.value) ? select.value : '';
        select.replaceChildren(new Option('Tous mes cours', ''), ...choices.map(course => new Option(course.label, course.id)));
        select.value = picked;
        select.hidden = choices.length < 2;
        // Newest first: the last one still to come is the next. It has its own card, so the list leaves it out.
        const next = sessions.filter(session => !session.ended && session.can_host).at(-1);
        $('next-session').replaceChildren(...(next ? [nextCard(next)] : []));
        const shown = sessions.filter(session => session !== next && (!picked || coursesOf(session).some(course => course.id === picked)));
        const counts = Object.fromEntries(Object.entries(filters).map(([name, [matches]]) => [name, shown.filter(matches).length]));
        if (!counts[filter]) filter = 'upcoming';
        for (const item of document.querySelectorAll('[data-filter]')) {
            const count = counts[item.dataset.filter];
            // An empty tab is hidden; « À venir » alone needs no tab at all.
            item.hidden = item.dataset.filter === 'upcoming' ? !counts.todo && !counts.published : !count;
            item.setAttribute('aria-pressed', String(item.dataset.filter === filter));
            item.replaceChildren(item.dataset.label ||= item.textContent, ...(count ? [el('span', { textContent: count })] : []));
        }
        const [matches, empty] = filters[filter];
        const list = shown.filter(matches);
        if (filter === 'upcoming') list.reverse(); // the next one first
        $('session-list').replaceChildren(...groups(list));
        $('sessions-status').textContent = !choices.length ? 'Aucun cours ne vous est attribué pour le moment. Contactez l’équipe Synta.' : list.length ? '' : next && filter === 'upcoming' ? 'Aucune autre séance à venir.' : empty;
        $('new-session').disabled = !courses.length;
        if (manager.open) {
            const current = sessions.find(session => session.id === managed.id);
            if (current) { managed = current; renderManager(); } else closeDialogs();
        }
    }

    async function load() {
        try {
            const [list, own] = await Promise.all([request('/api/teacher/sessions'), request('/api/admin/courses')]);
            sessions = list.sessions;
            courses = CourseLabels.byClass(own.data);
            shownAt = moment();
            render();
        } catch (error) { $('sessions-status').textContent = error.message; }
    }

    // The page may stay open for hours: reload it when a session's day comes, when it starts and when it ends.
    const moment = () => sessions.map(session => [canLaunch(session), isLive(session), Date.now() > Date.parse(session.scheduled_at) + session.duration_minutes * 60000]).join();
    let shownAt = '';
    function keepCurrent() {
        if (document.hidden || manager.open || dialog.open || moment() === shownAt) return;
        shownAt = moment();
        load();
    }
    setInterval(keepCurrent, 30000);
    document.addEventListener('visibilitychange', keepCurrent);

    async function finish(session, trigger) {
        if (!confirm('Terminer « ' + session.title + ' » sur Synta ? Terminez d’abord la réunion pour tous dans Zoom. Vous ne pourrez plus relancer cette séance.')) return;
        trigger.disabled = true;
        try {
            await request('/api/live/' + session.id + '/finish', 'PATCH');
            toast('Séance terminée. Dès que Zoom aura envoyé le replay, il sera prêt dans « Replays à publier » : ajoutez vos ressources, puis publiez.');
        } catch (error) { toast(error.message, true); }
        await load();
    }

    async function addFiles(session, trigger) {
        const files = await LessonTools.pickFiles({ multiple: true });
        if (!files.length) return;
        trigger.disabled = true;
        trigger.textContent = 'Envoi…';
        const { uploaded, failures } = await LessonTools.uploadPracticeFiles({ liveSessionId: session.id }, files);
        await load();
        if (failures.length) toast(failures[0].message, true);
        else toast(uploaded > 1 ? uploaded + ' ressources ajoutées.' : 'Ressource ajoutée.');
    }

    async function removeFile(file) {
        if (!confirm('Supprimer « ' + file.file_name + ' » ?')) return;
        try { await request('/api/admin/resources/' + file.id, 'DELETE'); toast('Fichier supprimé.'); } catch (error) { toast(error.message, true); }
        await load();
    }

    // ── Dialog: create, postpone or cancel ──
    let mode, target;
    const wording = {
        create: ['Nouvelle séance', 'Créer la séance', 'La salle Zoom est créée automatiquement. Les élèves du cours verront la séance dans leur calendrier.'],
        postpone: ['Reporter la séance', 'Reporter la séance', 'Les élèves concernés seront prévenus par notification et par e-mail.'],
        cancel: ['Annuler la séance', 'Annuler la séance', 'Les élèves concernés seront prévenus par notification et par e-mail.'],
    };
    function openDialog(nextMode, session = null) {
        mode = nextMode;
        target = session;
        form.reset();
        const [title, submit, hint] = wording[mode];
        $('session-dialog-title').textContent = session ? title + ' « ' + session.title + ' »' : title;
        $('session-submit').textContent = submit;
        $('session-close').textContent = 'Fermer';
        $('session-hint').textContent = hint;
        $('session-error').textContent = '';
        for (const field of form.querySelectorAll('[data-only]')) field.hidden = !field.dataset.only.split(' ').includes(mode);
        form.elements.courseId.replaceChildren(...courses.map(course => new Option(course.label, course.id)));
        if (courses.some(course => course.id === $('course-filter').value)) form.elements.courseId.value = $('course-filter').value;
        const local = date => new Date(date.getTime() + 3600000).toISOString(); // Tunis is always UTC+1
        form.elements.date.min = local(new Date()).slice(0, 10);
        if (mode === 'postpone') {
            form.elements.date.value = local(new Date(session.scheduled_at)).slice(0, 10);
            form.elements.time.value = local(new Date(session.scheduled_at)).slice(11, 16);
        }
        show(dialog);
    }
    let sending = false;
    // Android back closes the dialog on top. Closing one with a button gives its history entry back.
    const stack = [];
    let ownBack = 0;
    function show(box) {
        stack.push(box);
        box.showModal();
        history.pushState({ dialog: true }, '');
    }
    function closeDialogs() {
        const open = stack.splice(0);
        if (!open.length) return;
        for (const box of open) box.close();
        ownBack++;
        history.go(-open.length);
    }
    for (const box of [dialog, $('manager')]) {
        box.addEventListener('cancel', event => { if (sending) event.preventDefault(); });
        box.addEventListener('close', () => {
            const index = stack.indexOf(box);
            if (index < 0) return;
            stack.splice(index, 1);
            ownBack++;
            history.back();
        });
    }
    window.addEventListener('popstate', () => {
        if (ownBack) { ownBack--; return; }
        stack.pop()?.close();
    });
    $('session-close').addEventListener('click', () => dialog.close());

    // ── « Gérer la séance »: the admin's pop-up, limited to what a teacher may do ──
    const manager = $('manager');
    const tabs = [...manager.querySelectorAll('[role=tab]')];
    let managed, panelName;
    const note = textContent => el('p', { className: 'note', textContent });
    const actions = (...items) => el('div', { className: 'actions' }, ...items);

    let picks = null; // recordings ticked by hand: kept when the panel is redrawn, for example after adding a PDF
    function openManager(session) {
        picks = null;
        managed = session;
        panelName = session.ended ? 'replays' : 'files';
        show(manager);
        renderManager();
    }
    function renderManager() {
        $('manager-title').textContent = managed.title;
        for (const tab of tabs) {
            const selected = tab.dataset.panel === panelName;
            tab.setAttribute('aria-selected', String(selected));
            tab.tabIndex = selected ? 0 : -1;
            if (selected) $('manager-panel').setAttribute('aria-labelledby', tab.id);
        }
        $('manager-panel').replaceChildren(...panels[panelName](managed).filter(Boolean));
    }
    for (const tab of tabs) {
        tab.addEventListener('click', () => { panelName = tab.dataset.panel; renderManager(); });
        tab.addEventListener('keydown', event => {
            const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
            if (!step) return;
            const next = tabs[(tabs.indexOf(tab) + step + tabs.length) % tabs.length];
            next.click();
            next.focus();
        });
    }
    $('manager-close').addEventListener('click', () => manager.close());
    manager.addEventListener('close', () => $('manager-panel').replaceChildren()); // stops the videos

    const panels = {
        files(session) {
            const list = el('ul', { className: 'files' }, ...session.files.map(file => {
                const url = '/api/teacher/resources/' + file.id;
                return el('li', {}, el('div', {}, el('strong', { dir: 'auto', textContent: file.file_name }), note(fileSize(file.file_size))),
                    actions(/\.pdf$/i.test(file.file_name) && link('Ouvrir', url), link('Télécharger', url + '?download'),
                        session.can_edit_files && button('Supprimer', () => removeFile(file), 'plain danger')));
            }));
            const search = session.files.length > 5 && el('input', { type: 'search', placeholder: 'Rechercher un fichier…', oninput: () => {
                const query = search.value.trim().toLowerCase();
                [...list.children].forEach((item, index) => { item.hidden = !session.files[index].file_name.toLowerCase().includes(query); });
            } });
            if (search) search.setAttribute('aria-label', 'Rechercher un fichier');
            return [
                session.can_edit_files ? actions(button('Ajouter des ressources', event => addFiles(session, event.currentTarget), 'primary'))
                    : note('Cette séance est partagée avec un autre cours : seule l’administration peut modifier ses ressources.'),
                search, session.files.length ? list : note('Aucune ressource pour le moment.'),
            ];
        },

        details(session) {
            const start = new Date(session.scheduled_at);
            const fact = (term, value) => [el('dt', { textContent: term }), el('dd', { textContent: value })];
            const facts = el('dl', {}, ...fact('Date', dayName.format(start) + ' à ' + hour.format(start)), ...fact('Durée', duration(session.duration_minutes)), ...fact('Cours', courseText(session)));
            const early = session.can_host && !canLaunch(session) && actions(launch(session, 'Ouvrir la salle en avance', 'plain'));
            if (!session.can_rename) return [facts, early, session.description && el('p', { className: 'about', dir: 'auto', textContent: session.description }),
                note(session.free ? 'La date, le titre et les classes d’une séance gratuite sont gérés par l’administration.' : isLive(session) ? 'Le titre et la description seront modifiables après la séance.' : 'Cette séance est gérée par l’administration.')];
            const title = el('input', { maxLength: 200, required: true, value: session.title, autocomplete: 'off', dir: 'auto' });
            const description = el('textarea', { rows: 4, maxLength: 2000, value: session.description || '', dir: 'auto' });
            const error = el('p', { className: 'error', role: 'alert' });
            const save = el('button', { type: 'submit', className: 'primary', textContent: 'Enregistrer' });
            const edit = el('form', { onsubmit: async event => {
                event.preventDefault();
                save.disabled = true;
                error.textContent = '';
                try {
                    await request('/api/live/' + session.id + '/details', 'PATCH', { title: title.value.trim(), description: description.value.trim() });
                    toast('Modifications enregistrées.');
                    await load();
                } catch (problem) { error.textContent = problem.message; save.disabled = false; }
            } }, el('label', {}, 'Titre', title), el('label', {}, 'Description', description), error, actions(save));
            return [facts, early, edit, session.can_manage && el('div', { className: 'manager-schedule' }, note('Si vous reportez ou annulez, les élèves concernés sont prévenus par notification et par e-mail.'),
                actions(button('Reporter la séance', () => openDialog('postpone', session)), button('Annuler la séance', () => openDialog('cancel', session), 'plain danger')))];
        },

        replays(session) {
            if (!session.ended) return [note('Le replay apparaîtra ici après la séance. Zoom enregistre automatiquement.')];
            const watch = session.has_replay && el('div', { className: 'published' }, el('strong', { textContent: 'Replay publié' }), link('Voir le replay', '/api/teacher/sessions/' + session.id + '/replay'));
            if (!session.can_publish) return [watch, !session.has_replay && note('Aucun enregistrement reçu pour le moment. Zoom peut mettre du temps à l’envoyer après la séance.')];
            const hint = note('Chargement…');
            const list = el('ul', { className: 'recordings', id: 'recordings' });
            const error = el('p', { className: 'error', role: 'alert' });
            const publish = el('button', { type: 'submit', className: 'primary', id: 'replay-submit', disabled: true, textContent: session.has_replay ? 'Remplacer le replay' : 'Publier le replay' });
            const chosen = () => [...list.querySelectorAll('input:checked')].map(input => input.value);
            const choose = () => { publish.disabled = sending || !chosen().length; };
            const publishForm = el('form', { id: 'publish-form', onsubmit: event => { event.preventDefault(); void publishReplay(session, chosen(), error, choose); } }, hint, list);
            publish.setAttribute('form', 'publish-form');
            request('/api/teacher/sessions/' + session.id + '/recordings').then(({ recordings }) => {
                const ready = recordings.filter(item => ['needs_review', 'published'].includes(item.status));
                const failed = recordings.some(item => item.status === 'failed');
                hint.textContent = [
                    ready.length > 1 ? 'Zoom a enregistré ' + ready.length + ' parties.' + (ready.some(item => item.suggested) ? ' La plus longue est déjà cochée : vérifiez que c’est la bonne.' : ' Regardez-les et cochez celles à publier.') : ready.length ? 'Regardez l’enregistrement avant de le publier. Les élèves qui ont accès à la séance pourront le voir.' : '',
                    failed ? 'Une partie n’a pas pu être copiée depuis Zoom. Contactez l’équipe Synta.' : recordings.length > ready.length ? 'La copie depuis Zoom n’est pas terminée. Revenez dans quelques minutes.' : '',
                ].filter(Boolean).join(' ');
                // The suggested part comes first; the others keep their number, in recording order.
                const shown = ready.map((item, index) => [item, index]).sort(([a], [b]) => b.suggested - a.suggested);
                list.replaceChildren(...shown.map(([item, index]) => {
                    const end = item.recording_end && hour.format(new Date(item.recording_end));
                    const label = (ready.length > 1 ? 'Partie ' + (index + 1) + ', ' : '') + 'de ' + hour.format(new Date(item.recording_start)) + (end ? ' à ' + end : '');
                    const video = el('video', { controls: true, preload: 'none', playsInline: true, src: '/api/teacher/recordings/' + item.id + '/video' });
                    video.setAttribute('aria-label', 'Enregistrement ' + label);
                    return el('li', {}, el('label', {}, el('input', { type: 'checkbox', value: item.id, checked: picks ? picks.includes(item.id) : item.status === 'published' || item.suggested,
                        onchange: () => { picks = chosen(); choose(); } }), label, item.suggested && ready.length > 1 && el('span', { className: 'longest', textContent: 'La plus longue' })), video);
                }));
                choose();
            }).catch(problem => { hint.textContent = ''; error.textContent = problem.message; });
            // Everything to finish a session in one place: the video, the resources, then the button.
            return [watch, publishForm, el('section', { className: 'publish-files' }, el('h3', { textContent: 'Ressources' }), ...panels.files(session).filter(Boolean)), error, actions(publish)];
        },
    };

    async function publishReplay(session, importIds, error, choose) {
        if (sending || !importIds.length) return;
        if (session.has_replay && !confirm('Remplacer le replay déjà publié par les parties cochées ?')) return;
        sending = true;
        error.textContent = '';
        $('manager-close').disabled = true;
        choose();
        try {
            await request('/api/live/admin/recordings/publish', 'POST', { sessionId: session.id, importIds });
            picks = null;
            toast('Replay publié.');
        } catch (problem) { error.textContent = problem.message; }
        sending = false;
        $('manager-close').disabled = false;
        if (error.textContent) choose(); else await load();
    }

    async function submit() {
        const { courseId, title, date, time, duration: minutes, weeks, description, note } = form.elements;
        if (mode === 'cancel') {
            const result = await request('/api/live/' + target.id, 'DELETE', { notify: true, note: note.value.trim() });
            return 'Séance annulée.' + (result.emailFailed ? ' Certains e-mails n’ont pas pu être envoyés.' : '');
        }
        if (mode === 'create' && !title.value.trim()) { title.focus(); throw new Error('Donnez un titre à la séance.'); }
        const start = Date.parse(date.value + 'T' + time.value + ':00+01:00');
        if (!(start > Date.now())) { date.focus(); throw new Error('Choisissez une date et une heure à venir.'); }
        if (mode === 'postpone') {
            await request('/api/live/' + target.id + '/reschedule', 'PATCH', { startTime: new Date(start).toISOString(), expectedStartTime: target.scheduled_at });
            return 'Séance reportée.';
        }
        const startTimes = Array.from({ length: Number(weeks.value) }, (_, week) => new Date(start + week * 7 * 86400000).toISOString());
        await request('/api/live/schedule', 'POST', { courseId: courseId.value, title: title.value.trim(), description: description.value.trim(), startTimes, durationMinutes: Number(minutes.value) });
        return startTimes.length > 1 ? startTimes.length + ' séances créées.' : 'Séance créée.';
    }
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (sending) return;
        sending = true;
        $('session-error').textContent = '';
        $('session-submit').disabled = $('session-close').disabled = true;
        try {
            const message = await submit();
            if (mode === 'cancel') closeDialogs(); else dialog.close();
            toast(message);
            await load();
        } catch (error) { $('session-error').textContent = error.message; }
        sending = false;
        $('session-submit').disabled = $('session-close').disabled = false;
    });

    for (const item of document.querySelectorAll('[data-filter]')) item.addEventListener('click', () => { filter = item.dataset.filter; render(); });
    $('course-filter').addEventListener('change', render);
    $('new-session').addEventListener('click', () => openDialog('create'));
    $('sign-out').addEventListener('click', () => window.auth.signOut());
    window.addEventListener('hashchange', showTab);
    showTab();
    load();
})();
