(() => {
    const monthInput = document.getElementById('overview-month');
    const currency = new Intl.NumberFormat('fr-TN', { minimumFractionDigits:2, maximumFractionDigits:2 });
    const monthLabel = new Intl.DateTimeFormat('fr-FR', { month:'long', year:'numeric', timeZone:'Africa/Tunis' });
    const stamp = new Intl.DateTimeFormat('fr-FR', { dateStyle:'medium', timeStyle:'short', timeZone:'Africa/Tunis' });
    const money = value => currency.format(Number(value)) + ' DT';
    let planningRequest;
    let activityLoading = false;

    function node(tag, text, className) {
        const item = document.createElement(tag);
        if (text !== undefined) item.textContent = text;
        if (className) item.className = className;
        return item;
    }

    async function get(path, signal) {
        const response = await fetch('/api/admin/' + path, { signal, cache:'no-store' });
        if (!response.ok) throw new Error('Chargement indisponible.');
        return response.json();
    }

    function renderPlanning(data) {
        const cards = data.months.map(item => {
            const card = node('article', undefined, 'planning-month');
            const lines = node('dl');
            for (const [label, value] of [
                ['Ventes enregistrées', item.recorded], ['Tranches prévues', item.scheduled],
                ['Renouvellements estimés', item.renewals]
            ]) {
                const line = node('div');
                line.append(node('dt', label), node('dd', money(value)));
                lines.append(line);
            }
            card.append(node('h3', monthLabel.format(new Date(item.month + '-01T12:00:00Z'))),
                node('p', money(item.estimated), 'planning-total'), lines);
            return card;
        });
        document.getElementById('planning-months').replaceChildren(...cards);
        document.getElementById('payment-followup').textContent =
            'À suivre · En retard : ' + money(data.overdue) + ' · Sans échéance : ' + money(data.undated);
    }

    function renderCalendar(data) {
        const root = document.getElementById('session-calendar');
        const list = document.getElementById('calendar-sessions');
        const [year, month] = data.month_start.split('-').map(Number);
        const first = new Date(Date.UTC(year, month - 1, 1, 12));
        const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
        const byDate = Map.groupBy(data.sessions, session => session.day);
        const dayDate = day => data.month_start.slice(0, 7) + '-' + String(day).padStart(2, '0');
        document.getElementById('calendar-month').textContent = monthLabel.format(first) + ' · Heure de Tunis';
        root.replaceChildren(...['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map(day => node('span', day, 'calendar-weekday')));
        for (let i = 0; i < (first.getUTCDay() + 6) % 7; i++) root.append(node('span'));
        function selectDate(date) {
            root.querySelectorAll('button').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.date === date)));
            const sessions = byDate.get(date) || [];
            list.replaceChildren(...sessions.map(session => {
                const row = node('div', undefined, 'calendar-session');
                const time = node('time', stamp.format(new Date(session.scheduled_at)) + ' · ' + session.duration_minutes + ' min');
                time.dateTime = session.scheduled_at;
                row.append(node('strong', session.title), time);
                return row;
            }));
            if (!sessions.length) list.append(node('p', 'Aucune séance à venir ce mois-ci.', 'overview-note'));
        }
        for (let day = 1; day <= days; day++) {
            const date = dayDate(day);
            const count = byDate.get(date)?.length || 0;
            const cell = node(count ? 'button' : 'span', String(day), 'calendar-day');
            if (date === data.today) cell.setAttribute('aria-current', 'date');
            if (count) {
                cell.type = 'button';
                cell.dataset.date = date;
                cell.setAttribute('aria-label', day + ' · ' + count + (count === 1 ? ' séance' : ' séances'));
                cell.append(node('small', String(count)));
                cell.onclick = () => selectDate(date);
            }
            root.append(cell);
        }
        selectDate(data.sessions[0]?.day);
    }

    async function loadPlanning() {
        planningRequest?.abort();
        const controller = new AbortController();
        planningRequest = controller;
        const status = document.getElementById('planning-status');
        status.textContent = 'Chargement des prévisions…';
        try {
            const data = await get('overview-planning' + (monthInput.value ? '?month=' + encodeURIComponent(monthInput.value) : ''), controller.signal);
            if (controller.signal.aborted) return;
            monthInput.value = data.month_start.slice(0, 7);
            renderPlanning(data);
            renderCalendar(data);
            status.textContent = '';
        } catch (error) {
            if (error.name !== 'AbortError') status.textContent = 'Prévisions indisponibles. Sélectionnez à nouveau un mois pour réessayer.';
        }
    }

    async function loadActivity() {
        if (activityLoading) return;
        activityLoading = true;
        const status = document.getElementById('activity-status');
        try {
            const data = await get('overview-activity');
            document.getElementById('overview-activity').replaceChildren(...data.events.map(event => {
                const entry = node('li');
                const time = node('time', stamp.format(new Date(event.at)));
                time.dateTime = event.at;
                entry.append(node('strong', event.kind === 'registration' ? 'Nouvelle inscription' : 'Achat d’une offre'),
                    node('span', event.student + (event.offer ? ' · ' + event.offer : '')), time);
                return entry;
            }));
            status.textContent = data.events.length ? '' : 'Aucune inscription ou vente récente.';
        } catch {
            status.textContent = 'Activité indisponible. Réessayez avec Actualiser.';
        } finally {
            activityLoading = false;
        }
    }

    monthInput.addEventListener('change', loadPlanning);
    document.getElementById('refresh-activity').addEventListener('click', () => { loadActivity(); loadPlanning(); });
    document.querySelector('[data-admin-page]').addEventListener('click', event => {
        if (window.parent === window || typeof window.parent.loadAdminPage !== 'function') return;
        event.preventDefault();
        window.parent.loadAdminPage(event.currentTarget.dataset.adminPage);
    });
    get('overview-stats').then(stats => {
        document.getElementById('count-students').textContent = stats.students;
        document.getElementById('count-offers').textContent = stats.offers;
    }).catch(() => {});
    loadPlanning();
    loadActivity();
    setInterval(() => { if (!document.hidden) loadActivity(); }, 60000);
})();
