# Coolify deployment checklist (step by step)

Placeholders: `<domain>` = your public domain (e.g. `synta.tn`), `<vps-ip>`, `<pg-host>` = internal hostname of the
existing Coolify PostgreSQL container, `<prod-db>` / `<prod-user>` = current production database and role.
🔐 = secret: generate on the VPS, paste only into a Coolify secret field, never into chat or Git.

## Readiness verdicts

| Scope | Verdict |
|-------|---------|
| A. Existing public website, new features **disabled** | **Ready** — commit/push, backup, add the OFF flags, deploy. The first container build happens on Coolify. |
| B. Restricted hosted test (staging, synthetic accounts) | **Ready to set up** — needs secrets, 3 DNS records, staging database and R2 bucket. First real R2 round trip, WSS through Cloudflare/Traefik and image builds are verified during this step. |
| C. Public student activation (Camarades, Ensemble) | **Not ready** — legal/safeguarding review (D-5), staging results, physical-device tests, retention decision. `SOCIAL_PRODUCTION_ACK` stays empty. |

Known limitation (B): on the Ensemble page (cross-origin isolated), avatar images served from R2 signed URLs may be
blocked by COEP and fall back to initials; everything else works. Not a blocker for testing.

## 1. Git (Windows PowerShell, repository root)

```powershell
cd "D:\Work\Synta\Website\synta academy new"
git switch -c release/social-ensemble-beta
git add -A
git status
```
Check the staged list: **no** `.env`, `node_modules/`, `collaboration/dist/`, dumps or screenshots outside `collaboration/dist`.
```powershell
git diff --cached --stat
git commit -m "Social (avatars, Camarades, moderation), profile menu, collapsible sidebar, Code Pratique Ensemble hosted mode; migrations 202611280001-202611290002"
git push -u origin release/social-ensemble-beta
```
Open a pull request into the branch production deploys from (e.g. `main`), review, merge. Staging applications can deploy
`release/social-ensemble-beta` before the merge.

## 2. PostgreSQL backup (before the production deploy)

Coolify → Databases → your PostgreSQL → **Backups → Backup now**, or on the VPS:
```bash
docker ps --format '{{.Names}}' | grep -i postgres          # find <pg-container>
docker exec <pg-container> pg_dump -U <prod-user> -d <prod-db> -Fc > ~/synta-$(date +%F-%H%M).dump
ls -lh ~/synta-*.dump                                        # copy it off the VPS (scp) before continuing
```
Migrations run automatically at application start (`npm run migrate && npm start`), in this order, once each:
`202611280001_admin_audit_log` → `202611280002_student_social_core` → `202611290001_username_skeleton_unique` →
`202611290002_practice_ensemble`. All create empty tables/indexes (one brief lock on `notifications` to add a nullable column).

## 3. Production application — environment

**Existing variables: keep unchanged** (verified names): `NODE_ENV=production`, `PORT`, `DATABASE_URL`, `DB_SSL`,
`JWT_SECRET`, `ALLOWED_ORIGINS`, `TRUST_PROXY_HOPS`, `ADMIN_EMAILS`, `APP_URL`, `BACKEND_URL`, `CLOUDFLARE_ACCOUNT_ID`,
`R2_ACCESS_KEY`, `R2_SECRET_KEY`, `R2_BUCKET`, `SIGNED_URL_EXPIRY`, `GOOGLE_CLIENT_ID`, `GEMINI_API_KEY`,
`LEARNING_GEMINI_API_KEY`, `LEARNING_GEMINI_ENABLED`, `RESEND_API_KEY`, `ZOOM_*`, `ZOOM_RECORDING_IMPORT_ENABLED`,
`LIVE_MULTI_AUDIENCE_ENABLED`, `TIMED_OFFER_*`, deposit/Bugi limits.

**New variables: add, all OFF:**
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
Do **not** add `SYNTA_DEPLOYMENT`, `PRACTICE_ENSEMBLE_MODE` or any `PRACTICE_*` origin/key to production.

## 4. Secrets for the hosted test (generate on the VPS)

```bash
openssl rand -base64 48   # 🔐 PRACTICE_RELAY_KEY  (app + relay, identical; ≥ 43 chars; never JWT_SECRET)
openssl rand -base64 48   # 🔐 staging JWT_SECRET  (never production's)
openssl rand -hex 24      # 🔐 staging PostgreSQL password (hex = URL-safe inside DATABASE_URL)
```
🔐 R2 staging token: Cloudflare dashboard (§6).

## 5. Staging database (existing PostgreSQL server)

