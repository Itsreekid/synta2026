window.createFacultyPicker = function () {
    const facultyList = document.getElementById('faculty-list');
    const facultySearch = document.getElementById('faculty-search');
    const selectedPrograms = () => [...facultyList.querySelectorAll('input:checked')].map(box => box.value);
    function filterPrograms() {
        const normalize = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
        const words = normalize(facultySearch.value.trim()).split(/\s+/);
        let visible = 0;
        for (const section of facultyList.children) {
            let matches = 0;
            for (const label of section.querySelectorAll('label')) {
                label.hidden = !words.every(word => normalize(label.textContent).includes(word));
                if (!label.hidden) matches++;
            }
            section.hidden = matches === 0;
            visible += matches;
        }
        document.getElementById('faculty-count').textContent = !facultyList.children.length
            ? 'Catalogue indisponible. Actualisez la page.'
            : (visible ? '' : 'Aucun résultat. ') + 'Sélection : ' + selectedPrograms().length;
    }
    function fill(facultyPrograms, selectedCodes) {
        facultySearch.value = '';
        facultyList.replaceChildren();
        const groups = new Map();
        for (const program of facultyPrograms) {
            const value = program.code;
            const selected = selectedCodes.includes(value);
            if (!program.active && !selected) continue;
            if (!groups.has(program.category)) {
                const group = document.createElement('section');
                const heading = document.createElement('h4');
                heading.textContent = program.category;
                group.append(heading);
                facultyList.append(group);
                groups.set(program.category, group);
            }
            const label = document.createElement('label');
            const box = document.createElement('input');
            box.type = 'checkbox';
            box.value = value;
            box.checked = Boolean(selected);
            const common = facultyPrograms.some(p => p.degree === program.degree && p.track);
            label.append(box, [program.degree, program.track || (common ? 'Tronc commun' : ''), program.active ? '' : 'Archivée'].filter(Boolean).join(' — '));
            groups.get(program.category).append(label);
        }
        filterPrograms();
    }
    facultySearch.addEventListener('input', filterPrograms);
    facultySearch.addEventListener('keydown', event => { if (event.key === 'Enter') event.preventDefault(); });
    facultyList.addEventListener('change', filterPrograms);
    return { fill, selectedPrograms, filterPrograms, facultyList, facultySearch };
};
