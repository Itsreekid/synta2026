// « Nettoyer Zoom » for the whole page: checks every published Zoom replay, then moves what the admin confirms
// to the Zoom trash. The server checks each file again before moving it.
(() => {
    const button = document.querySelector('[data-clean-all-zoom]');
    const { esc, count, size, date, zoomFile, zoomProblem, zoomPermissionHelp } = window.RecordingUI;
    const plural = (n, one, many) => n + ' ' + (n > 1 ? many : one);

    async function request(path, body) {
        const response = await fetch(API + '/api/live/admin/recordings/' + path, {
            method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw Object.assign(new Error(data.error || 'Zoom n’a pas répondu. Réessayez.'), { status: response.status });
        return data;
    }

    function openCleaner() {
        const dialog = document.createElement('dialog');
        dialog.className = 'session-cancel zoom-clean-all';
        dialog.setAttribute('aria-labelledby', 'zoom-clean-title');
        dialog.innerHTML = `<h2 id="zoom-clean-title">Nettoyer Zoom</h2><p role="status" aria-live="polite"></p><div data-body></div>
            <div class="session-cancel-actions"><button type="button" class="btn-secondary" data-close-clean>Fermer</button></div>`;
        const status = dialog.querySelector('[role=status]'), body = dialog.querySelector('[data-body]');
        const actions = dialog.querySelector('.session-cancel-actions'), close = dialog.querySelector('[data-close-clean]');
        let busy = false; // files are moving: the window stays until the result is known
        close.onclick = () => dialog.close();
        dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
        dialog.addEventListener('close', () => { dialog.remove(); button.focus(); });

        function clear() {
            body.replaceChildren();
            actions.querySelectorAll('button:not([data-close-clean])').forEach(item => item.remove());
        }
        function addAction(label, className, attribute, run) {
            const item = document.createElement('button');
            item.type = 'button'; item.className = className; item.textContent = label; item.setAttribute(attribute, '');
            item.onclick = run;
            actions.append(item);
            return item;
        }
        function progress(max) {
            const bar = document.createElement('progress');
            bar.max = max; bar.value = 0; bar.setAttribute('aria-label', 'Avancement');
            body.append(bar);
            return bar;
        }

        async function scan() {
            clear();
            const sessions = allSessions.filter(session => session.replay_source === 'zoom')
                .sort((a, b) => new Date(b.scheduled_at) - new Date(a.scheduled_at));
            const found = [], unread = [];
            let enabled = true, permitted = true, stopped = '';
            const bar = progress(sessions.length || 1);
            // One at a time: Zoom limits how fast recordings can be read.
            for (const [index, session] of sessions.entries()) {
                if (!dialog.open) return;
                status.textContent = `Vérification des replays publiés : ${index + 1} sur ${sessions.length}…`;
                try {
                    const data = await request('zoom-cleanup/preview', { sessionId: session.id });
                    enabled = data.enabled;
                    if (data.permitted === false) permitted = false;
                    const move = data.files.filter(file => file.move), keep = data.files.filter(file => !file.move);
                    if (data.files.length) found.push({ session, move, keep });
                } catch (error) {
                    unread.push(session);
                    if (error.status === 429) { stopped = error.message; unread.push(...sessions.slice(index + 1)); break; }
                }
                bar.value = index + 1;
            }
            if (dialog.open) show({ sessions, found, unread, enabled, permitted, stopped });
        }

        function show({ sessions, found, unread, enabled, permitted, stopped }) {
            clear();
            const dirty = found.filter(item => item.move.length), waiting = found.filter(item => !item.move.length);
            const ready = enabled && permitted;
            const checked = sessions.length - unread.length;
            status.textContent = !sessions.length ? 'Aucun replay Zoom publié pour le moment.'
                : dirty.length ? `${plural(dirty.length, 'replay a', 'replays ont')} encore des fichiers sur Zoom. Les vidéos restent sur Synta.`
                : checked && !waiting.length ? `Zoom est propre : ${plural(checked, 'replay vérifié', 'replays vérifiés')}, aucun fichier restant.`
                : checked ? 'Rien à nettoyer pour le moment.' : 'Zoom n’a pas pu être vérifié.';
            const done = document.createElement('div');
            done.dataset.done = '';
            if (dirty.length && !enabled) done.innerHTML = '<p>Le nettoyage est désactivé. Mettez ZOOM_TRASH_AFTER_PUBLISH_ENABLED=true dans Coolify, puis redéployez.</p>';
            else if (dirty.length && !permitted) done.innerHTML = zoomPermissionHelp;
            if (unread.length) done.insertAdjacentHTML('beforeend', `<p class="zoom-failure">${plural(unread.length, 'replay non vérifié', 'replays non vérifiés')}. ${esc(stopped || 'Zoom n’a pas répondu.')}</p>`);
            const list = document.createElement('ul');
            list.className = 'zoom-clean-list';
            const rows = [...dirty, ...waiting].map(item => {
                const row = document.createElement('li');
                const total = item.move.reduce((sum, file) => sum + (file.size || 0), 0);
                row.innerHTML = `<label><input type="checkbox" ${item.move.length && ready ? 'checked' : 'disabled'}>
                    <span><strong dir="auto">${esc(item.session.title)}</strong><small>${date(item.session.scheduled_at)}, ${item.move.length ? count(item.move.length) : 'rien à déplacer'}</small></span>
                    ${total ? `<b>${esc(size(total))}</b>` : ''}</label>
                    <details><summary>Voir les fichiers</summary><div class="zoom-cleanup">
                    ${item.move.length ? '<h4>À nettoyer</h4><ul>' + item.move.map(zoomFile).join('') + '</ul>' : ''}
                    ${item.keep.length ? '<h4>Restent sur Zoom</h4><ul>' + item.keep.map(zoomFile).join('') + '</ul>' : ''}</div></details>`;
                list.append(row);
                return { ...item, input: row.querySelector('input') };
            });
            done.append(list);
            body.append(done);
            if (sessions.length) addAction('Vérifier à nouveau', 'btn-secondary', 'data-rescan', scan);
            if (!dirty.length || !ready) return;
            const confirmButton = addAction('', 'btn-primary', 'data-clean-all-confirm', () => clean(rows.filter(item => item.input.checked)));
            const update = () => {
                const chosen = rows.filter(item => item.input.checked).reduce((sum, item) => sum + item.move.length, 0);
                confirmButton.disabled = !chosen;
                confirmButton.textContent = chosen ? `Mettre ${count(chosen)} dans la corbeille Zoom` : 'Choisissez un replay';
            };
            rows.forEach(item => { item.input.onchange = update; });
            update();
        }

        async function clean(chosen) {
            busy = close.disabled = true;
            clear();
            const bar = progress(chosen.length), failures = [];
            let moved = 0, stop = null;
            for (const [index, item] of chosen.entries()) {
                status.textContent = `Nettoyage : ${index + 1} sur ${chosen.length}…`;
                let message = '';
                try {
                    const result = await request('zoom-cleanup', { sessionId: item.session.id, fileIds: item.move.map(file => file.id) });
                    moved += result.moved;
                    if (result.moved !== result.requested) message = zoomProblem(result.problem);
                    if (['permissions', 'rate_limit'].includes(result.problem?.reason)) stop = result.problem;
                } catch (error) {
                    message = error.message;
                    if (error.status === 429) stop = { reason: 'rate_limit' };
                }
                if (message) failures.push({ item, message });
                if (stop) break;
                bar.value = index + 1;
            }
            busy = close.disabled = false;
            clear();
            status.textContent = moved ? `${count(moved)} dans la corbeille Zoom, récupérable${moved > 1 ? 's' : ''} pendant un temps limité.` : 'Aucun fichier déplacé.';
            if (stop?.reason === 'permissions') body.innerHTML = zoomPermissionHelp;
            else if (failures.length) body.innerHTML = '<ul class="zoom-clean-list">' + failures.map(({ item, message }) =>
                `<li><p dir="auto"><strong>${esc(item.session.title)}</strong></p><p>${esc(message)}</p></li>`).join('') + '</ul>';
            addAction('Vérifier à nouveau', 'btn-secondary', 'data-rescan', scan);
        }

        document.body.append(dialog);
        dialog.showModal();
        void scan();
    }
    button.onclick = openCleaner;
})();