Coolify → PostgreSQL → Terminal (`psql -U <prod-user> -d postgres`):
```sql
CREATE ROLE synta_staging LOGIN PASSWORD '<hex password>';
CREATE DATABASE synta_staging OWNER synta_staging;
```
Staging URL: `postgresql://synta_staging:<hex password>@<pg-host>:5432/synta_staging` (internal network only).

## 6. Cloudflare

**DNS** (DNS → Add record; one level below the apex so Universal SSL covers them):

| Type | Name | Content | Proxy |
|------|------|---------|-------|
| A | `staging` | `<vps-ip>` | Proxied |
| A | `staging-collab` | `<vps-ip>` | Proxied |
| A | `staging-runner` | `<vps-ip>` | Proxied |

SSL/TLS mode **Full (strict)**; Network → **WebSockets: On**. If Coolify cannot obtain its Let's Encrypt certificate while
proxied, set the record to *DNS only* until the certificate exists, then proxy again.

**R2**: R2 → Create bucket `synta-staging` (private, no public access) → Manage API tokens → Create token: *Object Read &
Write*, **specific bucket** `synta-staging` → keep the Access Key ID 🔐 and Secret 🔐. Never use the production bucket/token.

## 7. Coolify services (Projects → your project → + New → Application → your Git repository)

| | Staging app | Relay | Python runner |
|---|---|---|---|
| Branch | `release/social-ensemble-beta` (or main after merge) | same | same |
| Build pack | Dockerfile | Dockerfile | Dockerfile |
| Base directory | `/` | `/` | `/` |
| Dockerfile location | `/backend/Dockerfile` | `/collaboration/Dockerfile.relay` | `/collaboration/Dockerfile.runner` |
| Ports exposes | `3000` | `4461` | `4462` |
| Domain | `https://staging.<domain>` | `https://staging-collab.<domain>` | `https://staging-runner.<domain>` |
| Health check path / port | `/health` / 3000 | `/ready` / 4461 | `/health` / 4462 |
| Limits (Advanced) | as production | 384 MB, 0.5 CPU | 192 MB, 0.25 CPU |
| Network | same destination as PostgreSQL | same destination as PostgreSQL | any |
| Access protection | Basic Auth (Traefik) or Cloudflare Access | none (credential-protected) | none (static, cookie-free) |

### Staging app — environment (copy, replace placeholders)
```
NODE_ENV=production
PORT=3000
SYNTA_DEPLOYMENT=staging
DATABASE_URL=postgresql://synta_staging:<hex password>@<pg-host>:5432/synta_staging
DB_SSL=false
JWT_SECRET=<🔐 staging secret>
ALLOWED_ORIGINS=https://staging.<domain>
APP_URL=https://staging.<domain>
BACKEND_URL=https://staging.<domain>
TRUST_PROXY_HOPS=2
CLOUDFLARE_ACCOUNT_ID=<same account id>
R2_BUCKET=synta-staging
R2_ACCESS_KEY=<🔐 staging token key id>
R2_SECRET_KEY=<🔐 staging token secret>
ADMIN_EMAILS=<your admin e-mail for staging>
SOCIAL_ENABLED=true
SOCIAL_PILOT_USER_IDS=<filled in step 8.3>
SOCIAL_AVATAR_ADMIN_ENABLED=true
SOCIAL_MODERATION_ENABLED=
SOCIAL_PRODUCTION_ACK=
PRACTICE_ENSEMBLE_ENABLED=true
PRACTICE_ENSEMBLE_MODE=hosted
PRACTICE_APP_ORIGIN=https://staging.<domain>
PRACTICE_RELAY_ORIGIN=wss://staging-collab.<domain>
PRACTICE_RUNNER_ORIGIN=https://staging-runner.<domain>
PRACTICE_RELAY_KEY=<🔐 relay key>
ZOOM_RECORDING_IMPORT_ENABLED=false
```
`TRUST_PROXY_HOPS=2` = Cloudflare proxy + Traefik (use 1 if DNS-only). Do not copy production Zoom, Gemini, Resend or Google
secrets; if start-up logs require one of them, add a test value or disable that feature.

### Relay — environment
```
NODE_ENV=production
SYNTA_DEPLOYMENT=staging
DATABASE_URL=postgresql://synta_staging:<hex password>@<pg-host>:5432/synta_staging
DB_SSL=false
SOCIAL_ENABLED=true
SOCIAL_PILOT_USER_IDS=<same list as the staging app>
PRACTICE_ENSEMBLE_ENABLED=true
PRACTICE_ENSEMBLE_MODE=hosted
PRACTICE_APP_ORIGIN=https://staging.<domain>
PRACTICE_RELAY_ORIGIN=wss://staging-collab.<domain>
PRACTICE_RUNNER_ORIGIN=https://staging-runner.<domain>
PRACTICE_RELAY_KEY=<🔐 same relay key>
PRACTICE_RELAY_PORT=4461
```
(No `JWT_SECRET`, R2, Zoom or Gemini keys in the relay.)

