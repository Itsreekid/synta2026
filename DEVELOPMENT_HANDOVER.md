# DEVELOPMENT_HANDOVER.md — Synta Academy (handover to Codex)

> Date: 2026-11-29 · From: Claude Code · Base commit: `b010970` (main) · **Everything below is uncommitted local work.**
> Read `AGENTS.md` first (mandatory rules), then this file, then `STUDENT_SOCIAL_ARCHITECTURE_PLAN.md` §A–§E.

---

## 1. Current status (one paragraph)

Student social infrastructure « Camarades » is implemented locally end to end (backend, admin avatar catalog, student
profile/onboarding, `/app/camarades` page, connection workflow, notifications, approximate presence, admin moderation)
and is **disabled by default** behind feature flags. The two social migrations are **promoted** to
`database/migrations/` (the next deploy applies them; they only create empty tables). The student header profile menu
was redesigned (light theme, sections, Camarades entry moved from the sidebar into it). Nothing has been committed,
pushed or deployed; production was never touched. The last full regression on disposable PostgreSQL 18.6 + Chrome:
see §7. **No implementation phase is in progress.**

## 2. Completed phases

| Phase | Content | Plan § |
|-------|---------|--------|
| 0 | Read-only audit + architecture plan | §0–§18 |
| 1A | Social backend: eligibility, profiles, connections state machine, blocks, reports, presence, durable rate limits, flags, admin audit log, BUG-008 admin page guard | §A, §B |
| 1A hardening | Accept-time eligibility revalidation with pair→users→profiles locks; explicit notification projection with redaction; `requireAdmin` checks CURRENT DB role/status | §C.1 |
| 1B | Admin « Gestion des avatars » (bulk upload, idempotent retries, filters, pagination, metadata stripping, local storage adapter) | §C.4 |
| 1C | Optional onboarding + Camarades section on `/app/profile`, avatar picker, shared avatar component (`SyntaAvatar`), header avatar, notification avatars | §D |
| PG 18.6 | Both migrations + all suites verified on PostgreSQL 18.6 (production major) | §D.1 |
| Promotion | Social migrations moved unchanged to `database/migrations/` | §E.1 |
| 2A/2B | `/app/camarades`: tabs, discovery/search/pagination, profile sheet, send/accept/decline/cancel/remove/block/report, server-authoritative states | §E.4 |
| 2C | Admin « Modération Camarades »: report queue, filters, confirmed sanctions, restore, audit history | §E.5 |
| Look-alikes | Username skeleton (0/o, 1/l/i, rn/m, vv/w, separators) enforced in app; unique index held | §E.2 |
| Menu | Profile dropdown redesign; Camarades removed from sidebar (see §3) | — |

## 3. Profile dropdown redesign (latest work)

- Markup: `backend/views/partials/header.ejs` (server-rendered from `req.userProfile`, **no API call**). Identity header
  (shared avatar 56 px with orange ring, display name, `@username` **only** with an activated Camarades profile, year ·
  branch), sections **MON ESPACE** (Mon profil → `/app/profile`; Mes avatars → `/app/profile#camarades-avatar` opens the
  picker; Mes camarades → `/app/camarades` + orange counter), **PRÉFÉRENCES** (Paramètres → `/app/profile#account-settings`;
  Confidentialité → `/app/profile#camarades-privacy`), divider + red **Déconnexion** (existing `logout()`).
- Social entries render only when `profile.social.enabled` (flag + pilot list + `role='user'` + schema ready).
- Styles: end of `backend/public/css/user.css` (selectors `#app-header-top #profileDropdown.profile-menu …` must stay
  more specific than `student-ui.css`, which loads last). Shared `.sa-avatar` base CSS now lives in `user.css`
  (needed on every page); `social.css` keeps Camarades-only styles.
- Behaviour: `backend/public/js/user.js` — open/close, focus first item, ArrowUp/Down/Home/End, Tab and Escape close,
  outside click, mutual exclusion with the bell, closes the mobile drawer, closes on item click and `turbo:visit`
  (header is `data-turbo-permanent`). Counter `updateCamaradesMenuCount()` derives incoming requests from the
  notifications already fetched for the bell (`type='social_request'`, visible actor, < 30 days) → **no extra request**.
- Deep links handled in `backend/public/js/social-profile.js` (`openFromHash`, `hashchange` + same-page click).
  It emits `synta:social-profile` so the menu name/username update without reload.
