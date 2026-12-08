/* Learning sounds (Phase 3D polish): one small service for every learning reward sound.
   window.SyntaSound.play(event)  plays one of EVENTS after a student action (never on page load or replay)
   window.SyntaSound.enabled()    the student's choice, stored on this device (on by default)
   window.SyntaSound.setEnabled(on)
   Rules: one sound at a time. Events fired together (within GROUP_MS) play only the highest priority one, and a
   playing sound is never interrupted by a lower or equal one. Playback refused by the browser (autoplay policy,
   missing file) is ignored silently. Files are official Synta assets in /source/sounds/; an event with no file yet
   stays silent without requesting anything (AVAILABLE lists the delivered files). No dependency, no external call. */
(function () {
  if (window.SyntaSound) return;
  const EVENTS = { 'answer-incorrect': 1, 'answer-correct': 2, 'xp-gained': 3, 'streak-extended': 4, 'quiz-complete': 5, 'level-up': 6, 'achievement-unlocked': 7 };
  // Add an event here once its official file is in /source/sounds/<event>.mp3 (nothing is requested before that).
  // Official Synta Academy pack (original synthesized audio, delivered 2026-12-09).
  const AVAILABLE = new Set(['answer-correct', 'answer-incorrect', 'xp-gained', 'streak-extended', 'quiz-complete', 'level-up', 'achievement-unlocked']);
  const VOLUME = { 'achievement-unlocked': 0.6, 'level-up': 0.55 };
  const GROUP_MS = 160;
  const HOLD_MS = 900;
  const KEY = 'synta.sounds';
  const audio = new Map();
  let pending = null;
  let timer = null;
  let current = null; // { event, until, element }

  function enabled() {
    try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; }
  }
  function setEnabled(on) {
    try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* private mode: the choice lasts for this page */ }
    if (!on && current?.element) { current.element.pause(); current = null; }
    renderToggles();
  }

  function element(event) {
    if (!AVAILABLE.has(event)) return null;
    if (!audio.has(event)) {
      const node = new Audio(`/source/sounds/${event}.mp3`);
      node.preload = 'auto';
      node.volume = VOLUME[event] || 0.45;
      node.addEventListener('error', () => AVAILABLE.delete(event), { once: true });
      audio.set(event, node);
    }
    return audio.get(event);
  }

  function flush() {
    timer = null;
    const event = pending;
    pending = null;
    if (!event || !enabled()) return;
    const now = performance.now();
    if (current && now < current.until && EVENTS[event] <= EVENTS[current.event]) return;
    if (current?.element) { current.element.pause(); }
    const node = element(event);
    current = { event, until: now + HOLD_MS, element: node };
    document.dispatchEvent(new CustomEvent('synta:sound', { detail: { event } })); // tests and future analytics hooks
    if (!node) return;
    try {
      node.currentTime = 0;
      const playing = node.play();
      if (playing?.catch) playing.catch(() => {});
    } catch { /* playback refused: feedback stays visual */ }
  }

  function play(event) {
    if (!(event in EVENTS) || !enabled()) return;
    if (!pending || EVENTS[event] > EVENTS[pending]) pending = event;
    if (!timer) timer = setTimeout(flush, GROUP_MS);
  }

  // « Sons » switch in the profile menu (and anywhere with data-sound-toggle): a menuitemcheckbox kept in sync.
  function renderToggles() {
    const on = enabled();
    document.querySelectorAll('[data-sound-toggle]').forEach(node => {
      node.setAttribute('aria-checked', on ? 'true' : 'false');
      const state = node.querySelector('[data-sound-state]');
      if (state) state.textContent = on ? 'Activés' : 'Coupés';
    });
  }
  document.addEventListener('click', event => {
    const toggle = event.target.closest?.('[data-sound-toggle]');
    if (toggle) { event.preventDefault(); setEnabled(!enabled()); }
  });
  document.addEventListener('turbo:load', renderToggles);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', renderToggles, { once: true });
  else renderToggles();

  window.SyntaSound = { play, enabled, setEnabled, events: Object.keys(EVENTS) };
})();
