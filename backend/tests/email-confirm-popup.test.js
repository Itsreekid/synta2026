import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import ejs from "ejs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { withTimedOfferBrowser } from "./timed-offer-browser.js";

const file = path => fileURLToPath(new URL("../" + path, import.meta.url));
const ID = "10000000-0000-4000-8000-000000000001";
const JOIN = `/api/live/${ID}/join`;

test("joining with an unconfirmed e-mail opens a pop-up on the page, then lets the student in", { skip: !process.env.TIMED_QA_CHROME, timeout: 90000 }, async () => {
  const header = await readFile(file("views/partials/header.ejs"), "utf8");
  // The real server block (condition included), without the rest of the header.
  const block = header.slice(header.indexOf("<% if (typeof profile !== 'undefined' && profile && profile.id && profile.emailVerified === false) { %>"), header.indexOf("<!-- Mobile sidebar overlay"));
  assert.match(block, /email-confirm-dialog-template/);
  let verified = false, sent = 0, limited = false;
  const app = express();
  app.get("/api/live/upcoming", (req, res) => res.json([]));
  app.get("/api/user/me", (req, res) => res.json({ user: { id: "s1", role: "user" } }));
  app.get("/api/auth/verification/status", (req, res) => res.json({ emailVerified: verified }));
  app.post("/api/auth/verification/reminder", (req, res) => limited ? res.status(429).json({}) : (sent++, res.json({ success: true })));
  app.use(express.static(file("public")));
  app.get(["/app/test", "/app/calendar"], (req, res) => {
    const profile = { id: "s1", email: req.query.other ? "eleve.<b>x</b>@ecole.invalid" : "eleve.test@gmail.com", emailVerified: req.query.confirmed === "1" };
    res.send(`<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <link rel="stylesheet" href="/css/user.css"><link rel="stylesheet" href="/css/popups.css"><link rel="stylesheet" href="/css/email-confirm-banner.css">
      <script>window.__SYNTA_PROFILE__={id:"s1"};window.opened=[];window.open=url=>{opened.push(new URL(url).pathname)};</script>
      <script defer src="/js/live-session-popup.js"></script><script defer src="/js/email-confirm-banner.js"></script>
      <body>${ejs.render(block, { profile })}<main id="main-section">Page</main></body></html>`);
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  try {
    await withTimedOfferBrowser(process.env.TIMED_QA_CHROME, "http://127.0.0.1:" + server.address().port, async ({ open, evaluate, until, pressKey, errors, screenshot }) => {
      const now = Date.now();
      const event = access => ({ id: ID, title: "Cours Matrice", scheduled_at: new Date(now - 60000).toISOString(), join_opens_at: new Date(now - 360000).toISOString(),
        ends_at: new Date(now + 3600000).toISOString(), duration_minutes: 61, status: "scheduled", has_join_link: true, join_url: JOIN, access });
      const clickJoin = async access => {
        await evaluate(`showEventDetails(${JSON.stringify(event(access))},new Date())`);
        await until(() => evaluate("Boolean(document.querySelector('#join-btn:not(:disabled)'))"), "join button");
        await evaluate("document.querySelector('#join-btn').click()");
      };
      const isOpen = () => evaluate("Boolean(document.querySelector('#email-confirm-dialog[open]'))");
      const feedback = () => evaluate("document.querySelector('[data-confirm-feedback]').textContent");
      const visible = () => evaluate("[...document.querySelectorAll('#email-confirm-dialog :is(button,a):not([data-confirm-close])')].filter(e=>e.offsetParent).map(e=>e.textContent.trim())");
      const go = async url => {
        await evaluate("window.leaving=true;location.href=" + JSON.stringify(url));
        await until(() => evaluate("!window.leaving&&document.readyState==='complete'").catch(() => false), url);
      };
      const fits = async label => {
        assert.ok(await evaluate("(d=>d.scrollWidth<=d.clientWidth&&d.scrollHeight<=d.clientHeight+1&&d.getBoundingClientRect().right<=innerWidth&&d.getBoundingClientRect().left>=0)(document.querySelector('#email-confirm-dialog'))"), "no scrolling: " + label);
        assert.ok(await evaluate("[...document.querySelectorAll('#email-confirm-dialog :is(button,a)')].filter(b=>b.offsetParent).every(b=>b.getBoundingClientRect().height>=44)"), "touch targets: " + label);
        if (process.env.CONFIRM_SHOTS) await screenshot(process.env.CONFIRM_SHOTS + "-" + label + ".png");
      };

      for (const width of [320, 390, 1440]) {
        verified = false; sent = 0; limited = false;
        await open("/app/test", "synthetic", width);
        await evaluate("sessionStorage.clear()");
        await clickJoin("included");
        assert.equal(await isOpen(), true, "pop-up at " + width);
        assert.deepEqual(await evaluate("opened"), [], "no new tab");
        assert.equal(await evaluate("document.querySelectorAll('dialog[open]').length"), 1, "the session pop-up is closed");
        assert.equal(sent, 0, "nothing is sent before the click");
        assert.deepEqual(await visible(), ["Envoyer le lien"], "one button on the first screen");
        await fits("1-" + width);

        limited = true;
        await evaluate("document.querySelector('[data-confirm-send]').click()");
        await until(async () => /Trop de demandes/.test(await feedback()), "rate limit explained");
        limited = false;
        await evaluate("document.querySelector('[data-confirm-send]').click()");
        await until(async () => (await visible()).join() === "Ouvrir Gmail,Renvoyer", "mailbox steps");
        assert.equal(sent, 1);
        assert.equal(await evaluate("[...document.querySelectorAll('#email-confirm-dialog li')].map(e=>e.textContent.trim()).join('|')"), "Ouvre l’e-mail de Synta Academy|Clique sur Confirmer mon adresse e-mail|Reviens ici");
        await fits("2-" + width);

        // Closed by mistake: same place, no second e-mail (it would cancel the first link).
        await pressKey("Escape", 27);
        await until(async () => !(await isOpen()), "closed with Escape");
        await clickJoin("included");
        assert.deepEqual(await visible(), ["Ouvrir Gmail", "Renvoyer"]);
        assert.equal(sent, 1);
        await evaluate("document.querySelector('[data-confirm-resend]').click()");
        await until(async () => /E-mail renvoyé/.test(await feedback()), "resent");
        assert.equal(sent, 2);
        assert.equal(await evaluate("document.querySelector('[data-confirm-resend]').disabled"), true, "no repeated sends");

        // Confirmed on a phone while this page stays in front: it moves on by itself.
        verified = true;
        if (width !== 390) await evaluate("window.dispatchEvent(new Event('focus'))");
        await until(async () => (await visible()).join() === "Rejoindre la séance", "ready to join");
        assert.equal(await evaluate("document.querySelector('[data-confirm-join]').getAttribute('href')"), JOIN);
        await fits("3-" + width);
        await pressKey("Escape", 27);
        await clickJoin("included");
        assert.deepEqual(await evaluate("opened"), [JOIN], "confirmed: joins at once without reloading");
      }

      verified = false;
      await open("/app/test", "synthetic", 390);
      await clickJoin("free");
      assert.equal(await isOpen(), false, "free lives need no confirmation");
      assert.deepEqual(await evaluate("opened"), [JOIN]);

      await go("/app/calendar?other=1&confirm-email=" + ID);
      await until(isOpen, "pop-up from a direct link");
      assert.equal(await evaluate("location.search"), "?other=1", "a refresh does not reopen it");
      assert.deepEqual(await visible(), ["Renvoyer"], "unknown mailbox: the steps alone");
      assert.equal(await evaluate("document.querySelector('[data-confirm-screen=send] strong').textContent"), "eleve.<b>x</b>@ecole.invalid", "address escaped");
      await go("/app/calendar?confirm-email=javascript:alert(1)");
      assert.equal(await isOpen(), false, "only a session id is accepted");
      await go("/app/calendar?confirmed=1&confirm-email=" + ID);
      assert.equal(await isOpen(), false, "nothing for a confirmed student");
      assert.deepEqual(errors.filter(error => !/429/.test(error)), []);
    });
  } finally { server.close(); }
});
