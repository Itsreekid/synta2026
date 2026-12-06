// « Bienvenue » sheet on /dashboard for a new student who has not opened a lesson yet (server decides; see
// services/student-welcome.js). Shown once per browser: closing it or following one of its links remembers it.
// Android back closes it (a history entry is pushed while it is open). The page reloads on Turbo visits.
(function () {
    const sheet = document.getElementById('welcome-sheet');
    if (!sheet || typeof sheet.showModal !== 'function') return;
    const key = 'synta:welcome-closed:' + (sheet.dataset.user || '');
    const remember = () => { try { localStorage.setItem(key, '1'); } catch {} };
    try { if (localStorage.getItem(key) === '1') { sheet.remove(); return; } } catch {}

    let pushed = false;
    const close = ({ fromHistory = false } = {}) => {
        remember();
        if (sheet.open) sheet.close();
        if (pushed && !fromHistory && history.state?.syntaWelcome) history.back();
        pushed = false;
    };

    sheet.querySelector('[data-welcome-close]').addEventListener('click', () => close());
    sheet.addEventListener('cancel', event => { event.preventDefault(); close(); });
    // Tap on the dimmed backdrop (outside the sheet box) closes it too.
    sheet.addEventListener('click', event => { if (event.target === sheet) close(); });
    sheet.querySelectorAll('[data-welcome-go]').forEach(link => link.addEventListener('click', remember));
    window.addEventListener('popstate', () => { if (sheet.open) close({ fromHistory: true }); });

    const open = () => {
        if (sheet.open) sheet.removeAttribute('open'); // a restored page snapshot may keep it; showModal would throw
        sheet.showModal();
        try { history.pushState({ ...(history.state || {}), syntaWelcome: true }, ''); pushed = true; } catch {}
        sheet.querySelector('.welcome-sheet__primary')?.focus();
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', open, { once: true });
    else open();
})();
