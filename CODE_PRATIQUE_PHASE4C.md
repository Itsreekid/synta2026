# Code Pratique Together · Phase 4C local handover

Phase 4C is integrated at `/app/code-pratique`. The toolbar defaults to Solo and opens Ensemble in the same Code Pratique template. The student header, sidebar, editor chrome, console, export, copy/clear, Variables and Bugi remain in the original workspace. Ensemble uses the existing dark tokens with CM6, a Participants/Variables utility panel, an additional mobile Équipe tab and the existing avatar component. The attachment delivered the written brief only. Visual comparison uses the original feature-off page rendered from the existing implementation.

## Local startup

Use the Synta checkout and a disposable PostgreSQL 18.6 database at `127.0.0.1` with a name matching `ensemble_qa_*`. Load `database/schema_postgres.sql`, run the regular migration command against that database, then explicitly apply `database/pending-migrations/202611290002_practice_ensemble.sql` in the disposable database using psql with `ON_ERROR_STOP`. The pending file is outside the normal migration runner and container copy.

Build the local assets from `collaboration/` using `npm ci`, `npm run build` and `npm run runtime`. Reuse Node 22+ for Hocuspocus. Set in the app and relay processes:

```powershell
$env:NODE_ENV = 'development'
$env:SOCIAL_ENABLED = 'true'
$env:PRACTICE_ENSEMBLE_ENABLED = 'true'
$env:PRACTICE_APP_ORIGIN = 'http://127.0.0.1:4530'
$env:PRACTICE_RELAY_ORIGIN = 'ws://127.0.0.1:4531'
$env:PRACTICE_RUNNER_ORIGIN = 'http://localhost:4532'
# Set PRACTICE_RELAY_KEY to an independent random local secret of at least 32 bytes.
# Set DATABASE_URL and DB_SSL=false for the disposable database.
```

Run `node collaboration/rooms.mjs` for the relay and isolated runner. Start the Synta app on its configured app port with synthetic accounts and local-only service settings. Alternatively, run `node --test phase4c.test.mjs` from `collaboration/` with `TIMED_QA_CHROME` and a fresh disposable database named `ensemble_qa_phase4c_*` prepared as above. The test runs a loopback Express harness using the real Synta page, auth and API routes, starts the relay, and generates ignored screenshots in `dist/`. Use `4530–4532` free for the harness.

## Pending migration

`202611290002_practice_ensemble.sql` adds `practice_rooms`, `practice_room_members`, `practice_room_invitations`, `practice_personal_copies`, and the existing relay's binary `ensemble_room_state` and `ensemble_room_updates` storage shape. Room deletion cascades to matching document state, update log, seats and invitations. Invitation notices are removed transactionally when a pending invitation is acted on or swept during a room mutation. An expired invitation is refused server-side even if a previously delivered bell entry is still visible. A closed room is inaccessible. Retention of closed documents, copies, and old notices needs a release policy.

## API contracts

All paths are under `/api/practice-ensemble`. Requests need the normal Synta session. Writes require the configured exact application origin. Disabled or missing-schema requests are unavailable, and enrollment, active profile, restriction, accepted relationship, blocking and pilot checks run server-side. The caller is derived from the authenticated cookie.

| Method and path | Contract |
|---|---|
| GET /rooms | Active authorized rooms visible to the caller. |
| POST /rooms | `{starter}` explicitly copies provided Python text into a new private room. Responds with `{id}`. |
| GET /rooms/:room | Authorized room capacity, seat count, self and safe member projections. Socket awareness drives connection status client-side. |
| GET /rooms/:room/candidates | Owner-only search and cursor pagination over eligible accepted Camarades. Returns `{items,nextCursor,remaining}` with privacy-aware approximate activity where permitted. |
| POST /rooms/:room/invitations | Owner-only `{studentId}`. Returns `{id}`. Retries reuse a pending invite. Sends a bell notification in the same transaction. |
| GET /invitations/:id | Recipient-only valid invitation preview with owner display name and avatar. |
| POST /invitations/:id/accept, /decline, /cancel | Recipient accepts or declines. Owner cancels. Successful acceptance returns `{roomId}`. Eligibility and room capacity are checked again. |
| POST /rooms/:room/leave, /close, /remove | Exit, close or owner removal (`{studentId}`). Active socket authorization is rechecked. |
| POST /rooms/:room/credential | Fresh authorization returns an in-memory short-lived, nonce-protected, room-scoped credential, socket address and runner address. |
| GET /copies, /copies/:id | Own copy list or own copy source. |
| PUT /rooms/:room/copies/:id | Idempotent save of the caller's selected source snapshot. |

Application statuses include 400 for invalid input, 401 for absent authentication, 403 for credential or origin denial, 404 for unavailable resources, 409 for seat or room-state conflicts, 429 for limits and 503 for temporary service/database failures. UI messages describe availability without exposing unrelated identities.

## Security and implementation decisions

