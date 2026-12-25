(() => {
    async function request(url, body) {
        const response = await fetch(url, {
            credentials: 'include',
            ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
        });
        const result = await response.json().catch(() => null);
        if (!result) throw new Error('Le paiement est temporairement indisponible. Réessayez dans un instant.');
        if (!response.ok || result.success === false) throw Object.assign(new Error(result.error || 'Opération indisponible.'),{code:result.code});
        return result;
    }

    window.openScheduledOfferCheckout = async function (offer, adminStudentId = null, balance = null) {
        const root = adminStudentId ? '/api/admin/student/' + encodeURIComponent(adminStudentId) + '/offer-upgrade' : '/api/purchase/offer-upgrade';
        const dialog = document.createElement('dialog');
        dialog.className = 'offer-checkout-dialog';
        dialog.setAttribute('aria-labelledby', 'offer-checkout-title');
        dialog.innerHTML = `<form>
            <header class="offer-checkout-header">
                <div><p>Choisis ton paiement</p><h2 id="offer-checkout-title" dir="auto"></h2></div>
                <button type="button" data-close aria-label="Fermer">×</button>
            </header>
            <div class="offer-checkout-content">
                <div class="offer-checkout-options">
                    <label data-source-field hidden>Crédit d’une offre déjà payée
                        <select name="source"><option value="">Sans utiliser de crédit</option></select>
                    </label>
                    <label>Nombre de paiements <select name="count"></select></label>
                    <label data-initial-field hidden>Premier paiement convenu (DT)
                        <input name="initialAmount" type="number" inputmode="decimal" min="0.01" step="0.01" disabled>
                    </label>
                </div>
                <p class="offer-checkout-status" role="status"></p><div data-quote></div>
            </div>
            <footer class="offer-checkout-footer">
                <button type="button" data-reset hidden>Nouveau devis</button>
                <button type="submit">Afficher le devis</button>
            </footer>
        </form>`;
        document.body.appendChild(dialog);
        dialog.addEventListener('close', () => dialog.remove(), { once: true });
        const form = dialog.querySelector('form');
        const status = form.querySelector('[role=status]');
        const quoteArea = form.querySelector('[data-quote]');
        const submit = form.querySelector('[type=submit]');
        const refresh = form.querySelector('[data-reset]');
        form.querySelector('h2').textContent = offer.title;
        form.querySelector('[data-close]').onclick = () => dialog.close();
        for (let count = 1; count <= (adminStudentId ? 3 : offer.installment_max || 1); count++) {
            form.elements.count.add(new Option(count === 1 ? '1 paiement · intégral' : count + ' paiements', String(count)));
        }
        dialog.showModal();
        let currentQuote;
        const needsDeposit = () => !adminStudentId && balance != null && Number(currentQuote.dueNow) > Number(balance);
        function reset() {
            currentQuote = null;
            quoteArea.replaceChildren();
            submit.textContent = 'Afficher le devis';
            refresh.hidden = true;
            status.textContent = '';
        }
        refresh.onclick = reset;
        form.elements.source.onchange = reset;
        form.elements.count.onchange = reset;
        if (adminStudentId) {
            // The admin may agree any first payment; an empty field keeps the offer's normal amount.
            const initial = form.elements.initialAmount;
            form.querySelector('[data-initial-field]').hidden = false;
            initial.disabled = false;
            initial.max = offer.fixed_price;
            initial.placeholder = Number(offer.minimum_initial_payment) > 0
                ? 'Minimum habituel : ' + offer.minimum_initial_payment : 'Montant habituel de l’offre';
            initial.oninput = () => {
                reset();
                const count = form.elements.count;
                if (count.value === '1' && Number(initial.value) > 0 && Number(initial.value) < Number(offer.fixed_price) &&
                    !count.options[1].disabled) count.value = '2';
            };
        }
        form.onsubmit = async event => {
            event.preventDefault();
            if (submit.disabled) return;
            submit.disabled = true;
            refresh.disabled = true;
            status.textContent = '';
            form.elements.source.disabled = true;
            form.elements.count.disabled = true;
            try {
                if (currentQuote && needsDeposit()) {
                    dialog.close();
                    await openDepositDialog(offer, balance, currentQuote.dueNow, currentQuote, form.elements.acceptDebt?.checked === true);
                    return;
                }
                if (currentQuote) {
                    await request(root + '/confirm', {
                        quote: currentQuote.quote, requestId: currentQuote.requestId,
                        acceptSourceDebt: form.elements.acceptDebt?.checked === true,
                        ...(adminStudentId && Number(currentQuote.dueNow) > 0 && (form.elements.paidWith.value === 'wallet'
                            ? { source: 'wallet' }
                            : { source: 'external', externalConfirmed: form.elements.verified.checked,
                                paidOn: form.elements.paidOn.value, receiptReference: form.elements.receipt.value }))
                    });
                    dialog.close();
                    if (adminStudentId) await window.openStudentDetailsModal(adminStudentId, 'Offre ajoutée. L’élève y a accès.');
                    else window.location.href = '/app/paiement';
                    return;
                }
                currentQuote = await request(root + '/quote', { targetId: offer.id,
                    sourceId: form.elements.source.value || null, count: Number(form.elements.count.value),
                    ...(adminStudentId && form.elements.initialAmount.value && { initialAmount: form.elements.initialAmount.value }) });
                const q = currentQuote;
                const summary = document.createElement('div');
                summary.className = 'offer-checkout-totals';
                const tunisDate = new Intl.DateTimeFormat('fr-FR', {
                    timeZone: 'Africa/Tunis', dateStyle: 'long', timeStyle: 'short'
                });
                const cutoffDate = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', dateStyle: 'long' });
                const days = Math.floor(q.remainingMinutes / 1440);
                const hours = Math.floor(q.remainingMinutes % 1440 / 60);
                const duration = [days && days + ' j', hours && hours + ' h', q.remainingMinutes % 60 + ' min'].filter(Boolean).join(' ');
                for (const [label, value] of [['Prix', q.price], ['Crédit', q.credit], ['À payer maintenant', q.dueNow], ['Solde annuel', q.remaining]]) {
                    const metric = document.createElement('div');
                    const amount = document.createElement('strong');
                    amount.textContent = value + ' DT';
                    metric.append(label + ' : ', amount);
                    summary.append(metric);
                }
                quoteArea.append(summary);
                const terms = document.createElement('p');
                terms.className = 'offer-checkout-terms';
                terms.textContent = 'Année scolaire ' + q.academicYear + '/' + (q.academicYear + 1) +
                    '. Dernier jour inclus : ' + cutoffDate.format(new Date(q.cutoff + 'T00:00:00Z')) +
                    '. Fin d’accès : ' + tunisDate.format(new Date(q.expires_at)) + '. Accès restant : environ ' + duration + '.';
                quoteArea.append(terms);
                const list = document.createElement('ol');
                list.className = 'offer-checkout-schedule';
                for (const [index, row] of q.schedule.entries()) {
                    if (row.remaining === '0.00') continue;
                    const item = document.createElement('li');
                    item.textContent = 'Tranche ' + (index + 1) + ' : ' + row.remaining + ' DT · ' +
                        (row.dueDate ? cutoffDate.format(new Date(row.dueDate + 'T00:00:00Z')) : 'Aucune échéance définie');
                    list.append(item);
                }
                if (list.children.length) {
                    const heading = document.createElement('strong');
                    heading.textContent = 'Paiements restants';
                    quoteArea.append(heading, list);
                }
                if (q.sourceDebt !== '0.00') {
                    const debt = document.createElement('p');
                    debt.textContent = 'Dette de l’offre source : ' + q.sourceDebt + ' DT. Solde de l’offre annuelle : ' + q.remaining + ' DT.';
                    quoteArea.append(debt);
                    const acknowledgement = document.createElement('label');
                    acknowledgement.className = 'offer-checkout-check';
                    acknowledgement.innerHTML = '<input name="acceptDebt" type="checkbox" required> Je confirme que les deux obligations restent payables.';
                    quoteArea.append(acknowledgement);
                }
                if (adminStudentId && Number(q.dueNow) > 0) {
                    const external = document.createElement('fieldset');
                    external.className = 'offer-checkout-admin';
                    external.innerHTML = '<legend>Premier paiement</legend>' +
                        '<label>Payé avec <select name="paidWith"><option value="external">Espèces, D17 ou virement</option>' +
                        '<option value="wallet">Portefeuille de l’élève</option></select></label>' +
                        '<label data-external>Date du paiement <input name="paidOn" type="date" required></label>' +
                        '<label data-external>Référence <input name="receipt" minlength="3" maxlength="120" required placeholder="N° du reçu ou du virement"></label>' +
                        '<label data-external class="offer-checkout-check"><input name="verified" type="checkbox" required> J’ai bien reçu cet argent</label>';
                    quoteArea.append(external);
                    const { paidWith, paidOn } = form.elements;
                    paidOn.value = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Tunis' }).format(new Date());
                    if (balance != null) paidWith.options[1].text += ' (' + Number(balance).toFixed(2) + ' DT)';
                    paidWith.onchange = () => external.querySelectorAll('[data-external]').forEach(field => {
                        field.hidden = paidWith.value === 'wallet';
                        field.querySelector('input').disabled = field.hidden;
                    });
                }
                submit.textContent = needsDeposit() ? 'Payer par reçu' : q.dueNow === '0.00' ? 'Confirmer sans paiement' :
                    adminStudentId ? 'Enregistrer ' + q.dueNow + ' DT et donner l’accès' : 'Confirmer et payer ' + q.dueNow + ' DT';
                refresh.hidden = false;
            } catch (error) {
                if(error.code==='FULL_PAYMENT_REQUIRED'){
                    reset();
                    for(const option of form.elements.count.options)option.disabled=option.value!=='1';
                    form.elements.count.value='1';
                }
                status.textContent = error.message;
            } finally {
                submit.disabled = false;
                refresh.disabled = false;
                form.elements.source.disabled = false;
                form.elements.count.disabled = false;
            }
        };
        if (offer.upgrades_enabled) {
            try {
                const { sources } = await request(root + '/' + encodeURIComponent(offer.id) + '/sources');
                for (const source of sources) form.elements.source.add(new Option(source.title, source.id));
                form.querySelector('[data-source-field]').hidden = sources.length === 0;
            } catch (error) { status.textContent = error.message; }
        }

    };
})();
