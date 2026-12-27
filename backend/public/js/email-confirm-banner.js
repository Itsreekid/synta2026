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
            const data = await window.syntaSendEmailConfirmation();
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
// Shared by the banner and the pop-up. Signed-in account only.
window.syntaSendEmailConfirmation = async function () {
    const response = await fetch('/api/auth/verification/reminder', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}',
    });
    if (response.status === 429) throw new Error('Trop de demandes, réessaie plus tard.');
    if (!response.ok) throw new Error('Envoi impossible, réessaie plus tard.');
    try { sessionStorage.setItem('synta:email-confirm-sent', String(Date.now())); } catch {}
    return response.json().catch(() => ({}));
};
// « Confirme ton e-mail » pop-up, opened when the student wants to join a live: one thing to do per screen (send the
// link, open the mailbox, join). It moves on by itself once the address is confirmed, even from another device.
// Returns false when there is nothing to confirm on this page, so the caller opens the live as usual. The server checks
// the address again on every join.
window.syntaConfirmEmailToJoin = function (joinPath) {
    const template = document.getElementById('email-confirm-dialog-template');
    if (!template || !/^\/api\/live\/[0-9a-f-]{36}\/join$/i.test(joinPath)) return false;
    document.getElementById('email-confirm-dialog')?.remove();
    document.body.append(template.content.cloneNode(true));
    const dialog = document.getElementById('email-confirm-dialog');
    const part = name => dialog.querySelector('[data-confirm-' + name + ']');
    const feedback = part('feedback');
    const show = (screen, title) => {
        for (const item of dialog.querySelectorAll('[data-confirm-screen]')) item.hidden = item.dataset.confirmScreen !== screen;
        part('title').textContent = title;
        feedback.textContent = '';
        if (dialog.open) part('title').focus();
    };
    const domain = dialog.dataset.email.split('@').pop().toLowerCase();
    const mailbox = [
        [/^(gmail|googlemail)\.com$/, 'Ouvrir Gmail', 'https://mail.google.com/'],
        [/^(hotmail|outlook|live|msn)\./, 'Ouvrir Outlook', 'https://outlook.live.com/mail/'],
        [/^(yahoo|ymail)\./, 'Ouvrir Yahoo Mail', 'https://mail.yahoo.com/'],
    ].find(([pattern]) => pattern.test(domain));
    if (mailbox) {
        part('mailbox').textContent = mailbox[1];
        part('mailbox').href = mailbox[2];
        part('mailbox').hidden = false;
    }
    const showMailbox = () => show('mailbox', 'Regarde ta boîte mail');
    let done = false, checking = false;
    const confirmed = () => {
        done = true;
        clearInterval(timer);
        part('join').href = joinPath;
        part('icon').className = 'fas fa-check';
        dialog.classList.add('is-confirmed');
        show('join', 'C’est bon, e-mail confirmé !');
        // This page was rendered before the confirmation: nothing left to ask on it.
        for (const id of ['email-confirm-banner', 'email-confirm-banner-template', 'email-confirm-dialog-template']) document.getElementById(id)?.remove();
    };
    const verify = async () => {
        if (done || checking || document.visibilityState !== 'visible') return;
        checking = true;
        try {
            const response = await fetch('/api/auth/verification/status', { credentials: 'same-origin', cache: 'no-store' });
            if (response.ok && (await response.json()).emailVerified && dialog.isConnected) confirmed();
        } catch { /* offline: the next check tries again */ } finally { checking = false; }
    };
    const sendLink = async (button, sent) => {
        button.disabled = true;
        feedback.textContent = 'Envoi…';
        try {
            if ((await window.syntaSendEmailConfirmation()).alreadyVerified) return confirmed();
            if (!done) sent();
        } catch (error) {
            feedback.textContent = navigator.onLine === false ? 'Pas de connexion internet.' : error.message;
            button.disabled = false;
        }
    };
    part('send').addEventListener('click', event => sendLink(event.currentTarget, showMailbox));
    part('resend').addEventListener('click', event => {
        const button = event.currentTarget;
        sendLink(button, () => {
            feedback.textContent = 'E-mail renvoyé. Ouvre le plus récent.';
            setTimeout(() => { button.disabled = false; }, 30000);
        });
    });
    part('join').addEventListener('click', () => dialog.close());
    part('close').addEventListener('click', () => dialog.close());
    const timer = setInterval(verify, 5000);
    window.addEventListener('focus', verify);
    document.addEventListener('visibilitychange', verify);
    dialog.addEventListener('close', () => {
        clearInterval(timer);
        window.removeEventListener('focus', verify);
        document.removeEventListener('visibilitychange', verify);
        dialog.remove();
        document.dispatchEvent(new Event('synta:popup-available'));
    });
    // A link sent less than an hour ago is still good: straight to the mailbox steps.
    let sentAt = 0;
    try { sentAt = Number(sessionStorage.getItem('synta:email-confirm-sent')) || 0; } catch {}
    if (Date.now() - sentAt < 3600000) showMailbox();
    dialog.showModal();
    part('title').focus();
    verify();
    return true;
};
// A join link opened directly (e-mail, dashboard) comes back as /app/calendar?confirm-email=<session id>.
window.syntaOpenEmailConfirmFromUrl = function () {
    const url = new URL(location.href), id = url.searchParams.get('confirm-email');
    if (!id) return;
    url.searchParams.delete('confirm-email');
    history.replaceState(history.state, '', url.pathname + url.search + url.hash);
    window.syntaConfirmEmailToJoin('/api/live/' + id + '/join');
};
for (const name of ['DOMContentLoaded', 'turbo:load']) document.addEventListener(name, () => {
    window.syntaMountEmailConfirmBanner();
    window.syntaOpenEmailConfirmFromUrl();
});
// Never keep an open pop-up in Turbo's page snapshot.
document.addEventListener('turbo:before-cache', () => document.getElementById('email-confirm-dialog')?.close());