- Mobile: fixed sheet (`left/right 12px`, `top 64px`) under 480 px, internal scroll, 44 px+ touch targets; 320 px OK.
- Future entries (récompenses, rang, succès, XP, streaks, sessions collaboratives): add a new
  `.profile-menu__section` block behind its own flag. **No placeholders exist.**
- Not done: the owner referenced two screenshots that were not received by the agent; the design follows the written
  brief. Ask the owner to compare with the reference before polishing further.

## 4. Exact uncommitted changes (must be preserved)

`git status` at handover (base `b010970`):

```
 M AGENTS.md  ARCHITECTURE.md  BUSINESS_RULES.md  CHANGELOG.md  CURRENT_STATE.md  DATABASE_SCHEMA.md  IMPLEMENTATION_PLAN.md
 M backend/.env.example
 M backend/middleware/attachUserProfile.js  requireAdmin.js  requireAuth.js
 M backend/package.json                      (test list: + 5 new suites)
 M backend/public/admin/dashboard.html       (flag-gated nav: avatars, moderation)
 M backend/public/css/user.css               (shared avatar CSS + profile menu)
 M backend/public/js/offers.js               (carousel rapid-tap fix, offers.js?v=25)
 M backend/public/js/user.js                 (profile menu, counter, social notification avatars)
 M backend/routes/pages.js                   (/app/camarades, flag-gated)
 M backend/routes/user-api.js                (notifications via services/notify.js)
 M backend/server.js                         (admin page guard + feature gates, social routers, maintenance)
 M backend/tests/live-multi-audience.test.js security.test.js session-migration-compatibility.test.js
 M backend/utils/homepageDelivery.js         (admin files private/no-store)
 M backend/views/pages/{calendar,code,courses/index,courses/details,dashboard,offers,profile,wallet}/…ejs (user.js?v bump; profile: social section)
 M backend/views/partials/head.ejs header.ejs
 M backend/views/partials/sidebar.ejs        (stat-only: content identical to HEAD; Camarades entry removed again)
?? STUDENT_SOCIAL_ARCHITECTURE_PLAN.md  DEVELOPMENT_HANDOVER.md
?? backend/public/admin/{js/avatar-admin.js, js/moderation-admin.js, pages/avatars.html, pages/moderation.html}
?? backend/public/css/social.css  backend/public/js/{avatar.js, camarades.js, social-profile.js}
?? backend/routes/{social-api.js, admin-social-api.js}
?? backend/services/{audit-log.js, notify.js, social/}   (social/: policy, flags, db, eligibility, name-policy, profiles,
     connections, safety, presence, moderation, maintenance, rate-limits, avatars, avatar-image, avatar-storage)
?? backend/tests/{student-social, avatar-admin-browser, social-profile-browser, camarades-browser, profile-menu-browser}.test.js
?? backend/views/pages/camarades/  backend/views/partials/{avatar.ejs, social-profile-section.ejs}
?? database/migrations/202611280001_admin_audit_log.sql  database/migrations/202611280002_student_social_core.sql
?? database/pending-migrations/202611290001_username_skeleton_unique.sql
```

Do **not** `git checkout`/`reset`/`clean` this tree. Suggested commit grouping when the owner approves committing:
(1) admin guard + current-role checks, (2) social backend + migrations, (3) avatar admin, (4) profile/onboarding +
avatar component, (5) Camarades page + moderation, (6) profile menu, (7) docs. Check `.gitignore`; no secrets are in
these files.

## 5. Database migrations

| File | State | Notes |
|------|-------|-------|
| `database/migrations/202611280001_admin_audit_log.sql` | **PROMOTED** 2026-11-29 (owner) | `admin_audit_log` |
| `database/migrations/202611280002_student_social_core.sql` | **PROMOTED** 2026-11-29 (owner) | `avatar_catalog`, `student_profiles`, `student_connections`, `student_blocks`, `student_presence`, `student_reports`, `rate_limit_counters`, `notifications.social_actor_id`; guard requires `users.deactivated_at` (202611260003) |
| `database/pending-migrations/202611290001_username_skeleton_unique.sql` | **HELD** | unique expression index on username skeleton; guarded against existing duplicates; rollback = drop index |
| `database/pending-migrations/202611200002_*`, `202611200004_*` | HELD (pre-existing, not social) | do not touch |

