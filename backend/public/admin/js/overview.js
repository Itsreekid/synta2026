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

    let report, focusDate;
    let view = 'week';
    const dateOf = day => new Date(day + 'T12:00:00Z');
    const iso = date => date.toISOString().slice(0, 10);
    const plusDays = (day, n) => iso(new Date(dateOf(day).getTime() + n * 86400000));
    const mondayOffset = day => (dateOf(day).getUTCDay() + 6) % 7;
    const range = new Intl.DateTimeFormat('fr-FR', {day:'numeric', month:'long', year:'numeric', timeZone:'Africa/Tunis'});

    function navigate(day) {
        const month = day.slice(0, 7);
        if (month < '2000-01' || month > '2099-12') return;
        if (!report.month_start.startsWith(month)) {
            monthInput.value = month;
            loadPlanning(day);
        } else {
            focusDate = day;
            renderCalendar();
        }
    }

    document.querySelectorAll('.schedule-tools button').forEach(button => {
        button.onclick = () => {
            if (!report || document.querySelector('.overview').hasAttribute('aria-busy')) return;
            if (button.dataset.view) {
                view = button.dataset.view;
                renderCalendar();
                return;
            }
            const step = Number(button.dataset.step);
            if (!step) navigate(report.today);
            else if (view === 'month') shiftMonth(step);
            else navigate(plusDays(focusDate, step * (view === 'week' ? 7 : 1)));
        };
    });

    function renderCalendar() {
        const root = document.getElementById('session-calendar');
        const list = document.getElementById('calendar-sessions');
        const month = view === 'month';
        const week = view === 'week';
        const start = month ? report.month_start : week ? plusDays(focusDate, -mondayOffset(focusDate)) : focusDate;
        const nextMonth = dateOf(report.month_start);
        nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
        const end = month ? plusDays(iso(nextMonth), -1) : plusDays(start, week ? 6 : 0);
        const sessions = report.sessions.filter(item => item.day >= start && item.day <= end);
        const byDate = Map.groupBy(sessions, item => item.day);
        const label = month ? monthLabel.format(dateOf(start)) : range.formatRange(dateOf(start), dateOf(end));
        document.getElementById('calendar-month').textContent = capitalize(label) + ' · ' +
            sessions.length + (sessions.length > 1 ? ' séances' : ' séance') + ' · heure de Tunis';
        document.querySelectorAll('.schedule-tools [data-view]').forEach(button =>
            button.setAttribute('aria-pressed', String(view === button.dataset.view)));
        root.replaceChildren();
        if (week || month) {
            for (const name of ['Lun','Mar','Mer','Jeu','Ven','Sam','Dim']) root.append(node('span', name, 'calendar-weekday'));
            for (let i = 0; i < mondayOffset(start); i++) root.append(node('span'));
            for (let date = start; date <= end; date = plusDays(date, 1)) {
                const items = byDate.get(date) || [];
                const cell = node(items.length ? 'button' : 'div', undefined, 'calendar-day');
                cell.append(node('span', String(Number(date.slice(-2))), 'calendar-number'));
                if (date === report.today) cell.setAttribute('aria-current', 'date');
                if (date < report.today) cell.classList.add('is-past');
                if (items.length) {
                    cell.type = 'button';
                    cell.setAttribute('aria-label', dayLabel.format(dateOf(date)) + ' · ' + items.map(sessionTime).join(', '));
                    const chips = node('span', undefined, 'calendar-chips');
                    for (const item of items) chips.append(node('span', sessionTime(item).replace(' – ', '–'), 'calendar-chip'));
                    cell.append(chips, node('span', String(items.length), 'calendar-dot'));
                    cell.onclick = () => { view = 'day'; navigate(date); };
                }
                root.append(cell);
            }
        }
        list.replaceChildren();
        for (const [date, items] of byDate) {
            const heading = node('li', undefined, 'schedule-date');
            heading.append(node('h3', capitalize(dayLabel.format(dateOf(date)))));
            list.append(heading);
            for (const session of items) {
                const row = node('li', undefined, 'calendar-session');
                const time = node('time', sessionTime(session));
                time.dateTime = session.scheduled_at;
                const title = node('strong', session.title);
                title.dir = 'auto';
                const offers = node('div', session.offers?.length ? 'Offres liées directement à la séance' : 'Aucune offre directement associée', 'schedule-offers');
                for (const name of session.offers || []) offers.append(node('bdi', name));
                row.append(time, title, node('span', session.duration_minutes + ' min', 'calendar-duration'), offers);
                list.append(row);
            }
        }
        if (!sessions.length) list.append(node('li', 'Aucune séance à venir sur cette période.', 'calendar-empty'));
    }

    async function loadPlanning(target) {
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
            report = data;
            const month = monthInput.value;
            focusDate = typeof target === 'string' ? target :
                data.today.startsWith(month) ? data.today :
                data.sessions.find(item => item.day.startsWith(month))?.day || data.month_start;
            renderCalendar();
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
    document.getElementById('refresh-activity').addEventListener('click', () => { loadActivity(); loadPlanning(focusDate); });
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
