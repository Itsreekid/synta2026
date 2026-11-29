# Coolify deployment — Avatars, Camarades, Code Pratique Ensemble (hosted test)

> 2026-11-29 · Implemented and tested locally; **nothing deployed**. Execute only after owner approval.
> Reuses the existing VPS, Coolify, Traefik and PostgreSQL server. No Redis, Kubernetes, paid API or extra VPS.
> Never paste secrets into chat: generate them on the VPS or in Coolify and store them only as Coolify secrets.

## 1. What is ready

| Feature | Production instance | Hosted staging test |
|---------|---------------------|---------------------|
| Sidebar, profile menu, Code Pratique Solo | normal deploy (no flag) | yes |
| Avatar catalog (admin) | `SOCIAL_AVATAR_ADMIN_ENABLED` after the staging R2 check | yes |
| Camarades (students) | **off** until the legal review (`SOCIAL_PRODUCTION_ACK`) | yes, restricted staging tier (§3) |
| Code Pratique Ensemble | **off** (no relay/runner in production) | yes, hosted mode (§5) |

Production build isolation (tested): the app image copies `backend/` (without `backend/tests`), `database/migrations/`
and only the built `room-editor-v2.js`; the relay and runner images use explicit allow-lists. The synthetic login app
(`collaboration/local.mjs`), `rooms.mjs`, `seed.sql`, `fixture.sql`, test files and QA screenshots are never copied
(`.dockerignore`: `backend/tests`, `collaboration/dist`, `collaboration/node_modules`). In production the Ensemble API
answers 404 and the page never renders Ensemble.

## 2. Migrations

| File | State | Where it runs |
|------|-------|---------------|
| `202611280001_admin_audit_log.sql`, `202611280002_student_social_core.sql`, `202611290001_username_skeleton_unique.sql`, `202611290002_practice_ensemble.sql` | promoted (practice: owner approval 2026-11-29, SHA-256 `0E970DB7…63B6` = tested version) | automatically, in this order, at the next deploy of each application (empty tables / indexes) |

`202611290002` amended and re-validated on PostgreSQL 18.6: dependency guard (users, notifications, student social
schema, `notifications.id uuid`) that fails closed and creates nothing; `IF NOT EXISTS` (a raw re-run is a no-op; the
runner ledger applies it once); date checks (`closed_at ≥ created_at`, `left_at ≥ joined_at`, `expires_at > created_at`),
`revision ≥ 0`, bounded `digest`; cascade indexes (`practice_rooms(owner_id)`, members by student, invitations by
room/recipient/notification, `ensemble_room_state(room_id)`). Re-verified: one open room per owner, one pending
invitation per pair, size/state/document-name checks, notification delete → SET NULL, room delete → members,
invitations, relay state and update log removed, user delete → rooms and copies removed, invalid dates refused.
Seat count (4) is enforced by the application under a room-row lock (tested), not by a constraint.
Promoted 2026-11-29. No production effect while the flags are off (empty tables).

### Retention proposal (not implemented — needs approval)
Configurable, disabled by default, never touches reports or the audit log:
- `PRACTICE_RETENTION_CLOSED_ROOM_DAYS` (proposal 30): delete a closed room and its relay state/update log N days after `closed_at`.
- `PRACTICE_RETENTION_INVITATION_DAYS` (proposal 30): delete non-pending invitations N days after creation.
- Personal copies: kept until the student deletes them or the account is deleted (already capped at 30 per student).
- Safeguarding hold: a room referenced by an open report (`student_reports.context_type = 'practice_room'`) is never swept.
- Sweep inside the existing social maintenance interval, batched, logged (counts only). Permanent deletion starts only after approval.

## 3. Restricted hosted test tier (does not touch the production safeguard)

`SOCIAL_PRODUCTION_ACK` is **never** set for testing. Instead a separate application can declare itself a staging
tier. Camarades and Ensemble then work **only if all three conditions hold** on that instance:
1. `SYNTA_DEPLOYMENT=staging`;
2. its `DATABASE_URL` database name contains `staging` (e.g. `synta_staging`);
3. `SOCIAL_PILOT_USER_IDS` is non-empty (only those synthetic accounts can use the features).

The production application has none of these (and its database is not named *staging*), so its behaviour is unchanged:
without the legal acknowledgment Camarades stays off there (tested).

## 4. Secrets (generate on the VPS, paste only into Coolify « secret » fields)

```bash
openssl rand -base64 48     # PRACTICE_RELAY_KEY (≥ 43 characters, different from JWT_SECRET)
openssl rand -base64 48     # staging JWT_SECRET (never reuse production's)
openssl rand -base64 24     # staging PostgreSQL role password
```

## 5. Staging setup on the existing VPS

Prerequisite: Coolify builds from Git, so the reviewed work (including `collaboration/` sources, its `package-lock.json`,
the Dockerfiles and `.dockerignore`) must be committed to the branch Coolify deploys. Note that the app image now also
runs `npm ci` + `node build.mjs` in `collaboration/` (pinned packages) to produce the room editor bundle.