A room-row lock serializes final-seat acceptance. Existing Camarades pair locks participate in invite and accept flows. Authority is rechecked during WebSocket authentication and live operation. Closed or revoked rooms cannot mint credentials. If guests become mutually blocked, the later room seat loses access. Local caps are one open owned room, five room creations per owner per day, twenty active memberships per user, twenty invitations per owner per day, four seats per room, thirty personal copies, 64 KiB source and 256 KiB encoded state. Pending invitations expire at 24 hours and do not reserve seats. New copies and import from Solo are explicit user actions. Closed metadata stays in the fixture for review.

The relay uses binary checkpoints and length/traffic limits inherited from Phase 4B. The isolated runner keeps standard streams, stdin, variables and cancellation private to each browser. Isolation response headers apply only to the active Ensemble page. Solo, the lesson iframe and global app headers keep their previous paths. The feature requires an explicit local flag, local QA database and loopback origins. It is disabled in production by code as well as default configuration.

## Files

Added `backend/routes/practice-ensemble-api.js`, `backend/services/practice-ensemble.js`, `backend/services/practice-ensemble-config.js`, `backend/views/partials/practice-ensemble-controls.ejs`, `backend/public/css/practice-ensemble.css`, `collaboration/rooms.mjs`, `collaboration/room-editor.mjs`, `collaboration/room-runner.mjs`, `collaboration/phase4c.test.mjs`, this handover and the pending migration. Updated `backend/routes/pages.js`, `backend/server.js`, `backend/views/pages/code/index.ejs`, `backend/services/notify.js`, `backend/services/social/connections.js`, `collaboration/build.mjs`, `collaboration/relay.mjs`, `collaboration/runner-bridge.js`, `collaboration/runner-worker.js` and project documentation. Existing Phase 4B examples and generated files stay separate.

## Next phase

Test on physical Android Chrome and iOS Safari and validate an isolated HTTPS runner under the intended reverse proxy. Rehearse database unavailability, longer offline recovery and shared-device cleanup. Agree on invitation and code retention, moderation and safeguarding policy. Review the pending migration and estimate host allocation in a sustained staging test before considering any release.


## Local verification results

- **82 existing regression tests passed** on disposable PostgreSQL 18.6 and Chrome across migration compatibility, Bugi learning, the lesson player, the student header and Camarades. No existing assertions were weakened.
- The integrated suite passed invitation creation, decline, cancellation and expiry, direct resource authorization, concurrent acceptance for the last seat, eligibility loss, blocking, suspension, private copies and flag-off behavior. Two independent Chrome clients saw a live shared code update while Variables and console output remained private. The test verified durable starter load and preserved the existing Solo draft when switching modes. The lesson embed displayed no Ensemble entry.
- The relay regression passed hard process termination/restart, stale-write denial, persistence outage signaling, reconnect, origin checks, room isolation and resource limits. In this run reconnect to durable save took 1,248 ms. The 10/25/50-room cases used 2 clients per room and acknowledged 80/200/400 edits in 335/839/1,762 ms. The measured relay fixture process peaked at 150,601,728 bytes RSS with 100 sockets and the test observed 11 PostgreSQL sessions, including the harness. These are local measurements of the reused relay path.
- Screenshots in collaboration/dist include 4c-before-solo.png, 4c-solo-desktop.png, 4c-ensemble-participants.png, 4c-ensemble-variables.png, 4c-invitation-search.png, 4c-invitation-mobile.png, 4c-ensemble-mobile-320.png and 4c-ensemble-mobile-landscape.png. Mobile screenshots are desktop Chrome emulation. The desktop comparison uses the feature-off Solo template as baseline and shows the same existing workspace around the new toolbar and participant controls.
- collaboration/package.json adds an explicit test:rooms command. The Phase 4B scripts still run their original fixture suites.


## Premium Ensemble UI polish (local)

The existing Code Pratique workspace now has a segmented Solo/Ensemble control and a unified session bar. The bar reuses room membership and awareness for the roster and uses the existing checkpoint acknowledgment for “Tout est enregistré”. Network loss, reconnection and failed checkpoints display separate states. The create dialog accepts the existing blank or explicit Solo-draft starters. Session labels are generated and capacity stays fixed at four under the approved model. The owner can leave the editor and return to the open session; the separate close action ends it for everyone. Guests use the existing leave-room action. Invitations and management adapt to mobile sheets.

Changed implementation files are backend/views/pages/code/index.ejs, backend/views/partials/practice-ensemble-controls.ejs, backend/public/css/practice-ensemble.css and collaboration/room-editor.mjs. The browser coverage change is collaboration/phase4c.test.mjs. This handover and CURRENT_STATE.md record the result. No schema, auth, server routes, dependencies or deployment changes were needed. The existing checkpoint and participant refresh schedule is reused.

Visual evidence is in collaboration/dist/4c-polish-*.png. The pre-polish Ensemble comparison is collaboration/dist/4c-ensemble-participants.png, and the feature-off Solo baseline is collaboration/dist/4c-polish-before-solo.png. Chrome checks the polished workflow at 320, 360, 390, 768, 1024, 1280, 1440 and 1920 px, plus short landscape. The loading image uses a delayed response in the test fixture. The offline image uses Chrome’s offline emulation. The unsaved image uses a temporarily unavailable checkpoint table in the disposable database, then verifies save recovery. Avatar examples are synthetic account initials rendered by the existing avatar component. Physical mobile keyboard and older iOS still need device validation.


