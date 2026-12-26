/* « Cadeau du Nouvel An »: a winter night, Bugi and a gift. The year, made of light, is drawn into the box and comes out as the
   badge (services/new-year-gift.js).
   Student dashboard: the #new-year-gift button carries { season, firstName, seen }. The pop-up opens by itself once, never
   over another dialog; the button stays until the gift is opened. The server decides and credits the content.
   Admin preview: SyntaNewYearGift.show({ season, firstName, preview: { gift } }) shows given content and sends nothing.
   Like the welcome sheet, one history entry is pushed while it is open, so Android Back closes it. */
(() => {
  if (window.SyntaNewYearGift) return;
  // The gift, in four layers that share one 200×200 drawing: the light and the badge come out between the back and the front.
  const layer = (name, body) => `<svg class="ny-gift__${name}" viewBox="0 0 200 200" aria-hidden="true" focusable="false">${body}</svg>`;
  const GRADIENT = (id, stops, across) => `<linearGradient id="ny-${id}" ${across ? 'x2="1"' : 'x2="0" y2="1"'}>${stops.map(([at, color, opacity = 1]) => `<stop offset="${at}" stop-color="${color}" stop-opacity="${opacity}"/>`).join("")}</linearGradient>`;
  const BACK = layer("back", "<defs>" + GRADIENT("body", [[0, "#ffb545"], [.4, "#ff8b1d"], [1, "#e8620a"]]) + GRADIENT("side", [[0, "#fff", .3], [.14, "#fff", 0], [.72, "#8a2f00", 0], [1, "#8a2f00", .38]], true)
    + GRADIENT("ribbon", [[0, "#0a49b8"], [.3, "#4aa6ff"], [.62, "#0f62dc"], [1, "#083c9a"]], true) + GRADIENT("lid", [[0, "#ffd071"], [.45, "#ff9d2b"], [1, "#f0750f"]]) + GRADIENT("loop", [[0, "#5cb2ff"], [.5, "#1470e8"], [1, "#0a419f"]])
    + GRADIENT("under", [[0, "#7a2a00", .5], [1, "#7a2a00", 0]]) + GRADIENT("inside", [[0, "#8a3503"], [1, "#ffc94a"]]) + "</defs>"
    + '<rect x="29" y="74" width="142" height="40" rx="11" fill="url(#ny-inside)"/>');
  const FRONT = layer("front", '<path id="ny-shape" d="M24 95Q24 88 31 88H169Q176 88 176 95V169Q176 188 157 188H43Q24 188 24 169Z" fill="url(#ny-body)"/><rect x="82" y="88" width="36" height="100" fill="url(#ny-ribbon)"/>'
    + '<path d="M24 95Q24 88 31 88H169Q176 88 176 95V169Q176 188 157 188H43Q24 188 24 169Z" fill="url(#ny-side)"/><rect x="24" y="90" width="152" height="16" fill="url(#ny-under)"/>'
    + '<path d="M29 89.5H171" stroke="#ffe2a6" stroke-width="3" stroke-linecap="round"/><rect x="33" y="108" width="9" height="46" rx="4.5" fill="#fff" opacity=".5"/><circle cx="37.5" cy="164" r="4.5" fill="#fff" opacity=".4"/>'
    + '<path d="M38 183.500H162" stroke="#ffb866" stroke-width="3" stroke-linecap="round" opacity=".55"/>');
  const LID_ART = layer("lid", '<path d="M94 56L72 84Q80 82 85 91L106 62ZM106 56L128 84Q120 82 115 91L94 62Z" fill="#0a419f"/><rect x="12" y="58" width="176" height="34" rx="13" fill="url(#ny-lid)"/><rect x="82" y="58" width="36" height="34" fill="url(#ny-ribbon)"/>'
    + '<rect x="12" y="58" width="176" height="34" rx="13" fill="url(#ny-side)"/><rect x="24" y="63" width="50" height="6" rx="3" fill="#fff" opacity=".65"/><path d="M24 88H176" stroke="#b34a04" stroke-width="3" stroke-linecap="round" opacity=".35"/>'
    + '<g id="ny-bow"><path d="M100 58C88 20 46 4 33 23C22 42 58 62 100 58Z" fill="url(#ny-loop)"/><path d="M90 51C78 35 57 26 48 33C43 42 66 52 90 51Z" fill="#083682"/><path d="M41 23C50 14 68 20 80 33" fill="none" stroke="#fff" stroke-width="4.5" stroke-linecap="round" opacity=".6"/></g>'
    + '<use href="#ny-bow" transform="translate(200 0) scale(-1 1)"/><rect x="86" y="39" width="28" height="24" rx="10" fill="url(#ny-loop)"/><path d="M93 45H102" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".65"/>');
  // Two far ridges, then the snow Bugi stands on, with its blue hollows.
  const SNOW = `<svg class="ny-gift__snow" viewBox="0 0 351 260" preserveAspectRatio="none" aria-hidden="true" focusable="false">
    <defs>${GRADIENT("far", [[0, "#2f86d6"], [1, "#1a64b4"]])}${GRADIENT("mid", [[0, "#a5d3f7"], [1, "#6fb0e8"]])}${GRADIENT("near", [[0, "#ffffff"], [.4, "#f1f8fe"], [1, "#d9eafa"]])}${GRADIENT("hollow", [[0, "#8fc3ee", .55], [1, "#cfe5f8", 0]])}</defs>
    <path d="M0 34C48 4 92 6 138 28S246 44 351 0V260H0Z" fill="url(#ny-far)"/><path d="M0 40C70 58 118 40 176 34S292 22 351 48V260H0Z" fill="url(#ny-mid)"/>
    <path d="M0 62C54 38 112 46 172 58S290 74 351 50V260H0Z" fill="url(#ny-near)"/><path d="M0 96C62 74 128 88 186 100S300 112 351 92V128C284 140 208 128 150 118S46 112 0 128Z" fill="url(#ny-hollow)"/>
    <path d="M196 60C250 72 306 68 351 50V66C304 80 244 78 196 60Z" fill="#bcdcf6" opacity=".6"/></svg>`;
  // Years with their own art: bugi-new-year-<year>.webp (473×600) and a 512 px badge. Any other year: the usual Bugi with a
  // drawn hat and scarf, and the badge sent by the server.
  const YEAR_ART = new Set([2027]);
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

  /* The two canvases, in card pixels (the card is 650 units high). Behind the scene: stars, far snow and the year, whose grains
     assemble into solid numbers and later stream into the box. In front: near snow, confetti, sparks around the badge. */
  function winterSky(card, back, front, year) {
    const still = matchMedia("(prefers-reduced-motion:reduce)").matches, small = innerWidth < 480;
    const far = back.getContext("2d"), near = front.getContext("2d");
    const clamp = v => Math.min(1, Math.max(0, v)), out = v => 1 - Math.pow(1 - v, 3), random = (a, b) => a + Math.random() * (b - a);
    const glow = color => { const c = document.createElement("canvas"); c.width = c.height = 32; const x = c.getContext("2d"), g = x.createRadialGradient(16, 16, 0, 16, 16, 16);
      g.addColorStop(0, "#fff"); g.addColorStop(.3, color); g.addColorStop(1, color + "00"); x.fillStyle = g; x.fillRect(0, 0, 32, 32); return c; };
    const GOLD = glow("#ffc63a"), WHITE = glow("#ffffff"), ICE = glow("#8fd4ff");
    const flakes = (n, r1, r2) => Array.from({ length: n }, () => ({ x: Math.random(), y: Math.random(), r: random(r1, r2), v: random(9, 17) * (r2 / 2 + .5), p: random(0, 6), a: random(.35, .8) }));
    const farSnow = flakes(small ? 22 : 30, 1.4, 3), nearSnow = flakes(small ? 5 : 8, 4, 6);
    const stars = Array.from({ length: 26 }, () => ({ x: Math.random(), y: random(.01, .56), r: random(.4, 1.1), p: random(0, 6) }));
    const glints = [[-146, 178, 7, 0], [150, 166, 9, 2.1], [-138, 262, 5, 4], [140, 258, 6, 5.2]];
    let clock = 0, last = 0, W = 0, H = 0, u = 1, grains = [], plate = null, scratch = null, confetti = [], sparks = [], leaving = 0, mouth = null, frameId = 0;

    function setup() {
      const density = Math.min(devicePixelRatio || 1, 2);
      W = card.clientWidth; H = card.clientHeight; u = H / 650;
      for (const [canvas, ctx] of [[back, far], [front, near]]) { canvas.width = W * density; canvas.height = H * density; ctx.setTransform(density, 0, 0, density, 0, 0); }
      const layer = () => { const c = document.createElement("canvas"); c.width = W * density; c.height = 190 * u * density; const x = c.getContext("2d", { willReadFrequently: true }); x.scale(density, density); return [c, x]; };
      let pen; [plate, pen] = layer(); scratch = layer();
      pen.font = `800 ${106 * u}px Manrope,"Segoe UI",sans-serif`; pen.textAlign = "center"; pen.textBaseline = "alphabetic"; pen.lineJoin = "round";
      const digits = String(year).split(""), step = pen.measureText("0").width * 1.05, base = 156 * u;
      const write = (dy, paint, width) => { pen.fillStyle = pen.strokeStyle = paint; pen.lineWidth = width; digits.forEach((d, n) => { const x = W / 2 + (n - 1.5) * step; pen.strokeText(d, x, base + dy); pen.fillText(d, x, base + dy); }); };
      const face = pen.createLinearGradient(0, base - 82 * u, 0, base + 4 * u);
      face.addColorStop(0, "#ffffff"); face.addColorStop(.4, "#fff0bd"); face.addColorStop(.75, "#ffcb4b"); face.addColorStop(1, "#ffab1a");
      write(5 * u, "#a9570a", 9 * u); write(2 * u, "#f08a12", 9 * u); write(0, face, 7 * u);
      const { data, width } = pen.getImageData(0, 0, plate.width, plate.height), points = [], gap = 5 * u;
      for (let y = 40 * u; y < 175 * u; y += gap) for (let x = 0; x < W; x += gap) if (data[(((y * density) | 0) * width + ((x * density) | 0)) * 4 + 3] > 200) points.push([x, y]);
      const keep = Math.min(1, (small ? 240 : 340) / points.length);
      grains = points.filter(() => Math.random() < keep).map(([x, y]) => {
        const angle = random(0, 6.283), reach = random(50, 150) * u;
        return { x: x + random(-1, 1), y: y + random(-1, 1), bx: x + Math.cos(angle) * reach, by: y + Math.sin(angle) * reach * .7 - 14 * u, curl: random(-34, 34) * u, wait: clamp(x / W) * .16 + random(0, .12), leave: random(0, .2),
          art: [GOLD, GOLD, WHITE, ICE][(Math.random() * 4) | 0], r: random(3, 5.5) * u };
      });
    }
    const stamp = (ctx, art, x, y, r, alpha) => { if (alpha <= 0) return; ctx.globalAlpha = alpha; ctx.drawImage(art, x - r, y - r, r * 2, r * 2); };
    function star(x, y, r, alpha) {
      far.globalAlpha = alpha; far.fillStyle = "#ffe9ae"; far.beginPath(); far.moveTo(x, y - r);
      for (const [cx, cy, ex, ey] of [[1, -1, r, 0], [1, 1, 0, r], [-1, 1, -r, 0], [-1, -1, 0, -r]]) far.quadraticCurveTo(x + cx * r * .12, y + cy * r * .12, x + ex, y + ey);
      far.fill();
    }
    function snow(ctx, list, t, fade) {
      for (const f of list) {
        const y = ((f.y * H + t * f.v * u) % (H + 20)) - 10, x = f.x * W + Math.sin(t * .5 + f.p) * 12 * u;
        stamp(ctx, WHITE, x, y, f.r * u, f.a * (fade ? clamp((440 * u - y) / (70 * u)) * .8 : 1));
      }
    }
    function drawYear(t, now) {
      const gone = leaving ? (now - leaving) / 1000 : -1;
      if (gone > .75 || still && leaving) return;
      const solid = still ? 1 : clamp((t - .82) / .3) * (gone < 0 ? 1 : clamp(1 - gone / .14));
      if (solid) { far.globalAlpha = solid; far.drawImage(plate, 0, 0, W, 190 * u); }
      const sweep = (t - 1.1) / .75;
      if (!still && gone < 0 && sweep > 0 && sweep < 1) {
        const [canvas, x] = scratch, at = -60 * u + sweep * (W + 120 * u), band = x.createLinearGradient(at - 34 * u, 0, at + 34 * u, 24 * u);
        band.addColorStop(0, "#fff0"); band.addColorStop(.5, "#fff"); band.addColorStop(1, "#fff0");
        x.globalCompositeOperation = "source-over"; x.clearRect(0, 0, W, 190 * u); x.fillStyle = band; x.fillRect(0, 0, W, 190 * u);
        x.globalCompositeOperation = "destination-in"; x.drawImage(plate, 0, 0, W, 190 * u);
        far.globalAlpha = .9; far.drawImage(canvas, 0, 0, W, 190 * u);
      }
      if (still || (gone < 0 && t > 1.35)) return;
      far.globalCompositeOperation = "lighter";
      for (const g of grains) {
        if (gone >= 0) { // into the box, along an arc
          const p = clamp((gone - g.leave) / .5), e = p * p * (3 - 2 * p), q = 1 - e, cx = (g.x + mouth.x) / 2 + g.curl * 1.6, cy = g.y - 20 * u;
          if (p < 1) stamp(far, g.art, q * q * g.x + 2 * q * e * cx + e * e * mouth.x, q * q * g.y + 2 * q * e * cy + e * e * mouth.y, g.r * (1.25 - .6 * e), 1);
        } else {
          const p = clamp((t - .3 - g.wait) / .55), e = out(p), bend = Math.sin(Math.PI * e) * g.curl;
          stamp(far, g.art, g.bx + (g.x - g.bx) * e + bend, g.by + (g.y - g.by) * e - bend * .5, g.r * (1.7 - .7 * e), Math.min(1, p * 4) * (1 - solid * clamp((t - 1) / .35)));
        }
      }
      far.globalCompositeOperation = "source-over";
    }
    function frame(now) {
      // A slow first frame delays the year instead of skipping it.
      if (last) clock += Math.min(50, now - last) / 1000;
      last = now;
      const t = still ? 3 : clock;
      far.clearRect(0, 0, W, H); near.clearRect(0, 0, W, H);
      far.fillStyle = "#cfe8ff";
      for (const s of stars) { far.globalAlpha = .45 + .3 * Math.sin(t * .9 + s.p); far.beginPath(); far.arc(s.x * W, s.y * H, s.r * u, 0, 6.283); far.fill(); }
      snow(far, farSnow, t, false);
      for (const [x, y, r, p] of glints) { const beat = still ? .8 : Math.pow(Math.max(0, Math.sin(t * .8 + p)), 3); star(W / 2 + x * u, y * u, r * u * (.5 + .5 * beat), .15 + .85 * beat); }
      drawYear(t, now);
      if (!still) snow(near, nearSnow, t, true);
      confetti = confetti.filter(c => now - c.at < c.life);
      for (const c of confetti) {
        const s = (now - c.at) / 1000;
        if (s < 0) continue;
        const drag = (1 - Math.exp(-3 * s)) / 3; // fast start, then it floats down
        near.save(); near.globalAlpha = clamp((c.life - s * 1000) / 450);
        near.translate(c.x + (c.vx * drag + Math.sin(s * 5 + c.p) * 5) * u, c.y + (c.vy * drag + 62 * s * s) * u); near.rotate(c.p + s * c.spin); near.scale(1, Math.cos(s * 7 + c.p));
        near.fillStyle = c.color; near.beginPath(); near.roundRect(-c.w * u / 2, -c.h * u / 2, c.w * u, c.h * u, 1.5 * u); near.fill(); near.restore();
      }
      sparks = sparks.filter(s => now - s.at < s.life);
      for (const s of sparks) {
        const p = (now - s.at) / s.life;
        if (p > 0) stamp(near, s.art, s.x + (s.dx * out(p) + Math.sin(p * 7 + s.p) * 7) * u, s.y - s.rise * out(p) * u, s.r * u * (1 - .5 * p), Math.min(1, p * 8) * (1 - p));
      }
      near.globalAlpha = 1;
      if (!still) frameId = requestAnimationFrame(frame);
    }
    const resize = () => { setup(); if (still) frame(0); };
    addEventListener("resize", resize);
    setup(); frame(performance.now());
    // The numbers are drawn in Manrope: measured again if the font arrives before they are formed.
    document.fonts?.load("800 100px Manrope").then(() => { if (card.isConnected && !leaving && (still || clock < .7)) resize(); }).catch(() => {});
    return {
      /** The year streams into the box; at LID ms the confetti leaves it. (x, y): its opening, in card pixels. */
      open(x, y) {
        leaving = performance.now(); mouth = { x, y };
        if (still) return frame(leaving);
        const colors = ["#ffc63a", "#2f8bff", "#ffffff", "#ff8a1f", "#8fd4ff"];
        for (let i = 0; i < (small ? 34 : 46); i++) {
          const angle = -Math.PI / 2 + random(-.95, .95), speed = random(330, 860);
          confetti.push({ at: leaving + LID, x: x + random(-22, 22) * u, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, w: random(5, 8), h: random(7, 13), color: colors[i % 5], p: random(0, 6), spin: random(-5, 5), life: random(1200, 1900) });
        }
        for (let i = 0; i < 16; i++) sparks.push({ at: leaving + BADGE + i * 45, x: x + random(-26, 26) * u, y, dx: random(-105, 105), rise: random(90, 230), r: random(4, 8), art: i % 4 ? GOLD : WHITE, p: random(0, 6), life: random(900, 1500) });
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

  /* After the student opens the box, in ms. Same times in new-year-gift.css: the gift glides to the middle and gathers itself,
     the lid leaves (LID), the badge rises (BADGE), the words and the counted XP arrive (WORDS), then the buttons. */
  const LID = 720, BADGE = 1000, WORDS = 1650, SHINE = 1800;

  function show({ season, firstName, preview = null, onOpened = null }) {
    const opener = document.activeElement, own = YEAR_ART.has(season), still = matchMedia("(prefers-reduced-motion:reduce)").matches;
    const dialog = node("dialog", "ny-gift");
    dialog.setAttribute("aria-labelledby", "ny-gift-title");
    dialog.innerHTML = `<div class="ny-gift__card"><canvas aria-hidden="true"></canvas>${SNOW}
      <div class="ny-gift__top"><img src="/source/whiteorangeweb.webp" alt="Synta Academy"><button type="button" class="ny-gift__close" aria-label="Fermer"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button></div>
      <div class="ny-gift__hello" lang="ar-TN" dir="rtl"><h2 id="ny-gift-title"></h2><p></p></div>
      <span class="ny-gift__rays" aria-hidden="true"></span>
      <div class="ny-gift__bugi${own ? " is-year" : ""}" aria-hidden="true">${own
        ? `<img src="/source/bugi-new-year-${season}.webp" alt="" width="473" height="600">` : `<img src="/source/mini-bugi-dashboard.webp" alt="" width="511" height="480">${HAT}`}</div>
      <button type="button" class="ny-gift__box" aria-label="Ouvrir mon cadeau"><span class="ny-gift__part">${BACK}</span><span class="ny-gift__beam"></span>
        <span class="ny-gift__badge"><img alt=""><canvas class="ny-gift__shine"></canvas></span><span class="ny-gift__part">${FRONT}<span class="ny-gift__gap"></span>${LID_ART}</span></button>
      <canvas aria-hidden="true"></canvas>
      <div class="ny-gift__words" lang="ar-TN" dir="rtl" hidden><h2 tabindex="-1">هاذي هديّتك! 🎁</h2><p dir="auto"></p></div>
      <div class="ny-gift__foot"></div><div class="ny-gift__foot is-final" hidden></div></div>`;
    const $ = name => dialog.querySelector(".ny-gift__" + name);
    const card = $("card"), hello = $("hello"), words = $("words"), box = $("box"), badge = $("badge"), art = badge.querySelector("img"), [foot, final] = dialog.querySelectorAll(".ny-gift__foot");
    const button = (className, text, action) => { const el = node("button", className, text); el.type = "button"; el.addEventListener("click", action); return el; };
    const title = hello.querySelector("h2");
    title.append("عام سعيد");
    if (firstName) { title.append(" يا "); title.append(node("bdi", "", firstName)); }
    title.append("!");
    if (firstName?.length > 10) title.classList.add("is-long");
    hello.querySelector("p").append(node("bdi", "", "Bugi"), " حضّرلك هديّة. حلّ الصندوق!");
    const go = button("ny-gift__cta", "Ouvrir mon cadeau", unwrap);
    foot.append(go, button("ny-gift__later", "Plus tard", () => close()));
    if (own) art.src = `/source/gamification/achievement-new-year-${season}-512.webp`; // ready before the opening

    let pushed = false, award = null, opened = false, busy = false, sky, soundTimer = 0, countId = 0, shineId = 0;
    function close({ fromHistory = false } = {}) {
      if (!dialog.isConnected) return;
      removeEventListener("popstate", onBack);
      clearTimeout(soundTimer); cancelAnimationFrame(countId); cancelAnimationFrame(shineId);
      sky.stop(); dialog.close(); dialog.remove();
      if (pushed && !fromHistory && history.state?.syntaGift) history.back();
      if (opener?.isConnected && opener !== document.body && !opener.hidden) opener.focus({ preventScroll: true });
      if (award) window.SyntaXP?.reward(award); // XP float, new level: after the pop-up, never under it
    }
    const onBack = () => close({ fromHistory: true });

    function countUp(target, to) {
      const start = performance.now() + WORDS + 100;
      const tick = now => {
        const p = Math.min(1, Math.max(0, (now - start) / 700));
        target.textContent = `+${Math.round(to * (1 - Math.pow(1 - p, 3)))} XP`;
        if (p < 1) countId = requestAnimationFrame(tick);
      };
      tick(performance.now());
    }
    /** One sweep of light across the badge, kept inside its outline. */
    function shine() {
      const canvas = badge.querySelector("canvas"), ctx = canvas.getContext("2d"), size = canvas.width = canvas.height = Math.round(badge.offsetWidth * Math.min(devicePixelRatio || 1, 2)), start = performance.now() + SHINE;
      const tick = now => {
        const p = Math.max(0, (now - start) / 850), at = (p * p * (3 - 2 * p) * 1.7 - .35) * size;
        ctx.globalCompositeOperation = "source-over"; ctx.clearRect(0, 0, size, size);
        if (p >= 1) return;
        if (p > 0) {
          const band = ctx.createLinearGradient(at - size * .2, 0, at + size * .2, size * .13);
          band.addColorStop(0, "#fff0"); band.addColorStop(.5, "#ffffffd9"); band.addColorStop(1, "#fff0");
          ctx.fillStyle = band; ctx.fillRect(0, 0, size, size); ctx.globalCompositeOperation = "destination-in"; ctx.drawImage(art, 0, 0, size, size);
        }
        shineId = requestAnimationFrame(tick);
      };
      tick(performance.now());
    }
    function rewards(gift) {
      const list = node("ul", "ny-gift__items");
      if (gift.amount > 0) {
        const line = node("li", "is-xp"), bolt = node("img"), amount = node("strong", "", `+${gift.amount} XP`);
        bolt.src = "/source/gamification/xp-bolt.svg"; bolt.alt = "";
        line.append(bolt, amount); list.append(line);
        if (!still) countUp(amount, gift.amount);
      }
      list.append(node("li", "", `Badge ${gift.badge.title}`));
      return list;
    }
    async function reveal({ gift, xp }) {
      opened = true; award = xp;
      if (!own) art.src = gift.badge.art;
      await Promise.race([art.decode().catch(() => {}), new Promise(done => setTimeout(done, 1500))]);
      onOpened?.();
      if (!dialog.isConnected) return;
      words.querySelector("p").textContent = gift.message;
      const link = node("a", "ny-gift__later", gift.offers ? "Découvrir les offres" : "Voir mon badge");
      link.href = gift.offers ? "/app/offers" : "/app/succes";
      link.addEventListener("click", event => {
        if (preview) { event.preventDefault(); return; }
        // Replace the pop-up's history entry, so Back from the next page returns to the dashboard.
        if (!pushed || event.button || event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault(); location.replace(link.href);
      });
      final.append(rewards(gift), button("ny-gift__cta", "Merci Bugi !", () => close()), link);
      words.hidden = final.hidden = false;
      dialog.setAttribute("aria-labelledby", "ny-gift-won"); words.querySelector("h2").id = "ny-gift-won";
      box.disabled = foot.inert = hello.inert = true;
      // A long message of the admin takes its room from the badge, never over it.
      const unit = card.clientHeight / 650, excess = words.offsetTop + words.offsetHeight - 166 * unit;
      if (excess > 0) card.style.setProperty("--badge", Math.max(120, 208 - excess / unit) + "");
      dialog.classList.remove("is-busy"); dialog.classList.add("is-open");
      dialog.scrollTop = 0; words.querySelector("h2").focus({ preventScroll: true });
      sky.open(card.clientWidth / 2, 390 * unit);
      if (!still && art.naturalWidth) shine();
      // The student's sound choice, the browser's rules and « one sound at a time » are handled by learning-sounds.js.
      soundTimer = setTimeout(() => window.SyntaSound?.play("achievement-unlocked"), still ? 0 : BADGE - 100);
    }
    async function unwrap() {
      if (busy || opened) return;
      busy = true; go.disabled = true; dialog.classList.add("is-busy"); foot.querySelector(".ny-gift__error")?.remove();
      try { await reveal(preview ?? await post("open")); }
      catch (error) { const note = node("p", "ny-gift__error", error.message); note.setAttribute("role", "alert"); foot.prepend(note); go.disabled = false; dialog.classList.remove("is-busy"); }
      finally { busy = false; }
    }
    box.addEventListener("click", unwrap);
    $("close").addEventListener("click", () => close());
    dialog.addEventListener("cancel", event => { event.preventDefault(); close(); });
    dialog.addEventListener("click", event => { if (event.target === dialog) { const r = dialog.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) close(); } });
    document.body.append(dialog);
    dialog.showModal();
    sky = winterSky(card, ...card.querySelectorAll(":scope > canvas"), season);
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
