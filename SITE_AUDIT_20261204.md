# Synta Academy: full audit, second pass (4 December 2026)

This is the follow-up to the audit of the same morning. Since then, six of the fifteen points have been fixed:

- the three security quick wins;
- the wallet page;
- the calendar;
- the profile page.

I took fresh screenshots of the student pages at 1440px (desktop) and 390px (phone) on the local preview. I also checked the code for every point that is still open.

**Overall:** the student side has moved from 8 to 8.5. The weakest student page is now the offers page. Most of what is left is security hardening (magic-login, CSP, runtime `ALTER TABLE`) and three older pages that never got a design pass: offers, 404 and the free session.

**Important: none of this work is committed or deployed yet.** About 35 files are modified in the working tree.

---

## What was fixed since the first audit

| # | First-audit point | Status | What changed |
|---|---|---|---|
| 1 | Two public endpoints exposing every offer/course column | ✅ Fixed | `GET /api/offers/:offerId` and `GET /api/enrollment/offers` removed; both now return 404 |
| 2 | 6-character password minimum | ✅ Fixed | 8 characters for new passwords through one shared rule, `backend/utils/passwordPolicy.js`, used by register, reset, free-session account and admin reset. Existing shorter passwords still log in |
| 3 | 50 MB request bodies everywhere | ✅ Fixed | 1 MB by default; 28 MB only for deposit receipts and admin uploads (`backend/middleware/bodyLimits.js`); French 413 message |
| 4 | Wallet page was the weakest student page | ✅ Fixed | Balance card first, with « Recharger mon solde » and pending requests; then how to pay; history last; « Recharger » dialog redesigned |
| 11 | Calendar: empty desktop week | ✅ Fixed | Next-session card, « Cette semaine » list, focused evening timetable, empty-week jump to the next session |
| 12 | Profile: empty « Calendrier » box, empty circles, no password or logout | ✅ Fixed | Next-session card, real progress figures, « Compte et sécurité » section (password reset link + logout), save enabled only on change |

**Verification:**
- 156 security/auth/deposit tests and 119 profile/social/security tests pass.
- I also checked the changes live in the local browser.
- **Not tested locally:** uploading a receipt photo to R2. That needs to be checked on staging after deploy.

---

## Page ratings (out of 10)

| Page | Design | Function | Before → now | Notes |
|---|---|---|---|---|
| Dashboard | 9 | 8.5 | = | Approved; real progress, clean on phone |
| Course catalogue | 9 | 9 | = | Two columns down to 320px, sections and filters work |
| Course details + player | 8.5 | 8.5 | = | Cinema mode and replays checked; PDF and downloads not re-checked this round |
| Calendar | **9** | **8.5** | 7.5 / 7.5 → 9 / 8.5 | Next session always visible, readable week, empty-week guidance |
| Wallet | **8.5** | **8.5** | 6 / 6.5 → 8.5 / 8.5 | Balance first; clear steps; dialog with inline errors. Receipt upload to R2 not tested locally |
| Profile | **8.5** | **8.5** | 7.5 / 7 → 8.5 / 8.5 | Useful side cards, account and security section. No in-page password form (the reset link is used instead) |
| Login / register / reset | 8.5 | **9** | 8.5 / 8.5 → 8.5 / 9 | 8-character rule with clear hints |
| Code Pratique | 8 | 7.5 | = | Solid editor, console and variables; old assistant icon; Python runs on the main thread |
| Offers | 6 | ? | = | Still no title or explanation; cards untested because the local DB has no offers |
| Free session `/session` | 6.5 | 7 | = | System font instead of Tajawal; « Séance gratuite » repeated; all-caps labels |
| Landing `/` | ? | 8 | = | Loads cleanly; scroll animations not captured, so design not rated |
| Admin panel | 7 | 8 | = | Functional; needs pagination, labelled row actions, phone table |
| 404 page | 3 | 6 | = | Still a bare heading and a link (`backend/server.js:239`) |

**Overall:**

| Area | Before | Now |
|---|---|---|
| Student side | 8 | **8.5** |
| Admin | 7.5 | 7.5 |
| Security | 7 | **7.5** |

Login, sessions, rate limiting, admin protection, purchase rules, password length and body limits are solid now. What remains is hardening, not open holes.

---

## Priority to fix next

### 🔴 Priority 1: do next

**1. Commit, deploy and check on staging.**
- **Problem:** everything above lives only in the working tree.
- **Fix:**
  - Commit in logical groups: security, wallet, calendar, profile, catalogue.
  - Deploy.
  - On staging, check:
    - a real receipt upload (R2);
    - a deposit confirmed by an admin;
    - a password reset email (Resend);
    - the logout button.
- **Why first:** the owner deploys fast, and every further change makes the uncommitted set bigger and riskier.

**2. Offers page (`/app/offers`): now the weakest student page.**
- **Problem:**
  - There is no page title and nothing explaining what an offer is or how buying works.
  - With no offers, the page is a single centred box.
  - The offer cards themselves have never been checked, because the local DB has no offers.