## Beta finish (Claude Code, 29 November 2026 · local)

Continued Codex's uncommitted polish without redesign. Changes:

- **Rejoin bug (real):** an owner who left a session and reopened it stayed on « Connexion en cours… ». The relay refused a second seat for the same student while the previous document connection was still registered. `collaboration/relay.mjs` now releases the seat in `onDisconnect`; `collaboration/room-editor.mjs` also retries authentication with a fresh credential (bounded, then « Connexion refusée ») and restarts sync after a retried authentication. Bundle rebuilt (`dist/room-editor-v2.js`).
- **Dialogs:** always real modals (reopened if left non-modal), explicit centring and `fit-content` height, background scroll lock, focus on the first control, focus returned to the opener, backdrop click and Escape close. Verified centred and modal at 1280 and 1920 px (creation and invitation).
- **Compact mobile (≤ 700 px):** one header row (brand icon, Solo/Ensemble, editor tools; name visually hidden ≤ 420 px but kept for assistive tech), one session-bar row in a room (avatars + capacity, save-status icon with tooltip/accessible text, Invite icon, ⋯). Session switching (« Changer de session… ») and « Mes copies enregistrées » move into ⋯ on mobile; the desktop toolbar is unchanged. Repeated session name/« Privée » hidden on mobile. Smaller Bugi resting over the empty right side of the editor footer. Editor keeps ≥ 55 % of an 800 px screen.
- **Copy controls (not duplicates):** header button = copy code to clipboard (now `fa-clipboard`, « Copier le code dans le presse-papiers »); session « Mes copies » = saved personal copies (now `fa-folder-open`, « Mes copies enregistrées »); menu item renamed « Enregistrer une copie personnelle ». Nothing removed.
- **Pre-existing bug fixed:** entering the phone layout after load (rotation/resize) left all panes stacked and the editor ~40 px high; `views/pages/code/index.ejs` now applies the selected mobile tab on `matchMedia` change (Solo and Ensemble).

Tests (disposable PostgreSQL 18.6 + Chrome): `collaboration/phase4c.test.mjs` passes (room creation, invitation accept/decline/cancel/expiry, final-seat race, two students editing live, private console/variables, Solo↔Ensemble without losing code, Python run, **input() in Ensemble**, durable save, unsaved/offline states, leave + **rejoin**, close, dialogs centred 1280/1920, compact mobile 320/390 as guest and owner, no overflow 320–1920). `collaboration/relay.test.mjs` passes. Backend `security`, `profile-menu-browser`, `bugi-learning`, `production-readiness`: 65/65. Full backend regression not re-run (only CSS/JS of the code page and the relay changed).

Screenshots: `collaboration/dist/4c-polish-compact-320.png`, `-compact-390.png`, `-owner-mobile-390.png`, `-creation-desktop.png`, `-creation-desktop-1920.png`, `-invitation-desktop-1920.png`, `-owner-desktop-1280.png`, `-owner-desktop-1920.png`.

Run locally: `scratchpad/run-p4c.ps1` pattern — fresh `ensemble_qa_phase4c_*` database (schema → `backend/scripts/migrate.js` → pending `202611290002_practice_ensemble.sql`), `node build.mjs`, then `node --test phase4c.test.mjs` from `collaboration/` with `DATABASE_URL`, `DB_SSL=false`, `TIMED_QA_CHROME`. The test needs a fresh database each run (it leaves an open room). Ports 4530–4532 must be free.

Not verified: the reported top-left dialog could not be reproduced in Chrome (both dialogs measured centred and modal); if it persists, note the browser/version and whether the page was reached through Turbo navigation. Physical iOS/Android devices, Phase 4B prototype `browser.test.mjs` (needs `npm start`) not re-run.

**Continuation point:** owner visual review of the compact mobile bar and dialogs on a real device → decide on promotion of `database/pending-migrations/202611290002_practice_ensemble.sql` → staging plan in « Next phase » above. No commit, deployment or migration promotion was made.

## Final review (29 November 2026)

Desktop in a room no longer repeats the session name (the selector names it); short screens and landscape keep a ≥ 230 px editor panel with page scrolling (390×420, 667×375, 844×390 asserted). Bugi checked against Run and the session bar (no overlap, 320–390 px). Global sidebar collapse resizes the CM6 room editor in place without reconnecting (asserted in `phase4c.test.mjs`). Migration `202611290002` review and hosted-deployment prerequisites: `COOLIFY_DEPLOYMENT.md`.

## Hosted mode (29 November 2026)

`PRACTICE_ENSEMBLE_MODE=hosted` adds a Coolify mode next to the unchanged local mode (HTTPS/WSS origins, separate cookie-free runner host, hosted credential audience, restricted staging tier, production-safe relay/runner entrypoints and Dockerfiles). Verified by `collaboration/hosted.test.mjs`. Deployment steps: `COOLIFY_DEPLOYMENT.md`. The expired-invitation fixture in `phase4c.test.mjs` now backdates `created_at` as well, consistent with the new `expires_at > created_at` check.
