# ANDROID_PWA_COMPATIBILITY.md — Synta Academy

> Status: **DEFERRED — documentation only (2026-11-29).**
> Synta Academy will be published on Google Play by packaging the existing web app as an installable PWA
> inside a Trusted Web Activity (TWA). No Android code, manifest, service worker or Android dependency exists
> or may be added until the owner opens the dedicated Android phase (`IMPLEMENTATION_PLAN.md` TASK-028).
> Until then, this file lists what current development must preserve and what that phase must solve.

---

## 1. Target architecture (future phase)

- **TWA shell** (e.g. generated with Bubblewrap) opening `https://<production host>/app/...` in Chrome, full screen, no browser UI.
- **Digital Asset Links:** `/.well-known/assetlinks.json` served by Express with the app's signing-certificate SHA-256. Without it the TWA falls back to a Custom Tab with a URL bar.
- **Web app manifest** (`/manifest.webmanifest`): `name`, `short_name`, `start_url` (e.g. `/app/dashboard?source=twa`), `scope: "/"`, `display: "standalone"`, `theme_color`, `background_color`, maskable 192/512 icons, `lang: "fr"`.
- **Service worker** at the root scope: offline fallback page, cache of the app shell and vendored assets, future `push` handler. It must never cache authenticated HTML/API responses or signed R2 URLs.
- Same origin, same cookies, same JWT/refresh-token sessions as the website — the TWA runs real Chrome, so the cookie auth system needs no change.

## 2. Current state relevant to Android (audit 2026-11-29)

| Area | Today | Concern for the Android phase |
|------|-------|-------------------------------|
| Manifest / service worker | None | Must be added; installability requires both plus HTTPS. |
| `head.ejs` viewport | `width=device-width, initial-scale=1.0` | Consider `viewport-fit=cover` (safe-area insets) and `interactive-widget=resizes-content` for keyboard behaviour; verify every page before changing. |
| `theme-color` | Not set | Needed for status bar colour in standalone mode. |
| Navigation | Turbo 8 (real history entries) | Good for Android back. Sheets, drawers, dialogs and the profile menu currently close on Escape/outside tap only; in a TWA the back button would leave the page instead. Decide per component whether back should close it. |
| Third-party CDN assets | Turbo (jsDelivr), Google Fonts, Font Awesome (cdnjs), Pyodide distribution | Slow/failed loads on mobile networks; cannot be precached reliably. Prefer vendoring (as done for Video.js) before the Android phase. |
| Video | Self-hosted Video.js 10.6.0 with mobile fullscreen + orientation handling (`learning-player.js`) | Re-test fullscreen entry/exit, orientation lock/release and back-button exit inside the TWA. |
| Code Pratique Python | Skulpt + lazily loaded Pyodide in a sandboxed iframe; `input()` uses native `prompt()` | WebAssembly works in a TWA. `prompt()` works but is a poor mobile UX and blocks the thread; the planned Web Worker move should provide an in-page input field. Large Pyodide/NumPy downloads need caching (service worker or HTTP cache) and a visible progress state. |
| Code Pratique Ensemble | WebSocket relay (`collaboration/`, `routes/practice-ensemble-api.js`) | Android freezes/kills background tabs: reconnect and resync on `visibilitychange`/`pageshow`, tolerate network switches, use `wss://` on an origin covered by asset links or CSP. |
| Virtual keyboard | `offers.js` already uses `visualViewport`; Code Pratique editor/console on phones | Keep inputs visible above the keyboard; avoid `100vh` traps (prefer `100dvh`/flex fill); test CodeMirror editing with Gboard (autocorrect, composition). |
| Downloads | Lesson resources via signed R2 URLs; some `a.download`/blob usage | In a TWA, downloads go through Chrome's download manager. Blob/`download` attribute downloads should be re-tested; prefer server responses with `Content-Disposition: attachment`. |
| External links / popups | `window.open` / `target="_blank"` in auth, lessons, live sessions (Zoom) | Out-of-scope URLs open in a Custom Tab; Zoom join links should hand off to the Zoom app via intent. Google sign-in popup flow must be verified in the TWA. |
| Deep links | Student pages have stable URLs (`/app/...`), notifications link to tabs (e.g. Camarades) | Keep every student state addressable by URL; the TWA intent filter will route `https://<host>/app/*` into the app. Do not introduce state that exists only in memory or `sessionStorage` when it should be linkable. |
| Push notifications | In-app bell (`notifications` table, `services/notify.js`) only | Future: Web Push (VAPID) via service worker, Android 13+ runtime permission prompt shown only after a user action. Keep notification creation centralized in `services/notify.js` so a push sender can be added in one place. |
| Payments | Manual wallet (bank RIB, D17, E-dinar instructions on `/app/paiement`), offer purchase via `/api/purchase/*` | See section 3. |

## 3. Purchasing and Google Play policy

- Google Play generally requires Play Billing for in-app sales of digital content (courses, offers, subscriptions). Whether Synta's manual wallet, external payment instructions or a user-choice/alternative billing programme are allowed in Tunisia must be confirmed by a policy/legal review **before** the Android phase — do not assume either way.
- To keep options open, current development must keep purchasing **separable**:
  - Payment instructions and top-up stay on `/app/paiement` (`views/pages/wallet/index.ejs`, `public/js/paiement.js`, `public/css/paiement.css`).
  - Buying an offer stays in `/app/offers` and `/api/purchase/*`; learning pages only link there, they do not embed purchase flows.
  - Enrollment/access checks stay server-side and independent of how the purchase happened, so a future Play Billing receipt (verified server-side) could grant the same enrollment.
- Likely future mechanism (not implemented): the TWA `start_url` carries a channel marker (e.g. `?source=twa` stored in a cookie, or `document.referrer` starting with `android-app://`); the server then hides or replaces purchase entry points for that channel. Never trust this marker for security — it only changes presentation.

## 4. Rules for current development (summary, also in `AGENTS.md`)

1. No Android project, Bubblewrap config, manifest, service worker, asset links, push or Play Billing code yet.
2. Touch targets ≥ 44px; no hover-only interactions.
3. Layouts must survive the virtual keyboard and standalone mode (no address bar, no browser back button visible).
4. Use real URLs/history for navigable states; don't break Turbo navigation.
5. Keep Python execution in-browser (Web Worker + WebAssembly path) and WebSocket collaboration resilient to suspend/resume.
6. Keep downloads as plain HTTP responses where possible.
7. Keep purchase UI and routes bounded (section 3).

## 5. Android phase checklist (future TASK-028)

- [ ] Policy/legal review of Play payment requirements for Tunisian users.
- [ ] Vendor CDN assets (Turbo, fonts, Font Awesome) and decide Pyodide caching strategy.
- [ ] Manifest, icons (maskable), `theme-color`, safe-area handling.
- [ ] Service worker: offline fallback, shell caching, no caching of authenticated responses or signed URLs.
- [ ] `/.well-known/assetlinks.json` route (production fingerprint from the Play signing key).
- [ ] Back-button behaviour for drawers, sheets, dialogs, cinema mode and fullscreen video.
- [ ] Channel detection and purchase-entry hiding/replacement for the Android app.
- [ ] Web Push (VAPID) using `services/notify.js` as the single dispatch point.
- [ ] Physical-device test matrix: Android 10–15, Chrome stable, low-end device, Gboard; login (password + Google), lessons, fullscreen video, Code Pratique (Skulpt, Pyodide, NumPy, `input()`), Ensemble reconnect after backgrounding, resource downloads, Zoom handoff, deep links from notifications.
