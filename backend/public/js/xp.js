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
    const xpButton = document.querySelector('[data-xp-button]');
    if (xpButton) {
      const text = `${number(progress.total)} XP, niveau ${progress.level}${progress.rank ? ', rang ' + progress.rank.label : ''}`;
      xpButton.setAttribute('aria-label', `Mes XP : ${text}`);
      xpButton.title = `Tes XP gagnés en apprenant : ${text}`;
    }
    renderStreak(summary.streak);
    document.querySelectorAll('[data-achievements-count]').forEach(node => {
      node.textContent = summary.achievements ? `${summary.achievements.earned}/${summary.achievements.total}` : '';
    });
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

  // ── Learning streak (Phase 3D): numbers from the server, words chosen here, never a reproach ──
  const plural = (count, word) => `${count} ${word}${count > 1 ? 's' : ''}`;
  const streakArt = current => (current >= 7 ? 'active' : current >= 1 ? 'warm' : 'inactive');
  function streakMessage(streak) {
    if (streak.learnedToday) return 'Bravo, ta journée compte ! Reviens demain pour continuer ta série.';
    if (streak.current > 0) return 'Ta série t’attend : un exercice réussi aujourd’hui la prolonge.';
    if (streak.longest > 0) return 'Content de te revoir ! Un exercice réussi aujourd’hui relance ta série.';
    return 'Réussis un exercice aujourd’hui pour lancer ta série.';
  }
  function renderStreak(streak) {
    if (!streak) return;
    const art = streakArt(streak.current);
    document.querySelectorAll('[data-streak-icon]').forEach(node => { node.src = `/source/gamification/streak-${art}-${node.dataset.streakIcon}.webp`; });
    document.querySelectorAll('[data-streak-current]').forEach(node => { node.textContent = String(streak.current); });
    const title = streak.current > 0 ? `${plural(streak.current, 'jour')} d’affilée` : 'Pas encore de série';
    document.querySelectorAll('[data-streak-title]').forEach(node => { node.textContent = title; });
    document.querySelectorAll('[data-streak-longest]').forEach(node => { node.textContent = streak.longest > 0 ? `Record : ${plural(streak.longest, 'jour')}` : ''; });
    document.querySelectorAll('[data-streak-message]').forEach(node => { node.textContent = streakMessage(streak); });
    const button = document.querySelector('[data-streak-button]');
    if (button) {
      const label = `Ma série : ${streak.current > 0 ? plural(streak.current, 'jour') + ' d’affilée' : 'pas encore commencée'}${streak.learnedToday ? ', journée validée' : ''}`;
      button.setAttribute('aria-label', label);
      button.title = `${label}. Une journée compte dès que tu réussis une activité.`;
    }
    document.querySelectorAll('[data-streak-week]').forEach(list => {
      list.replaceChildren(...streak.recent.map((entry, index) => {
        const date = new Date(entry.day + 'T12:00:00Z');
        const item = document.createElement('li');
        item.className = (entry.done ? 'is-done' : '') + (index === streak.recent.length - 1 ? ' is-today' : '');
        const letter = document.createElement('span');
        letter.className = 'hdr-week__day'; letter.setAttribute('aria-hidden', 'true');
        letter.textContent = date.toLocaleDateString('fr-FR', { weekday: 'narrow', timeZone: 'UTC' });
        const dot = document.createElement('span');
        dot.className = 'hdr-week__dot'; dot.setAttribute('aria-hidden', 'true');
        const label = document.createElement('span');
        label.className = 'sr-only';
        label.textContent = `${date.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })} : ${entry.done ? 'journée d’apprentissage' : 'pas d’activité'}`;
        item.append(letter, dot, label);
        return item;
      }));
    });
  }

  // ── Header popovers (XP and streak): same look as the header menus; Escape, outside click and Tab close them ──
  function popoverButton(popover) { return document.querySelector(`[data-progress-open="${popover.id}"]`); }
  function closePopovers({ restoreFocus = false } = {}) {
    document.querySelectorAll('.hdr-pop.active').forEach(popover => {
      popover.classList.remove('active');
      const button = popoverButton(popover);
      button?.setAttribute('aria-expanded', 'false');
      if (restoreFocus) button?.focus();
    });
  }
  document.addEventListener('click', event => {
    const opener = event.target.closest?.('[data-progress-open]');
    if (opener) {
      const popover = document.getElementById(opener.dataset.progressOpen);
      const opening = popover && !popover.classList.contains('active');
      closePopovers();
      if (!opening) return;
      // One header menu at a time (profile and notifications are handled by user.js).
      document.querySelectorAll('#profileDropdown.active, #notificationDropdown.active').forEach(menu => menu.classList.remove('active'));
      if (typeof window.syncHeaderMenuState === 'function') window.syncHeaderMenuState();
      popover.classList.add('active');
      opener.setAttribute('aria-expanded', 'true');
      requestAnimationFrame(() => (popover.querySelector('a[href]') || popover).focus({ preventScroll: true }));
      return;
    }
    if (!event.target.closest?.('.hdr-pop')) closePopovers();
    else if (event.target.closest('.hdr-pop a[href]')) closePopovers(); // the header survives Turbo visits
  });
  document.addEventListener('keydown', event => {
    const open = document.querySelector('.hdr-pop.active');
    if (!open) return;
    if (event.key === 'Escape') { event.preventDefault(); closePopovers({ restoreFocus: true }); }
    else if (event.key === 'Tab') {
      const items = [...open.querySelectorAll('a[href], button')];
      const last = items.at(-1);
      if (!items.length || (!event.shiftKey && document.activeElement === last) || (event.shiftKey && document.activeElement === (items[0] || open))) closePopovers();
    }
  });
  document.addEventListener('turbo:visit', () => closePopovers());

  // ── Achievement celebration: one note for everything unlocked together, official artwork first ──
  const shownAchievements = new Set(); // a refresh racing the « seen » request never shows the same success twice
  function celebrateAchievements(all) {
    const list = (all || []).filter(item => !shownAchievements.has(item.key));
    if (!list.length) return;
    list.forEach(item => shownAchievements.add(item.key));
    const [first] = list;
    const many = list.length > 1;
    toast({
      kind: 'achievement', icon: first.artLarge, duration: 12000,
      eyebrow: first.personal && !many ? 'Succès personnel' : null,
      title: many ? `${list.length} nouveaux succès !` : `Nouveau succès : ${first.title}`,
      text: many ? list.map(item => item.title).join(', ') : first.message,
      action: { href: '/app/succes', label: 'Voir mes succès' },
    });
    fetch('/api/learning/achievements/seen', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keys: list.map(item => item.key) }) }).catch(() => {});
    if (summary?.achievements) summary.achievements.celebrate = [];
  }

  async function refresh() {
    if (!document.querySelector('[data-xp-menu], [data-xp-panel]')) return null;
    loading ??= fetch('/api/learning/xp/summary', { credentials: 'include', headers: { Accept: 'application/json' } })
      .then(response => (response.ok ? response.json() : null))
      .then(data => {
        if (!data?.success) return null;
        summary = data;
        render();
        if (data.celebrate && data.celebrate.level > celebratedHere) celebrate(data.celebrate.level, data.celebrate.rankUp ? data.celebrate.rank : null);
        celebrateAchievements(data.achievements?.celebrate);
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
  function toast({ kind = 'xp', icon, title, text, amount = null, duration = 4000, eyebrow = null, action = null }) {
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
    if (eyebrow) { const note = document.createElement('span'); note.className = 'xp-toast__eyebrow'; note.textContent = eyebrow; body.appendChild(note); }
    if (title) { const strong = document.createElement('span'); strong.className = 'xp-toast__title'; strong.textContent = title; body.appendChild(strong); }
    if (text) { const line = document.createElement('span'); line.className = 'xp-toast__label'; line.textContent = text; body.appendChild(line); }
    if (action) { const link = document.createElement('a'); link.className = 'xp-toast__action'; link.href = action.href; link.textContent = action.label; body.appendChild(link); }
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

  let celebratedHere = 0;
  function celebrate(level, rank) {
    celebratedHere = Math.max(celebratedHere, level);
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
    // Phase 3D: the same action may have extended the streak or unlocked a success (one summary request, no polling).
    if (document.querySelector('[data-streak-button]')) refresh();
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
