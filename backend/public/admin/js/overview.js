(() => {
    const monthInput = document.getElementById('overview-month');
    const currency = new Intl.NumberFormat('fr-TN', { minimumFractionDigits:2, maximumFractionDigits:2 });
    const monthLabel = new Intl.DateTimeFormat('fr-FR', { month:'long', year:'numeric', timeZone:'Africa/Tunis' });
    const dayLabel = new Intl.DateTimeFormat('fr-FR', { weekday:'long', day:'numeric', month:'long', timeZone:'Africa/Tunis' });
    const clock = new Intl.DateTimeFormat('fr-FR', { hour:'2-digit', minute:'2-digit', timeZone:'Africa/Tunis' });
    const stamp = new Intl.DateTimeFormat('fr-FR', { dateStyle:'medium', timeStyle:'short', timeZone:'Africa/Tunis' });
    const money = value => currency.format(Number(value)) + ' DT';
    // Parts of each forecast, in the order they are drawn in the bar and listed below it.
    const parts = [
        ['recorded', 'Ventes enregistrées', 'Paiements déjà reçus ce mois'],
        ['scheduled', 'Tranches prévues', 'Échéances de paiement à venir'],
        ['renewals', 'Renouvellements estimés', 'Accès mensuels qui expirent ce mois']
    ];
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

    const capitalize = text => text.charAt(0).toUpperCase() + text.slice(1);
    const monthDate = month => new Date(month + '-01T12:00:00Z');

    function renderPlanning(data) {
        const viewingCurrent = data.month_start.slice(0, 7) === data.today.slice(0, 7);
        const cards = data.months.map((item, index) => {
            const card = node('article', undefined, 'planning-month' + (index === 1 ? ' is-next' : ''));
            const head = node('header');
            const relative = viewingCurrent ? (index === 0 ? 'Ce mois-ci' : 'Mois prochain') : '';
            head.append(node('h3', capitalize(monthLabel.format(monthDate(item.month)))));
            if (relative) head.append(node('span', relative, 'planning-tag'));
            const total = Number(item.estimated);
            const bar = node('div', undefined, 'planning-bar');
            bar.setAttribute('aria-hidden', 'true');
            const lines = node('dl');
            for (const [key, label, hint] of parts) {
                const value = Number(item[key]);
                if (total > 0 && value > 0) {
                    const segment = node('span', undefined, 'part-' + key);
                    segment.style.flexGrow = String(value);
                    bar.append(segment);
                }
                const line = node('div', undefined, value > 0 ? '' : 'is-zero');
                const term = node('dt');
                term.append(node('span', undefined, 'swatch part-' + key), node('span', label));
                term.title = hint;
                line.append(term, node('dd', money(value)));
                lines.append(line);
            }
            if (!bar.children.length) bar.classList.add('is-empty');
            card.append(head, node('p', money(item.estimated), 'planning-total'), bar, lines);
            return card;
        });
        document.getElementById('planning-months').replaceChildren(...cards);
        document.getElementById('followup-overdue').textContent = money(data.overdue);
        document.getElementById('followup-undated').textContent = money(data.undated);
        document.getElementById('followup-overdue').closest('div').classList.toggle('is-alert', Number(data.overdue) > 0);
    }

    function sessionTime(session) {
        const start = new Date(session.scheduled_at);
        const end = new Date(start.getTime() + Number(session.duration_minutes) * 60000);
        return clock.format(start) + ' – ' + clock.format(end);
    }

    function renderCalendar(data) {
        const root = document.getElementById('session-calendar');
        const list = document.getElementById('calendar-sessions');
        const heading = document.getElementById('calendar-day-heading');
        const [year, month] = data.month_start.split('-').map(Number);
        const first = new Date(Date.UTC(year, month - 1, 1, 12));
        const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
        const byDate = Map.groupBy(data.sessions, session => session.day);
        const dayDate = day => data.month_start.slice(0, 7) + '-' + String(day).padStart(2, '0');
        const count = data.sessions.length;
        document.getElementById('calendar-month').textContent = capitalize(monthLabel.format(first)) + ' · ' +
            (count ? count + (count === 1 ? ' séance' : ' séances') : 'aucune séance') + ' · heure de Tunis';
        root.replaceChildren(...['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map(day => node('span', day, 'calendar-weekday')));
        for (let i = 0; i < (first.getUTCDay() + 6) % 7; i++) root.append(node('span', undefined, 'calendar-blank'));

        function selectDate(date) {
            root.querySelectorAll('button').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.date === date)));
            const sessions = byDate.get(date) || [];
            heading.textContent = date ? capitalize(dayLabel.format(new Date(date + 'T12:00:00Z'))) : '';
            list.replaceChildren(...sessions.map(session => {
                const row = node('li', undefined, 'calendar-session');
                const time = node('time', sessionTime(session));
                time.dateTime = session.scheduled_at;
                const title = node('strong', session.title);
                title.dir = 'auto';
                row.append(time, title, node('span', session.duration_minutes + ' min', 'calendar-duration'));
                return row;
            }));
            if (!sessions.length) list.append(node('li', 'Aucune séance à venir ce mois-ci. Planifiez-en une depuis « Gérer les séances ».', 'calendar-empty'));
        }

        for (let day = 1; day <= days; day++) {
            const date = dayDate(day);
            const sessions = byDate.get(date) || [];
            const cell = node(sessions.length ? 'button' : 'div', undefined, 'calendar-day');
            cell.append(node('span', String(day), 'calendar-number'));
            if (date === data.today) cell.setAttribute('aria-current', 'date');
            if (date < data.today) cell.classList.add('is-past');
            if (sessions.length) {
                cell.type = 'button';
                cell.dataset.date = date;
                cell.setAttribute('aria-label', day + ' · ' + sessions.length + (sessions.length === 1 ? ' séance' : ' séances'));
                const chips = node('span', undefined, 'calendar-chips');
                for (const session of sessions.slice(0, 2)) {
                    const chip = node('span', clock.format(new Date(session.scheduled_at)) + ' ' + session.title, 'calendar-chip');
                    chip.dir = 'auto';
                    chips.append(chip);
                }
                if (sessions.length > 2) chips.append(node('span', '+' + (sessions.length - 2), 'calendar-more'));
                cell.append(chips, node('span', String(sessions.length), 'calendar-dot'));
                cell.onclick = () => selectDate(date);
            }
            root.append(cell);
        }
        selectDate(byDate.has(data.today) ? data.today : data.sessions[0]?.day);
    }

    async function loadPlanning() {
        planningRequest?.abort();
        const controller = new AbortController();
        planningRequest = controller;
        const status = document.getElementById('planning-status');
        status.textContent = '';
        document.querySelector('.overview').setAttribute('aria-busy', 'true');
        try {
            const data = await get('overview-planning' + (monthInput.value ? '?month=' + encodeURIComponent(monthInput.value) : ''), controller.signal);
            if (controller.signal.aborted) return;
            monthInput.value = data.month_start.slice(0, 7);
            monthInput.dataset.today = data.today.slice(0, 7);
            document.getElementById('month-today').hidden = monthInput.value === monthInput.dataset.today;
            renderPlanning(data);
            renderCalendar(data);
        } catch (error) {
            if (error.name !== 'AbortError') status.textContent = 'Prévisions indisponibles. Changez de mois ou cliquez sur Actualiser pour réessayer.';
        } finally {
            if (planningRequest === controller) document.querySelector('.overview').removeAttribute('aria-busy');
        }
    }

    function shiftMonth(step) {
        const [year, month] = (monthInput.value || monthInput.dataset.today || '').split('-').map(Number);
        if (!year) return;
        const next = new Date(Date.UTC(year, month - 1 + step, 1));
        monthInput.value = next.getUTCFullYear() + '-' + String(next.getUTCMonth() + 1).padStart(2, '0');
        loadPlanning();
    }

    async function loadActivity() {
        if (activityLoading) return;
        activityLoading = true;
        const status = document.getElementById('activity-status');
        try {
            const data = await get('overview-activity');
            document.getElementById('overview-activity').replaceChildren(...data.events.map(event => {
                const purchase = event.kind !== 'registration';
                const entry = node('li', undefined, purchase ? 'is-purchase' : 'is-registration');
                const time = node('time', stamp.format(new Date(event.at)));
                time.dateTime = event.at;
                const who = node('span', event.student, 'activity-student');
                who.dir = 'auto';
                const body = node('div');
                body.append(node('strong', purchase ? 'Achat d’une offre' : 'Nouvelle inscription'), who);
                if (event.offer) {
                    const offer = node('span', event.offer, 'activity-offer');
                    offer.dir = 'auto';
                    body.append(offer);
                }
                entry.append(node('span', undefined, 'activity-mark'), body, time);
                return entry;
            }));
            status.textContent = data.events.length ? '' : 'Aucune inscription ou vente ces 7 derniers jours.';
        } catch {
            status.textContent = 'Activité indisponible. Réessayez avec Actualiser.';
        } finally {
            activityLoading = false;
        }
    }

    monthInput.addEventListener('change', loadPlanning);
    document.getElementById('month-prev').addEventListener('click', () => shiftMonth(-1));
    document.getElementById('month-next').addEventListener('click', () => shiftMonth(1));
    document.getElementById('month-today').addEventListener('click', () => { monthInput.value = ''; loadPlanning(); });
    document.getElementById('refresh-activity').addEventListener('click', () => { loadActivity(); loadPlanning(); });
    document.querySelectorAll('[data-admin-page]').forEach(link => link.addEventListener('click', event => {
        if (window.parent === window || typeof window.parent.loadAdminPage !== 'function') return;
        event.preventDefault();
        window.parent.loadAdminPage(event.currentTarget.dataset.adminPage);
    }));
    get('overview-stats').then(stats => {
        document.getElementById('count-students').textContent = stats.students;
        document.getElementById('count-offers').textContent = stats.offers;
    }).catch(() => {});
    loadPlanning();
    loadActivity();
    setInterval(() => { if (!document.hidden) loadActivity(); }, 60000);
})();
