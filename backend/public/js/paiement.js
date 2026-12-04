// =====================================================
// Payment/Wallet Page - Synta Academy
// =====================================================

console.log('Paiement.js loaded');

// Check if we're in an iframe and use parent's API client
const isInIframe = window.self !== window.top;
const SyntaAPI = isInIframe && window.parent.SyntaAPI ? window.parent.SyntaAPI : window.SyntaAPI;

document.addEventListener('DOMContentLoaded', async function () {
    console.log('DOM loaded - starting initialization');
    console.log('Is in iframe:', isInIframe);
    console.log('SyntaAPI available:', !!SyntaAPI);

    document.getElementById('add-transaction-button')?.addEventListener('click', event => showAddTransactionPopup(event.currentTarget));
    document.querySelectorAll('[data-copy-account]').forEach(button => {
        button.addEventListener('click', async () => {
            const message = getAccountPaymentMessage(button.dataset.copyAccount);
            if (!message || button.disabled) return;
            button.disabled = true;
            try {
                await navigator.clipboard.writeText(message);
                button.classList.add('is-copied');
                button.querySelector('i').className = 'fas fa-check';
                button.title = 'Copié';
                showMessage('Coordonnées et instructions de paiement copiées.', 'success');
                setTimeout(() => {
                    button.classList.remove('is-copied');
                    button.querySelector('i').className = 'far fa-copy';
                    button.title = 'Copier';
                }, 1800);
            } catch {
                showMessage('Copie impossible. Sélectionnez le numéro pour le copier.', 'error');
            } finally {
                button.disabled = false;
            }
        });
    });

    // Check if API client is loaded
    if (!SyntaAPI) {
        console.error('Client API non chargé');
        // Show error in the table
        const tbody = document.getElementById('transaction-history');
        if (tbody) {
            tbody.innerHTML = walletStateRow('Erreur: API client non chargé', true);
        }
        return;
    }

    console.log('SyntaAPI loaded, loading user data and transactions');
    await loadUserData();
    await loadTransactions();
});

/** Build shareable instructions from the account details currently displayed. */
function getAccountPaymentMessage(accountId) {
    const read = id => document.getElementById(id)?.textContent.trim() || '';
    const number = read(accountId);
    if (!number) return '';
    const verification = '✅ Votre paiement sera vérifié après réception du justificatif.';
    if (accountId === 'bank-rib') {
        const holder = read('bank-name');
        const bank = read('bank-institution');
        if (!holder || !bank) return '';
        return `Paiement par virement bancaire — Synta Academy\n\nNom du titulaire : ${holder}\nBanque : ${bank}\n\nRIB :\n${number}\n\nComment effectuer votre paiement ?\n1. Depuis votre application bancaire ou en agence, effectuez un virement vers ce compte.\n2. Vérifiez le bénéficiaire, le RIB et le montant correspondant à votre offre avant de confirmer.\n3. Conservez le justificatif et déposez-en une photo claire dans « Mon portefeuille » sur Synta Academy.\n\n${verification}`;
    }
    if (accountId === 'edinar-number') {
        const holder = read('edinar-account');
        if (!holder) return '';
        return `Paiement par carte E-Dinar — Synta Academy\n\nNom du titulaire : ${holder}\n\nNuméro de carte E-Dinar :\n${number}\n\nComment effectuer votre paiement ?\n1. Rendez-vous dans un bureau de poste tunisien.\n2. Demandez un versement sur la carte E-Dinar indiquée ci-dessus et communiquez le numéro de carte à l’agent.\n3. Réglez le montant correspondant à votre offre Synta Academy.\n4. Récupérez et conservez votre reçu de paiement délivré par la Poste.\n5. Connectez-vous à Synta Academy, puis accédez à « Mon portefeuille » pour déposer une photo claire de votre reçu.\n\n${verification}`;
    }
    if (accountId === 'd17-number') {
        return `Paiement via l’application D17 — Synta Academy\n\nNuméro de téléphone du bénéficiaire :\n${number.replace(/\s+/g, '')}\n\nComment effectuer votre paiement ?\n1. Ouvrez D17, connectez-vous à votre compte et choisissez le transfert d’argent.\n2. Saisissez le numéro ci-dessus et le montant correspondant à votre offre. Vérifiez le bénéficiaire avant de confirmer.\n3. Conservez le justificatif et déposez-en une capture claire dans « Mon portefeuille » sur Synta Academy.\n\n${verification}`;
    }
    return '';
}

