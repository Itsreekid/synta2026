// « Cadeau du Nouvel An » (admin) — pages/new-year-gift.html. Talks to /api/admin/new-year-gift (requireAdmin).
(() => {
  const $ = id => document.getElementById(id), form = $("gift");
  const STATUS = [["free", "Compte gratuit"], ["paid", "Élève payant"]];
  let data = null, contents = null, current = "bac", dirty = false;
  const node = (tag, text, className) => { const el = document.createElement(tag); if (text !== undefined) el.textContent = text; if (className) el.className = className; return el; };
  const day = value => new Date(value + "T12:00:00Z").toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const className = key => data.classes.find(item => item.key === key)?.label ?? key;
  const statusName = paying => STATUS[paying ? 1 : 0][1];

  function feedback(text, failed = false) { $("feedback").textContent = text; $("feedback").style.color = failed ? "#a52a1a" : "#17573a"; }
  function changed() { dirty = true; $("save").disabled = false; feedback(""); }

  function drawContent() {
    $("tabs").replaceChildren(...data.classes.map(({ key, label }) => {
      const tab = node("button", label);
      tab.type = "button"; tab.setAttribute("aria-pressed", String(key === current));
      tab.onclick = () => { current = key; drawContent(); $("tabs").querySelector("[aria-pressed=true]").focus(); };
      return tab;
    }));
    $("cols").replaceChildren(...STATUS.map(([status, label]) => {
      const value = contents[current][status], column = node("div");
      const xp = node("label", "XP offerts", "field"), amount = node("input");
      amount.type = "number"; amount.min = 0; amount.max = 1000; amount.step = 1; amount.value = value.xp;
      amount.oninput = () => { value.xp = amount.value === "" ? null : Number(amount.value); changed(); };
      xp.append(amount);
      const message = node("label", "Message affiché à l'ouverture", "field"), text = node("textarea");
      text.dir = "auto"; text.maxLength = 160; text.value = value.message;
      text.oninput = () => { value.message = text.value; changed(); };
      message.append(text);
      const preview = node("button", "Voir comme un élève", "btn btn-light");
      preview.type = "button";
      preview.onclick = () => window.SyntaNewYearGift.show({ season: data.season, firstName: "Yasmine",
        preview: { xp: null, gift: { amount: value.xp || 0, message: value.message, badge: data.badge, offers: status === "free" } } });
      column.append(node("h3", label), xp, message, preview);
      return column;
    }));
  }

  function row(cells, numeric = []) {
    const tr = node("tr");
    cells.forEach((cell, index) => tr.append(node("td", String(cell), numeric.includes(index) ? "nya-num" : "")));
    return tr;
  }
  function emptyRow(columns, text) { const tr = node("tr"), td = node("td", text, "muted"); td.colSpan = columns; tr.append(td); return tr; }

  function draw(next) {
    data = next; contents = structuredClone(next.settings.contents); dirty = false;
    const { enabled, startsOn, endsOn } = next.settings;
    form.elements.enabled.checked = enabled; form.elements.startsOn.value = startsOn; form.elements.endsOn.value = endsOn;
    $("save").disabled = true;
    $("state").dataset.state = next.state;
    $("state").textContent = {
      off: "Désactivé : aucun élève ne voit le cadeau. Les réglages restent enregistrés.",
      waiting: `Activé. Il apparaîtra le ${day(startsOn)}.`,
      live: `Visible maintenant, jusqu'au ${day(endsOn)} inclus. Ensuite il disparaît tout seul.`,
      over: "La saison est terminée : le cadeau est caché. Pour l'an prochain, change les deux dates.",
    }[next.state];
    $("audience").hidden = next.audience === "all";
    $("audience").textContent = next.audience === "pilot" ? "Les XP sont limités aux élèves du pilote : eux seuls verront le cadeau."
      : "Les XP sont désactivés sur la plateforme : aucun élève ne verra le cadeau.";
    $("badge").src = next.badge.art; $("badge-title").textContent = next.badge.title;
    $("results-title").textContent = `Résultats ${next.season}`;
    const order = next.classes.map(item => item.key);
    const stats = [...next.stats].sort((a, b) => order.indexOf(a.class) - order.indexOf(b.class) || a.paying - b.paying);
    $("stats").replaceChildren(...(stats.length ? stats.map(s => row([className(s.class), statusName(s.paying), s.seen, s.opened, s.bought], [2, 3, 4]))
      : [emptyRow(5, "Aucun élève n'a encore vu le cadeau cette saison.")]));
    $("students").replaceChildren(...(next.students.length ? next.students.map(s => row([s.name, className(s.class), statusName(s.paying),
      new Date(s.opened_at).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Tunis" }), s.xp, s.bought ? "Oui" : "Non"], [4]))
      : [emptyRow(6, "Personne pour le moment.")]));
    drawContent();
  }

  async function request(options) {
    const response = await fetch("/api/admin/new-year-gift", { credentials: "same-origin", cache: "no-store", ...options });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(body?.error || "Page indisponible. Actualise-la.");
    return body;
  }
  form.elements.enabled.onchange = form.elements.startsOn.onchange = form.elements.endsOn.onchange = changed;
  form.addEventListener("submit", async event => {
    event.preventDefault();
    $("save").disabled = true; feedback("Enregistrement…");
    try {
      draw(await request({ method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        enabled: form.elements.enabled.checked, startsOn: form.elements.startsOn.value, endsOn: form.elements.endsOn.value, contents }) }));
      feedback("Enregistré.");
    } catch (error) { $("save").disabled = false; feedback(error.message, true); }
  });
  addEventListener("beforeunload", event => { if (dirty) event.preventDefault(); });
  request().then(draw).catch(error => { $("state").textContent = error.message; $("state").dataset.state = "warn"; });
})();
