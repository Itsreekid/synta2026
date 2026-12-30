// The real Code Pratique template in headless Chrome, with a made-up student and no database (code-algo and code-studio tests).
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import express from "express";
import { BUGI_MESSAGES } from "../services/bugi-character.js";

const helperSource = (await readFile(new URL("./timed-offer-browser.js", import.meta.url), "utf8")).replace(/^\s*"--host-resolver-rules=.*\r?\n/m, "");
const { withTimedOfferBrowser } = await import("data:text/javascript;base64," + Buffer.from(helperSource).toString("base64"));

export async function withPage(steps) {
  const shots = process.env.ALGO_SHOTS || null;
  if (shots) await mkdir(shots, { recursive: true });
  const app = express();
  app.use(express.static(fileURLToPath(new URL("../public", import.meta.url))));
  app.set("view engine", "ejs");
  app.set("views", fileURLToPath(new URL("../views", import.meta.url)));
  const page = extra => (req, res) => res.render("pages/code/index", { user: { id: "1", role: "user" }, profile: { firstName: "Amira", name: "Amira", class: "bac", branch: "info", balance: 0 },
    bugiMessages: BUGI_MESSAGES, embed: false, ensembleAvailable: false, ensemble: false, codeChallenges: false, ...extra });
  app.get("/app/code-pratique", (req, res) => page({ inSite: req.query.plein !== "1" })(req, res));
  app.get("/qa/faculte", page({ cLanguage: true }));
  app.get("/qa/faculte-ensemble", page({ cLanguage: true, ensembleAvailable: true, codeChallenges: true }));
  app.get("/dashboard", (req, res) => res.render("pages/dashboard/index", { user: { id: "1", role: "user" }, activeTheme: "default", newYearGift: null,
    profile: { id: "1", firstName: "Amira", name: "Amira", class: "bac", branch: "info", balance: 0 }, welcome: req.query.welcome ? { coding: true, level: "", firstName: "Amira" } : null }));
  app.get("/qa/embed", page({ embed: true }));
  app.get("/qa/ensemble", page({ ensembleAvailable: true }));
  app.use((req, res) => res.status(404).json({ error: "Route not found" }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    await withTimedOfferBrowser(process.env.TIMED_QA_CHROME, origin, async ({ evaluate, screenshot, command, errors }) => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const waitFor = async (expression, label, ms = 20000) => {
        for (const end = Date.now() + ms; Date.now() < end; await wait(80)) if (await evaluate(expression)) return;
        assert.fail("Browser timeout: " + label + " " + JSON.stringify(await evaluate("({ s: window.syntaAlgo && syntaAlgo.state(), c: document.getElementById('py-console')?.textContent })")));
      };
      const shot = async name => { if (shots) { await wait(400); await screenshot(shots + "/" + name + ".png"); } };
      await command("Emulation.setFocusEmulationEnabled", { enabled: true }); // editors really get the focus
      const visit = async (path, w = 1280, h = w < 500 ? 780 : 860) => {
        await command("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 500 || h < 500 });
        await command("Page.navigate", { url: origin + path });
        await waitFor("document.readyState === 'complete' && typeof pyEditor !== 'undefined' && !!pyEditor", path); await evaluate("new Promise(r => setTimeout(r, 60))"); // the page puts the cursor at the start 50 ms after loading
      };
      const state = () => evaluate("syntaAlgo.state()");
      const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
      const type = async text => { // real key events, so Enter and quotes behave as for a student
        for (const [i, line] of text.split("\n").entries()) {
          if (i) { await command("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" }); await command("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 }); }
          if (line) await command("Input.insertText", { text: line });
        }
      };
      const consoleHas = text => `document.getElementById('py-console').textContent.includes(${JSON.stringify(text)})`;
      const answer = async text => {
        await waitFor("document.getElementById('input-modal-overlay').classList.contains('show')", "input");
        await evaluate(`document.getElementById('input-modal-field').value = ${JSON.stringify(text)}; document.getElementById('input-modal-ok').click()`);
      };

      await steps({ evaluate, command, wait, waitFor, shot, visit, state, click, type, consoleHas, answer });
      const real = errors.filter(e => !/404|Failed to load|net::/.test(String(e.text || e.message || JSON.stringify(e))));
      assert.deepEqual(real, []);
    });
  } finally { server.close(); server.closeAllConnections?.(); }
}
