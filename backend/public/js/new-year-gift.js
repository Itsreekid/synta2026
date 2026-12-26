/* « Cadeau du Nouvel An »: Bugi, fireworks that draw the year, and a box to open (services/new-year-gift.js).
   Student dashboard: the #new-year-gift button carries { season, firstName, seen }. The pop-up opens by itself once, never
   over another dialog; the button stays until the gift is opened. The server decides and credits the content.
   Admin preview: SyntaNewYearGift.show({ season, firstName, preview: { gift } }) shows given content and sends nothing.
   Like the welcome sheet, one history entry is pushed while it is open, so Android Back closes it. */
(() => {
  if (window.SyntaNewYearGift) return;
  const BOX = `<svg viewBox="0 0 200 190" aria-hidden="true" focusable="false">
    <defs><linearGradient id="ny-b1" x2="1" y2="1"><stop stop-color="#ffb71b"/><stop offset="1" stop-color="#f26a10"/></linearGradient>
    <linearGradient id="ny-b2" x2="0" y2="1"><stop stop-color="#1c9cf0"/><stop offset="1" stop-color="#054886"/></linearGradient></defs>
    <path d="M22 78H178V174Q178 184 168 184H32Q22 184 22 174Z" fill="url(#ny-b1)"/><path d="M22 78H178V92H22Z" fill="#a94306" opacity=".35"/><path d="M84 78H116V184H84Z" fill="url(#ny-b2)"/>
    <g class="ny-gift__lid"><rect x="12" y="50" width="176" height="34" rx="8" fill="url(#ny-b1)"/><path d="M84 50H116V84H84Z" fill="#1786d8"/>
    <path d="M100 50C70 48 40 34 50 16S92 18 100 50ZM100 50C130 48 160 34 150 16S108 18 100 50Z" fill="url(#ny-b2)" stroke="#043a6e" stroke-width="2"/><rect x="88" y="36" width="24" height="18" rx="7" fill="#1c9cf0"/></g></svg>`;
  // Years with their own Bugi (bugi-new-year-<year>.webp, 473×600). Any other year: the usual Bugi with a drawn hat and scarf.
  const YEAR_BUGI = new Set([2027]);
  // Coordinates match mini-bugi-dashboard.webp (same as partials/winter-scarf.ejs).
  const HAT = `<svg viewBox="0 0 511 480" focusable="false">
    <defs><linearGradient id="ny-knit" x2="0" y2="1"><stop stop-color="#ffbf55"/><stop offset=".5" stop-color="#ff841d"/><stop offset="1" stop-color="#d8490c"/></linearGradient>
    <clipPath id="ny-dome"><path d="M136 80C142-28 214-74 287-66S414 14 408 104Q276 2 136 80Z"/></clipPath></defs>
    <g fill="url(#ny-knit)" stroke="#ae390a" stroke-width="2" stroke-linejoin="round">
    <path d="M208 276Q170 311 114 290L103 326Q164 356 222 297Z"/><path d="M212 281Q181 321 142 339L163 373Q221 343 240 292Z"/>
    <path d="M186 247Q238 273 327 270Q339 275 329 290Q262 320 201 292Q174 277 186 247Z"/><path d="M136 80C142-28 214-74 287-66S414 14 408 104Q276 2 136 80Z"/></g>
    <g clip-path="url(#ny-dome)" fill="none" stroke="#ffefce" stroke-width="13"><path d="M128 32Q276-58 424 52"/><path stroke="#b8400a" stroke-opacity=".5" stroke-width="4" d="M128 6Q276-84 424 26M128 56Q276-34 424 76"/></g>
    <path d="M128 92Q270-6 416 116" fill="none" stroke="#b9d9ee" stroke-width="46" stroke-linecap="round"/><path d="M128 90Q270-8 416 114" fill="none" stroke="#fff" stroke-width="40" stroke-linecap="round"/>
    <path d="M128 90Q270-8 416 114" fill="none" stroke="#d3e8f6" stroke-width="34" stroke-dasharray="3 13"/><circle cx="294" cy="-84" r="35" fill="#fff" stroke="#b9d9ee" stroke-width="4"/>
    <path d="M276-98q8-9 20-9M272-78q2 8 9 13M306-64q10-4 13-13" fill="none" stroke="#c6e0f1" stroke-width="5" stroke-linecap="round"/></svg>`;

  /* Fireworks: four rockets, whose sparks settle into the digits of the year. On opening, the digits fade out (the badge
     carries the year) and confetti leaves the box. */
  function fireworks(dialog, canvas, year) {
    const ctx = canvas.getContext("2d"), still = matchMedia("(prefers-reduced-motion:reduce)").matches;
    const tones = ["#ffb71b", "#ff8a1f", "#7fd6ff", "#ffffff"], H = 420;
    let W = 0, stars = [], confetti = [], started = performance.now(), leaving = 0, frameId = 0;
    const ease = v => 1 - Math.pow(1 - v, 3);
    function setup() {
      const density = Math.min(devicePixelRatio || 1, 2);
      W = dialog.clientWidth; canvas.width = W * density; canvas.height = H * density; ctx.setTransform(density, 0, 0, density, 0, 0);
      const sheet = document.createElement("canvas"); sheet.width = W; sheet.height = H;
      const pen = sheet.getContext("2d", { willReadFrequently: true });
      pen.font = `800 ${Math.min(132, W * .3)}px Manrope,"Segoe UI",sans-serif`; pen.textBaseline = "middle"; pen.textAlign = "center";
      const step = pen.measureText("0").width * 1.12;
      stars = [];
      String(year).split("").forEach((digit, n) => {
        const cx = W / 2 + (n - 1.5) * step, cy = 122;
        pen.clearRect(0, 0, W, H); pen.fillText(digit, cx, cy);
        const pixels = pen.getImageData(0, 0, W, H).data;
        for (let y = 40; y < 215; y += 5) for (let x = 0; x < W; x += 5) if (pixels[(y * W + x) * 4 + 3] > 120) {
          const angle = Math.random() * 6.283, reach = 30 + Math.random() * 70;
          stars.push({ n, cx, cy, x: x + (Math.random() - .5) * 1.4, y: y + (Math.random() - .5) * 1.4, bx: cx + Math.cos(angle) * reach, by: cy + Math.sin(angle) * reach,
            c: tones[(Math.random() * (n % 2 ? 3 : 2.6)) | 0], s: 1.1 + Math.random() * 1.2, p: Math.random() * 6 });
        }
      });
    }
    const dot = (x, y, size, color) => { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, size, 0, 6.283); ctx.fill(); };
    function frame(now) {
      const t = still ? 9 : (now - started) / 1000;
      const shown = leaving ? still ? 0 : Math.max(0, 1 - (now - leaving) / 380) : 1;
      ctx.clearRect(0, 0, W, H);
      if (shown) for (let n = 0; n < 4; n++) {
        const u = (t - n * .22) / .55;
        if (u <= 0 || u >= 1) continue;
        const x = W / 2 + (n - 1.5) * W * .17, y = 236 - 110 * ease(u), trail = ctx.createLinearGradient(x, y, x, y + 46);
        trail.addColorStop(0, "#ffe2a0"); trail.addColorStop(1, "#ffb71b00");
        ctx.strokeStyle = trail; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 46); ctx.stroke();
      }
      if (shown) for (const s of stars) {
        const u = t - s.n * .22 - .55;
        if (u < 0) continue;
        const a = ease(Math.min(1, u / .45)), b = ease(Math.min(1, Math.max(0, (u - .5) / .8)));
        const ex = s.cx + (s.bx - s.cx) * a, ey = s.cy + (s.by - s.cy) * a;
        ctx.globalAlpha = still ? 1 : shown * (.8 + .2 * Math.sin(t * 2.2 + s.p));
        dot(ex + (s.x - ex) * b, ey + (s.y - ey) * b, s.s, s.c);
      }
      confetti = confetti.filter(c => now - c.at < c.life);
      for (const c of confetti) {
        const u = (now - c.at) / 1000;
        if (u < 0) continue;
        const drag = (1 - Math.exp(-2.6 * u)) / 2.6; // fast start, then it floats down
        ctx.save();
        ctx.globalAlpha = Math.min(1, (c.life - u * 1000) / 500);
        ctx.translate(c.x + c.vx * drag + Math.sin(u * 5 + c.p) * 5, c.y + c.vy * drag + 46 * u * u);
        ctx.rotate(c.p + u * c.spin); ctx.scale(1, Math.cos(u * 7 + c.p));
        ctx.fillStyle = c.c; ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h); ctx.restore();
      }
      ctx.globalAlpha = 1;
      if (!still) frameId = requestAnimationFrame(frame);
    }
    const resize = () => { setup(); if (still) frame(0); };
    addEventListener("resize", resize);
    setup(); frameId = requestAnimationFrame(frame);
    return {
      leave() { leaving = performance.now(); if (still) frame(leaving); },
      /** Confetti out of the box: (x, y) is its opening, in canvas pixels. */
      pop(x, y, delay) {
        if (still) return;
        const at = performance.now() + delay;
        for (let i = 0; i < 64; i++) {
          const angle = -Math.PI / 2 + (Math.random() - .5) * 1.9, speed = 260 + Math.random() * 520;
          confetti.push({ at, x: x + (Math.random() - .5) * 50, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, w: 4 + Math.random() * 3, h: 7 + Math.random() * 5,
            c: tones[i % 4], p: Math.random() * 6, spin: (Math.random() - .5) * 9, life: 1700 + Math.random() * 900 });
        }
      },
      stop() { cancelAnimationFrame(frameId); removeEventListener("resize", resize); },
    };
  }

  const node = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text !== undefined) el.textContent = text; return el; };
  const post = async path => {
    const response = await fetch("/api/new-year-gift/" + path, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: "{}" });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.success) throw new Error(data?.error || "Connexion impossible. Réessaie.");
    return data;
  };

  function show({ season, firstName, preview = null, onOpened = null }) {
    const opener = document.activeElement;
    const dialog = node("dialog", "ny-gift");
    dialog.setAttribute("aria-labelledby", "ny-gift-title");
    dialog.innerHTML = `<canvas aria-hidden="true"></canvas>
      <div class="ny-gift__top"><img src="/source/whiteorangeweb.webp" alt="Synta Academy"><button type="button" class="ny-gift__close" aria-label="Fermer">×</button></div>
      <div class="ny-gift__words" lang="ar-TN" dir="rtl"><h2 id="ny-gift-title" tabindex="-1"></h2><p></p></div>
      <div class="ny-gift__scene"><div class="ny-gift__light" aria-hidden="true"></div><div class="ny-gift__rays" aria-hidden="true"></div><img class="ny-gift__badge" alt="" hidden>
      <div class="ny-gift__bugi${YEAR_BUGI.has(season) ? " is-year" : ""}" aria-hidden="true">${YEAR_BUGI.has(season)
        ? `<img src="/source/bugi-new-year-${season}.webp" alt="" width="473" height="600">` : `<img src="/source/mini-bugi-dashboard.webp" alt="" width="511" height="480">${HAT}`}</div>
      <button type="button" class="ny-gift__box" aria-label="Ouvrir mon cadeau">${BOX}</button></div>
      <div class="ny-gift__foot"></div>`;
    const $ = name => dialog.querySelector(".ny-gift__" + name);
    const title = dialog.querySelector("h2"), lead = dialog.querySelector(".ny-gift__words p"), box = $("box"), foot = $("foot");
    title.append("عام سعيد");
    if (firstName) { title.append(" يا "); title.append(node("bdi", "", firstName)); }
    title.append("!");
    lead.append(node("bdi", "", "Bugi"), " حضّرلك هديّة. حلّ الصندوق وشوف شنوّة فيه.");
    const go = node("button", "ny-gift__cta", "Ouvrir mon cadeau");
    go.type = "button"; foot.append(go);

    let pushed = false, award = null, opened = false, sky;
    function close({ fromHistory = false } = {}) {
      if (!dialog.isConnected) return;
      removeEventListener("popstate", onBack);
      sky.stop(); dialog.close(); dialog.remove();
      if (pushed && !fromHistory && history.state?.syntaGift) history.back();
      if (opener?.isConnected && opener !== document.body && !opener.hidden) opener.focus({ preventScroll: true });
      if (award) window.SyntaXP?.reward(award); // XP float, new level: after the pop-up, never under it
    }
    const onBack = () => close({ fromHistory: true });

    const bugi = $("bugi"), badge = $("badge"), still = matchMedia("(prefers-reduced-motion:reduce)").matches;
    /** Position inside the card, which itself moves when its height changes. */
    const place = el => { const card = dialog.getBoundingClientRect(), r = el.getBoundingClientRect(); return { x: r.left - card.left, y: r.top - card.top, w: r.width }; };
    function countUp(target, to, delay) {
      const start = performance.now() + delay;
      const tick = now => {
        const u = Math.min(1, Math.max(0, (now - start) / 750));
        target.textContent = `+${Math.round(to * (1 - Math.pow(1 - u, 3)))} XP`;
        if (u < 1 && dialog.isConnected) requestAnimationFrame(tick);
      };
      tick(performance.now());
    }

    /* One sequence, timed with the keyframes of new-year-gift.css: the box glides to the middle (0–.5 s), gathers itself
       (.5–.8 s), the lid flies off (.8 s), the badge rises out of the box, then the words, XP and buttons arrive. */
    async function reveal({ gift, xp }) {
      opened = true; award = xp; box.disabled = true;
      badge.src = gift.badge.art;
      sky.leave();
      // The first words and button leave while the badge picture is prepared.
      const leaving = still ? [] : [$("words"), ...foot.children].map(el => el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, easing: "ease-out", fill: "forwards" }));
      await Promise.all([Promise.race([badge.decode().catch(() => {}), new Promise(done => setTimeout(done, 1500))]), ...leaving.map(a => a.finished)]);
      if (!dialog.isConnected) { onOpened?.(); return; }
      const from = { height: dialog.offsetHeight, box: place(box), bugi: place(bugi) };

      badge.hidden = false;
      dialog.classList.remove("is-busy"); dialog.classList.add("is-open"); leaving.forEach(a => a.cancel());
      title.textContent = "هذي هديّتك!";
      lead.dir = "auto"; lead.textContent = gift.message;
      const list = node("ul", "ny-gift__items");
      const item = (name, text) => { const li = node("li"), strong = node("strong", "", name); li.append(strong, node("span", "", text)); list.append(li); return strong; };
      if (gift.amount > 0) {
        const amount = item(`+${gift.amount} XP`, "Ajoutés à ton niveau"), bolt = node("img");
        bolt.src = "/source/gamification/xp-bolt.svg"; bolt.alt = "";
        amount.parentElement.className = "is-xp"; amount.parentElement.prepend(bolt);
        if (!still) countUp(amount, gift.amount, 1500);
      }
      item(`Badge ${gift.badge.title}`, "Dans Mes succès pour toujours");
      const link = node("a", "ny-gift__cta", gift.offers ? "Voir les offres" : "Voir mon badge");
      link.href = gift.offers ? "/app/offers" : "/app/succes";
      link.addEventListener("click", event => {
        if (preview) { event.preventDefault(); return; }
        // Replace the pop-up's history entry, so Back from the next page returns to the dashboard.
        if (!pushed || event.button || event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault(); location.replace(link.href);
      });
      const later = node("button", "ny-gift__later", "Fermer");
      later.type = "button"; later.addEventListener("click", () => close());
      foot.replaceChildren(list, link, later);
      dialog.scrollTop = 0; title.focus({ preventScroll: true });

      const to = { box: place(box), bugi: place(bugi) };
      if (!still) {
        const glide = { duration: 500, easing: "cubic-bezier(.65,0,.25,1)" };
        dialog.style.overflow = "hidden";
        dialog.animate([{ height: from.height + "px" }, { height: dialog.offsetHeight + "px" }], glide).onfinish = () => { dialog.style.overflow = ""; };
        for (const [el, key] of [[box, "box"], [bugi, "bugi"]]) {
          el.animate([{ transformOrigin: "0 0", transform: `translate(${from[key].x - to[key].x}px,${from[key].y - to[key].y}px) scale(${from[key].w / to[key].w})` },
            { transformOrigin: "0 0", transform: "none" }], glide);
        }
      }
      sky.pop(to.box.x + to.box.w / 2, to.box.y + to.box.w * .36, 810);
      onOpened?.();
    }
    let busy = false;
    async function unwrap() {
      if (busy || opened) return;
      busy = true; go.disabled = true; dialog.classList.add("is-busy"); foot.querySelector(".ny-gift__error")?.remove();
      try { await reveal(preview ?? await post("open")); }
      catch (error) { const note = node("p", "ny-gift__error", error.message); note.setAttribute("role", "alert"); foot.prepend(note); go.disabled = false; dialog.classList.remove("is-busy"); }
      finally { busy = false; }
    }
    go.addEventListener("click", unwrap); box.addEventListener("click", unwrap);
    $("close").addEventListener("click", () => close());
    dialog.addEventListener("cancel", event => { event.preventDefault(); close(); });
    dialog.addEventListener("click", event => { if (event.target === dialog) { const r = dialog.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) close(); } });
    document.body.append(dialog);
    dialog.showModal();
    sky = fireworks(dialog, dialog.querySelector("canvas"), season);
    if (!preview) {
      try { if (!history.state?.syntaGift) history.pushState({ ...(history.state || {}), syntaGift: true }, ""); pushed = true; } catch {}
      addEventListener("popstate", onBack);
    }
    go.focus({ preventScroll: true });
  }
  window.SyntaNewYearGift = { show };

  function start() {
    const button = document.getElementById("new-year-gift");
    if (!button) return;
    const gift = JSON.parse(button.dataset.gift);
    const open = () => show({ ...gift, onOpened: () => { button.hidden = true; } });
    button.addEventListener("click", open);
    const query = new URLSearchParams(location.search);
    if (gift.seen || query.has("watch") || query.has("reservedSession")) return;
    // Another dialog (welcome sheet, live reminder) comes first: the gift then opens on a later visit.
    setTimeout(() => {
      if (document.querySelector("dialog[open], .xp-cel")) return;
      open(); post("seen").catch(() => {});
    }, 700);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true }); else start();
})();