### Python runner — environment
```
PRACTICE_APP_ORIGIN=https://staging.<domain>
PRACTICE_RUNNER_ORIGIN=https://staging-runner.<domain>
PRACTICE_RUNNER_PORT=4462
```

## 8. Deployment order

1. Backup (§2) → production variables (§3) → deploy production from the merged branch. Logs: four `[migrate] applied:`
   lines, then the start banner.
2. Staging database (§5), DNS and R2 (§6), secrets (§4).
3. Staging app (§7) → deploy → open `https://staging.<domain>` → register 4 accounts `qa1…qa4@example.invalid` and your
   staging admin. In the PostgreSQL terminal (database `synta_staging` only):
   ```sql
   UPDATE users SET email_verified = true, class = 'bac' WHERE email LIKE 'qa%@example.invalid';
   SELECT id, email FROM users WHERE email LIKE 'qa%@example.invalid' ORDER BY email;
   ```
   Paste the four UUIDs, comma-separated, into `SOCIAL_PILOT_USER_IDS` (app **and** relay). In the staging admin, create
   one paid course and enrol the four accounts. Redeploy the staging app.
4. Relay (§7) → deploy → healthy (`/ready`). Runner (§7) → deploy → healthy (`/health`).
5. Staging tests (§9). Production avatar administration (`SOCIAL_AVATAR_ADMIN_ENABLED=true`) only after the R2 check passes.

## 9. Online verification

```bash
curl -fsS https://<domain>/health
curl -fsS https://staging.<domain>/health
curl -fsS https://staging-collab.<domain>/ready
curl -fsS https://staging-runner.<domain>/health
```
- Production: login, courses + video, offers, wallet, notifications, profile menu, sidebar, Code Pratique Solo; no
  « Mes camarades » / « Mes avatars » entries; `https://<domain>/app/camarades` → 404.
- R2 (staging app → Terminal): `R2_SMOKE_CONFIRM=staging node scripts/r2-avatar-smoke.mjs` → all `OK`.
- Staging: upload an avatar (admin) → select it (qa1) → Camarades request qa1→qa2, accept → block/report → moderation.
- Ensemble: qa1 creates a session, invites qa2; two browsers edit together; Python with `input()`; « Tout est
  enregistré »; restart the relay in Coolify → both reconnect with the code intact.
- Physical Android Chrome and iPhone Safari on the staging domain.

**Troubleshooting**

| Symptom | Check |
|---------|-------|
| Production fails at start | Logs: `[migrate]` error → restore not needed if it stopped before COMMIT; fix and redeploy |
| Relay exits with code 78 | `refused_start` reason in logs: tier conditions (DB name contains `staging`, pilot list set, `SYNTA_DEPLOYMENT=staging`), https/wss origins, key length/equality |
| `/api/practice-ensemble/*` 404 on staging | same tier/flag conditions on the app; user not in `SOCIAL_PILOT_USER_IDS` |
| Ensemble stuck « Connexion en cours… » | WebSockets enabled in Cloudflare; relay domain/port 4461; `PRACTICE_APP_ORIGIN` exactly equals the browser origin; same `PRACTICE_RELAY_KEY` in app and relay |
| Run does nothing / runner blank | runner domain resolves, `/health` OK; runner origin must differ from the app host; browser console COEP errors |
| Camarades missing on staging | e-mail verified, class `bac`, shared paid course, account listed in the pilot list |
| Avatar upload fails | staging R2 token scope = `synta-staging`; `R2_BUCKET` name; smoke script output |

## 10. Rollback

- **Feature problem:** set its flag to `false` (`SOCIAL_ENABLED`, `SOCIAL_AVATAR_ADMIN_ENABLED`, `PRACTICE_ENSEMBLE_ENABLED`) →
  redeploy/restart. Data kept.
- **Application problem:** Coolify → application → Deployments → redeploy the previous successful deployment. The new
  tables are additive and unused with flags off — leave them.
- **Database (last resort):** stop the production app → `docker exec -i <pg-container> pg_restore -U <prod-user> -d <prod-db> --clean --if-exists < ~/synta-<date>.dump` → redeploy the previous image. Writes after the backup are lost.
- **Staging:** delete the three staging applications, `DROP DATABASE synta_staging; DROP ROLE synta_staging;`, delete the
  `synta-staging` bucket and its token, remove the three DNS records. Production is unaffected.

Retention (automatic deletion of closed rooms/invitations) stays **disabled and unimplemented** until separately approved.
