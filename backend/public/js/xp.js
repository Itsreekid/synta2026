/* XP, levels and ranks for the student (Learning engine Phase 2). Loaded only when XP is on for this student.
   window.SyntaXP.reward(xp)  shows the feedback of an award returned by the server (never computed here)
   window.SyntaXP.inline(xp)  a small inline line for result screens (practice sheet, mini-défi results)
   window.SyntaXP.refresh()   reloads /api/learning/xp/summary into the profile menu and the profile page
   Level-ups are shown once (acknowledged on the server), as notes near the bottom of the screen: never a dialog,
   never a sound, no animation under prefers-reduced-motion. Everything here is private to the student. */
(function () {
  if (window.SyntaXP) { window.SyntaXP.refresh(); return; }
  const RANK_ART = new Set(['novice', 'learner', 'explorer', 'achiever', 'builder', 'specialist', 'expert', 'master', 'grandmaster', 'legend']);
  const CAP_MESSAGE = 'Objectif XP atteint ! Bravo, tu peux continuer à apprendre à ton rythme.';
  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const number = value => Number(value || 0).toLocaleString('fr-FR');
  const badge = (rank, size) => rank && RANK_ART.has(rank.key) ? `/source/gamification/rank-${rank.key}-${size}.webp` : `/source/gamification/xp-shield-${size >= 192 ? 192 : 96}.webp`;
  let summary = null;
  let loading = null;

  function nextText(progress) {
    if (progress.nextLevelAt === null) return `${number(progress.total)} XP au total`;
    return `${number(progress.nextLevelAt - progress.total)} XP avant le niveau ${progress.level + 1}`;
  }
  function percent(progress) {
    return progress.levelSpan ? Math.max(0, Math.min(100, Math.round((progress.intoLevel / progress.levelSpan) * 100))) : 100;
  }

  function render() {
    if (!summary) return;
    const { progress, today, ranks } = summary;
    document.querySelectorAll('[data-xp-level]').forEach(node => { node.textContent = `Niveau ${progress.level}`; });
    document.querySelectorAll('[data-xp-rank]').forEach(node => { node.textContent = progress.rank ? progress.rank.label : ''; });
    document.querySelectorAll('[data-xp-next]').forEach(node => { node.textContent = nextText(progress); });
    document.querySelectorAll('[data-xp-fill]').forEach(node => { node.style.width = percent(progress) + '%'; });
    document.querySelectorAll('[data-xp-bar]').forEach(node => node.setAttribute('aria-valuenow', String(percent(progress))));
    document.querySelectorAll('[data-xp-badge]').forEach(node => {
      const size = node.closest('[data-xp-panel]') ? 192 : 96;
      node.src = badge(progress.rank, size);
      node.alt = progress.rank ? `Rang ${progress.rank.label}` : '';
    });
    document.querySelectorAll('[data-xp-total]').forEach(node => { node.textContent = number(progress.total); });
    // Today's XP only: the daily maximum is a limit, not a goal, so it is never shown as « x sur 150 ».
    document.querySelectorAll('[data-xp-today]').forEach(node => {
      node.textContent = today.reached ? CAP_MESSAGE : `Aujourd’hui : ${today.earned > 0 ? '+' : ''}${number(today.earned)} XP`;
    });
    const menu = document.querySelector('[data-xp-menu]');
    if (menu) menu.setAttribute('aria-label', `Ma progression : niveau ${progress.level}${progress.rank ? ', rang ' + progress.rank.label : ''}`);
    document.querySelectorAll('[data-xp-ranks]').forEach(list => {
      if (!ranks?.length) return;
      list.replaceChildren(...ranks.map(rank => {
        const item = document.createElement('li');
        const reached = progress.level >= rank.firstLevel;
        const current = progress.rank && progress.rank.position === rank.position;
        item.className = current ? 'is-current' : reached ? 'is-reached' : 'is-locked';
        if (current) item.setAttribute('aria-current', 'step');
        const image = document.createElement('img');
        image.src = badge(rank, 96); image.width = 44; image.height = 44; image.loading = 'lazy'; image.alt = '';
        const label = document.createElement('span');
        label.textContent = rank.label;
        item.title = reached ? `${rank.label} (niveau ${rank.firstLevel})` : `${rank.label} : à partir du niveau ${rank.firstLevel}`;
        item.append(image, label);
        return item;
      }));
    });
  }

  async function refresh() {
    if (!document.querySelector('[data-xp-menu], [data-xp-panel]')) return null;
    loading ??= fetch('/api/learning/xp/summary', { credentials: 'include', headers: { Accept: 'application/json' } })
      .then(response => (response.ok ? response.json() : null))
      .then(data => {
        if (!data?.success) return null;
        summary = data;
        render();
        if (data.celebrate) celebrate(data.celebrate.level, data.celebrate.rankUp ? data.celebrate.rank : null);
        return data;
      })
      .catch(() => null)
      .finally(() => { loading = null; });
    return loading;
  }

  // ── Notes near the bottom of the screen ──
  function stack() {
    let node = document.getElementById('xp-toasts');
    if (!node) {
      node = document.createElement('div');
      node.id = 'xp-toasts';
      node.className = 'xp-toasts';
      node.setAttribute('role', 'status');
      node.setAttribute('aria-live', 'polite');
      document.body.appendChild(node);
    }
    return node;
  }
  function toast({ kind = 'xp', icon, title, text, amount = null, duration = 4000 }) {
    const node = document.createElement('div');
    node.className = `xp-toast xp-toast--${kind}`;
    const image = document.createElement('img');
    image.className = 'xp-toast__icon'; image.src = icon; image.alt = '';
    const body = document.createElement('div');
    body.className = 'xp-toast__body';
    if (amount !== null) {
      const value = document.createElement('span');
      value.className = 'xp-toast__amount';
      value.textContent = `+${amount} XP`;
      body.appendChild(value);
      if (!reducedMotion() && amount > 1) {
        const started = performance.now();
        const step = now => {
          const share = Math.min(1, (now - started) / 450);
          value.textContent = `+${Math.max(1, Math.round(amount * share))} XP`;
          if (share < 1) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }
    }
    if (title) { const strong = document.createElement('span'); strong.className = 'xp-toast__title'; strong.textContent = title; body.appendChild(strong); }
    if (text) { const line = document.createElement('span'); line.className = 'xp-toast__label'; line.textContent = text; body.appendChild(line); }
    const close = document.createElement('button');
    close.type = 'button'; close.className = 'xp-toast__close'; close.setAttribute('aria-label', 'Masquer');
    close.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
    node.append(image, body, close);
    let timer;
    const leave = () => {
      clearTimeout(timer);
      if (reducedMotion()) return node.remove();
      node.classList.add('is-leaving');
      node.addEventListener('animationend', () => node.remove(), { once: true });
    };
    close.addEventListener('click', leave);
    const arm = () => { clearTimeout(timer); timer = setTimeout(leave, duration); };
    node.addEventListener('pointerenter', () => clearTimeout(timer));
    node.addEventListener('pointerleave', arm);
    node.addEventListener('focusin', () => clearTimeout(timer));
    node.addEventListener('focusout', arm);
    stack().appendChild(node);
    arm();
    return node;
  }

  function celebrate(level, rank) {
    if (rank) {
      toast({ kind: 'rank', icon: badge(rank, 192), title: `Nouveau rang : ${rank.label}`, text: `Tu as atteint le niveau ${level}. Continue à ton rythme.`, duration: 9000 });
    } else {
      toast({ kind: 'level', icon: '/source/gamification/level-up-192.webp', title: `Niveau ${level} atteint`, text: 'Bien joué ! Chaque exercice réussi te fait progresser.', duration: 7000 });
    }
    fetch('/api/learning/xp/celebrated', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ level }) }).catch(() => {});
    if (summary) summary.celebrate = null;
  }

  /** Feedback for an award returned by the server ({ status, awarded, label, progress, levelUp, rankUp, today }). */
  function reward(xp) {
    if (!xp || typeof xp !== 'object') return;
    if (xp.awarded > 0) toast({ icon: '/source/gamification/xp-bolt.svg', amount: xp.awarded, text: xp.status === 'partial' ? CAP_MESSAGE : xp.label });
    else if (xp.status === 'capped') toast({ icon: '/source/gamification/xp-bolt.svg', title: 'Objectif XP atteint !', text: 'Bravo, tu peux continuer à apprendre à ton rythme.' });
    if (xp.progress) {
      summary = { ...(summary || {}), progress: xp.progress, today: xp.today || summary?.today || { earned: 0, cap: 150, reached: false } };
      render();
    }
    if (xp.levelUp) celebrate(xp.levelUp.to, xp.rankUp || null);
  }

  /** A short line for result screens; null when there is nothing to say. */
  function inline(xp, { already = false } = {}) {
    const line = document.createElement('p');
    line.className = 'xp-inline';
    const icon = document.createElement('img');
    icon.src = '/source/gamification/xp-bolt.svg'; icon.alt = '';
    const text = document.createElement('span');
    if (xp?.awarded > 0) text.textContent = `+${xp.awarded} XP`;
    else if (xp?.status === 'capped') { text.textContent = 'Objectif XP du jour atteint'; line.classList.add('xp-inline--muted'); }
    else if (already) { text.textContent = 'XP déjà obtenus pour cet exercice'; line.classList.add('xp-inline--muted'); }
    else return null;
    line.append(icon, text);
    return line;
  }

  // ── Private history sheet. Opening adds a history entry, so Android Back (and Escape) closes it. ──
  let sheet = null;
  let cursor = null;
  const when = value => new Date(value).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
  async function loadHistory(list, more) {
    more.disabled = true;
    try {
      const response = await fetch('/api/learning/xp/history' + (cursor ? `?before=${encodeURIComponent(cursor)}` : ''), { credentials: 'include' });
      const data = response.ok ? await response.json() : null;
      if (!data?.success) throw new Error('history');
      if (!data.entries.length && !list.children.length) {
        const empty = document.createElement('li');
        empty.className = 'xp-sheet__empty';
        empty.textContent = 'Tes XP apparaîtront ici dès ton premier exercice réussi.';
        list.appendChild(empty);
      }
      for (const entry of data.entries) {
        const item = document.createElement('li');
        const what = document.createElement('span'); what.className = 'xp-sheet__what'; what.textContent = entry.label;
        const amount = document.createElement('span'); amount.className = 'xp-sheet__amount' + (entry.amount < 0 ? ' is-negative' : '');
        amount.textContent = `${entry.amount > 0 ? '+' : ''}${entry.amount} XP`;
        item.append(what, amount);
        if (entry.title) { const title = document.createElement('span'); title.className = 'xp-sheet__title'; title.dir = 'auto'; title.textContent = entry.title; item.appendChild(title); }
        const date = document.createElement('span'); date.className = 'xp-sheet__when'; date.textContent = when(entry.at); item.appendChild(date);
        list.appendChild(item);
      }
      cursor = data.nextCursor;
      more.hidden = !cursor;
    } catch {
      more.hidden = false;
      more.textContent = 'Réessayer';
    } finally {
      more.disabled = false;
    }
  }
  function closeSheet(fromHistory = false) {
    if (!sheet || sheet.hidden) return;
    sheet.hidden = true;
    document.removeEventListener('keydown', onSheetKey);
    sheet.opener?.focus();
    if (!fromHistory && history.state?.xpHistory) history.back();
  }
  function onSheetKey(event) { if (event.key === 'Escape') { event.preventDefault(); closeSheet(); } }
  function openSheet(opener) {
    if (!sheet) {
      sheet = document.createElement('div');
      sheet.className = 'xp-sheet';
      sheet.hidden = true;
      sheet.innerHTML = `<div class="xp-sheet__panel" role="dialog" aria-modal="true" aria-labelledby="xp-sheet-title">
          <div class="xp-sheet__head"><h2 id="xp-sheet-title">Historique de mes XP</h2>
          <button type="button" class="xp-sheet__close" aria-label="Fermer l’historique"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></button></div>
          <div class="xp-sheet__scroll"><ul class="xp-sheet__list"></ul><div class="xp-sheet__foot"><button type="button" class="xp-sheet__more" hidden>Voir plus</button></div></div>
        </div>`;
      sheet.addEventListener('click', event => { if (event.target === sheet) closeSheet(); });
      sheet.querySelector('.xp-sheet__close').addEventListener('click', () => closeSheet());
      sheet.querySelector('.xp-sheet__more').addEventListener('click', event => loadHistory(sheet.querySelector('.xp-sheet__list'), event.currentTarget));
      document.body.appendChild(sheet);
    }
    const list = sheet.querySelector('.xp-sheet__list');
    const more = sheet.querySelector('.xp-sheet__more');
    list.replaceChildren(); cursor = null; more.textContent = 'Voir plus';
    sheet.opener = opener;
    sheet.hidden = false;
    history.pushState({ ...(history.state || {}), xpHistory: true }, '');
    document.addEventListener('keydown', onSheetKey);
    sheet.querySelector('.xp-sheet__close').focus();
    void loadHistory(list, more);
  }
  window.addEventListener('popstate', () => closeSheet(true));
  document.addEventListener('click', event => {
    const opener = event.target.closest?.('[data-xp-history-open]');
    if (opener) { event.preventDefault(); openSheet(opener); }
  });
  document.addEventListener('turbo:before-cache', () => { if (sheet) { sheet.remove(); sheet = null; } document.getElementById('xp-toasts')?.remove(); });

  window.SyntaXP = { reward, inline, refresh, celebrate };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', refresh, { once: true });
  else refresh();
  document.addEventListener('turbo:load', () => refresh());
})();
