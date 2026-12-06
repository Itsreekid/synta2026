// « Confirme ton e-mail » banner for students who have not confirmed their address yet (owner decision 2026-12-06).
// The server renders <template id="email-confirm-banner-template"> only for those students; this script puts it at the
// top of the page content. « Renvoyer le lien » uses the signed-in account only (no e-mail or id in the request).
// Global functions only: this classic script may stay loaded across Turbo visits.
window.syntaMountEmailConfirmBanner = function () {
    const template = document.getElementById('email-confirm-banner-template');
    const main = document.getElementById('main-section');
    if (!template || !main || document.getElementById('email-confirm-banner')) return;
    // Code Pratique is a full-height workspace: no banner there (the gated actions are elsewhere).
    if (main.classList.contains('code-pratique-main')) return;
    try { if (sessionStorage.getItem('synta:email-confirm-hidden') === '1') return; } catch {}
    main.prepend(template.content.cloneNode(true));
    const banner = document.getElementById('email-confirm-banner');
    const send = banner.querySelector('[data-email-confirm-send]');
    const feedback = banner.querySelector('[data-email-confirm-feedback]');
    banner.querySelector('[data-email-confirm-close]').addEventListener('click', () => {
        try { sessionStorage.setItem('synta:email-confirm-hidden', '1'); } catch {}
        banner.remove();
    });
    send.addEventListener('click', async () => {
        if (send.disabled) return;
        send.disabled = true;
        feedback.textContent = 'Envoi…';
        try {
            const response = await fetch('/api/auth/verification/reminder', {
                method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}',
            });
            const data = await response.json().catch(() => ({}));
            if (response.status === 429) throw new Error('Trop de demandes, réessaie plus tard.');
            if (!response.ok) throw new Error('Envoi impossible, réessaie plus tard.');
            if (data.alreadyVerified) {
                feedback.textContent = 'E-mail déjà confirmé. Merci !';
                setTimeout(() => banner.remove(), 2500);
                return;
            }
            feedback.textContent = 'Vérifie aussi tes spams.';
            send.textContent = 'Envoyé';
        } catch (error) {
            feedback.textContent = error.message || 'Envoi impossible, réessaie plus tard.';
            send.disabled = false;
        }
    });
};
document.addEventListener('DOMContentLoaded', () => window.syntaMountEmailConfirmBanner());
document.addEventListener('turbo:load', () => window.syntaMountEmailConfirmBanner());
