// Class / formation of a course, for admin pickers (same rule as the live sessions page):
// its own « Public cible » when classified (« Bac Info + 3ème Sciences » or a formation);
// otherwise the classes targeted by the offers that include it.
window.CourseLabels = (() => {
    const CLASS_LABELS = { bac: 'Bac', '3eme': '3ème', '2eme': '2ème', '1ere': '1ère', other: 'Autre', faculty: 'Faculté' };
    const CLASS_ORDER = ['bac', '3eme', '2eme', '1ere', 'other'];
    const BRANCH_LABELS = { informatique: 'Info', mathematiques: 'Math', sciences: 'Sciences', technique: 'Technique', economie: 'Éco', lettres: 'Lettres', other: 'Autre' };
    const normalize = values => [...new Set((values || []).map(value => String(value).trim().toLowerCase()).filter(Boolean))];
    const rank = value => { const index = CLASS_ORDER.indexOf(value); return index === -1 ? CLASS_ORDER.length : index; };

    /**
     * @param course  row of GET /api/admin/courses (audience_type, audiences, offers_ids)
     * @param offers  rows of GET /api/admin/offers (target_classes, target_branches)
     * @returns {{ kind: 'course'|'formation', classText: string, rank: number }}
     *   kind 'course' with an empty classText = not classified and no class found in its offers.
     */
    function describe(course, offers) {
        if (course.audience_type === 'faculty') return { kind: 'course', classText: 'Faculté · ' + course.faculty_labels.join(', '), rank: CLASS_ORDER.length };
        if (course.audience_type === 'general') return { kind: 'formation', classText: '', rank: CLASS_ORDER.length + 1 };
        if (course.audience_type === 'academic') {
            const levels = [...(course.audiences || [])].sort((a, b) => rank(a.class) - rank(b.class));
            const text = [...new Set(levels.map(level => [CLASS_LABELS[level.class] || level.class,
                level.branch ? BRANCH_LABELS[level.branch] || level.branch : ''].filter(Boolean).join(' ')))].join(' + ');
            return { kind: 'course', classText: text, rank: levels.length ? rank(levels[0].class) : CLASS_ORDER.length };
        }
        const linked = offers.filter(offer => (course.offers_ids || []).map(String).includes(String(offer.id)));
        const anyClass = !linked.length || linked.some(offer => !normalize(offer.target_classes).length);
        const classes = anyClass ? [] : [...new Set(linked.flatMap(offer => normalize(offer.target_classes)))].sort((a, b) => rank(a) - rank(b));
        if (!classes.length) return { kind: 'formation', classText: '', rank: CLASS_ORDER.length + 1, unclassified: true };
        const branches = linked.some(offer => !normalize(offer.target_branches).length)
            ? [] : [...new Set(linked.flatMap(offer => offer.faculty_labels || normalize(offer.target_branches)))];
        const classText = classes.map(value => CLASS_LABELS[value] || value).join(' + ');
        const branchText = branches.map(value => BRANCH_LABELS[value] || value).join(' + ');
        return { kind: 'course', classText: branchText ? classText + ' · ' + branchText : classText, rank: rank(classes[0]) };
    }

    /** Courses ordered by class then title, each with its class and a full label: « Bac Info — Algorithme ». */
    function byClass(courses) {
        return courses.map(course => {
            const info = describe(course, []);
            const group = info.classText || (info.unclassified ? 'Classe à définir' : 'Formation');
            return { ...course, rank: info.rank, group, label: group + ' — ' + course.title };
        }).sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label, 'fr'));
    }

    return { describe, byClass };
})();
