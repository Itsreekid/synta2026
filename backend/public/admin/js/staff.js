// Admin « Équipe » (pages/staff.html): employee accounts, their classes and their call results, through /api/admin/staff.
(() => {
    const $ = id => document.getElementById(id);
    const form = $('editor');
    const CLASSES = { bac: 'Bac', '3eme': '3ème', '2eme': '2ème', '1ere': '1ère', other: 'Autre', faculty: 'Faculté' };
    const RESULTS = { interested: 'Intéressé', callback: 'À rappeler', no_answer: 'Pas de réponse', not_interested: 'Pas intéressé' };
    let staff = [];
    let jobs = [];
    let editing = null; // the person being edited; null = a new one

    function el(tag, props = {}, ...children) {
        const element = Object.assign(document.createElement(tag), props);
        element.append(...children.filter(Boolean));
        return element;
    }
    async function request(method = 'GET', path = '', body) {
        const response = await fetch('/api/admin/staff' + path, { method, credentials: 'same-origin', cache: 'no-store',
            headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body && JSON.stringify(body) });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'Action impossible. Réessayez.');
        return data;
    }

    const figure = (label, value) => el('div', {}, el('dt', { textContent: label }), el('dd', { textContent: value }));
    function results(member) {
        const done = member.results;
        if (!done) return el('p', { className: 'note', textContent: 'Aucun appel noté ces 30 derniers jours.' });
        return el('div', {}, el('p', { className: 'note', textContent: 'Ces 30 derniers jours' }),
            el('dl', {}, figure('appels', done.calls), figure('aujourd’hui', done.today), figure('élèves appelés', done.students),
                figure('intéressés', done.interested), figure('à rappeler', done.callback), figure('sans réponse', done.no_answer),
                figure('pas intéressés', done.not_interested), figure('ont acheté après l’appel', done.buyers)));
    }
    function render(notes) {
        $('staff').replaceChildren(...staff.map(member => el('li', {},
            el('div', { className: 'person' },
                el('div', {}, el('h2', {}, member.name, !member.active && el('span', { className: 'state', textContent: 'Accès désactivé' })),
                    el('p', { className: 'note', textContent: member.email }),
                    el('p', { textContent: (jobs.find(job => job.id === member.job)?.label || member.job) + ' : '
                        + (member.classes.length ? member.classes.map(key => CLASSES[key]).join(', ') : 'toutes les classes') })),
                el('div', { className: 'actions' },
                    el('button', { type: 'button', textContent: 'Modifier', onclick: () => open(member) }),
                    el('button', { type: 'button', textContent: member.active ? 'Désactiver l’accès' : 'Réactiver l’accès', onclick: event => toggle(member, event.currentTarget) }),
                    el('button', { type: 'button', className: 'danger', textContent: 'Supprimer', onclick: event => remove(member, event.currentTarget) }))),
            results(member))));
        if (!staff.length) $('status').textContent = 'Aucun compte. Créez le premier avec « Ajouter une personne ».';
        $('recent').hidden = !notes.length;
        $('notes').replaceChildren(...notes.map(note => el('li', {},
            el('strong', { textContent: note.student, dir: 'auto' }),
            el('p', { textContent: note.note, dir: 'auto' }),
            el('span', { className: 'note', textContent: [note.author, note.result && RESULTS[note.result]
                + (note.callback_on ? ' le ' + new Date(note.callback_on + 'T12:00:00Z').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' }) : ''),
                new Date(note.created_at).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Tunis' })].filter(Boolean).join(', ') }))));
    }

    async function load() {
        const data = await request();
        ({ staff, jobs } = data);
        $('status').textContent = '';
        render(data.notes);
    }

    const boxes = () => [...$('classes').querySelectorAll('input')];
    function open(member) {
        editing = member;
        form.reset();
        $('error').textContent = '';
        $('editor-title').textContent = member ? 'Modifier ' + member.name : 'Nouveau compte';
        form.elements.name.value = member?.name || '';
        form.elements.email.value = member?.email || '';
        form.elements.email.disabled = Boolean(member);
        $('job').replaceChildren(...jobs.map(job => el('option', { value: job.id, textContent: job.label })));
        if (member) $('job').value = member.job;
        $('email-hint').textContent = member ? 'L’adresse ne se modifie pas.' : 'Elle sert à se connecter, sur la même page que vous.';
        $('password-label').textContent = member ? 'Nouveau mot de passe (facultatif)' : 'Mot de passe';
        $('password-hint').textContent = member ? 'S’il change, la personne est déconnectée partout.' : '8 caractères minimum. Transmettez-le à la personne.';
        $('classes').replaceChildren(...Object.entries(CLASSES).map(([value, label]) =>
            el('label', {}, el('input', { type: 'checkbox', value, checked: !member?.classes.length || member.classes.includes(value) }), label)));
        form.hidden = false;
        form.scrollIntoView({ block: 'start' });
        form.elements.name.focus();
    }

    async function change(trigger, method, path, body, message) {
        trigger.disabled = true;
        try {
            await request(method, path, body);
            if (editing && path.endsWith(editing.id)) form.hidden = true;
            await load();
            $('status').textContent = message;
        } catch (error) { $('status').textContent = error.message; trigger.disabled = false; }
    }
    function toggle(member, trigger) {
        if (member.active && !confirm('Désactiver l’accès de ' + member.name + ' ? Cette personne sera déconnectée tout de suite. Vous pourrez réactiver l’accès.')) return;
        change(trigger, 'PATCH', '/' + member.id, { active: !member.active }, member.active ? 'Accès désactivé.' : 'Accès réactivé.');
    }
    function remove(member, trigger) {
        if (!confirm('Supprimer définitivement le compte de ' + member.name + ' ? Ses notes restent, avec son nom.')) return;
        change(trigger, 'DELETE', '/' + member.id, undefined, 'Compte supprimé. Ses notes sont conservées.');
    }

    $('add').addEventListener('click', () => open(null));
    $('close').addEventListener('click', () => { form.hidden = true; });
    form.addEventListener('submit', async event => {
        event.preventDefault();
        const { name, email, password, job } = form.elements;
        const chosen = boxes().filter(input => input.checked).map(input => input.value);
        $('error').textContent = '';
        if (!chosen.length) { $('error').textContent = 'Choisissez au moins une classe.'; return; }
        // Every box ticked = every class, including students whose class is not filled in.
        const classes = chosen.length === boxes().length ? [] : chosen;
        $('save').disabled = true;
        try {
            if (editing) await request('PATCH', '/' + editing.id, { name: name.value, job: job.value, classes, ...(password.value && { password: password.value }) });
            else await request('POST', '', { name: name.value, email: email.value, password: password.value, job: job.value, classes });
            form.hidden = true;
            await load();
            $('status').textContent = editing ? 'Modifications enregistrées.' : 'Compte créé. Connexion sur ' + location.origin + '/admin/login.html';
        } catch (error) { $('error').textContent = error.message; }
        $('save').disabled = false;
    });

    load().catch(error => { $('status').textContent = error.message; $('add').hidden = true; });
})();
