// Exact pairs, not two independent lists that could accidentally widen access.
window.freeReplayPicker = (root, selected = []) => {
    const years = { '1ere':'1ère', '2eme':'2ème', '3eme':'3ème', bac:'Bac', other:'Autre' };
    const branches = { informatique:'Informatique', mathematiques:'Mathématiques', sciences:'Sciences',
        technique:'Technique', lettres:'Lettres', economie:'Économie', other:'Autre' };
    root.replaceChildren();
    for (const [year,label] of Object.entries(years)) {
        const group = document.createElement('details');
        const summary = document.createElement('summary');
        group.append(summary);
        const choices = document.createElement('div');
        choices.className = 'free-replay-choices';
        const update = () => {
            const count = choices.querySelectorAll('input:checked').length;
            summary.textContent = label + (count ? ' · ' + count + ' sélectionnée(s)' : '');
        };
        if (year === 'bac') {
            const shortcut = document.createElement('button');
            shortcut.type = 'button';
            shortcut.className = 'btn-secondary';
            shortcut.textContent = 'Bac scientifique';
            shortcut.onclick = () => {
                for (const input of choices.querySelectorAll('input')) {
                    input.checked = ['bac:mathematiques','bac:sciences','bac:technique'].includes(input.value);
                }
                update();
            };
            group.append(shortcut);
        }
        for (const [branch,name] of Object.entries(branches)) {
            const item = document.createElement('label');
            const input = document.createElement('input');
            input.type = 'checkbox';
            input.value = year + ':' + branch;
            input.checked = selected.includes(input.value);
            input.onchange = update;
            item.append(input,document.createTextNode(name));
            choices.append(item);
        }
        group.append(choices);
        root.append(group);
        update();
    }
    return () => [...root.querySelectorAll('input:checked')].map(input=>input.value);
};
