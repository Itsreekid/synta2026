/* « Fiche élève » popup of the Étudiants page: money owed, installments, adding an offer, sign-in link.
 * Uses adminText() for every untrusted value (admin-render.js) and AdminDashboard for account calls.
 */
(() => {
    const modal = document.getElementById('studentDetailsModal');
    const content = document.getElementById('studentDetailsContent');
    const heading = document.getElementById('studentDetailsTitle');
    const status = document.getElementById('studentDetailsStatus');
    const deleteBtn = document.getElementById('deleteUserBtn');
    const toggleActiveBtn = document.getElementById('toggleActiveBtn');
    const tokenBtn = document.getElementById('generateTokenBtn');
    let opening = 0;
    let returnFocus = null;

    const cents = value => Math.round(Number(value || 0) * 100);
    const money = value => (value / 100).toFixed(2);
    const dt = value => money(cents(value)) + ' DT';
    const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Tunis' }).format(new Date());
    // Calendar dates arrive as YYYY-MM-DD; timestamps are shown at Tunis time.
    const day = value => value ? new Date(value.length === 10 ? value + 'T00:00:00Z' : value).toLocaleDateString('fr-FR',
        { day: 'numeric', month: 'short', year: 'numeric', timeZone: value.length === 10 ? 'UTC' : 'Africa/Tunis' }) : '';

    function say(message, tone = 'error') {
        status.textContent = message || '';
        status.dataset.tone = tone;
        if (message) status.scrollIntoView({ block: 'nearest' });
    }

    async function send(path, method, body) {
        const response = await fetch(path, {
            method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.success) throw new Error(result.error || 'Opération indisponible. Réessayez.');
        return result;
    }

    async function readReceipt(file) {
        if (!(file instanceof File) || !file.size) return null;
        if (file.size > 5 * 1024 * 1024) throw new Error('Le reçu doit faire 5 Mo maximum.');
        const bytes = new Uint8Array(await file.arrayBuffer());
        let binary = '';
        for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
        return btoa(binary);
    }

    // One request id per distinct input: a double click or a retry after a network error is never charged twice.
    function wire(form, action, done) {
        let priorInput;
        let requestId;
        form.addEventListener('submit', async event => {
            event.preventDefault();
            const button = form.querySelector('[type="submit"]');
            if (button.disabled) return;
            const current = opening;
            // Read now: a refresh of the popup can detach this form while the request runs.
            const studentId = content.dataset.student;
            button.disabled = true;
            say('');
            try {
                const values = Object.fromEntries(new FormData(form));
                values.receiptImage = values.source === 'external' ? await readReceipt(values.receiptImage) : null;
                const signature = JSON.stringify(values);
                if (signature !== priorInput) {
                    priorInput = signature;
                    requestId = crypto.randomUUID();
                }
                await action(values, requestId);
                if (typeof fetchAndRenderStudents === 'function') fetchAndRenderStudents();
                if (current === opening) await open(studentId, done);
            } catch (error) {
                if (current === opening) say(error.message);
            } finally {
                button.disabled = false;
            }
        });
    }

    /* ---------- Shared payment fields ---------- */

    function paymentFields(balance, { min, max, value, proof = true }) {
        return `<div class="sd-grid">
            <label>Montant (DT)<input name="amount" type="number" inputmode="decimal" step="0.01" min="${adminText(min)}" max="${adminText(max)}" value="${adminText(value)}" required></label>
            <label>Payé avec<select name="source">
                <option value="external">Espèces, D17 ou virement</option>
                <option value="wallet">Portefeuille de l’élève (${adminText(dt(balance))})</option>
            </select></label>
            ${proof ? `<label data-external>Date du paiement<input name="paidOn" type="date" max="${today()}" value="${today()}" required></label>
            <label data-external>Référence (facultatif)<input name="receiptReference" minlength="3" maxlength="120" placeholder="N° du reçu ou du virement"></label>
            <label data-external class="sd-wide">Photo du reçu (facultatif)<input name="receiptImage" type="file" accept="image/jpeg,image/png,image/webp"></label>` : ''}
        </div>
        <label class="sd-check" data-external><input type="checkbox" name="externalConfirmed" required> J’ai bien reçu cet argent</label>`;
    }

    function wireSource(form) {
        const sync = () => {
            const external = form.elements.source.value === 'external';
            form.querySelectorAll('[data-external]').forEach(field => {
                field.hidden = !external;
                field.querySelectorAll('input').forEach(input => { input.disabled = !external; });
            });
        };
        form.elements.source.addEventListener('change', sync);
        sync();
    }

    const paymentBody = (values, requestId) => ({
        amount: values.amount, source: values.source, requestId,
        externalConfirmed: values.externalConfirmed === 'on',
        paidOn: values.paidOn || null,
        receiptReference: values.receiptReference || null,
        receiptImage: values.receiptImage
    });

    /* ---------- Installment offers the student already has ---------- */

    function arrangementState(item) {
        if (item.revoked_at) return ['Accès retiré', 'muted'];
        if (item.status === 'overdue') return ['En retard', 'bad'];
        if (item.status === 'settled') return ['Payée', 'ok'];
        return item.next_due_date ? ['À jour', 'ok'] : ['Reste à payer', 'warn'];
    }

    function trancheRail(item) {
        const rows = item.schedule.length ? item.schedule : [{
            amount: item.quoted_price, remaining: item.remaining, dueDate: item.next_due_date
        }];
        return `<ol class="sd-rail">${rows.map(row => {
            const total = cents(row.amount);
            const left = cents(row.remaining);
            const late = left > 0 && row.dueDate && row.dueDate < today();
            const note = !left ? 'Payée' : left < total ? 'Reste ' + money(left) + ' DT' : row.dueDate ? 'Avant le ' + day(row.dueDate) : 'Sans date limite';
            return `<li class="${!left ? 'is-paid' : late ? 'is-late' : ''}">
                <span class="sd-bar"><span style="width:${Math.round((total - left) / total * 100)}%"></span></span>
                <strong>${row.position ? 'Tranche ' + Number(row.position) : 'Total'}</strong>
                <span class="sd-rail-amount">${money(total)} DT</span><small>${adminText(note)}</small></li>`;
        }).join('')}</ol>`;
    }

    // « Tranche 1 », « Tranches 1 et 2 », … then a free amount: covers what a family really pays.
    function amountChoices(item) {
        const due = item.schedule.filter(row => cents(row.remaining) > 0);
        let sum = 0;
        const choices = due.map((row, index) => {
            sum += cents(row.remaining);
            const names = due.slice(0, index + 1).map(entry => entry.position);
            const label = due.length > 1 && index === due.length - 1 ? 'Tout le reste'
                : names.length > 1 ? 'Tranches ' + names.slice(0, -1).join(', ') + ' et ' + names.at(-1) : 'Tranche ' + names[0];
            return [label, money(sum)];
        });
        if (!choices.length) choices.push(['Tout le reste', money(cents(item.remaining))]);
        return choices;
    }

    function arrangementCard(item, balance) {
        const [label, tone] = arrangementState(item);
        const canPay = !item.revoked_at && cents(item.remaining) > 0;
        const choices = amountChoices(item);
        const card = document.createElement('article');
        card.className = 'sd-card';
        card.dataset.arrangement = item.id;
        const paid = cents(item.paid_total) + cents(item.credit_total);
        card.innerHTML = `
            <header><h4 dir="auto">${adminText(item.title)}</h4><span class="sd-chip sd-chip--${tone}">${label}</span></header>
            <p class="sd-line"><strong>${money(paid)} DT</strong> payés sur ${dt(item.quoted_price)}${item.expires_at ? '. Dernier jour d’accès : ' + adminText(day(new Date(Date.parse(item.expires_at) - 1).toISOString())) : ''}</p>
            ${trancheRail(item)}
            ${canPay ? `<details class="sd-action" data-pay><summary>Ajouter un paiement</summary><form>
                <div class="sd-choices" role="group" aria-label="Montant à enregistrer">${choices.map(([name, value], index) =>
        `<button type="button" data-amount="${value}" aria-pressed="${index === 0}">${adminText(name)}<b>${value} DT</b></button>`).join('')}</div>
                ${paymentFields(balance, { min: '0.01', max: money(cents(item.remaining)), value: choices[0][1] })}
                <button class="btn btn-primary" type="submit"></button></form></details>` : ''}
            <details class="sd-more"><summary>Historique et réglages</summary><div>
                <ul class="sd-payments"></ul>
                ${canPay ? `<form data-deadline><div class="sd-grid">
                    <label>Prochaine date limite<input name="nextDueDate" type="date" value="${adminText(item.next_due_date || '')}"></label>
                    <label>Raison du changement<input name="reason" maxlength="500" required></label></div>
                    <button class="btn" type="submit">Changer la date limite</button></form>` : ''}
                ${item.can_revoke_access ? '<button type="button" class="btn sd-danger" data-revoke>Retirer l’accès à cette offre</button>' : ''}
            </div></details>`;
        return card;
    }

    function reasonForm(label, warning, submitLabel) {
        const form = document.createElement('form');
        form.className = 'sd-reason';
        form.innerHTML = `<p>${adminText(warning)}</p><label>${adminText(label)}<input name="reason" maxlength="500" required placeholder="Ex. : payé deux fois, mauvais élève"></label>
            <button class="btn sd-danger" type="submit">${adminText(submitLabel)}</button>`;
        form.elements.reason.addEventListener('input', event => {
            // An amount typed here used to cancel a real payment by mistake.
            event.target.setCustomValidity(/\p{L}/u.test(event.target.value) ? '' : 'Écrivez une raison, pas un montant.');
        });
        return form;
    }

    function correction(row, openLabel, form) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'sd-link';
        button.textContent = openLabel;
        form.hidden = true;
        button.addEventListener('click', () => {
            form.hidden = !form.hidden;
            if (!form.hidden) form.elements.reason.focus();
        });
        row.append(button, form);
    }

    function wireArrangement(card, item, studentId, url) {
        const itemUrl = url + '/' + encodeURIComponent(item.id);
        const payForm = card.querySelector('[data-pay] form');
        if (payForm) {
            const amount = payForm.elements.amount;
            const buttons = [...payForm.querySelectorAll('[data-amount]')];
            const sync = () => {
                buttons.forEach(button => button.setAttribute('aria-pressed', String(cents(button.dataset.amount) === cents(amount.value))));
                payForm.querySelector('[type="submit"]').textContent = cents(amount.value) > 0
                    ? 'Enregistrer ' + money(cents(amount.value)) + ' DT' : 'Enregistrer le paiement';
            };
            buttons.forEach(button => button.addEventListener('click', () => { amount.value = button.dataset.amount; sync(); }));
            amount.addEventListener('input', sync);
            sync();
            wireSource(payForm);
            wire(payForm, (values, requestId) => send(itemUrl + '/payments', 'POST', paymentBody(values, requestId)), 'Paiement enregistré.');
        }
        const deadline = card.querySelector('[data-deadline]');
        if (deadline) wire(deadline, (values, requestId) => send(itemUrl + '/deadline', 'PATCH',
            { nextDueDate: values.nextDueDate || null, reason: values.reason, requestId }), 'Date limite modifiée.');

        const list = card.querySelector('.sd-payments');
        for (const claim of item.claims || []) {
            const row = document.createElement('li');
            row.innerHTML = `<span><strong>${dt(claim.amount)}</strong> de crédit depuis « ${adminText(claim.sourceTitle)} »${claim.correctedAt ? `<small>Crédit annulé : ${adminText(claim.reason)}</small>` : ''}</span>`;
            if (claim.correctedAt) row.className = 'is-cancelled';
            list.append(row);
            if (!claim.correctedAt) {
                const form = reasonForm('Raison', 'Le crédit sera retiré et le reste à payer augmentera.', 'Annuler ce crédit');
                correction(row, 'Annuler le crédit', form);
                wire(form, (values, requestId) => send('/api/admin/student/' + encodeURIComponent(studentId) + '/offer-upgrade/claims/' +
                    encodeURIComponent(claim.id) + '/correction', 'POST', { reason: values.reason, requestId }), 'Crédit annulé.');
            }
        }
        for (const payment of item.payments || []) {
            const row = document.createElement('li');
            const details = [payment.source === 'external' ? 'reçu hors du site' : 'portefeuille',
                payment.paidOn ? 'payé le ' + day(payment.paidOn) : 'saisi le ' + day(payment.recordedAt),
                payment.receipt && 'réf. ' + payment.receipt].filter(Boolean).join(', ');
            row.innerHTML = `<span><strong>${dt(payment.amount)}</strong> ${adminText(details)}${payment.receiptTransactionId
                ? ` <a href="/api/admin/payments/${encodeURIComponent(payment.receiptTransactionId)}/receipt" target="_blank" rel="noopener">Voir le reçu</a>` : ''}${payment.reversedAt
                ? `<small>Paiement annulé : ${adminText(payment.reason)}</small>` : ''}</span>`;
            if (payment.reversedAt) row.className = 'is-cancelled';
            list.append(row);
            if (payment.source === 'external' && !payment.reversedAt) {
                const form = reasonForm('Raison de l’annulation',
                    'Seulement si ce paiement a été saisi par erreur : l’élève devra de nouveau ' + dt(payment.amount) + '. Pour encaisser de l’argent, utilisez « Ajouter un paiement ».',
                    'Annuler ce paiement de ' + dt(payment.amount));
                form.dataset.reversal = payment.id;
                correction(row, 'Annuler', form);
                wire(form, (values, requestId) => send(itemUrl + '/payments/' + encodeURIComponent(payment.id) + '/reversal', 'POST',
                    { reason: values.reason, requestId }), 'Paiement annulé.');
            }
        }
        if (!list.children.length) list.innerHTML = '<li><span>Aucun paiement enregistré.</span></li>';

        card.querySelector('[data-revoke]')?.addEventListener('click', async event => {
            if (!confirm('Retirer l’accès de cet élève à « ' + item.title + ' » ? Les paiements enregistrés sont conservés.')) return;
            event.target.disabled = true;
            try {
                await send(itemUrl + '/revoke-access', 'POST', {});
                await open(studentId, 'Accès retiré.');
            } catch (error) {
                say(error.message);
                event.target.disabled = false;
            }
        });
    }

    /* ---------- Add an offer ---------- */

    function offerForm(offer, student, url, holder) {
        holder.replaceChildren();
        if (!offer) return;
        const price = money(cents(offer.fixed_price));
        if (offer.flow === 'scheduled') {
            const count = Number(offer.installment_max) || 1;
            holder.innerHTML = `<p class="sd-line">Offre annuelle à <strong>${price} DT</strong>, normalement payable en ${count === 1 ? 'une fois' : 'une à ' + count + ' tranches'}. Vous pouvez convenir d’un autre premier paiement à l’étape suivante.</p>
                <button type="button" class="btn btn-primary" data-scheduled>Choisir le paiement</button>`;
            holder.querySelector('[data-scheduled]').addEventListener('click', () =>
                window.openScheduledOfferCheckout(offer, student.id, student.balance));
            return;
        }
        const timed = offer.flow === 'timed';
        // The usual amount is only a suggestion here: the admin decides. Students keep the offer's minimum.
        const usual = timed && !(offer.access_mode === 'monthly' && offer.full_payment_only)
            ? money(cents(offer.minimum_initial_payment ?? price)) : price;
        const form = document.createElement('form');
        form.innerHTML = `<p class="sd-line">${offer.access_mode === 'monthly' ? 'Offre mensuelle' : timed ? 'Offre annuelle' : 'Accès sans date de fin'} à <strong>${price} DT</strong>${usual === price ? '' : `, premier paiement habituel de ${usual} DT`}. Vous pouvez saisir un autre montant.</p>
            ${paymentFields(student.balance, { min: timed ? '0.01' : '0.00', max: price, value: usual, proof: timed })}
            ${timed ? `<div class="sd-grid"><label data-external>Début de l’accès<input name="coverageStart" type="date" max="${today()}" value="${today()}" required></label>
                <label data-next-due>Date limite du reste (facultatif)<input name="nextDueDate" type="date"></label></div>` : ''}
            <p class="sd-line" data-rest></p>
            <button class="btn btn-primary" type="submit"></button>`;
        holder.append(form);
        const sync = () => {
            const rest = cents(price) - cents(form.elements.amount.value);
            form.querySelector('[data-rest]').textContent = rest > 0 ? 'Il restera ' + money(rest) + ' DT à payer.' : '';
            const next = form.querySelector('[data-next-due]');
            if (next) next.hidden = rest <= 0;
            form.querySelector('[type="submit"]').textContent = 'Enregistrer ' + money(cents(form.elements.amount.value)) + ' DT et donner l’accès';
        };
        form.elements.amount.addEventListener('input', sync);
        sync();
        wireSource(form);
        if (timed) {
            // Access starts on the payment day unless the admin chooses another date.
            let chosen = false;
            form.elements.coverageStart.addEventListener('input', () => { chosen = true; });
            form.elements.paidOn.addEventListener('input', () => { if (!chosen) form.elements.coverageStart.value = form.elements.paidOn.value; });
        }
        wire(form, async (values, requestId) => {
            if (!timed) {
                const result = await window.AdminDashboard.enrollStudentPartial(student.id, offer.id, Number(values.amount), values.source === 'external');
                if (!result.success) throw new Error(result.error || 'Inscription impossible.');
                return;
            }
            const draft = await send(url, 'POST', { offerId: offer.id });
            if (cents(draft.quoted_price) !== cents(price)) throw new Error('Le prix de l’offre vient de changer (' + dt(draft.quoted_price) + '). Rouvrez la fiche de l’élève.');
            await send(url + '/' + encodeURIComponent(draft.id) + '/confirm', 'POST', {
                ...paymentBody(values, requestId), coverageStart: values.coverageStart || null,
                nextDueDate: cents(values.amount) < cents(price) ? values.nextDueDate || null : null
            });
        }, 'Offre ajoutée. L’élève y a accès.');
    }

    function addOfferSection(res, url) {
        const section = document.createElement('section');
        const offers = res.eligibleOffers || [];
        const blocked = res.unavailableOffers || [];
        section.innerHTML = `<h3>Ajouter une offre</h3>
            ${offers.length ? `<label class="sd-picker">Offre pour cet élève<select data-offer-picker><option value="">Choisir une offre</option>${offers.map(offer =>
        `<option value="${adminText(offer.id)}">${adminText(offer.title)} · ${dt(offer.fixed_price)}${offer.owned ? ' (accès en cours)' : ''}</option>`).join('')}</select></label>`
        : '<p class="sd-line">Aucune offre ne peut être ajoutée pour le moment.</p>'}
            <div class="sd-offer-form"></div>
            ${blocked.length ? `<details class="sd-more"><summary>Une offre manque dans la liste ? (${blocked.length})</summary><ul class="sd-blocked">${blocked.map(offer =>
        `<li><strong dir="auto">${adminText(offer.title)}</strong><span>${adminText(offer.reason)}</span></li>`).join('')}</ul></details>` : ''}`;
        section.querySelector('[data-offer-picker]')?.addEventListener('change', event => {
            say('');
            offerForm(offers.find(offer => offer.id === event.target.value), res.student, url, section.querySelector('.sd-offer-form'));
        });
        return section;
    }

    /* ---------- Older debt (users.debt), kept separate from installment offers ---------- */

    function debtCard(student) {
        const debt = money(cents(student.debt));
        const card = document.createElement('article');
        card.className = 'sd-card';
        card.innerHTML = `<header><h4>Ancienne dette</h4><span class="sd-chip sd-chip--warn">Reste ${debt} DT</span></header>
            <p class="sd-line">Reste d’une offre sans calendrier de tranches.</p>
            <details class="sd-action" data-pay-debt><summary>Ajouter un paiement</summary><form>
            ${paymentFields(student.balance, { min: '0.01', max: debt, value: debt, proof: false })}
            <button class="btn btn-primary" type="submit">Enregistrer le paiement</button></form></details>`;
        const form = card.querySelector('form');
        wireSource(form);
        wire(form, async values => {
            const result = await window.AdminDashboard.payStudentDebt(student.id, Number(values.amount), values.source === 'external');
            if (!result.success) throw new Error(result.error || 'Paiement impossible.');
        }, 'Paiement enregistré.');
        return card;
    }

    /* ---------- Account actions ---------- */

    // One click: create the 5-minute link and copy it. The clipboard receives a promise so the browser
    // still links the copy to the click while the server answers.
    async function copyLoginLink(id) {
        const label = 'Copier le lien de connexion';
        const link = window.AdminDashboard.generateLoginToken(id).then(result => {
            if (!result.success) throw new Error(result.error || 'Le lien n’a pas pu être créé.');
            return window.location.origin + result.url;
        });
        link.catch(() => {});
        tokenBtn.disabled = true;
        say('');
        try {
            let copied = false;
            try {
                if (window.ClipboardItem && navigator.clipboard?.write) {
                    await navigator.clipboard.write([new ClipboardItem({
                        'text/plain': link.then(text => new Blob([text], { type: 'text/plain' }))
                    })]);
                } else await navigator.clipboard.writeText(await link);
                copied = true;
            } catch { /* Clipboard refused: use the older copy command below. */ }
            const text = await link;
            if (!copied) {
                const field = document.createElement('textarea');
                field.value = text;
                field.className = 'sd-copy-field';
                modal.append(field);
                field.select();
                copied = document.execCommand('copy');
                field.remove();
            }
            if (!copied) throw new Error('Le navigateur a bloqué la copie. Autorisez le presse-papiers pour ce site puis réessayez.');
            tokenBtn.textContent = 'Lien copié';
            say('Lien de connexion copié. Il reste valable 5 minutes.', 'ok');
            setTimeout(() => { tokenBtn.textContent = label; }, 4000);
        } catch (error) {
            say(error.message);
        } finally {
            tokenBtn.disabled = false;
        }
    }

    function wireAccount(res) {
        const id = res.student.id;
        tokenBtn.onclick = () => copyLoginLink(id);
        deleteBtn.onclick = async () => {
            if (!confirm("Voulez-vous vraiment supprimer cet étudiant ? Cette action est irréversible.\n\nLa suppression est refusée si l’étudiant a un solde, une dette ou un historique de paiements.")) return;
            const result = await window.AdminDashboard.deleteStudent(id);
            if (!result.success) return say(result.error || 'Erreur lors de la suppression.');
            close();
            fetchAndRenderStudents();
        };
        // Deactivation keeps every record and only blocks sign-in (needs migration 202611260003).
        toggleActiveBtn.hidden = !res.deactivationAvailable;
        const active = !res.student.deactivated_at;
        toggleActiveBtn.textContent = active ? 'Désactiver le compte' : 'Réactiver le compte';
        toggleActiveBtn.onclick = async () => {
            const question = active
                ? 'Désactiver ce compte ?\n\nL’étudiant sera déconnecté de tous ses appareils et ne pourra plus se connecter. Son solde, ses paiements et ses inscriptions sont conservés.'
                : 'Réactiver ce compte ? L’étudiant pourra de nouveau se connecter.';
            if (!confirm(question)) return;
            toggleActiveBtn.disabled = true;
            const result = await window.AdminDashboard.setStudentActive(id, !active);
            toggleActiveBtn.disabled = false;
            if (!result.success) return say(result.error);
            fetchAndRenderStudents();
            await open(id, active ? 'Compte désactivé.' : 'Compte réactivé.');
        };
    }

    /* ---------- Popup ---------- */

    function render(res, arrangements, loadFailed) {
        const student = res.student;
        const url = '/api/admin/student/' + encodeURIComponent(student.id) + '/installment-arrangements';
        // Drafts carry no money and no access: they are an internal step, never shown as offers of the student.
        const items = arrangements.filter(item => item.status !== 'draft' && item.status !== 'cancelled');
        const shown = new Set(items.map(item => item.offer_id));
        const others = (res.offers || []).filter(offer => !shown.has(offer.id));
        const remaining = cents(student.debt) + items.filter(item => !item.revoked_at).reduce((sum, item) => sum + cents(item.remaining), 0);
        const late = items.some(item => !item.revoked_at && item.status === 'overdue');

        heading.textContent = student.name || 'Élève sans nom';
        const profile = [student.class, student.branch, student.phone, student.email].filter(Boolean).map(adminText);
        content.dataset.student = student.id;
        content.innerHTML = `
            <p class="sd-profile">${profile.map(value => `<span>${value}</span>`).join('')}</p>
            ${student.deactivated_at ? `<p class="sd-notice">Compte désactivé le ${adminText(day(student.deactivated_at))}. L’élève ne peut plus se connecter ; son historique est conservé.</p>` : ''}
            <dl class="sd-totals">
                <div><dt>Portefeuille</dt><dd>${dt(student.balance)}</dd></div>
                <div class="${remaining ? late ? 'is-late' : 'is-due' : ''}"><dt>Reste à payer</dt><dd data-remaining>${loadFailed ? '—' : money(remaining) + ' DT'}</dd></div>
            </dl>
            <section data-owned><h3>Ses offres</h3>${loadFailed ? '<p class="sd-notice">Les tranches n’ont pas pu être chargées. Fermez puis rouvrez cette fiche.</p>' : ''}</section>`;
        const owned = content.querySelector('[data-owned]');
        for (const item of items) {
            const card = arrangementCard(item, student.balance);
            owned.append(card);
            wireArrangement(card, item, student.id, url);
        }
        if (cents(student.debt) > 0) owned.append(debtCard(student));
        if (others.length) {
            const list = document.createElement('ul');
            list.className = 'sd-owned';
            list.innerHTML = others.map(offer => `<li><strong dir="auto">${adminText(offer.title)}</strong><span class="sd-chip sd-chip--ok">Accès actif</span></li>`).join('');
            owned.append(list);
        }
        if (owned.children.length === 1) owned.insertAdjacentHTML('beforeend', '<p class="sd-line">Cet élève n’a pas encore d’offre.</p>');
        content.append(addOfferSection(res, url));
        wireAccount(res);
    }

    async function open(id, message = '') {
        const current = ++opening;
        if (modal.style.display !== 'flex') {
            returnFocus = document.activeElement;
            modal.style.display = 'flex';
            heading.textContent = 'Chargement…';
            content.innerHTML = '<div class="spinner sd-loading"></div>';
            modal.querySelector('[data-close]').focus();
        }
        say('');
        for (const button of [deleteBtn, tokenBtn, toggleActiveBtn]) button.onclick = null;
        const [res, installments] = await Promise.all([
            window.AdminDashboard.getStudentDetails(id),
            fetch('/api/admin/student/' + encodeURIComponent(id) + '/installment-arrangements')
                .then(async response => response.ok ? (await response.json()).arrangements : null).catch(() => null)
        ]);
        if (current !== opening) return;
        if (!res.success) {
            heading.textContent = 'Fiche indisponible';
            content.innerHTML = '<p class="sd-notice">Impossible de charger cet élève. Fermez puis réessayez.</p>';
            return;
        }
        render(res, installments || [], !installments);
        say(message, 'ok');
    }

    function close() {
        opening++;
        modal.style.display = 'none';
        content.replaceChildren();
        returnFocus?.focus?.();
    }

    modal.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', close));
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && modal.style.display === 'flex' && !document.querySelector('dialog[open]')) close();
    });
    window.openStudentDetailsModal = open;
    window.closeStudentDetailsModal = close;
})();