`scripts/migrate.js` applies `database/migrations/` at container start (Dockerfile). **Promotion means the next deploy
creates the social tables.** Verified on PostgreSQL 17.6 and 18.6 (runner, ordering, re-run no-op, ledger rehearsal).
Never run migrations against production without explicit owner approval.

## 6. Feature flags (all OFF by default; production values must stay as they are)

| Variable | Default | Effect |
|----------|---------|--------|
| `SOCIAL_ENABLED` | `false` | Student `/api/social/*`, `/app/camarades`, profile section, menu entries. **Ignored in production unless** `SOCIAL_PRODUCTION_ACK=legal-review-complete` |
| `SOCIAL_PRODUCTION_ACK` | empty | **Never set** until the legal/safeguarding review (D-5) is complete |
| `SOCIAL_PILOT_USER_IDS` | empty | Comma-separated student UUIDs allowed (empty = all eligible) |
| `SOCIAL_AVATAR_ADMIN_ENABLED` | `false` | Admin avatar catalog page + API |
| `SOCIAL_MODERATION_ENABLED` | = `SOCIAL_ENABLED` | Admin moderation page + API |
| `SOCIAL_AVATAR_STORAGE` / `SOCIAL_AVATAR_LOCAL_DIR` | R2 | `local` = test-only adapter, refused when `NODE_ENV=production` |
| Limits | `services/social/policy.js` | `SOCIAL_REQUESTS_PER_DAY`, `SOCIAL_REPORTS_PER_DAY`, `SOCIAL_DECLINE_COOLDOWN_DAYS`, `SOCIAL_PENDING_TTL_DAYS` |

Disabled routes answer a plain 404 (indistinguishable from unknown routes).

## 7. Test results (disposable PostgreSQL 18.6 + headless Chrome, `--test-concurrency=1`)

| Run | Result |
|-----|--------|
| `profile-menu-browser` (new, 11 tests, 320–1440 px × 8 student pages) | 11/11 |
| `student-social` 46/46 · `camarades-browser` 18/18 · `social-profile-browser` 17/17 · `avatar-admin-browser` 8/8 | pass |
| Phase 2 full runs (282 tests, before menu work) | 282/282 twice |
| Menu work — full run 1 (293 tests) | **290/293**: 2 failures in suites not touched by this work (see below) |
| Menu work — full run 2 (293 tests) | **293/293, 0 failed, 0 skipped** (latest state of the tree) |

**Intermittent failures (load-sensitive 10-second browser waits; never changed or skipped):**

- `free-session-funnel` « published occurrence … » — wait « allowed section controls » on the admin campaign page.
  Seen in 3 full runs of 6 on PG 18.6; passes alone every time (9/9 isolated runs).
- `videojs-mobile` « selected playback rate applied » — seen once; passes alone (3/3).
- `learning-player` playback rate `1 !== 1.5` (line 64) — seen once in menu run 1; passes alone (3/3). This suite does
  not load the header or `user.js`.

Recommended: investigate these as a separate task (probably Chrome/media timing under CPU load), without weakening
assertions.

## 8. Known bugs / unresolved issues