Domains (example `synta.tn`; use your own): `staging.synta.tn` (app), `staging-collab.synta.tn` (relay, WSS),
`staging-runner.synta.tn` (Python runner). Keep them **one level** below the apex: Cloudflare's free Universal SSL covers
`*.synta.tn` but not `*.staging.synta.tn`. Create the three DNS records (A/AAAA to the VPS, or proxied through
Cloudflare with « WebSockets » enabled — default on). Coolify/Traefik issues HTTPS certificates and upgrades WebSockets
automatically; no extra proxy configuration.

### 5.1 PostgreSQL (existing server)
On the existing PostgreSQL resource (Coolify → Databases → your Postgres → Terminal, or `psql`):
```sql
CREATE ROLE synta_staging LOGIN PASSWORD '<generated>';
CREATE DATABASE synta_staging OWNER synta_staging;
```
Use the **internal** connection URL (container hostname on the Coolify network), e.g.
`postgresql://synta_staging:<password>@<postgres-container>:5432/synta_staging`, `DB_SSL=false`.
All three staging services must be on the same Coolify destination/network as PostgreSQL (same project, or enable
« Connect to predefined network »). Do not expose PostgreSQL publicly.

### 5.2 R2 (isolated)
Cloudflare → R2 → create bucket `synta-staging` (private) → API token « Object Read & Write » limited to that bucket.
Never the production bucket or token.

### 5.3 Staging application (same repository, same Dockerfile)
Coolify → New Resource → Application → your Git repository/branch → Build Pack « Dockerfile », Base Directory `/`,
Dockerfile `backend/Dockerfile`, Port `3000`, Domain `https://staging.synta.tn`, Health check path `/health`.
Protect the domain (Coolify « Basic Auth » / Traefik middleware, or Cloudflare Access free tier).

Environment (copy production values for anything not listed, except Google OAuth: disable or use a staging client):

| Variable | Value |
|----------|-------|
| `NODE_ENV` | `production` |
| `SYNTA_DEPLOYMENT` | `staging` |
| `DATABASE_URL` / `DB_SSL` | internal `synta_staging` URL / `false` |
| `JWT_SECRET` | new staging secret |
| `ALLOWED_ORIGINS` | `https://staging.synta.tn` |
| `TRUST_PROXY_HOPS` | same as production (1, or 2 behind Cloudflare proxy) |
| `CLOUDFLARE_ACCOUNT_ID`, `R2_ACCESS_KEY`, `R2_SECRET_KEY`, `R2_BUCKET` | staging bucket `synta-staging` + its token |
| `SOCIAL_ENABLED` | `true` |
| `SOCIAL_PILOT_USER_IDS` | UUIDs of the synthetic accounts (§5.6) |
| `SOCIAL_AVATAR_ADMIN_ENABLED` | `true` |
| `SOCIAL_PRODUCTION_ACK` | **empty** |
| `PRACTICE_ENSEMBLE_ENABLED` | `true` |
| `PRACTICE_ENSEMBLE_MODE` | `hosted` |
| `PRACTICE_APP_ORIGIN` | `https://staging.synta.tn` |
| `PRACTICE_RELAY_ORIGIN` | `wss://staging-collab.synta.tn` |
| `PRACTICE_RUNNER_ORIGIN` | `https://staging-runner.synta.tn` |
| `PRACTICE_RELAY_KEY` | generated secret (same value in the relay) |

### 5.4 Migrations on staging
Applied automatically by the staging app at start-up (`npm run migrate`), including `202611290002_practice_ensemble.sql`.

### 5.5 Relay and runner (two Coolify applications, same repository)

| | Relay | Runner |
|---|---|---|
| Build Pack / Dockerfile | Dockerfile, Base `/`, `collaboration/Dockerfile.relay` | Dockerfile, Base `/`, `collaboration/Dockerfile.runner` |
| Internal port | `4461` | `4462` |
| Domain | `https://staging-collab.synta.tn` (clients use `wss://`) | `https://staging-runner.synta.tn` |
| Health check | `/ready` (DB + migration), liveness `/health` | `/health` |
| Resource limits (Coolify → Advanced) | memory 384 MB, CPU 0.5 | memory 192 MB, CPU 0.25 |
| Network | same network as PostgreSQL | none needed (static, no DB) |

Relay environment: `NODE_ENV=production`, `SYNTA_DEPLOYMENT=staging`, `DATABASE_URL` and `DB_SSL` (same staging
database), `SOCIAL_ENABLED=true`, `SOCIAL_PILOT_USER_IDS` (same list), `PRACTICE_ENSEMBLE_ENABLED=true`,
`PRACTICE_ENSEMBLE_MODE=hosted`, `PRACTICE_APP_ORIGIN`, `PRACTICE_RELAY_ORIGIN`, `PRACTICE_RUNNER_ORIGIN`,
`PRACTICE_RELAY_KEY` (same secret), `PRACTICE_RELAY_PORT=4461`. Do **not** give the relay `JWT_SECRET`, R2 or Zoom keys.
Runner environment: `PRACTICE_APP_ORIGIN`, `PRACTICE_RUNNER_ORIGIN`, `PRACTICE_RUNNER_PORT=4462` (no database, no secret).

