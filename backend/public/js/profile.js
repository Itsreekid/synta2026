// =====================================================
// /app/profile — personal information form, next session, progression, account & security.
// The form is pre-filled server-side (views/pages/profile/index.ejs); this file only adds behaviour.
// =====================================================

document.addEventListener('DOMContentLoaded', () => {
    setupSaveState();
    setupPasswordLink();
    loadNextSession();
    loadProgress();
});

const profileField = id => document.getElementById(id);
const saveButton = () => document.querySelector('.pf-page .save-btn');

// --- « Enregistrer les modifications »: enabled only when the name or phone changed ---------------
let savedValues = null;
function currentValues() {
    return { full_name: profileField('full-name')?.value.trim() || '', phone: profileField('phone')?.value.trim() || '' };
}
function refreshSaveState() {
    const button = saveButton();
    const hint = document.querySelector('[data-pf-save-hint]');
    if (!button || !savedValues) return;
    const now = currentValues();
    const changed = now.full_name !== savedValues.full_name || now.phone !== savedValues.phone;
    button.disabled = !changed;
    if (hint) hint.hidden = changed;
}
function setupSaveState() {
    savedValues = currentValues();
    ['full-name', 'phone'].forEach(id => profileField(id)?.addEventListener('input', refreshSaveState));
    // Enter in a field saves, like a form.
    ['full-name', 'phone'].forEach(id => profileField(id)?.addEventListener('keydown', event => {
        if (event.key === 'Enter' && !saveButton()?.disabled) { event.preventDefault(); saveProfile(); }
    }));
    refreshSaveState();
}

async function saveProfile() {
    const button = saveButton();
    const updates = currentValues();
    if (!updates.full_name) {
        showMessage('Le nom complet est requis.', 'error');
        profileField('full-name')?.focus();
        return;
    }
    if (!window.auth) {
        showMessage('Connexion indisponible. Recharge la page et réessaie.', 'error');
        return;
    }
    const label = button?.textContent;
    if (button) { button.disabled = true; button.textContent = 'Enregistrement…'; }
    try {
        const result = await window.auth.updateProfile(updates);
        if (result.success) {
            savedValues = updates;
            showMessage('Modifications enregistrées.', 'success');
            document.querySelectorAll('[data-pf-name]').forEach(node => { node.textContent = updates.full_name; });
            const initial = profileField('profile-initial');
            if (initial) initial.textContent = updates.full_name.charAt(0).toUpperCase();
        } else {
            showMessage(result.error && result.error !== 'Update failed' ? result.error : 'Les modifications n’ont pas pu être enregistrées. Réessaie.', 'error');
        }
    } catch {
        showMessage('Les modifications n’ont pas pu être enregistrées. Réessaie.', 'error');
    } finally {
        if (button) button.textContent = label || 'Enregistrer les modifications';
        refreshSaveState();
    }
}
window.saveProfile = saveProfile;

// --- « Changer mon mot de passe »: sends the reset link to the account's own address --------------
function setupPasswordLink() {
    const button = document.querySelector('[data-pf-password]');
    const status = document.querySelector('[data-pf-password-status]');
    if (!button || !status) return;
    button.addEventListener('click', async () => {
        const email = profileField('email')?.value.trim();
        if (!email) return;
        button.disabled = true;
        const label = button.textContent;
        button.textContent = 'Envoi…';
        try {
            const response = await fetch('/api/auth/forgot-password', {
                method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email })
            });
            const data = await response.json().catch(() => ({}));
            if (response.status === 429) throw new Error('Trop de demandes. Réessaie dans un moment.');
            if (!response.ok) throw new Error(data.error || 'Le lien n’a pas pu être envoyé. Réessaie.');
            status.textContent = `Lien envoyé à ${email}. Ouvre l’e-mail pour choisir ton nouveau mot de passe.`;
            status.classList.add('is-ok');
            button.textContent = 'Renvoyer le lien';
        } catch (error) {
            status.textContent = error.message;
            status.classList.remove('is-ok');
            button.textContent = label;
        } finally {
            button.disabled = false;
        }
    });
}

