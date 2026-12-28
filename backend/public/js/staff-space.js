// « Mes appels » (views/pages/staff/index.ejs): the list of students, one student with their offers, and signed call notes.
// Display only: the server decides what this account may read, and offers no way to change a student or remove a note.
(() => {
    const $ = id => document.getElementById(id);
    const CLASSES = { bac: 'Bac', '3eme': '3ème', '2eme': '2ème', '1ere': '1ère', other: 'Autre', faculty: 'Faculté' };
    const BRANCHES = { informatique: 'Informatique', mathematiques: 'Mathématiques', sciences: 'Sciences', technique: 'Technique', economie: 'Économie', lettres: 'Lettres', other: 'Autre' };
    const RESULTS = { interested: 'Intéressé', callback: 'À rappeler', no_answer: 'Pas de réponse', not_interested: 'Pas intéressé' };
    const mine = document.body.dataset.classes ? document.body.dataset.classes.split(',') : Object.keys(CLASSES);
    const filters = { status: '', search: '', class: '', branch: '', offer: '' };
    let students = [], page = 1, pages = 1, listRequest = 0, sheetRequest = 0, unsaved = false, shown = '', listScroll = 0;

    function el(tag, props = {}, ...children) {
        const element = Object.assign(document.createElement(tag), props);
        element.append(...children.filter(child => child || child === 0));
        return element;
    }
    async function request(path, body) {
        const response = await fetch('/api/staff/students' + path, { method: body ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
            headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body && JSON.stringify(body) });
        const data = await response.json().catch(() => ({}));
        if (response.status === 401) location.href = '/admin/login.html';
        if (!response.ok) throw new Error(data.error || 'Connexion impossible. Réessayez.');
        return data;
    }
    let toastTimer;
    function toast(message, failed = false) {
        const box = $('toast');
        box.textContent = message;
        box.classList.toggle('is-error', failed);
        box.showPopover?.();
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => box.hidePopover?.(), 3500);
    }

    const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Tunis' });
    const plus = days => new Date(Date.parse(today()) + days * 86400000).toISOString().slice(0, 10);
    const dayOf = value => new Date(value + 'T12:00:00Z').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' });
    const dateOf = value => new Date(value).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Tunis' });
    const momentOf = value => new Date(value).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Tunis' });
    const levelOf = student => student.licence || [CLASSES[student.class] || 'Classe non indiquée', BRANCHES[student.branch]].filter(Boolean).join(' ');
    const priceOf = value => Number(value || 0).toLocaleString('fr-FR', { minimumFractionDigits: Number(value) % 1 ? 2 : 0, maximumFractionDigits: 2 });
    const tag = (text, kind = '') => el('span', { className: 'tag ' + kind, textContent: text });
    function resultTag(row) {
        if (!row.result) return null;
        if (row.result !== 'callback') return tag(RESULTS[row.result], row.result);
        if (!row.due) return tag('À rappeler le ' + dayOf(row.callback_on), 'callback');
        return tag(row.callback_on === today() ? 'À rappeler aujourd’hui' : 'À rappeler depuis le ' + dayOf(row.callback_on), 'due');
    }

    // ── The list ── same columns as the admin's « Liste des étudiants », without the balance
    const icon = name => { const mark = el('i', { className: 'fas fa-' + name }); mark.setAttribute('aria-hidden', 'true'); return mark; };
    const open = student => { location.hash = 'eleve/' + student.id; };
    // The site saves the last activity at most every 5 minutes: « En ligne » = active in the last 10 minutes, as in the admin.
    function activity(value) {
        const minutes = Math.max(0, Math.round((Date.now() - new Date(value)) / 60000));
        const text = minutes < 10 ? 'En ligne' : minutes < 60 ? 'Il y a ' + minutes + ' min' : minutes < 1440 ? 'Il y a ' + Math.round(minutes / 60) + ' h'
            : minutes < 10080 ? 'Il y a ' + Math.round(minutes / 1440) + ' j' : dateOf(value);
        return el('span', { className: 'activity ' + (minutes < 10 ? 'online' : minutes < 10080 ? 'recent' : ''), textContent: text });
    }
    function row(student) {
        const phone = international(student.phone), last = student.last_note;
        const cell = (className, ...children) => el('td', { className }, ...children);
        return el('tr', { onclick: event => { if (!event.target.closest('a, button')) open(student); } },
            cell('', el('div', { className: 'student-name' }, el('div', { className: 'avatar', textContent: (student.name || 'E').trim().charAt(0).toUpperCase() }),
                el('div', {}, el('strong', { textContent: student.name || 'Étudiant', dir: 'auto' }), el('span', { className: 'mail', textContent: student.email }),
                    student.offers.length ? tag(student.offers.length > 1 ? student.offers.length + ' offres' : student.offers[0], 'owned') : tag('Sans offre', 'none')))),
            cell('number', phone ? el('a', { className: 'phone-link', href: 'tel:+' + phone }, icon('phone'), student.phone) : 'Pas de numéro'),
            cell('', tag(CLASSES[student.class] || 'Non indiquée', 'class')),
            cell('', (student.licence || BRANCHES[student.branch]) && tag(student.licence || BRANCHES[student.branch], 'branch')),
            cell('call', resultTag(student), last && !Object.values(RESULTS).includes(last.note)
                && el('span', { className: 'last', textContent: (last.author ? last.author + ' : ' : '') + last.note })),
            cell('date', dateOf(student.created_at)), cell('seen', activity(student.last_active_at)),
            cell('open', el('button', { type: 'button', className: 'plain', textContent: 'Ouvrir', ariaLabel: 'Ouvrir ' + (student.name || 'cet étudiant'), onclick: () => open(student) })));
    }
    async function loadList(wanted = 1) {
        const current = ++listRequest;
        const query = new URLSearchParams({ page: wanted });
        for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value);
        $('queue-status').textContent = 'Chargement…';
        for (const id of ['previous', 'next', 'refresh']) $(id).disabled = true;
        try {
            const data = await request('?' + query);
            if (current !== listRequest) return;
            // The last page can disappear after a call changes a student's status.
            if (wanted > data.pages) return loadList(data.pages);
            students = data.students; page = wanted; pages = data.pages;
            $('due-count').textContent = data.due;
            $('due-count').hidden = !data.due;
            $('queue-status').textContent = data.total ? data.total + (data.total > 1 ? ' étudiants' : ' étudiant') : filters.status === 'due'
                ? 'Personne à rappeler aujourd’hui.' : 'Aucun étudiant ne correspond. Changez les filtres ou la recherche.';
            $('students').replaceChildren(...students.map(row));
            $('table').hidden = !students.length;
            $('pages').hidden = pages < 2;
            $('page-info').textContent = 'Page ' + page + ' sur ' + pages;
        } catch (error) {
            if (current !== listRequest) return;
            $('queue-status').textContent = error.message;
        }
        $('refresh').disabled = false;
        $('previous').disabled = page <= 1;
        $('next').disabled = page >= pages;
    }
    async function turnPage(step) {
        await loadList(page + step);
        $('content').scrollTop = 0;
    }

    // ── One student ──
    const selected = () => /^#eleve\/([0-9a-f-]{36})$/i.exec(location.hash)?.[1] || '';
    function international(phone) {
        const digits = String(phone || '').replace(/\D/g, '').replace(/^00/, '');
        return digits.length === 8 ? '216' + digits : digits;
    }
    const messageFor = (student, offer) => ['Bonjour ' + (student.name || '').trim().split(/\s+/)[0] + ',', '',
        'Voici l’offre « ' + offer.title + ' » de Synta Academy : ' + priceOf(offer.price) + ' DT' + (offer.access_mode === 'monthly' ? ' par mois' : '') + '.',
        ...(offer.courses.length ? ['', 'Elle contient :', ...offer.courses.map(title => '• ' + title)] : []),
        '', 'Pour t’inscrire : ' + location.origin + '/app/offers'].join('\n');
    const whatsapp = (phone, text) => 'https://wa.me/' + phone + (text ? '?text=' + encodeURIComponent(text) : '');
    const external = (label, href) => el('a', { className: 'plain', textContent: label, href, target: '_blank', rel: 'noopener noreferrer' });

    async function copy(text) {
        try { await navigator.clipboard.writeText(text); toast('Offre copiée. Collez-la dans la conversation.'); }
        catch { toast('Copie impossible sur ce navigateur.', true); }
    }
    function offerCard(student, phone, offer) {
        return el('li', { className: offer.owned ? 'is-owned' : '' },
            el('header', {}, el('h4', { textContent: offer.title, dir: 'auto' }),
                el('span', { className: 'price' }, priceOf(offer.price) + ' DT', offer.access_mode === 'monthly' && el('small', { textContent: ' / mois' }))),
            offer.owned && el('div', {}, tag('Déjà achetée', 'owned')),
            offer.description && el('p', { textContent: offer.description, dir: 'auto' }),
            offer.courses.length > 0 && el('ul', {}, ...offer.courses.map(title => el('li', { textContent: title, dir: 'auto' }))),
            !offer.owned && el('div', { className: 'actions' },
                el('button', { type: 'button', className: 'plain', textContent: 'Copier l’offre', onclick: () => copy(messageFor(student, offer)) }),
                phone && external('Envoyer sur WhatsApp', whatsapp(phone, messageFor(student, offer)))));
    }
    function noteItem(note) {
        const plain = note.note === RESULTS[note.result];
        return el('li', {},
            note.result && el('div', {}, tag(RESULTS[note.result] + (note.callback_on ? ' le ' + dayOf(note.callback_on) : ''), note.result)),
            !plain && el('p', { textContent: note.note, dir: 'auto' }),
            el('footer', { textContent: (note.author || 'Synta Academy') + ', ' + momentOf(note.created_at) }));
    }
    function callForm(student) {
        const date = el('input', { type: 'date', name: 'callbackOn', min: today(), max: plus(180), value: plus(1) });
        const when = el('label', { hidden: true }, 'Rappeler le', date);
        const text = el('textarea', { name: 'note', rows: 3, maxLength: 2000, placeholder: 'Ex. : veut en parler à ses parents.' });
        const error = el('p', { className: 'error' });
        error.setAttribute('role', 'alert');
        const save = el('button', { type: 'submit', className: 'primary', textContent: 'Enregistrer la note' });
        const form = el('form', { className: 'call-form', noValidate: true },
            el('fieldset', {}, el('legend', { textContent: 'Résultat de l’appel' }),
                el('div', { className: 'results' }, ...Object.entries(RESULTS).map(([value, label]) =>
                    el('label', {}, el('input', { type: 'radio', name: 'result', value }), label)))),
            when, el('label', {}, 'Note', text), error, el('div', { className: 'actions' }, save));
        const result = () => form.querySelector('[name=result]:checked')?.value || null;
        form.addEventListener('input', () => { unsaved = Boolean(text.value.trim() || result()); when.hidden = result() !== 'callback'; });
        form.addEventListener('submit', async event => {
            event.preventDefault();
            error.textContent = '';
            save.disabled = true;
            try {
                await request('/' + student.id + '/notes', { note: text.value, result: result(), ...(result() === 'callback' && { callbackOn: date.value }) });
                unsaved = false;
                toast('Note enregistrée.');
                await Promise.all([loadSheet(true), loadList(page)]);
            } catch (problem) { error.textContent = problem.message; save.disabled = false; }
        });
        return form;
    }
    const backButton = () => el('button', { type: 'button', className: 'plain back', onclick: () => { location.hash = ''; } }, icon('arrow-left'), 'Retour à la liste');
    function renderSheet({ student, offers, notes }) {
        const phone = international(student.phone);
        $('sheet').replaceChildren(backButton(),
            el('header', { className: 'who' },
                el('div', {}, el('h2', { textContent: student.name || 'Étudiant', dir: 'auto' }),
                    el('p', { textContent: levelOf(student) }),
                    el('p', { className: 'number', textContent: student.phone || 'Pas de numéro' }),
                    el('p', { textContent: student.email }),
                    el('p', { textContent: 'Inscription : ' + dateOf(student.created_at) + '. Dernière visite : ' + dateOf(student.last_active_at) + '.' })),
                phone && el('div', { className: 'actions' }, el('a', { className: 'plain launch', textContent: 'Appeler', href: 'tel:+' + phone }), external('WhatsApp', whatsapp(phone)))),
            el('div', { className: 'work' },
                el('section', {}, el('h3', { textContent: 'Offres pour sa classe' }),
                    offers.length ? el('ul', { className: 'offers' }, ...offers.map(offer => offerCard(student, phone, offer)))
                        : el('p', { className: 'note', textContent: 'Aucune offre en vente pour cette classe en ce moment.' })),
                el('section', {}, el('h3', { textContent: 'Noter l’appel' }), callForm(student),
                    el('h3', { textContent: 'Notes précédentes' }),
                    notes.length ? el('ul', { className: 'notes' }, ...notes.map(noteItem))
                        : el('p', { className: 'note', textContent: 'Aucune note. Vous serez la première personne à l’appeler.' }))));
    }
    async function loadSheet(keepPlace = false) {
        const id = selected(), current = ++sheetRequest;
        document.body.classList.toggle('has-student', Boolean(id));
        if (shown && !id) $('content').scrollTop = listScroll;
        shown = id;
        if (!id) return $('sheet').replaceChildren();
        if (!keepPlace) $('sheet').replaceChildren(el('p', { className: 'sheet-empty', textContent: 'Chargement…' }));
        try {
            const data = await request('/' + id);
            if (current !== sheetRequest) return;
            renderSheet(data);
            if (!keepPlace) { $('content').scrollTop = 0; $('sheet').focus({ preventScroll: true }); }
        } catch (error) {
            if (current !== sheetRequest) return;
            $('sheet').replaceChildren(backButton(),
                el('p', { className: 'sheet-empty', textContent: error.message }));
        }
    }

    window.addEventListener('hashchange', () => {
        if (selected() === shown) return;
        if (unsaved && !confirm('Votre note n’est pas enregistrée. Quitter cet étudiant ?')) {
            location.hash = shown ? 'eleve/' + shown : '';
            return;
        }
        unsaved = false;
        if (!shown) listScroll = $('content').scrollTop;
        loadSheet();
    });
    window.addEventListener('beforeunload', event => { if (unsaved) event.preventDefault(); });

    const options = (first, entries) => [el('option', { value: '', textContent: first }), ...entries.map(([value, textContent]) => el('option', { value, textContent }))];
    $('class-filter').append(...options('Toutes les classes', mine.map(key => [key, CLASSES[key]])));
    $('class-filter').hidden = mine.length < 2;
    $('branch-filter').append(...options('Toutes les sections', Object.entries(BRANCHES)));
    for (const key of ['class', 'branch', 'offer']) $(key + '-filter').addEventListener('change', event => { filters[key] = event.target.value; loadList(); });
    for (const link of document.querySelectorAll('[data-status]')) link.addEventListener('click', event => {
        event.preventDefault();
        if (unsaved && !confirm('Votre note n’est pas enregistrée. Quitter cet étudiant ?')) return;
        unsaved = false;
        filters.status = link.dataset.status;
        for (const other of document.querySelectorAll('[data-status]')) {
            other.classList.toggle('active', other === link);
            if (other === link) other.setAttribute('aria-current', 'page'); else other.removeAttribute('aria-current');
        }
        $('context').textContent = link.querySelector('.nav-text').textContent;
        listScroll = 0;
        if (selected()) location.hash = '';
        $('content').scrollTop = 0;
        setMenu(false);
        loadList();
    });

    // ── Menu on phones and account menu ── same behaviour as the admin dashboard
    function setMenu(open) {
        for (const id of ['sidebar', 'menu-toggle', 'menu-overlay']) $(id).classList.toggle('active', open);
        $('menu-toggle').setAttribute('aria-expanded', String(open));
    }
    function setProfile(open) {
        $('profile-menu').classList.toggle('active', open);
        $('profile-toggle').setAttribute('aria-expanded', String(open));
    }
    $('menu-toggle').addEventListener('click', () => setMenu(!$('sidebar').classList.contains('active')));
    $('menu-overlay').addEventListener('click', () => setMenu(false));
    $('profile-toggle').addEventListener('click', () => setProfile(!$('profile-menu').classList.contains('active')));
    document.addEventListener('click', event => { if (!event.target.closest('.profile-dropdown')) setProfile(false); });
    document.addEventListener('keydown', event => { if (event.key === 'Escape') { setMenu(false); setProfile(false); } });
    let typing;
    $('search').addEventListener('input', event => { clearTimeout(typing); typing = setTimeout(() => { filters.search = event.target.value.trim(); loadList(); }, 300); });
    $('search-form').addEventListener('submit', event => event.preventDefault());
    $('previous').addEventListener('click', () => turnPage(-1));
    $('next').addEventListener('click', () => turnPage(1));
    $('refresh').addEventListener('click', () => loadList(page));
    $('sign-out').addEventListener('click', async () => {
        const response = await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => null);
        if (response?.ok) location.href = '/admin/login.html'; else toast('Déconnexion impossible. Réessayez.', true);
    });

    loadList();
    if (selected()) loadSheet();
})();
