// « Ton offre est terminée » pop-up on the student's home page, once a day during the 5 extra days of a monthly offer
// (GET /api/offers/renewal). Self-contained purchase entry: a store build can drop this file without touching the page.
(() => {
    const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Tunis' }).format(new Date());
    const seenKey = 'synta:offer-renewal:' + (window.__SYNTA_PROFILE__?.id || '');
    const seen = () => { try { return localStorage.getItem(seenKey) === today(); } catch { return false; } };
    const busy = () => document.querySelector('dialog[open], .xp-cel') || window.syntaLiveReminders?.hasPriority();

    function show(offer) {
        const pending = offer.receiptPending, last = offer.daysLeft === 1;
        const dialog = document.createElement('dialog');
        dialog.className = 'offer-renewal';
        dialog.setAttribute('aria-labelledby', 'offer-renewal-title');
        dialog.innerHTML = `
            <button type="button" class="offer-renewal__close" data-later aria-label="Fermer">×</button>
            <img src="/source/mini-bugi-dashboard.webp" alt="" width="112" height="112">
            <h2 id="offer-renewal-title" tabindex="-1"></h2>
            <p data-text></p>
            <div class="offer-renewal__days" aria-hidden="true"></div>
            <p class="offer-renewal__offer"><span dir="auto" data-offer></span><strong data-price></strong></p>
            <a class="offer-renewal__main" data-renew>Renouveler mon offre</a>
            <button type="button" class="offer-renewal__later" data-later></button>`;
        const part = name => dialog.querySelector('[data-' + name + ']');
        dialog.querySelector('h2').textContent = pending ? 'Paiement en cours de vérification' : last ? 'Dernier jour pour renouveler' : 'Ton offre est terminée';
        part('text').textContent = pending ? 'On a bien reçu ton reçu. Ton offre sera renouvelée dès qu’il est validé.'
            : last ? 'Tes cours et tes lives se ferment ce soir à minuit.'
                : `Tes cours et tes lives restent ouverts encore ${offer.daysLeft} jours, jusqu’au ${offer.lastDay}.`;
        const days = dialog.querySelector('.offer-renewal__days');
        for (let index = 0; index < offer.totalDays; index += 1) {
            const mark = document.createElement('i');
            if (index < offer.totalDays - offer.daysLeft) mark.className = 'is-past';
            days.append(mark);
        }
        part('offer').textContent = offer.title;
        part('price').textContent = Number(offer.price).toLocaleString('fr-FR', { minimumFractionDigits: Number(offer.price) % 1 ? 2 : 0, maximumFractionDigits: 2 }) + ' DT';
        part('renew').href = offer.link;
        const later = dialog.querySelector('.offer-renewal__later');
        later.textContent = pending ? 'D’accord' : 'Plus tard';
        if (pending) {
            days.hidden = part('price').hidden = part('renew').hidden = true;
            later.className = 'offer-renewal__main';
        }
        for (const button of dialog.querySelectorAll('button[data-later]')) button.addEventListener('click', () => dialog.close());
        dialog.addEventListener('close', () => { dialog.remove(); document.dispatchEvent(new Event('synta:popup-available')); });
        document.addEventListener('turbo:before-cache', () => dialog.remove(), { once: true });
        document.body.append(dialog);
        dialog.showModal();
        dialog.querySelector('h2').focus();
        try { localStorage.setItem(seenKey, today()); } catch {}
    }

    async function start() {
        const query = new URLSearchParams(location.search);
        if (seen() || query.has('watch') || query.has('reservedSession')) return;
        try {
            const response = await fetch('/api/offers/renewal', { credentials: 'same-origin', cache: 'no-store' });
            const { renewal } = response.ok ? await response.json() : {};
            // Another pop-up (live, welcome, gift) comes first: this one then opens on the next visit.
            if (renewal) setTimeout(() => { if (!busy() && !seen() && document.querySelector('.student-home')) show(renewal); }, 1200);
        } catch { /* offline: next visit */ }
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
})();