// --- Next live session ---------------------------------------------------------------------------
const TUNIS = 'Africa/Tunis';
const dayKey = date => new Intl.DateTimeFormat('en-CA', { timeZone: TUNIS }).format(date);
function relativeDay(date) {
    const today = new Date();
    const tomorrow = new Date(today.getTime() + 86400000);
    if (dayKey(date) === dayKey(today)) return 'Aujourd’hui';
    if (dayKey(date) === dayKey(tomorrow)) return 'Demain';
    const label = new Intl.DateTimeFormat('fr-FR', { timeZone: TUNIS, weekday: 'long', day: 'numeric', month: 'long' }).format(date);
    return label.charAt(0).toUpperCase() + label.slice(1);
}
const timeLabel = date => new Intl.DateTimeFormat('fr-FR', { timeZone: TUNIS, hour: '2-digit', minute: '2-digit' }).format(date);
const cleanTitle = title => String(title || 'Séance live').replace(/^\s*🔴?\s*LIVE\s*\|\s*/i, '').trim();

async function loadNextSession() {
    const card = document.querySelector('[data-pf-next]');
    if (!card) return;
    const label = card.querySelector('[data-pf-next-label]');
    const when = card.querySelector('[data-pf-next-when]');
    const title = card.querySelector('[data-pf-next-title]');
    try {
        const response = await fetch('/api/live/upcoming', { credentials: 'same-origin' });
        if (!response.ok) throw new Error();
        const sessions = await response.json();
        const now = Date.now();
        const next = (Array.isArray(sessions) ? sessions : [])
            .filter(s => s.status !== 'completed' && s.status !== 'cancelled')
            .map(s => {
                const start = Date.parse(s.scheduled_at);
                const end = Date.parse(s.ends_at) || start + (Number(s.duration_minutes) || 60) * 60000;
                return { s, start, end };
            })
            .filter(item => Number.isFinite(item.start) && item.end > now)
            .sort((a, b) => a.start - b.start)[0];
        if (!next) {
            card.classList.add('is-empty');
            when.textContent = 'Aucune séance prévue';
            title.textContent = 'Voir le calendrier';
            return;
        }
        const live = next.start <= now;
        card.classList.toggle('is-live', live);
        label.textContent = live ? 'En direct maintenant' : 'Prochaine séance';
        when.textContent = live ? `Depuis ${timeLabel(new Date(next.start))}` : `${relativeDay(new Date(next.start))} · ${timeLabel(new Date(next.start))}`;
        title.textContent = cleanTitle(next.s.title);
        card.setAttribute('aria-label', `${label.textContent} : ${when.textContent}, ${title.textContent}. Ouvrir le calendrier`);
    } catch {
        when.textContent = 'Calendrier des séances';
        title.textContent = 'Voir mes prochaines séances';
    }
}

// --- Progression ---------------------------------------------------------------------------------
async function loadProgress() {
    const box = document.querySelector('[data-pf-progress]');
    if (!box) return;
    try {
        const response = await fetch('/api/user/stats', { credentials: 'same-origin' });
        if (!response.ok) throw new Error();
        const stats = await response.json();
        const lessons = Number(stats.totalCompletedLessons) || 0;
        const done = Number(stats.completedCourses) || 0;
        const active = Number(stats.activeCourses) || 0;
        const average = Math.max(0, Math.min(100, Number(stats.overallProgress) || 0));
        box.querySelector('[data-pf-lessons]').textContent = lessons;
        box.querySelector('[data-pf-lessons-label]').textContent = lessons === 1 ? 'leçon terminée' : 'leçons terminées';
        const bar = box.querySelector('[data-pf-bar]');
        bar.setAttribute('aria-valuenow', String(average));
        bar.querySelector('span').style.width = average + '%';
        const parts = [`${average} % en moyenne`];
        if (done) parts.push(done === 1 ? '1 cours terminé' : `${done} cours terminés`);
        if (active) parts.push(active === 1 ? '1 en cours' : `${active} en cours`);
        box.querySelector('[data-pf-progress-text]').textContent = lessons || done ? parts.join(' · ') : 'Termine ta première leçon pour voir ta progression ici.';
    } catch {
        box.querySelector('[data-pf-progress-text]').textContent = 'Progression indisponible pour le moment.';
        box.querySelector('[data-pf-bar]').hidden = true;
    }
}

// --- Messages (same palette as the wallet toasts) -------------------------------------------------
function showMessage(message, type = 'info') {
    document.querySelectorAll('.profile-message').forEach(node => node.remove());
    const node = document.createElement('div');
    node.className = `profile-message is-${type}`;
    node.setAttribute('role', type === 'error' ? 'alert' : 'status');
    node.textContent = message;
    document.body.appendChild(node);
    setTimeout(() => node.remove(), 5000);
}