- **Fix:**
  - Add the title « Offres » and one line on how buying works (balance → offer → access).
  - Show the student's balance, linking to the wallet.
  - Write an empty state that says what to do next.
  - Seed 3–4 local offers (different classes, prices, an installment offer) and review the cards at 1440, 1024, 390 and 320.
- **Constraint (AGENTS.md):** purchase UI must stay on this page and the wallet only. Do not add purchase buttons to learning pages.
- **Files:** `backend/views/pages/offers/index.ejs`, its JS and CSS. Purchase logic lives in `routes/purchase.js`; do not change how purchases work without review.

**3. Admin "log in as student" link (magic-login).**
- **Problem:**
  - `routes/admin-api.js:396` builds `/api/auth/magic-login?token=…`, and `routes/auth-api.js:361` accepts it.
  - The token is signed with the normal `JWT_SECRET`, sits in the URL (so it ends up in history and logs), and can be reused for 5 minutes.
- **Fix:**
  - Make it single-use: store a one-time id, and mark it used on first use.
  - Or sign it with its own purpose claim plus a short expiry, and reject reuse.
  - Write it to the admin audit log.
- **Note:** a single-use store needs a table, so propose the migration first (`database/pending-migrations/`) and wait for owner approval.

**4. Content-Security-Policy.** ✅ *Report-only phase started on 2026-12-04, after this audit (see CHANGELOG).*
- Status: the policy now reports violations to `/api/csp-report`. What remains is to read a week of production reports, fix them, and then enforce it.
- The original finding, kept for reference: the policy was off (`backend/server.js:129`, `contentSecurityPolicy: false`).
- **Problem:** many pages build HTML from strings in JavaScript, so a CSP is the safety net if an escape is missed.
- **Fix:**
  - Start with `Content-Security-Policy-Report-Only`.
  - Allow `self`, cdn.jsdelivr.net (Turbo), cdnjs.cloudflare.com (Font Awesome), Google Fonts, the R2/media hosts, Zoom and Pyodide.
  - Watch the reports for a week, then enforce.
  - Inline scripts in `partials/head.ejs` need nonces or hashes.

### 🟠 Priority 2: important

**5. Runtime `ALTER TABLE` (old BUG-004).**
- **Problem:** three places still change the schema while the app runs:
  - `routes/admin-api.js:97` (offers);
  - `routes/admin-api.js:308` (`users.debt`);
  - `routes/user-api.js:34` (transactions).
- **Fix:** write a new migration that adds these columns with `IF NOT EXISTS`, held in `database/pending-migrations/` until the owner approves it. Then remove the runtime calls.
- **Never edit a migration that is already committed**: doing so caused a 503 outage on 2026-11-30.

**6. 404 page** (`backend/server.js:239`).
- **Problem:** it is a bare `<h1>` and a link.
- **Fix:** render a branded EJS page:
  - a French message;
  - « Retour au tableau de bord » for logged-in users, « Retour à l'accueil » otherwise;
  - correct when Camarades is off or a link is old.
- Keep JSON 404s for `/api/*`.

**7. Known-bugs list is stale.**
- **Problem:** in `AGENTS.md` and `CURRENT_STATE.md`:
  - BUG-009 (rate limiting) is done;
  - BUG-006 and BUG-008 are fixed;
  - BUG-004, BUG-005, BUG-007 and BUG-010 need re-checking against the code.
- **Fix:** refresh the table so the next agents don't chase fixed bugs.

**8. Free-session page (`/session`).**
- **Problem:**
  - it uses a system font instead of Tajawal;
  - « Séance gratuite » appears three times on phone (heading, card label, pill);
  - its eyebrow labels are all caps.
- **Fix:** use the brand font, keep one title, and use sentence case for labels.
- This is a marketing funnel page, so check the conversion flow (quiz → account → booking) still works.

### 🟢 Priority 3: polish

**9. Admin panel.**
- Add pagination to the course list (it will get long past 50).
- Add text labels or tooltips to the icon-only row actions.
- Fill in or remove the « Activité récente » placeholder.
- Make the students table scroll horizontally, or switch it to cards, on phones.

**10. Code Pratique.**
- Swap the old assistant icon for the new orange Mini Bugi.
- Move Pyodide execution to a Web Worker while keeping `input()` working (see AGENTS.md "School-Compatible Python Runtime").
- Web mode stays deferred until the owner says otherwise.

**11. Profile: in-page password change.**
- Today « Changer mon mot de passe » emails a reset link.
- A form asking for the current and the new password would need a new authenticated endpoint that checks the current password and revokes other sessions.

**12. Wallet: online payment.**
- The « Paiement en ligne » tile was removed. Bring it back only once a real online payment flow exists (owner decision).

---

## Suggested order

1. Commit and deploy the current work, then check on staging (point 1).
2. Offers page (point 2).
3. Magic-login and CSP report-only (points 3–4).
4. Runtime `ALTER TABLE` migration, after owner approval (point 5).
5. 404 page, known-bugs list, free-session page (points 6–8).
6. Admin and Code Pratique polish (points 9–10).