/**
 * Load user wallet data
 */
async function loadUserData() {
    try {
        const user = await window.SyntaAPI.getCurrentUser();
        // An expired session is handled by the session-expired dialog without leaving the wallet.
        if (!user) return;

        // In a real app, you would fetch this from the database
        // For now, we'll use placeholder data
        console.log('User loaded:', user.email);

    } catch (error) {
        console.error('Error loading user data:', error);
    }
}

/**
 * Load transaction history
 */
async function loadTransactions() {
    const tbody = document.getElementById('transaction-history');

    if (!tbody) {
        console.error('Transaction history tbody not found');
        return;
    }

    // Set a loading state first
    tbody.innerHTML = walletStateRow('Chargement...');

    try {
        const user = await window.SyntaAPI.getCurrentUser();
        if (!user) {
            console.log('No user found');
            tbody.innerHTML = walletStateRow('Utilisateur non connecté', true);
            return;
        }

        console.log('Loading transactions for user:', user.id);

        // The wallet ledger is the transactions table: every purchase already writes one row there,
        // so enrollments must not be added again.
        const txRes = await fetch('/api/user/transactions', { credentials: 'same-origin' });
        if (!txRes.ok) throw new Error('Historique indisponible');
        const transactions = (await txRes.json()) || [];

        const allTransactions = transactions.map(tx => ({
            id: tx.transaction_code || tx.id,
            type: tx.type,
            amount: tx.amount,
            date: tx.created_at,
            status: tx.status,
            // Deposit requests are filed without a method; the admin sets it on confirmation.
            payment_method: tx.payment_method === 'En attente de confirmation' ? 'Non précisé'
                : tx.payment_method || (tx.type === 'purchase' ? 'Achat' : 'Non précisé')
        })).sort((a, b) => new Date(b.date) - new Date(a.date));

        renderPendingDeposits(allTransactions);
        tbody.closest('table')?.classList.toggle('is-empty', allTransactions.length === 0);

        // The "add" action lives in the balance card, so the rows are only transactions.
        if (allTransactions.length === 0) {
            tbody.innerHTML = walletStateRow('Aucune opération pour l’instant. Vos recharges et vos achats apparaîtront ici.');
        } else {
            tbody.innerHTML = allTransactions.map(tx => {
                const date = new Date(tx.date).toLocaleDateString('fr-FR');
                const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
                const code = tx.id.toString().substring(0, 12) + (tx.id.length > 12 ? '...' : '');
                const statusInfo = getTransactionStatus(tx.status);

                return `
                <tr class="${tx.status === 'pending' ? 'pending-transaction' : ''}">
                    <td data-label="Référence"><span>${esc(code)}</span></td>
                    <td data-label="Moyen de paiement"><span>${esc(tx.payment_method)}</span></td>
                    <td data-label="Montant"><span>${parseFloat(tx.amount).toFixed(2)} DT</span></td>
                    <td data-label="Date"><span>${date}</span></td>
                    <td data-label="Statut"><span class="status-badge status-${esc(statusInfo.class)}">${esc(statusInfo.text)}</span></td>
                </tr>
            `;
            }).join('');
        }


        // Everything is shown on one page: a plain count, hidden when there is nothing to count.
        const count = document.getElementById('pagination-info');
        if (count) {
            count.textContent = allTransactions.length === 1 ? '1 opération' : `${allTransactions.length} opérations`;
            count.hidden = allTransactions.length === 0;
        }

    } catch (error) {
        console.error('Error loading transactions:', error);
        if (tbody) {
            tbody.innerHTML = walletStateRow(`Erreur lors du chargement de l'historique: ${error.message || 'Erreur inconnue'}`, true);
        }
    }
}

