// « Espace enseignant »: the two tabs and the live sessions of the teacher's own courses.
// The server decides what each teacher may see or change (routes/teacher.js). Text is always set as text, never as HTML.
(() => {
    const $ = id => document.getElementById(id);
    const dialog = $('session-dialog');
    const form = $('session-form');
    const tunis = options => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Tunis', ...options });
    const dayName = tunis({ weekday: 'long', day: 'numeric', month: 'long' });
    const shortDay = tunis({ weekday: 'short', day: 'numeric', month: 'short' });
    const hour = tunis({ hour: '2-digit', minute: '2-digit' });
    let courses = [];
    let sessions = [];

    function el(tag, props = {}, ...children) {
        const element = Object.assign(document.createElement(tag), props);
        element.append(...children.filter(child => child !== null && child !== false));
        return element;
    }
    const button = (label, onclick, className = 'plain') => el('button', { type: 'button', className, textContent: label, onclick });
    const link = (label, href, className = 'plain') => el('a', { href, className, textContent: label, target: '_blank', rel: 'noopener' });

    let toastTimer;
    function toast(message, error = false) {
        $('toast').textContent = message;
        $('toast').className = 'toast show' + (error ? ' is-error' : '');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { $('toast').className = 'toast'; }, 5000);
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
    const launch = session => link('Lancer la séance', '/enseignant/seances/' + session.id + '/lancer', 'primary');

    function fileList(session) {
        if (!session.files.length) return null;
        return el('ul', { className: 'files' }, ...session.files.map(file => {
            const remove = session.can_edit_files && button('×', () => removeFile(file), '');
            if (remove) remove.setAttribute('aria-label', 'Supprimer ' + file.file_name);
            return el('li', {}, link(file.file_name, '/api/teacher/resources/' + file.id, ''), remove);
        }));
    }

    function row(session, isNext) {
        const start = new Date(session.scheduled_at);
        return el('li', {},
            el('p', { className: 'when' }, el('strong', { textContent: hour.format(start) }), shortDay.format(start) + ', ' + duration(session.duration_minutes)),
            el('div', {}, el('h3', { dir: 'auto', textContent: session.title }), el('p', { className: 'course', textContent: session.courses.join(', ') }),
                session.description && el('p', { className: 'about', dir: 'auto', textContent: session.description }), fileList(session)),
            el('div', { className: 'actions' },
                session.can_host && !isNext && launch(session),
                session.can_publish && button(session.has_replay ? 'Modifier le replay' : 'Publier le replay', () => openReplay(session), session.has_replay ? 'plain' : 'primary'),
                session.has_replay && link('Voir le replay', '/api/teacher/sessions/' + session.id + '/replay'),
                session.can_edit_files && button('Ajouter des ressources', event => addFiles(session, event.currentTarget)),
                session.can_manage && button('Reporter', () => openDialog('postpone', session)),
                session.can_manage && button('Annuler', () => openDialog('cancel', session), 'plain danger')));
    }

    function render() {
        const upcoming = sessions.filter(session => !session.ended).reverse();
        const past = sessions.filter(session => session.ended);
        const next = upcoming.find(session => session.can_host);
        $('next-session').replaceChildren(...(next ? [el('article', { className: 'next' },
            el('p', { className: 'when' }, el('strong', { textContent: hour.format(new Date(next.scheduled_at)) }), dayName.format(new Date(next.scheduled_at))),
            el('div', {}, el('h2', { dir: 'auto', textContent: next.title }), el('p', { textContent: next.courses.join(', ') + ', ' + duration(next.duration_minutes) })),
            launch(next))] : []));
        for (const [id, list] of [['upcoming', upcoming], ['past', past]]) {
            $(id).hidden = !list.length;
            $(id).querySelector('ul').replaceChildren(...list.map(session => row(session, session === next)));
        }
        $('sessions-status').textContent = !courses.length ? 'Aucun cours ne vous est attribué pour le moment. Contactez l’équipe Synta.'
            : upcoming.length ? '' : 'Aucune séance à venir. Créez la prochaine avec « Nouvelle séance ».';
        $('new-session').disabled = !courses.length;
    }

    async function load() {
        try {
            const [list, own] = await Promise.all([request('/api/teacher/sessions'), request('/api/admin/courses')]);
            sessions = list.sessions;
            courses = own.data;
            render();
        } catch (error) { $('sessions-status').textContent = error.message; }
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
        form.elements.courseId.replaceChildren(...courses.map(course => new Option(course.title, course.id)));
        const local = date => new Date(date.getTime() + 3600000).toISOString(); // Tunis is always UTC+1
        form.elements.date.min = local(new Date()).slice(0, 10);
        if (mode === 'postpone') {
            form.elements.date.value = local(new Date(session.scheduled_at)).slice(0, 10);
            form.elements.time.value = local(new Date(session.scheduled_at)).slice(11, 16);
        }
        show(dialog);
    }
    let sending = false;
    function show(box) {
        box.showModal();
        history.pushState({ dialog: true }, ''); // Android back closes the dialog
    }
    for (const box of [dialog, $('replay-dialog')]) {
        box.addEventListener('cancel', event => { if (sending) event.preventDefault(); });
        box.addEventListener('close', () => { if (history.state?.dialog) history.back(); });
    }
    window.addEventListener('popstate', () => { for (const box of document.querySelectorAll('dialog[open]')) box.close(); });
    $('session-close').addEventListener('click', () => dialog.close());

    // ── Replay: watch the Zoom recording, then publish it ──
    const replay = $('replay-dialog');
    let replaySession;
    function choose() { $('replay-submit').disabled = sending || !$('recordings').querySelector('input:checked'); }

    async function openReplay(session) {
        replaySession = session;
        $('replay-title').textContent = 'Replay de « ' + session.title + ' »';
        $('replay-hint').textContent = 'Chargement…';
        $('replay-error').textContent = '';
        $('recordings').replaceChildren();
        choose();
        show(replay);
        try {
            const { recordings } = await request('/api/teacher/sessions/' + session.id + '/recordings');
            const ready = recordings.filter(item => ['needs_review', 'published'].includes(item.status));
            const failed = recordings.some(item => item.status === 'failed');
            const waiting = recordings.length - ready.length > 0;
            $('replay-hint').textContent = [
                ready.length > 1 ? 'Zoom a enregistré ' + ready.length + ' parties. Regardez-les et cochez celles à publier.' : ready.length ? 'Regardez l’enregistrement avant de le publier. Les élèves qui ont accès à la séance pourront le voir.' : '',
                failed ? 'Une partie n’a pas pu être copiée depuis Zoom. Contactez l’équipe Synta.' : waiting ? 'La copie depuis Zoom n’est pas terminée. Revenez dans quelques minutes.' : '',
            ].filter(Boolean).join(' ');
            $('recordings').replaceChildren(...ready.map((item, index) => {
                const end = item.recording_end && hour.format(new Date(item.recording_end));
                const label = (ready.length > 1 ? 'Partie ' + (index + 1) + ', ' : '') + 'de ' + hour.format(new Date(item.recording_start)) + (end ? ' à ' + end : '');
                const video = el('video', { controls: true, preload: 'none', playsInline: true, src: '/api/teacher/recordings/' + item.id + '/video' });
                video.setAttribute('aria-label', 'Enregistrement ' + label);
                return el('li', {}, el('label', {}, el('input', { type: 'checkbox', value: item.id, checked: item.status === 'published' || ready.length === 1, onchange: choose }), label), video);
            }));
            choose();
        } catch (error) { $('replay-hint').textContent = ''; $('replay-error').textContent = error.message; }
    }
    replay.addEventListener('close', () => $('recordings').replaceChildren()); // stops the videos
    $('replay-close').addEventListener('click', () => replay.close());
    $('replay-form').addEventListener('submit', async event => {
        event.preventDefault();
        const importIds = [...$('recordings').querySelectorAll('input:checked')].map(input => input.value);
        if (sending || !importIds.length) return;
        if (replaySession.has_replay && !confirm('Remplacer le replay déjà publié par les parties cochées ?')) return;
        sending = true;
        $('replay-error').textContent = '';
        $('replay-close').disabled = true;
        choose();
        try {
            await request('/api/live/admin/recordings/publish', 'POST', { sessionId: replaySession.id, importIds });
            replay.close();
            toast('Replay publié.');
            await load();
        } catch (error) { $('replay-error').textContent = error.message; }
        sending = false;
        $('replay-close').disabled = false;
        choose();
    });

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
            dialog.close();
            toast(message);
            await load();
        } catch (error) { $('session-error').textContent = error.message; }
        sending = false;
        $('session-submit').disabled = $('session-close').disabled = false;
    });

    $('new-session').addEventListener('click', () => openDialog('create'));
    $('sign-out').addEventListener('click', () => window.auth.signOut());
    window.addEventListener('hashchange', showTab);
    showTab();
    load();
})();
