(() => {
    const list = document.getElementById('offer-purchases-list');
    if (!list) return;
    const status = document.getElementById('offer-purchases-status');
    const more = document.getElementById('offer-purchases-more');
    const labels = {
        timed_wallet_completed: 'Accès actif', timed_admin_authorized: 'Accès actif',
        wallet_completed: 'Accès actif', admin_authorized: 'Accès actif', scheduled_offer: 'Accès actif',
        pending: 'En attente', refunded: 'Remboursé', cancelled: 'Annulé', expired: 'Expiré'
    };
    let cursor = null;

    const cents = value => Math.round(Number(value || 0) * 100);
    const dt = value => (value / 100).toFixed(2) + ' DT';
    const dayMs = 86400000;
    const dayFormat = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
    const tunisDay = date => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Tunis' }).format(date);
    const showDay = value => dayFormat.format(new Date(value + 'T00:00:00Z'));
    const daysUntil = value => Math.round((Date.parse(value + 'T00:00:00Z') - Date.parse(tunisDay(new Date()) + 'T00:00:00Z')) / dayMs);
    // Balance shown at the top of the page; NaN when it cannot be read, and the server then decides.
    const walletBalance = () => Math.round(Number((document.getElementById('wallet-balance-value')?.textContent || 'x').replace(/\s/g, '').replace(',', '.')) * 100);

    function el(tag, className, ...children) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        node.append(...children);
        return node;
    }

    // Badge: green = access open, amber = waiting, red = money or access lost, grey = over.
    function badge(purchase) {
        if (purchase.revoked_at) return ['Accès retiré', 'is-danger'];
        if (purchase.payment_reversed_at) return ['Premier paiement annulé', 'is-danger'];
        if (purchase.expires_at && new Date(purchase.expires_at) <= new Date()) return ['Accès terminé', ''];
        const tone = ['refunded', 'cancelled'].includes(purchase.status) ? 'is-danger'
            : purchase.status === 'pending' ? 'is-warn' : purchase.status === 'expired' ? '' : 'is-ok';
        return [labels[purchase.status] ?? purchase.status, tone];
    }

    function dueText(date) {
        if (!date) return ['Sans date limite', false];
        const left = daysUntil(date);
        if (left < 0) return ['En retard, à payer depuis le ' + showDay(date), true];
        if (left === 0) return ['À payer aujourd’hui', false];
        return ['Avant le ' + showDay(date) + (left <= 30 ? left === 1 ? ' (demain)' : ' (dans ' + left + ' jours)' : ''), false];
    }

    // How much is paid, as one bar cut into the real installments.
    function progress(total, remaining, rows) {
        const bar = el('div', 'offer-progress-bar');
        bar.setAttribute('role', 'img');
        bar.setAttribute('aria-label', dt(total - remaining) + ' payés sur ' + dt(total));
        for (const row of rows.length ? rows : [{ amount: total / 100, remaining: remaining / 100 }]) {
            const amount = cents(row.amount);
            const fill = el('span');
            fill.style.width = (amount - cents(row.remaining)) / amount * 100 + '%';
            const part = el('span', 'offer-progress-part', fill);
            part.style.flexGrow = amount;
            bar.append(part);
        }
        return el('div', 'offer-progress',
            el('p', 'offer-progress-left', remaining ? 'Il te reste ' : '', el('strong', '', remaining ? dt(remaining) : 'Tout est payé')),
            bar, el('p', 'offer-progress-paid', dt(total - remaining) + ' payés sur ' + dt(total)));
    }

    function steps(rows, next) {
        const list = el('ol', 'offer-tranches');
        list.setAttribute('aria-label', 'Tranches');
        for (const row of rows) {
            const paid = !cents(row.remaining);
            const partial = !paid && cents(row.remaining) < cents(row.amount);
            const [due, late] = dueText(row.dueDate);
            const mark = el('span', 'offer-step-mark', paid ? '✓' : String(row.position));
            mark.setAttribute('aria-hidden', 'true');
            const item = el('li', paid ? 'is-paid' : late ? 'is-late' : row === next ? 'is-next' : '', mark,
                el('span', 'offer-step-text', el('strong', '', 'Tranche ' + row.position),
                    el('small', '', paid ? 'Payée' : (partial ? 'Reste ' + dt(cents(row.remaining)) + '. ' : '') + due)),
                el('span', 'offer-step-amount', dt(cents(row.amount))));
            list.append(item);
        }
        return list;
    }

    function payArea(purchase, next) {
        const amount = cents(next.remaining);
        const requestId = crypto.randomUUID();
        const area = el('div', 'offer-pay');
        const button = el('button', 'offer-pay-button');
        button.type = 'button';
        const hint = el('p', 'offer-pay-hint');
        const missing = amount - walletBalance();
        button.textContent = missing > 0 ? 'Ajouter ' + dt(missing) : 'Payer la tranche ' + next.position + ' · ' + dt(amount);
        hint.textContent = missing > 0 ? 'Il te manque ' + dt(missing) + ' pour payer la tranche ' + next.position + '. Une fois ton reçu validé, reviens la payer ici.' : '';

        const cancel = el('button', 'offer-pay-cancel', 'Annuler');
        cancel.type = 'button';
        const confirmPay = el('button', 'offer-pay-button', 'Confirmer');
        confirmPay.type = 'button';
        confirmPay.dataset.confirmPay = '';
        const after = walletBalance() - amount;
        const question = el('p', '', el('strong', '', 'Payer ' + dt(amount) + ' avec ton portefeuille ?'),
            Number.isFinite(after) ? ' Il y restera ' + dt(after) + '.' : '');
        const error = el('p', 'offer-pay-error');
        error.setAttribute('role', 'alert');
        const panel = el('div', 'offer-pay-confirm', question, error, el('div', 'offer-pay-actions', cancel, confirmPay));
        panel.hidden = true;

        button.addEventListener('click', () => {
            if (missing > 0 && window.showAddTransactionPopup) {
                window.showAddTransactionPopup(button);
                const field = document.getElementById('transaction-amount');
                if (field) field.value = (missing / 100).toFixed(2);
                return;
            }
            button.hidden = true;
            panel.hidden = false;
            confirmPay.focus();
        });
        cancel.addEventListener('click', () => {
            panel.hidden = true;
            error.textContent = '';
            button.hidden = false;
            button.focus();
        });
        confirmPay.addEventListener('click', async () => {
            confirmPay.disabled = cancel.disabled = true;
            confirmPay.textContent = 'Paiement…';
            error.textContent = '';
            try {
                const response = await fetch('/api/purchase/offer-installments/' + encodeURIComponent(purchase.arrangement_id) + '/pay', {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ amount: next.remaining, position: next.position, requestId })
                });
                const data = await response.json().catch(() => ({}));
                if (!response.ok) throw new Error(data.error || 'Paiement indisponible. Réessaie dans un instant.');
                window.location.reload();
            } catch (problem) {
                error.textContent = problem instanceof TypeError ? 'Connexion interrompue. Réessaie : tu ne seras pas débité deux fois.' : problem.message;
                confirmPay.disabled = cancel.disabled = false;
                confirmPay.textContent = 'Confirmer';
            }
        });
        area.append(button, hint, panel);
        return area;
    }

    function purchaseCard(purchase) {
        const [label, tone] = badge(purchase);
        const title = el('h3', 'offer-purchase-title', purchase.title);
        title.dir = 'auto';
        // Access ends at midnight: show the last day the student can really use.
        const access = purchase.expires_at ? 'Accès jusqu’au ' + showDay(tunisDay(new Date(Date.parse(purchase.expires_at) - 1))) + ' inclus' : 'Accès sans date de fin';
        const item = el('li', 'offer-purchase',
            el('div', 'offer-purchase-top', title, el('span', ('offer-status ' + tone).trim(), label)));
        const rows = purchase.schedule || [];
        const total = cents(purchase.installment_total);
        const remaining = cents(purchase.installment_remaining);
        const credit = cents(purchase.upgrade_credit);
        const details = [!total && 'Prix payé : ' + dt(cents(purchase.amount)), credit && 'Dont ' + dt(credit) + ' de crédit de ton ancienne offre',
            !purchase.revoked_at && access].filter(Boolean);

        if (total) item.append(progress(total, remaining, rows));
        const next = rows.find(row => cents(row.remaining));
        if (rows.length > 1 && next) item.append(steps(rows, next));
        if (remaining && !purchase.revoked_at) {
            if (purchase.arrangement_id && next) item.append(payArea(purchase, next));
            else item.append(el('p', 'offer-pay-hint', dueText(purchase.next_due_date)[0] + '. Pour payer le reste, contacte l’équipe Synta.'));
        }
        item.append(el('p', 'offer-purchase-meta', ...details.map(text => el('span', '', text))));
        return item;
    }

    async function load() {
        more.disabled = true;
        status.textContent = 'Chargement des achats…';
        try {
            const response = await fetch('/api/purchase/offer/history' + (cursor ? '?before=' + encodeURIComponent(cursor) : ''));
            if (!response.ok) throw new Error();
            const { purchases, next } = await response.json();
            for (const purchase of purchases) list.append(purchaseCard(purchase));
            cursor = next;
            more.textContent = 'Voir plus';
            more.hidden = !cursor;
            status.textContent = list.children.length ? '' : 'Aucun achat d’offre.';
            // Wallet page: a student who never bought an offer does not need an empty section.
            const section = list.closest('.wallet-offers');
            if (section) section.hidden = list.children.length === 0;
        } catch {
            status.textContent = 'Impossible de charger les achats.';
            more.textContent = 'Réessayer';
            more.hidden = false;
        } finally {
            more.disabled = false;
        }
    }
    more.addEventListener('click', load);
    load();
})();