/**
 * Under the balance: deposit requests still waiting for an admin check (not yet in the balance).
 */
function renderPendingDeposits(transactions) {
    const line = document.getElementById('wallet-pending');
    if (!line) return;
    const pending = transactions.filter(tx => tx.type === 'deposit' && tx.status === 'pending');
    const total = pending.reduce((sum, tx) => sum + (parseFloat(tx.amount) || 0), 0);
    line.textContent = pending.length
        ? `${total.toFixed(2)} DT en cours de vérification (${pending.length === 1 ? '1 demande' : pending.length + ' demandes'})`
        : '';
    line.hidden = pending.length === 0;
}

/**
 * One full-width row for loading, empty and error states.
 * The text is escaped, so error messages can never inject markup.
 */
function walletStateRow(message, isError = false) {
    const text = String(message ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    return `<tr class="wallet-table-state-row"><td colspan="5" class="wallet-table-state${isError ? ' is-error' : ''}">${text}</td></tr>`;
}

/**
 * Get payment status for enrollments
 */
function getPaymentStatus(enrollment) {
    // Check if enrollment is active
    if (!enrollment.expires_at || new Date(enrollment.expires_at) > new Date()) {
        return { text: 'Approuvé', class: 'approved' };
    } else {
        return { text: 'Expiré', class: 'rejected' };
    }
}

/**
 * Get transaction status
 */
function getTransactionStatus(status) {
    const statusMap = {
        'pending': { text: 'En attente', class: 'pending' },
        'approved': { text: 'Approuvé', class: 'approved' },
        'completed': { text: 'Complété', class: 'approved' },
        'rejected': { text: 'Rejeté', class: 'rejected' },
        'cancelled': { text: 'Annulé', class: 'rejected' }
    };
    return statusMap[status] || { text: status, class: 'pending' };
}

/**
 * Show add transaction popup
 */
// Receipts the server accepts (utils/courseImages.js decodeReceiptDataUrl): raster images up to 20 MB.
const RECEIPT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];
const RECEIPT_MAX_BYTES = 20 * 1024 * 1024;

/** "12,5" or "12.50" → "12.50"; anything else → null. The server re-validates. */
function normalizeDepositAmount(raw) {
    const value = String(raw ?? '').trim().replace(/\s/g, '').replace(',', '.');
    if (!/^\d{1,7}(\.\d{1,2})?$/.test(value) || Number(value) <= 0) return null;
    return Number(value).toFixed(2);
}

/**
 * « Recharger mon solde »: declares a payment already sent. It only files a pending request;
 * the balance is credited by an admin after checking the receipt.
 * A bottom sheet on phones; Android/browser Back closes it (one history entry while open).
 */