- Real Cloudflare R2 avatar upload/serving never tested (only fake + local adapters). Plan: `STUDENT_SOCIAL_ARCHITECTURE_PLAN.md` §D.5.
- Avatar category labels are stored as identifiers (`etudiants`); accents are not preserved (needs a label column → migration).
- Menu counter reads the latest 50 notifications only (bell's existing fetch); a student with > 50 newer notifications may see a lower count until the page `/app/camarades` (authoritative list) is opened.
- Header `data-turbo-permanent`: menu/bell counts refresh on full page loads, not on Turbo visits (pre-existing behaviour of the bell).
- Pre-existing AGENTS.md issues unchanged: BUG-004, BUG-005, BUG-007, BUG-009 (partial: social has its own limits), BUG-010.
- Test browser blocks CDNs → Font Awesome icons/fonts absent in screenshots only.

## 9. Security requirements and release blockers

- **Release gate:** Tunisian data-protection + minor-safeguarding review (D-5) before any student sees social features;
  guardian notice/consent design only after that review (hook: `SOCIAL_POLICY.activationGates`).
- Never expose `zoom_start_url`, `password_hash`, secrets; never trust IDs from request bodies (identity = `req.user.id`).
- Social projections: only `publicProfile()` / `avatarView()` fields (display name, username, avatar, year, optional
  branch, permitted presence). No email/phone/full name/payments/results to other students. Reporter identity never shown to students.
- Admin: every admin API and `/admin/**` file checks the **current** DB role/status (`adminDecision`); moderation writes are audited in the same transaction.
- Before production enablement: deploy with flags off → isolated R2 check → decide 202611290001 → staff pilot on non-public env → legal review → `SOCIAL_PRODUCTION_ACK` + small pilot (rollout: plan §E.8).

## 10. Architectural decisions to preserve

ESM; vanilla JS (no bundler/framework); single pg pool (`config/db.js`); parameterized SQL; schema only via migration
files; social rules centralized in `services/social/policy.js` + `eligibility.js` (SQL fragments + pure `decide()`);
one row per unordered pair in `student_connections` with advisory pair locks and lock order pair → users → profiles;
durable limits via `rate_limit_counters`; notifications inserted in the caller's transaction (`services/notify.js`);
redaction of historical social notifications when the actor is no longer visible; content-addressed avatar keys,
delete-only-if-unreferenced; flags = 404; server-authoritative UI (no optimistic-only state); `SyntaAvatar` is the only
avatar renderer; Code Pratique Web mode stays deferred (AGENTS.md).

## 11. Next major feature — Code Pratique Together (NOT started; design only)

Goal: private collaborative Python sessions between accepted classmates, starting with Python.

1. **Invitations** (`activity_invitations`, plan §7): invite only an *accepted, currently eligible* connection whose
   `invitation_permission = 'connections'`; re-check eligibility/blocks at accept time; expiry; bell notification
   (`social_invite`) through `services/notify.js`; new held migration + tests on PG 18.6.
2. **Rooms**: 2–4 students, room id + membership table; access token derived from the JWT + membership, short-lived.
3. **Collaboration**: Yjs document per room (`Y.Text` for the code, awareness for cursors/names using `SyntaAvatar`
   data). Transport: **Hocuspocus** (self-hosted Node server, WebSocket) on existing Coolify infrastructure — evaluate
   as a separate process vs. mounted in the app; authenticate in `onAuthenticate` with the same JWT secret, authorize by
   membership; persistence of snapshots in PostgreSQL (bounded size, retention). Requires owner approval of the extra
   process (cost/ops) — no Redis initially (single instance).
4. **Execution** stays in each student's browser (existing Skulpt/Pyodide runtime, AGENTS.md runtime rules; no
   server-side Python). Optional "run for everyone" shares only output text, rate-limited.
5. **Safety**: report/block from a room, moderation/audit hooks, no chat initially, presence via awareness only.
6. **Tests**: concurrency/convergence, revoked invitation/membership, block during session, reconnect, load test.
Front-end packages (yjs, y-codemirror/y-monaco, @hocuspocus/provider) must be vendored without a bundler or loaded as
pinned ES modules — decide with the owner (AGENTS.md rule 19).

## 12. Recommended next steps (in order)

1. Owner review of this handover + plan §E.7 decisions; owner compares the profile menu with the reference screenshots.
2. Investigate the three intermittent browser waits (separate task).
3. Commit in the groups listed in §4 **only when the owner asks**.
4. Isolated R2 test (§D.5), then decide on held migration 202611290001.
5. Staff pilot → legal review → gradual enablement (§E.8).
6. Then Code Pratique Together design approval (§11).

## 13. Documentation map

`AGENTS.md` (rules) · `CURRENT_STATE.md` (latest entries at top) · `STUDENT_SOCIAL_ARCHITECTURE_PLAN.md` (§A decisions,
§B 1A, §C hardening/1B, §D PG18/1C/R2 plan, §E promotion/Phase 2/rollout/Code Pratique Together) · `DATABASE_SCHEMA.md`
· `BUSINESS_RULES.md` (BR-30…BR-32) · `ARCHITECTURE.md` · `CHANGELOG.md` · `IMPLEMENTATION_PLAN.md` (TASK-025…027) ·
`backend/.env.example` (flags).

## 14. Restarting local testing (Windows / PowerShell)

Tools used by the previous agent (not on PATH):

```powershell
$node = '<path to node.exe (Node 22+)>'
$pg   = '<PostgreSQL 18.6 bin folder>'                # e.g. an extracted EDB zip in a temp folder
$data = '<disposable data directory>'
```

If the temp folders were cleaned: download `https://get.enterprisedb.com/postgresql/postgresql-18.6-2-windows-x64-binaries.zip`
(SHA-256 `41BB1496F60666D3745AE8A855753B877D14FA9E34667F266867635B790FC323`) into a new temp folder, then
`& "$pg\initdb.exe" -D $data -U bugi_qa --pwfile=<file containing bugi-synthetic-local-only> -A scram-sha-256 -E UTF8 --locale=C`.