Behaviour: the relay refuses to start (exit 78, visible in Coolify) unless hosted mode is valid for the tier and the
migration is applied; accepts only WebSocket upgrades whose Origin is exactly `PRACTICE_APP_ORIGIN`; requires a
45-second, single-use, room-scoped HMAC credential bound to the hosted audience, minted by the app after its own
authorization; re-checks membership/eligibility every 2 s; keeps the 4-seat, 64 KiB source, 256 KiB state and
traffic limits; SIGTERM drains (clients reconnect automatically with fresh credentials). The runner serves only the
runner page, bridge, worker and hash-verified Pyodide/NumPy assets with COEP/CORP/CSP (`frame-ancestors` = app origin),
sets no cookies and accepts only its own host. Build commands are inside the Dockerfiles (`npm ci`, `node build.mjs`,
`node runtime-assets.mjs`).

### 5.6 Synthetic accounts and checks
Register 4 accounts on staging (`qa1…qa4@example.invalid`), verify their e-mail, set class `bac`, enrol them in one
paid test course (admin), copy their UUIDs into `SOCIAL_PILOT_USER_IDS` of the app and relay, redeploy. Then:
1. R2: in the staging app terminal `R2_SMOKE_CONFIRM=staging node scripts/r2-avatar-smoke.mjs` (refuses any bucket
   without « staging »/« test »): upload, signed GET of the exact bytes, private bucket, deletion.
2. Admin « Gestion des avatars »: upload owner artwork → students select it.
3. Camarades: requests, accept, block/report, moderation.
4. Ensemble: create a room, invite, two browsers edit together, run Python with `input()`, close/reopen, restart the
   relay container (sessions reconnect), check « Tout est enregistré ».
5. Physical Android Chrome and iOS Safari.

## 6. Production deployment (features stay off)

1. **Backup**: Coolify → Postgres → Backups → *Backup now* (or `docker exec <pg> pg_dump -U <user> -d <db> -Fc > synta-$(date +%F-%H%M).dump`, copied off the VPS).
2. Add to the production application (all off):
   ```
   SOCIAL_ENABLED=false
   SOCIAL_PRODUCTION_ACK=
   SOCIAL_PILOT_USER_IDS=
   SOCIAL_AVATAR_ADMIN_ENABLED=false
   SOCIAL_MODERATION_ENABLED=
   SOCIAL_AVATAR_STORAGE=
   SOCIAL_AVATAR_LOCAL_DIR=
   PRACTICE_ENSEMBLE_ENABLED=false
   ```
   Do not add `SYNTA_DEPLOYMENT` or any `PRACTICE_*` origin/key to production.
3. Deploy; logs must show `[migrate] applied:` for the three promoted files, then the start banner; `/health` = 200.
4. Smoke test: login/logout, dashboard, courses + video, offers, wallet, notifications, profile menu, sidebar,
   Code Pratique Solo; no Camarades entry anywhere.
5. Later, after the staging R2 check: `SOCIAL_AVATAR_ADMIN_ENABLED=true` to upload the official collection (students unaffected).

**Rollback:** redeploy the previous image (Coolify → Deployments). New tables are additive and unused with flags off —
keep them. A feature can be switched off instantly by its flag. Database restore only if required:
stop the app → `pg_restore --clean -d <db> <dump>` (loses writes after the backup). Staging can be deleted entirely
(three applications, `synta_staging` database, `synta-staging` bucket) without affecting production.

## 7. Activation order
1. Production backup → flags off → deploy → smoke test.
2. Staging database + bucket → staging app → R2 smoke → avatars → Camarades with synthetic accounts.
3. Relay + runner → Ensemble tests → physical devices.
4. Production avatar administration (`SOCIAL_AVATAR_ADMIN_ENABLED=true`) and official avatar upload.
5. Legal/safeguarding review → production `SOCIAL_PRODUCTION_ACK=legal-review-complete` with a staff pilot list →
   gradual widening; production Ensemble (relay/runner on production domains, promoted migration) only after that.

## 8. Remaining blockers
- Legal/safeguarding review (D-5) before any real student uses Camarades or Ensemble.
- Owner approval of the retention policy (proposal only; nothing is deleted automatically).
- First real R2 round trip (staging), first WSS session through Traefik/Cloudflare, physical-device tests.
- Docker images not built locally (no Docker on the development machine); their exact file allow-lists were staged
  and executed in tests. First Coolify build = first container build.
- Intermittent load-sensitive browser waits in unrelated test suites (`free-session-funnel`, `videojs-mobile`,
  `learning-player`); they pass alone.
