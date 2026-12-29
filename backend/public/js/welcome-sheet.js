// « Bienvenue » sheet on /dashboard for a new student who has not opened a lesson yet (server decides; see
// services/student-welcome.js). Shown once per browser: closing it or following one of its links remembers it, and
// opening a first lesson ends it on every device (server side). The page reloads on Turbo visits (turboReload).
// History: one entry is pushed while it is open (never two), so Android back closes it instead of leaving the
// dashboard; closing it any other way pops that entry again. Links pop it first, then navigate, so Back from the
// lesson lands on the dashboard without a stale « sheet open » entry.
(function () {
    const sheet = document.getElementById('welcome-sheet');
    if (!sheet || typeof sheet.showModal !== 'function') return;
    const key = 'synta:welcome-closed:' + (sheet.dataset.user || '');
    const remember = () => { try { localStorage.setItem(key, '1'); } catch {} };
    try { if (localStorage.getItem(key) === '1') { sheet.remove(); return; } } catch {}

    // The reservation dialog is the welcome for this visit. Never stack the two dialogs.
    if (new URLSearchParams(location.search).get('reservedSession') || document.querySelector('#event-modal[open]')) {
        sheet.remove();
        return;
    }

    let pushed = false;
    let pendingHref = null;
    let returnFocus = null;

    const restoreFocus = () => {
        if (returnFocus && returnFocus !== document.body && returnFocus.isConnected) { returnFocus.focus({ preventScroll: true }); return; }
        // Opened on page load: nothing was focused before. Start keyboard users at the top of the dashboard.
        const heading = document.querySelector('#greeting-section h1');
        if (heading) { heading.setAttribute('tabindex', '-1'); heading.focus({ preventScroll: true }); }
    };

    const close = ({ fromHistory = false } = {}) => {
        remember();
        if (sheet.open) sheet.close();
        if (pushed && !fromHistory && history.state?.syntaWelcome) history.back();
        pushed = false;
        restoreFocus();
    };

    const go = href => { pendingHref = null; window.location.assign(href); };

    sheet.querySelectorAll('[data-welcome-close]').forEach(button => button.addEventListener('click', () => close()));
    sheet.addEventListener('cancel', event => { event.preventDefault(); close(); });
    // Tap on the dimmed backdrop (outside the sheet box) closes it too.
    sheet.addEventListener('click', event => { if (event.target === sheet) close(); });

    sheet.querySelectorAll('[data-welcome-go]').forEach(link => link.addEventListener('click', event => {
        remember();
        if (link.hasAttribute('data-welcome-bugi')) {
            // Code Pratique opens Bugi's conversation once on arrival (localStorage: it may be a new tab).
            try { localStorage.setItem('synta:open-bugi', '1'); } catch {}
        }
        // New tab / window: leave the sheet and history alone.
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        if (link.target === '_blank') { close(); return; } // Synta Studio on a computer: the dashboard stays open here
        if (!pushed || !history.state?.syntaWelcome) return; // plain navigation
        event.preventDefault();
        pendingHref = link.href;
        pushed = false;
        if (sheet.open) sheet.close();
        history.back();
        // popstate normally arrives within a frame; never leave the student stuck if it does not.
        setTimeout(() => { if (pendingHref) go(pendingHref); }, 600);
    }));

    window.addEventListener('popstate', () => {
        if (pendingHref) { go(pendingHref); return; }
        if (sheet.open) close({ fromHistory: true });
    });

    const open = () => {
        returnFocus = document.activeElement;
        if (sheet.open) sheet.removeAttribute('open'); // a restored page snapshot may keep it; showModal would throw
        sheet.showModal();
        if (!history.state?.syntaWelcome) {
            // Keep Turbo's state on the extra entry (same pattern as the course player and the wallet sheet).
            try { history.pushState({ ...(history.state || {}), syntaWelcome: true }, ''); pushed = true; } catch {}
        } else {
            pushed = true; // reloaded while open: reuse the entry instead of stacking another one
        }
        sheet.querySelector('.welcome-sheet__primary')?.focus();
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', open, { once: true });
    else open();
})();
