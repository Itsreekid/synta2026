// Admin « Enseignants » (pages/teachers.html): accounts and their courses, through /api/admin/teachers.
(() => {
    const $ = id => document.getElementById(id);
    const form = $('editor');
    let teachers = [];
    let courses = [];
    let editing = null; // the teacher being edited; null = a new one

    function el(tag, props = {}, ...children) {
        const element = Object.assign(document.createElement(tag), props);
        element.append(...children.filter(Boolean));
        return element;
    }
    async function request(method = 'GET', path = '', body) {
        const response = await fetch('/api/admin/teachers' + path, { method, credentials: 'same-origin', cache: 'no-store',
            headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body && JSON.stringify(body) });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'Action impossible. Réessayez.');
        return data;
    }

    function render() {
        $('teachers').replaceChildren(...teachers.map(teacher => {
            const names = courses.filter(course => teacher.course_ids.includes(course.id)).map(course => course.title);
            return el('li', {},
                el('div', {}, el('h2', {}, teacher.name, !teacher.active && el('span', { className: 'state', textContent: 'Accès désactivé' })),
                    el('p', { className: 'note', textContent: teacher.email }),
                    el('p', { textContent: names.length ? names.join(', ') : 'Aucun cours attribué' })),
                el('div', { className: 'actions' },
                    el('button', { type: 'button', textContent: 'Modifier', onclick: () => open(teacher) }),
                    el('button', { type: 'button', className: teacher.active ? 'danger' : '', textContent: teacher.active ? 'Désactiver l’accès' : 'Réactiver l’accès',
                        onclick: event => toggle(teacher, event.currentTarget) })));
        }));
        if (!teachers.length) $('status').textContent = 'Aucun enseignant. Créez le premier compte avec « Ajouter un enseignant ».';
    }

    async function load() {
        ({ teachers, courses } = await request());
        $('status').textContent = '';
        render();
    }

    function open(teacher) {
        editing = teacher;
        form.reset();
        $('error').textContent = '';
        $('editor-title').textContent = teacher ? 'Modifier ' + teacher.name : 'Nouvel enseignant';
        form.elements.name.value = teacher?.name || '';
        form.elements.email.value = teacher?.email || '';
        form.elements.email.disabled = Boolean(teacher);
        $('email-hint').textContent = teacher ? 'L’adresse ne se modifie pas.' : 'Elle sert à se connecter.';
        $('password-label').textContent = teacher ? 'Nouveau mot de passe (facultatif)' : 'Mot de passe';
        $('password-hint').textContent = teacher ? 'S’il change, l’enseignant est déconnecté partout.' : '8 caractères minimum. Transmettez-le à l’enseignant.';
        $('courses').replaceChildren(...courses.map(course => {
            const level = CourseLabels.describe(course, []).classText;
            return el('label', {}, el('input', { type: 'checkbox', value: course.id, checked: Boolean(teacher?.course_ids.includes(course.id)) }),
                el('span', {}, course.title, el('small', { textContent: [level, course.is_published ? '' : 'non publié'].filter(Boolean).join(', ') })));
        }));
        form.hidden = false;
        form.scrollIntoView({ block: 'start' });
        form.elements.name.focus();
    }

    async function toggle(teacher, trigger) {
        if (teacher.active && !confirm('Désactiver l’accès de ' + teacher.name + ' ? Ses cours et ses séances restent en place.')) return;
        trigger.disabled = true;
        try {
            await request('PATCH', '/' + teacher.id, { active: !teacher.active });
            await load();
        } catch (error) { $('status').textContent = error.message; trigger.disabled = false; }
    }

    $('course-search').addEventListener('input', event => {
        const plain = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        for (const label of $('courses').children) label.hidden = !plain(label.textContent).includes(plain(event.target.value));
    });
    $('add').addEventListener('click', () => open(null));
    $('close').addEventListener('click', () => { form.hidden = true; });
    form.addEventListener('submit', async event => {
        event.preventDefault();
        const { name, email, password } = form.elements;
        const courseIds = [...$('courses').querySelectorAll('input:checked')].map(input => input.value);
        $('error').textContent = '';
        $('save').disabled = true;
        try {
            if (editing) await request('PATCH', '/' + editing.id, { name: name.value, courseIds, ...(password.value && { password: password.value }) });
            else await request('POST', '', { name: name.value, email: email.value, password: password.value, courseIds });
            form.hidden = true;
            await load();
            $('status').textContent = editing ? 'Modifications enregistrées.' : 'Compte créé. L’enseignant se connecte sur la page de connexion habituelle.';
        } catch (error) { $('error').textContent = error.message; }
        $('save').disabled = false;
    });

    load().catch(error => { $('status').textContent = error.message; $('add').hidden = true; });
})();
