// =====================================================
// Avatar categories — shared by the admin « Gestion des avatars » page and the student avatar picker.
// Categories are stored as stable identifiers (a-z, 0-9, hyphens: avatar_catalog.category); this file gives them
// their French display labels (accents included) and the suggested set. Any other identifier is shown humanized,
// so the owner can still create new categories freely.
// « legendes » is a locked category: its avatars default to « À débloquer » (not offered to students until an
// unlocking system exists) and to the « Légendaire » rarity.
// =====================================================
(function () {
    'use strict';
    if (window.SyntaAvatarCategories) return;
    var PRESETS = [
        { id: 'normal', label: 'Normal' },
        { id: 'espace', label: 'Espace' },
        { id: 'garcons', label: 'Garçons' },
        { id: 'filles', label: 'Filles' },
        { id: 'legendes', label: 'Légendes', locked: true },
    ];
    var LABELS = { general: 'Général' };
    PRESETS.forEach(function (preset) { LABELS[preset.id] = preset.label; });

    /** Display label for a stored identifier (known accents restored, otherwise « space-explorers » → « Space explorers »). */
    function label(id) {
        var value = String(id || '');
        if (LABELS[value]) return LABELS[value];
        var text = value.replace(/-/g, ' ');
        return text.charAt(0).toUpperCase() + text.slice(1);
    }

    /** Stable identifier for a typed name (« Garçons » → garcons, « Space Explorers » → space-explorers). */
    function id(text) {
        return String(text || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
            .replace(/[\s_]+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '')
            .slice(0, 30).replace(/-$/, '');
    }

    function isLocked(value) {
        return PRESETS.some(function (preset) { return preset.id === value && preset.locked; });
    }

    window.SyntaAvatarCategories = { PRESETS: PRESETS, label: label, id: id, isLocked: isLocked };
})();