window.showAddTransactionPopup = function (trigger = null) {
    if (document.querySelector('.wallet-modal-backdrop')) return;
    const previousFocus = trigger || document.activeElement;
    const popup = document.createElement('div');
    popup.className = 'wallet-modal-backdrop';
    popup.innerHTML = `
        <form class="wallet-modal" role="dialog" aria-modal="true" aria-labelledby="transaction-modal-title" aria-describedby="transaction-modal-lead" novalidate>
            <div class="wallet-modal-head">
                <h2 id="transaction-modal-title">Recharger mon solde</h2>
                <button type="button" class="wallet-modal-close" aria-label="Fermer"><i class="fas fa-xmark" aria-hidden="true"></i></button>
            </div>
            <p class="wallet-modal-lead" id="transaction-modal-lead">Déclarez le paiement que vous avez envoyé par D17, carte E-Dinar ou virement. Votre solde sera crédité après vérification.</p>

            <div class="wallet-field">
                <label for="transaction-amount">Montant envoyé</label>
                <div class="wallet-amount-input">
                    <input type="text" id="transaction-amount" inputmode="decimal" autocomplete="off" placeholder="0.00" aria-describedby="transaction-amount-hint">
                    <span class="wallet-amount-suffix" aria-hidden="true">DT</span>
                </div>
                <p class="wallet-field-hint" id="transaction-amount-hint">Le montant exact indiqué sur votre reçu.</p>
            </div>

            <div class="wallet-field">
                <span class="wallet-field-label" id="transaction-receipt-label">Photo du reçu <span class="wallet-field-tag">Recommandé</span></span>
                <label class="wallet-receipt-drop" for="transaction-receipt">
                    <i class="fas fa-camera" aria-hidden="true"></i>
                    <span><strong>Ajouter la photo du reçu</strong><small>JPG, PNG ou WebP · 20 Mo max</small></span>
                </label>
                <input type="file" id="transaction-receipt" class="wallet-receipt-file" accept="${RECEIPT_TYPES.join(',')}" aria-labelledby="transaction-receipt-label">
                <div class="wallet-receipt-chosen" hidden>
                    <img alt="Aperçu du reçu" width="56" height="56">
                    <span class="wallet-receipt-name"></span>
                    <button type="button" class="wallet-receipt-remove">Retirer</button>
                </div>
                <p class="wallet-field-hint">Avec le reçu, la vérification est plus rapide.</p>
            </div>

            <p class="wallet-modal-error" id="transaction-error" role="alert" hidden></p>

            <div class="wallet-modal-actions">
                <button id="confirmTransactionBtn" type="submit">Envoyer la demande</button>
                <button id="cancelTransactionBtn" type="button">Annuler</button>
            </div>
        </form>
    `;

    document.body.appendChild(popup);
    document.querySelector('.content-wrapper')?.setAttribute('inert', '');

    const form = popup.querySelector('form');
    const amountInput = popup.querySelector('#transaction-amount');
    const errorBox = popup.querySelector('#transaction-error');
    const confirmBtn = popup.querySelector('#confirmTransactionBtn');
    const fileInput = popup.querySelector('#transaction-receipt');
    const drop = popup.querySelector('.wallet-receipt-drop');
    const chosen = popup.querySelector('.wallet-receipt-chosen');
    const preview = chosen.querySelector('img');
    let receiptFile = null;
    let previewUrl = null;
    let sending = false;
    let closed = false;

    const showError = (message, field = null) => {
        errorBox.textContent = message;
        errorBox.hidden = false;
        amountInput.toggleAttribute('aria-invalid', field === amountInput);
        field?.focus();
    };

    const setReceipt = file => {
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        previewUrl = null;
        receiptFile = file;
        fileInput.value = '';
        drop.hidden = Boolean(file);
        chosen.hidden = !file;
        if (file) {
            previewUrl = URL.createObjectURL(file);
            preview.src = previewUrl;
            chosen.querySelector('.wallet-receipt-name').textContent = file.name;
        }
    };

    const teardown = () => {
        if (closed) return;
        closed = true;
        document.removeEventListener('keydown', onKey);
        window.removeEventListener('popstate', onPop);
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        popup.remove();
        document.querySelector('.content-wrapper')?.removeAttribute('inert');
        previousFocus?.focus?.();
    };
    // Closing from the page drops the sheet's history entry so Back is not "used up".
    const close = () => {
        if (sending || closed) return;
        if (history.state?.walletSheet) history.back(); else teardown();
    };
    // Same pattern as the course player (course-details.js): keep Turbo's state on the extra entry.
    const onPop = () => { if (!sending) teardown(); else history.pushState({ ...history.state, walletSheet: true }, ''); };
    const onKey = event => {
        if (event.key === 'Escape') close();
        // Keep Tab inside the dialog.
        if (event.key === 'Tab') {
            const items = [...form.querySelectorAll('button:not([disabled]), input:not([type=file]), label[for]')].filter(el => !el.closest('[hidden]'));
            const first = items[0], last = items[items.length - 1];
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
        }
    };
    document.addEventListener('keydown', onKey);
    history.pushState({ ...history.state, walletSheet: true }, '');
    window.addEventListener('popstate', onPop);

    // The file picker is opened from the label; make it reachable from the keyboard too.
    drop.tabIndex = 0;
    drop.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); fileInput.click(); }
    });
    fileInput.addEventListener('change', () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        if (!RECEIPT_TYPES.includes(file.type)) {
            fileInput.value = '';
            showError('Ce fichier n’est pas accepté. Choisissez une photo JPG, PNG ou WebP (pas de PDF ni de photo HEIC).');
            return;
        }
        if (file.size > RECEIPT_MAX_BYTES) {
            fileInput.value = '';
            showError('Cette image dépasse 20 Mo. Envoyez une capture d’écran ou une photo plus légère.');
            return;
        }
        errorBox.hidden = true;
        setReceipt(file);
    });
    chosen.querySelector('.wallet-receipt-remove').addEventListener('click', () => { setReceipt(null); drop.focus(); });
    amountInput.addEventListener('input', () => amountInput.removeAttribute('aria-invalid'));

    setTimeout(() => amountInput.focus(), 100);

    const readReceipt = file => new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Impossible de lire le reçu. Choisissez une autre image.'));
        reader.readAsDataURL(file);
    });

    // The sheet stays open while sending, so an error keeps what the student typed.
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (sending) return;
        const amount = normalizeDepositAmount(amountInput.value);
        if (!amount) {
            showError('Indiquez le montant envoyé, par exemple 50 ou 25.50.', amountInput);
            return;
        }
        errorBox.hidden = true;
        sending = true;
        form.setAttribute('aria-busy', 'true');
        confirmBtn.disabled = true;
        confirmBtn.textContent = 'Envoi en cours…';
        try {
            const receipt = receiptFile ? await readReceipt(receiptFile) : null;
            await createPendingTransaction(amount, receipt);
            sending = false;
            close();
            showMessage(`Demande de ${amount} DT envoyée. Votre solde sera crédité après vérification.`, 'success');
            loadTransactions();
        } catch (error) {
            sending = false;
            showError(error.message || 'La demande n’a pas pu être envoyée. Réessayez.');
        } finally {
            form.removeAttribute('aria-busy');
            confirmBtn.disabled = false;
            confirmBtn.textContent = 'Envoyer la demande';
        }
    });

    popup.querySelector('#cancelTransactionBtn').onclick = close;
    popup.querySelector('.wallet-modal-close').onclick = close;
    popup.addEventListener('click', event => { if (event.target === popup) close(); });
};

/**
 * File a pending deposit request. Throws with the server's message when it is refused.
 */
async function createPendingTransaction(amount, receiptBase64 = null) {
    let res;
    try {
        res = await fetch('/api/user/transactions', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                amount,
                type: 'deposit',
                status: 'pending',
                payment_method: 'En attente de confirmation',
                transaction_code: 'TXN-' + Date.now(),
                description: 'Demande de dépôt',
                receipt_url: receiptBase64
            })
        });
    } catch {
        throw new Error('Connexion impossible. Vérifiez votre connexion internet et réessayez.');
    }
    if (res.status === 401) throw new Error('Votre session a expiré. Reconnectez-vous.');
    if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'La demande n’a pas pu être envoyée. Réessayez.');
    }
    return res.json();
}

/**
 * Show message notification
 */
function showMessage(message, type = 'info') {
    const messageDiv = document.createElement('div');
    messageDiv.className = `wallet-toast is-${type === 'error' || type === 'success' ? type : 'info'}`;
    messageDiv.setAttribute('role', type === 'error' ? 'alert' : 'status');
    messageDiv.textContent = message;
    document.body.appendChild(messageDiv);

    setTimeout(() => {
        messageDiv.remove();
    }, 3000);
}
