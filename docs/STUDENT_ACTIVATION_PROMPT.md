# Prompt — Student activation: make new students do something and come back

> Copy everything below the line into a new agent session (Claude Code or another coding agent) at the repository root.
> Owner context (2026-12-06): after the first social-media post, many students registered but did nothing.
> Already done: unconfirmed students can sign in; purchases, deposits and paid lives need a confirmed e-mail;
> a « Confirme ton e-mail » banner shows on app pages; the admin can see e-mail status, lives joined and replays watched.

---

You are working on Synta Academy, a Tunisian e-learning platform: Node.js/Express, PostgreSQL, EJS + vanilla JS, no bundler. The UI is in French, and the students are high-school students (1ère → Bac) on phones.

**Before any code:** read `AGENTS.md`, `CURRENT_STATE.md`, `BUSINESS_RULES.md`, `DATABASE_SCHEMA.md` and `ARCHITECTURE.md`, then inspect the real source in each area you touch. Follow every rule in `AGENTS.md`:
- parameterized SQL;
- auth middleware on every endpoint;
- new tables or columns only in a new numbered file in `database/migrations/`, and never edit a migration that was already committed;
- no build tooling;
- touch targets ≥ 44px; works on Android Chrome at 320–390px;
- purchase pages and CTAs stay separate from learning pages.

**Goal:** a student who just registered should get a first useful result within 5 minutes and a reason to come back this week. Measure it.

Work in this order. Each step is shippable on its own. Stop and ask the owner where a step says **ASK**.

## Step 1 — Welcome screen after sign-up (first 5 minutes)
- After a student's first sign-in, show a one-time welcome sheet on `/dashboard`, closable and phone-first:
  - « Bienvenue {prénom} » plus their class and branch;
  - **one primary action**: « Commencer ma première leçon », opening the first free lesson for their class (step 2);
  - secondary links: « Poser une question à Bugi » and « Essayer Code Pratique » (Info branches only).
- Show it only once per account. Prefer a server-side flag. If that needs a column, propose a small additive migration (e.g. `users.onboarded_at`) and explain it before writing it.
- It must not block navigation, and the Android back button must close it (`history.pushState`).

## Step 2 — A free first lesson for every class
- Find out what content exists per class and branch (`courses`, course audiences / `course_categories`, `lessons`, `is_free`). Give the owner a short table: class × branch → courses, and whether a free lesson exists.
- **ASK** the owner which lesson(s) to open for free per class. Reuse the existing free-course / free-lesson mechanism if there is one. Do not invent pricing rules.
- Once agreed, the « Commencer » button opens that lesson, and a student with no free content for their class gets an honest empty state (« Bientôt pour ta classe » plus the next free live).

## Step 3 — Never an empty dashboard: « Prochaine étape »
- Add one « Prochaine étape » card at the top of the dashboard, computed server-side from what the student has done. Exactly one action:
  1. no lesson started → the free lesson;
  2. lesson started but not finished → « Continuer » at the saved position;
  3. live this week they can join → « Rejoindre jeudi 19h »;
  4. replay not watched → « Regarder le replay »;
  5. otherwise → the next course in their class.
- Use existing data: `lesson_progress`, `enrollments`, `live_sessions` + `liveSessionAccess`, `live_session_activity`.

## Step 4 — Reasons to come back
- A weekly free « séance découverte » per class level is an owner decision. **ASK** first. If yes, reuse the live sessions + free-session funnel; don't build a new system.
- Reminder in the app (existing notifications/popups) before a live the student can join. E-mail reminder only if `services/email.js` and the budget allow — **ASK**.
- A small weekly counter on the dashboard (« 3 leçons cette semaine »). Keep a slot for the planned badges/XP; don't build gamification yet.

## Step 5 — Easier sign-up
- Make « Continuer avec Google » the first button on `/register` and `/login` (Google accounts are confirmed automatically). Check the existing Google flow in `routes/google-auth.js` before changing UI.
- Fewer fields at step 1 of registration if possible (name, e-mail, password, class). Phone could move later — **ASK**, because the owner calls students by phone.
- Duplicate accounts: the admin list showed one student with two accounts (same phone, two iCloud addresses, neither confirmed). Warn at sign-up when the phone number already exists (« Tu as déjà un compte ? Connecte-toi ») without revealing the other account's e-mail.

## Step 6 — Measure it: admin activation funnel
- Add a read-only admin view (requireAdmin) with counts per sign-up week:
  - Inscrits;
  - E-mail confirmé;
  - 1ère leçon ouverte;
  - 1ère leçon terminée;
  - 1er live rejoint;
  - 1er replay;
  - 1er achat.
- Use existing tables only: `users`, `lesson_progress`, `live_session_activity`, `payments`/`enrollments`.
- Add a « À relancer » list: registered 1–7 days ago, no lesson opened, with name, phone and class. This is the call list for the owner. Optional: a « Copier le message WhatsApp » button with a short French template (no automatic sending).

## For every step
- Update `CURRENT_STATE.md`, `CHANGELOG.md` and `BUSINESS_RULES.md` (and `DATABASE_SCHEMA.md` if the schema changes).
- Add or extend tests next to the existing ones (`backend/tests/*.test.js`, `node --test`). Run `npm test`, and the DB suites when `BUGI_QA_POSTGRES_PORT` is set.
- Check the page in a browser at 390px and 1280px, including the Android back button for sheets.
- Do not touch purchase flows except to link to them from outside learning pages.
- Do not re-enable the deferred Code Pratique Web mode.