Start the disposable cluster (do **not** pipe `pg_ctl start` into `Out-Null`: it hangs the shell):

```powershell
& "$pg\pg_ctl.exe" -D $data -o "-p 55434 -c listen_addresses=127.0.0.1" -l "$data\..\pg18.log" -w start
```

Run tests from `backend/`:

```powershell
$env:BUGI_QA_POSTGRES_PORT = '55434'
$env:TIMED_QA_CHROME = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
& $node --experimental-vm-modules --test --test-concurrency=1 tests/student-social.test.js tests/camarades-browser.test.js tests/profile-menu-browser.test.js
$files = ((Get-Content package.json -Raw | ConvertFrom-Json).scripts.test -split ' ') | Where-Object { $_ -like 'tests/*' }
& $node --experimental-vm-modules --test --test-concurrency=1 @files     # full regression, ~5–8 min
```

Optional screenshots: `SOCIAL_QA_SCREENSHOTS`, `CAMARADES_QA_SCREENSHOTS`, `PROFILE_MENU_QA_SCREENSHOTS`,
`AVATAR_QA_SCREENSHOTS` = output folder. Stop the cluster: `& "$pg\pg_ctl.exe" -D $data -m fast stop`.
Test credentials are synthetic (`bugi_qa` / `bugi-synthetic-local-only`, loopback only). Never point tests at production.

## 15. Update — Code Pratique Ensemble beta (29 Nov 2026)

Codex implemented Code Pratique Together Phases 4B/4C (see CODE_PRATIQUE_TOGETHER_PLAN.md, CODE_PRATIQUE_PHASE4C.md, collaboration/). Claude Code finished the beta polish; results, tests and the **continuation point** are in CODE_PRATIQUE_PHASE4C.md « Beta finish ». Pending migration: database/pending-migrations/202611290002_practice_ensemble.sql (not promoted). Username look-alike index 202611290001 was promoted by Codex.
## 16. Update — global sidebar + deployment readiness (29 Nov 2026)

- Global collapsible sidebar (`SyntaRail`, `views/partials/sidebar.ejs`, `public/css/user.css` « GLOBAL COLLAPSIBLE SIDEBAR »,
  early class in `partials/head.ejs`); the lesson page's own rail button was removed and cinema mode now calls
  `SyntaRail.cinema(on)`. Test: `backend/tests/sidebar-rail-browser.test.js` (in the npm list).
- Complete backend regression 298/298 on PostgreSQL 18.6; `collaboration/phase4c.test.mjs` and `relay.test.mjs` pass.
- Deployment: follow `COOLIFY_DEPLOYMENT.md` (exact variables, backup/rollback, staging, activation order, Ensemble
  hosted-mode prerequisites, migration `202611290002` verdict). **Continuation point:** owner approval of the Coolify
  steps → production deploy with all flags off → staging tests. Ensemble online requires the hosted-mode change first.
## 17. Update — Ensemble hosted mode (29 Nov 2026)

- Modes in `backend/services/practice-ensemble-config.js`: `local` (unchanged) and `hosted` (Coolify). Staging tier:
  `stagingTierAllowed()` in `backend/services/social/flags.js`. Entry points: `collaboration/relay-server.mjs`,
  `collaboration/runner-hosted.mjs`; images: `collaboration/Dockerfile.relay`, `collaboration/Dockerfile.runner`,
  `backend/Dockerfile` (adds the editor bundle stage). Tests: `collaboration/hosted.test.mjs` (needs a disposable
  `ensemble_qa_staging_*` database with schema, migrations, the pending practice migration and `seed.sql`).
- Pending migration `202611290002` amended and validated; still not promoted.
- **Continuation point:** owner commits the reviewed work and follows `COOLIFY_DEPLOYMENT.md` §6 (production, flags off)
  then §5 (staging tier, R2 smoke, synthetic accounts, Ensemble) after approving the migration and retention proposal.

## 18. Update — migration promoted, deployment checklist (29 Nov 2026)

`202611290002_practice_ensemble.sql` is promoted (all four new migrations now run at deploy). Follow `COOLIFY_CHECKLIST.md` step by step; **continuation point:** owner commits/pushes (§1) and deploys production with flags off (§2–3), then the staging tier (§4–9).
