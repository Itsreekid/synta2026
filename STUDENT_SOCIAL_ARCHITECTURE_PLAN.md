# STUDENT_SOCIAL_ARCHITECTURE_PLAN.md — Synta Academy

> **Status: architecture APPROVED with amendments (owner, 2026-11-28). Phases 1A–1C and 2A–2C implemented locally
> (disabled by default). Social migrations PROMOTED to database/migrations (2026-11-29, §E); look-alike index held.**
> Date: 2026-11-28 · Author: AI agent (Claude Code) · Baseline commit: `b010970` (main, clean)
>
> **§A (owner decisions and amendments) supersedes any conflicting text in §0–§18.** Sections 0–18 keep the
> Phase 0 proposal for traceability. The schema that is actually implemented is the one in
> `database/pending-migrations/202611280001_admin_audit_log.sql` and `202611280002_student_social_core.sql`.
> They are HELD (not promoted) and not applied to any production database.

---

## A. Owner decisions and approved amendments (2026-11-28)

### A.1 Decisions

| ID | Decision | Implementation consequence |
|----|----------|----------------------------|
| D-1 | Same branch **not** required | Classmate scope = same school year + shared accessible course |
| D-2 | Free-session-only accounts excluded from discovery; the policy must stay extensible | Discovery uses a pluggable **scope list** (`services/social/policy.js → discoveryScopes`). Only `shared_paid_course` is enabled. A future `free_session_campaign` scope can be added without schema or route changes. **Courses with `is_free = true` do not count**, because any student can self-enroll in them (`routes/enrollment.js`); otherwise free enrollments would let anyone into the discovery pool. *(Agent decision, see A.9.)* |
| D-3 | Teachers/admins never appear as ordinary classmates | Every social predicate requires `users.role = 'user'`. Admins cannot activate a student profile. Future teacher roles get their own workflows |
| D-4 | A confirmed email is required before activation | Activation requires `users.email_verified = true` (see A.6 for compatibility) |
| D-5 | Social stays **disabled for public production** until the legal and minor-safeguarding review is done; opt-in is not assumed to be compliance | `SOCIAL_ENABLED` defaults off. In `NODE_ENV=production` it **also** requires `SOCIAL_PRODUCTION_ACK=legal-review-complete`. Optional `SOCIAL_PILOT_USER_IDS` restricts access to listed accounts. Activation runs through an extensible **activation gate list** (`policy.activationGates`) and stores the accepted `rules_version`, so a future guardian notice/consent gate can be added (additive table) without changing existing profiles |
| D-6 | School year « Autre » excluded | `policy.allowedClasses = ['1ere','2eme','3eme','bac']`. `other` and NULL cannot activate or be discovered |
| D-7 | The owner creates all avatar art | No external collections. The catalog is **admin-managed in the database + R2** (A.4) and works empty |

### A.2 Eligibility layers (centralized in `services/social/eligibility.js` + `policy.js`)

The pure function `decide(action, ctx)` takes a context built by **one** SQL query (`loadPairContext`). Every route
calls it, so no route re-implements a rule.

| Layer | Rule |
|-------|------|
| **Participation** (who may use social at all) | Account active (`deactivated_at IS NULL`), `role='user'`, `email_verified`, class in `allowedClasses`, profile exists, `social_status <> 'hidden'`, feature/pilot gate |
| **Discovery** (appear in « Découvrir » / search) | Both participate, target `discoverability='classmates'`, same class, ≥ 1 shared **non-free** course both currently access (`enrollmentAccess`), no block either way |
| **Connection request** | Both participate, requester not `restricted`, target `request_permission='classmates'`, classmates **now**, no block, no existing row (or declined cooldown elapsed), durable caps |
| **Existing accepted relationship** | Kept when a subscription expires, a course changes or class changes. Not deleted by eligibility changes. **Dormant** (hidden from lists, profile and presence) while either side fails *participation*; it reappears when both participate again. Deleted only by remove, block or opt-out |
| **Pending request** | Accept requires both to participate and no block. Classmate status is **not** re-required at accept time (it was valid when sent). Requests older than `pendingRequestTtlDays` (30) are stale: they are not listed, cannot be accepted, and are swept |
| **Activity access** (future) | Never derived from a connection or invitation. Each activity handler re-validates both participants' own entitlements (§7, A.7) |
| **Safety actions** | Block, unblock, decline, cancel, remove, report and opt-out need only an active account and a profile. They are **never** blocked by eligibility, restriction or flags inside the enabled feature |

Overrides (highest first): account deactivated → block (either way) → moderation `hidden` → social opt-out →
moderation `restricted` (no new requests or invitations) → privacy settings → eligibility scopes.

### A.3 Effect of changes on existing data

| Change | Profile visibility | Accepted connections | Pending requests | Presence | Future invitations |
|--------|-------------------|----------------------|------------------|----------|--------------------|
| Course/subscription expires | Still visible to connections and to request parties; leaves discovery for others | Kept | Kept (accept still allowed) | Unchanged for connections | Activity re-checks access → may refuse |
| Class changed by admin to another allowed year | Discovery recomputed immediately | Kept | Kept | Unchanged | Re-checked |
| Class becomes `other`/NULL, email unverified | Student cannot participate; invisible to all | Dormant | Dormant (listed again if eligibility returns, unless stale) | Hidden | Refused |
| `discoverability → nobody` | Only connections and request parties | Kept | Kept | Unchanged | Unchanged |
| `request_permission → nobody` | Unchanged | Kept | Existing kept (can still decline/accept) | Unchanged | Unchanged |
| `presence_visibility → nobody` | Unchanged | Kept | Kept | Hidden immediately | — |
| Block (A→B) | Invisible both ways | **Deleted** | **Deleted** | Hidden | Must be refused/revoked |
| Unblock | Visible again per normal rules | Not restored | Not restored | Per normal rules | — |
| Moderation `restricted` | Visible | Kept | Can accept/decline, cannot send | Unchanged | Cannot send |
| Moderation `hidden` | Invisible to all | Dormant | Dormant | Hidden | Refused |
| Account deactivated | Invisible (and the student cannot sign in) | Dormant | Dormant | Hidden | Refused |
| Opt-out (« Désactiver Camarades ») | Profile deleted | Deleted | Pending deleted; **declined rows and blocks kept** (opting out must not reset cooldowns or remove protections) | Deleted | — |
| Account hard-deleted | Cascade | Cascade | Cascade | Cascade | Cascade; reports keep a snapshot with `SET NULL` |

### A.4 Admin-managed avatar catalog (mandatory, replaces §5.5)

- Table **`avatar_catalog`**: `id UUID` (stable reference stored in profiles), `slug` (stable human ID, unique,
  immutable), `name`, `category`, `storage_key` (private R2 key, unique), `content_type`, `file_size`, `width`,
  `height`, `display_order`, `is_active`, `availability` (`free` | `unlockable`), `unlock_rule JSONB` (future,
  unused), `rarity` (future, nullable), audit columns. A CHECK forbids `is_active` without an image.
- **Selectable** = `is_active AND availability='free' AND storage_key IS NOT NULL`. `unlockable` avatars exist in
  the schema but cannot be selected in this phase (no XP/achievement unlocking).
- **Deactivation** keeps existing references and keeps showing them (`policy.deactivatedAvatarDisplay = 'keep'`,
  configurable to `'initials'`), and prevents new selections. **Deletion** is allowed only when no profile
  references the avatar; otherwise 409 (deactivate instead). The R2 object is deleted after the row.
- Upload (admin, `requireAdmin`): JSON base64, max 512 KB decoded, **PNG / WebP / JPEG only**, verified by
  magic bytes **and** by parsing dimensions; square only, 128–1024 px; animated PNG/WebP rejected; SVG/GIF/AVIF
  rejected. Key = `social-avatars/<slug>/<random UUID>.<ext>`. No client-chosen names. Replacing an image writes a
  new key, commits, then deletes the old object (best effort; a failure is recorded in the audit log metadata as
  an orphaned key).
- Serving: `GET /api/social/avatars/:id/image` (student, flag-gated) and `GET /api/admin/social/avatars/:id/image`
  (admin) redirect to a short-lived signed R2 URL. The bucket stays private.
- Empty catalog: every student shows initials (`{kind:'initials', initials, tone}`, tone from a hash of the user
  ID). The frontend never hardcodes avatars; it reads `GET /api/social/avatars`.
- Students can never upload images.

### A.5 Durable rate limiting

- Generic table **`rate_limit_counters (bucket, window_start, hits)`** with an atomic
  `INSERT … ON CONFLICT DO UPDATE … WHERE hits < limit RETURNING hits`. The row lock makes concurrent requests
  unable to exceed the limit, and it is one indexed upsert per **write** action.
- Durable buckets are used for: connection requests (per day), reports (per day), username changes, avatar
  uploads (admin, per hour). They are consumed **inside the action's transaction**, so a rolled-back or idempotent
  no-op does not consume quota.
- Reads (search, profile lookups, availability checks, presence pings) use the existing in-memory
  `authRateLimit` per user (no DB write per read); documented as best-effort (single instance).
- Old windows are swept by the social maintenance job.

### A.6 Email verification compatibility (D-4)

Verified [V]: email-link verification (`routes/pages.js`), Google sign-in sets `email_verified=true`
(`google-auth.js:68`), password reset marks the email verified (`auth-api.js:345`), and any signed-in unverified
account can request a new link (`/api/auth/verification/reminder`, profile card). Compatibility issues:

1. **Legacy accounts** created before verification existed may have `email_verified=false` even though they pay;
   they must use the profile card first (no data migration is proposed).
2. Free-session accounts created with « Continuer sans confirmer » are unverified by design until they confirm.
3. Google accounts with no class (profile not completed) cannot activate until `complete-profile`.
4. Real Resend delivery has not been verified in production (`CURRENT_STATE.md`); activation depends on it.
5. Students whose address no longer works can only fix it through the Synta team (there is no email-change flow).

The activation error tells the student exactly which requirement is missing (`EMAIL_NOT_VERIFIED`,
`CLASS_NOT_ELIGIBLE`, …). The reason codes only describe the student's own account.

### A.7 Invitation contract (table deferred to Code Pratique Together)

Future invitation code **must** call the Phase 1A services instead of re-implementing relationships:
`eligibility.loadPairContext` + `decide('invite', ctx)` (participation, connection, blocks, account status,
`invitation_permission`, restriction), `notify.insertNotification` (same transaction, `social_actor_id` set),
`rateLimits.consume`, and `audit.record` for admin revocations. The table design in §7.2, expiry (lazy + sweep) and
revocation rules are unchanged. A connection or invitation **never** grants course, offer or exercise access.

### A.8 Security findings in scope

- **BUG-008**: `/admin/**` HTML pages are now served only after server-side admin verification
  (`middleware/requireAdmin.js → requireAdminPage`, mounted before `express.static`). Login stays public.
- **TASK-010**: `admin_audit_log` foundation plus `services/audit-log.js`, used by moderation and avatar
  administration. It stores IDs, action names and changed field names, not report free text or contact data. It is
  read only through `GET /api/admin/audit-log` (`requireAdmin`). Proposed retention: 3 years (not automated yet).
- **Outdated `DEPLOYMENT_GUIDE.md`**: recorded as a separate documentation task (DOC-001 in
  `IMPLEMENTATION_PLAN.md`); not changed in this phase.

### A.9 Decisions taken by the agent without explicit approval (to confirm)

1. Free courses (`is_free=true`) are excluded from the classmate scope (A.1 D-2).
2. Pending requests go stale after 30 days.
3. Accept does not re-require classmate status (A.2).
4. Opt-out keeps declined rows and blocks (A.3).
5. Deactivated avatars stay displayed for existing users (`keep`).
6. Avatar file limits: 512 KB, 128–1024 px, square, PNG/WebP/JPEG.
7. The production double gate (`SOCIAL_PRODUCTION_ACK`).
8. Audit-log retention of 3 years (documented, not automated).
9. A nullable `notifications.social_actor_id` column (to remove notifications on block or opt-out). It is visible
   to the recipient through the existing `GET /api/user/notifications` (`SELECT *`); it equals the public social
   ID and is not private data.

Legend used throughout: **[V]** = verified in the repository (file reference given) · **[A]** = assumption or
unverified (needs owner or production confirmation) · **[D]** = decision needed from the owner.

---

## 0. Executive summary

- The platform has **no social layer at all**. There are no student-facing profiles, usernames, avatars, connections,
  blocks, reports, presence, XP, badges, ranks or streaks [V]. There is nothing to merge or deduplicate, so the
  work is greenfield. It can still reuse the existing users, auth, enrollment, notifications, rate-limit and
  migration infrastructure.
- **There is no groups/cohorts model** [V] (`IMPLEMENTATION_PLAN.md` TASK-013 is NOT STARTED; `DATABASE_SCHEMA.md` §4 P3).
  The safest existing boundary for discovering classmates is: **same school year (`users.class`), plus at least one
  course that both students can currently access** (`enrollments` + the existing `enrollmentAccess()` SQL helper,
  which already covers timed offer grants).
- Recommended MVP: **4 new tables** (`student_profiles`, `student_connections`, `student_blocks`, `student_reports`),
  **1 presence table** (`student_presence`), and the generic **`admin_audit_log`** already planned as TASK-010.
  `activity_invitations` is fully designed here, but its table should be created **together with its first consumer**
  (Code Pratique Together), not as unused schema.
- **The feature is opt-in.** A student gets a social profile only when they open « Camarades » and finish a short
  setup (username, avatar, rules). Students who never open it stay invisible. Existing accounts need no backfill
  and no re-registration. This is the main safeguarding choice for a mostly-minor user base.
- **Zero extra infrastructure.** It runs on the same Node container, PostgreSQL and static assets. No Redis, no
  WebSocket server and no paid service. Presence uses coalesced heartbeats (≤ 1 DB write per student per 2 minutes).
- Out of scope for the whole initial release: direct messaging, chat, public groups, anonymous matchmaking,
  voice/video, image uploads and gamification.

---

## 1. Existing architecture audit

### 1.1 Stack and runtime [V]

| Area | Finding | Source |
|------|---------|--------|
| Runtime | Node 20 Alpine, Express 4, ESM, EJS views, vanilla JS, Hotwire Turbo 8 (CDN) | `backend/Dockerfile`, `backend/package.json`, `views/partials/head.ejs:9` |
| CSS | Tailwind 3.4 (prefix `tw-`, no Preflight) + shared `sa-*` primitives, compiled in a Docker `assets` stage | `backend/styles/student-ui.css`, `tailwind.config.cjs`, `STUDENT_UI_MIGRATION.md` |
| DB | Single `pg.Pool` (max 10 connections, 30 s idle) from `config/db.js` | `ARCHITECTURE.md`, AGENTS.md rule 18 |
| Deploy | Coolify, one container; `CMD npm run migrate && npm start` | `backend/Dockerfile` |
| Migrations | `scripts/migrate.js`: advisory lock, `schema_migrations` with SHA-256 checksums, inventory validated before applying anything, per-file transaction. `database/pending-migrations/` is never copied into the image | `backend/scripts/migrate.js`, `DATABASE_SCHEMA.md` §3 |
| Instances | Single Coolify instance assumed. In-process rate limits and the Bugi per-minute window rely on it | `CURRENT_STATE.md` (2026-11-26 security batch) |
| CDN | Cloudflare in front (DNS/CDN); whether it proxies requests is **[A]** (`TRUST_PROXY_HOPS` still to be verified) | `ARCHITECTURE.md`, `CURRENT_STATE.md` |
| Stale doc | `DEPLOYMENT_GUIDE.md` still describes Supabase + Netlify and is obsolete | `DEPLOYMENT_GUIDE.md` |

### 1.2 Accounts, auth and sessions [V]

- **`users`** holds everything: identity (`email`, `password_hash`, `google_id`), real name (`name`, NOT NULL), `phone`,
  `role` (`user`/`admin`), wallet (`balance`, `debt`), academic data (`class`, `branch`), verification fields and
  `deactivated_at`/`deactivated_by` (migration `202611260003`, promoted, applied on next deploy). Private and
  financial fields share this one row. **A public-facing profile must therefore be a separate projection, never `SELECT * FROM users`.**
- Allowed vocabularies: class ∈ `1ere, 2eme, 3eme, bac, other`; branch ∈ `lettres, mathematiques, informatique,
  sciences, technique, economie, other` (`utils/learnerProfile.js`). Students cannot change class/branch themselves;
  only admins can (`routes/user-api.js:168`).
- Auth: an HttpOnly `synta_access` JWT (1 h) plus a rotating `synta_refresh` (`services/sessions.js`, `refresh_tokens`).
  Guards: `requireAuth` (pages), `authApiMiddleware` (API 401 JSON), `requireAdmin`, and optional `auth.js`. Every
  protected request re-checks `isAccountActive()` (`middleware/requireAuth.js:21,141`). **Deactivation is already
  enforced globally**, so social endpoints inherit it automatically.
- `attachUserProfile` loads `name, phone, class, branch, balance` for EJS (`middleware/attachUserProfile.js`). This
  is the pattern to extend for header avatar data.
- Registration paths: email/password (`auth-api.js`), Google (`google-auth.js` + `complete-profile`), free-session
  funnel accounts (`services/free-session-funnel.js`, may be `email_verified=false`), admin-created accounts.
  **A social profile must not depend on the registration path.** This is why lazy, on-demand initialization is used (§9.3).

### 1.3 Offers, enrollments, "groups" [V]

- Access to a course comes from `enrollments` (UNIQUE `user_id, course_id`; `expires_at`; `timed_access_only`) and
  `offer_access_grants` + `offer_access_grant_courses` (timed monthly/annual grants with `revoked_at`).
- `utils/offerAccess.js` exports the reusable SQL fragments `enrollmentAccess(alias)`, `timedCourseGrant()`,
  `offerEntitlement()` and `liveSessionAccess()`. **Classmate eligibility must reuse `enrollmentAccess()`**
  rather than re-deriving access rules.
- No `groups` table exists. The only "group" data is `session_registrations.group` / `free_session_participants.group`
  (`beginner`/`advanced` from the placement quiz), which has no effect anywhere (`BUSINESS_RULES.md:182`).
- `free_session_participants (free_session_id, user_id)` records students who took part in a free campaign. It is a
  possible but weaker discovery scope (§4.3, **[D]**).

### 1.4 Profile, settings, avatars [V]

- `/app/profile` (`views/pages/profile/index.ejs`) shows name, email, phone and locked class/branch, plus an
  initials circle (`#profile-initial`). There is no picture upload and no settings/privacy section.
- The header shows a generic `fa-user` icon (`views/partials/header.ejs:41`). The dashboard renders an initial in
  `#user-avatar` (`public/js/dashboard.js:50`).
- No avatar assets exist. `public/source/users/` only holds testimonial photos (`baraa`, `imen`) and must not be reused.
- Sidebar entries: Calendrier, Cours, Paiement, Offres, Code Pratique (`views/partials/sidebar.ejs`).

### 1.5 Notifications [V]

- Table `notifications (id, user_id, title, message, type, is_read, link, created_at)`, plus popup columns
  (`popup_session_id`, `popup_scheduled_at`, `popup_acknowledged_at`) and `offer_access_grant_id` (offer reminders).
- Writers insert directly with `INSERT INTO notifications` inside their own business transactions (`routes/live.js:114`,
  `routes/session.js:628`, `services/free-session-funnel.js:292`, `services/offer-reminders.js:2`). **There is no
  central notification service.** Social code should add a small helper rather than a fifth ad-hoc insert.
- Reading: `GET /api/user/notifications` (last 50, `SELECT *`), `POST /api/user/notifications/:id/read`. The client
  fetches on page load and on open; there is **no polling** (`public/js/user.js:111-176`). Titles and messages are
  rendered with `textContent` (XSS-safe for user-supplied display names) [V]. Links are followed only if same-origin [V].
- Note: `GET /api/user/notifications` returns `SELECT *`. Any future column holding sensitive data would leak to the
  owner (acceptable today; the social helper must not store other students' private data in notification rows).

### 1.6 Rate limiting, abuse controls [V]

- `middleware/authRateLimit.js`: in-memory fixed window, per key (default IP, can be `req.user.id`), max 10,000 keys,
  fails **closed** (429) when the map is full. Already used per user for deposits (`user-api.js:21`).
- It resets on restart and is per process, so database-backed caps are needed for anything that must survive restarts
  (the pattern already used by `deposit-requests.js` with `FOR UPDATE` + count checks).
- BUG-009 ("no rate limiting") is partially addressed (auth, deposits, Bugi). There is no global API limiter.

### 1.7 Admin [V]

- Admin UI is static HTML under `public/admin/` (BUG-008 / TASK-011: pages served without server-side auth). All
  data comes from `/api/admin/*`, protected by `requireAdmin`. Moderation screens are acceptable under this model only
  if **every** data fetch goes through `requireAdmin` APIs. TASK-011 should still be prioritized before moderation
  pages hold minors' report contents.
- **No audit log exists** (TASK-010 NOT STARTED). Moderation needs it.
- `services/account-status.js`: `deleteStudentSafely` refuses hard deletion when financial history exists, and
  `setStudentActive` deactivates. **In practice most students will be deactivated, not deleted**, so social queries
  must filter deactivated users, not rely on cascades.

### 1.8 Gamification [V]

None. "badge" matches in code are UI badges (notification counter, admin counters). There are no XP, rank or
streak tables or columns.

### 1.9 Tests [V]

- `node --test` suites under `backend/tests/` (25 files in `npm test`). PostgreSQL-backed suites run against a
  disposable database when `BUGI_QA_POSTGRES_PORT` is set, otherwise they skip. Browser checks use local Chrome.
  Migration-compatibility tests pin the production ledger (`tests/fixtures/production-migration-ledger-20261126.json`).
- Social tests should follow the same pattern: unit tests for pure validation and the state machine, plus PG-backed
  integration tests for concurrency and authorization.

### 1.10 Presence-relevant signals [V]

- `enrollments.last_accessed` is updated on lesson progress (`routes/content.js:310`, `routes/tracking.js:104`). It
  is per course and only on learning activity, so it is **not** a general "last seen".
- There is no `users.last_login_at` / `last_seen_at`. The refresh-token rotation writes `refresh_tokens` rows roughly
  hourly per active session; it is not suitable as a presence source (private, family semantics).

---

## 2. Reusable components (do not duplicate)

| Need | Reuse | Notes |
|------|-------|-------|
| Authentication | `authApiMiddleware`, `requireAuth`, `req.user.id` | Never accept user ids from body/query for "me" |
| Deactivation | Global check in auth middleware; `requireActiveAccount(pool)` for write routes | Plus SQL filter on `deactivated_at` for *other* students |
| Course eligibility | `enrollmentAccess(alias)` from `utils/offerAccess.js` | Includes timed grants and expiry |
| Academic vocab | `utils/learnerProfile.js` lists | Export them instead of copying |
| Rate limits | `authRateLimit(limit, window, req => req.user.id)` | Plus DB-backed daily caps |
| Locking pattern | `pool.connect()` + `BEGIN` / `SELECT … FOR UPDATE` / advisory locks (as in `deposit-requests.js`, `bugi-quota.js`) | Rule 11 |
| Schema-readiness gate | `information_schema` probe + cached promise (as in `account-status.js`, `popupSchemaReady`) | Social routes answer 503 until migrations are applied |
| Notifications | `notifications` table + bell UI (`user.js`) | New `services/notify.js` helper used inside the caller's transaction |
| UI primitives | `sa-card`, `sa-btn`, `sa-badge`, `sa-select`, `sa-skeleton`, `sa-page-title`, `tw-*`, Font Awesome 6 | Header, sidebar and drawer partials |
| Initials avatar | Logic in `attachUserProfile.buildProfile` (`initial`) | Centralize in one avatar helper |
| Periodic jobs | `setInterval(...).unref()` in `server.js:260` (reminders) | For the invitation expiry sweep |
| Migration runner | `database/pending-migrations/` → owner approval → `database/migrations/` | Never run in prod without approval |

---

## 3. Proposed student social architecture

### 3.1 Module layout (proposed)

```
backend/
├── config/avatars.js                 ← avatar catalogue (single source of truth)
├── routes/social-api.js              ← /api/social/* (student), mounted in server.js
├── routes/admin-api.js               ← + /api/admin/social/* moderation endpoints (requireAdmin)
├── services/social/
│   ├── profiles.js                   ← ensureProfile, validate/normalize names, public projection
│   ├── eligibility.js                ← canSee(a,b), discovery SQL builder (reuses enrollmentAccess)
│   ├── connections.js                ← state machine + transactions
│   ├── blocks.js
│   ├── reports.js
│   ├── presence.js                   ← coalesced heartbeat, batched read
│   ├── invitations.js                ← generic invitation engine (Phase 2)
│   └── activity-registry.js          ← typed activity handlers (Phase 2)
├── services/notify.js                ← shared insert helper (social first; others may migrate later)
├── services/audit-log.js             ← TASK-010 generic admin audit log
├── views/pages/camarades/index.ejs   ← student page
└── public/js/camarades.js, public/source/avatars/*.webp
```

### 3.2 Core principles

1. **Two representations of a student.** The *account* (`users`: private, financial, auth) and the *social profile*
   (`student_profiles`: what classmates may see). Social endpoints read other students **only** through one
   function, `publicProfileProjection()`, which selects an explicit column allow-list.
2. **Eligibility is computed server-side on every read and write.** Nothing is cached in the client or trusted from it.
3. **Uniform "not found".** An ineligible, blocked, hidden, deactivated or nonexistent student yields the same
   `404 {error:"Élève introuvable."}`, with similar timing (single query path). This prevents enumeration.
4. **One transaction per state change, including its notification**, so a request and its notification are never
   inconsistent.
5. **Feature flag + schema gate.** `SOCIAL_ENABLED` env (default off) and the migration presence probe. The sidebar
   entry only renders when both are on, so the feature can ship dark and be switched off instantly.

---

## 4. Eligibility and discovery

### 4.1 Definitions

- **Social-active student** (S): `users.role='user'` AND `deactivated_at IS NULL` AND a `student_profiles` row exists
  AND `profile.social_status='active'` (not moderated/suspended).
- **Classmates of A**: social-active students B ≠ A where
  - `B.class = A.class` (same school year; `other` only matches `other`), AND
  - A and B share ≥ 1 course where **both** satisfy `enrollmentAccess()` now, AND
  - neither has blocked the other.
- **Discoverable by A**: classmates of A whose `discoverability = 'classmates'`.
- **Visible profile for A**: B is a classmate of A (any discoverability except `nobody`), **or** an accepted
  connection, or a party to a pending request with A, and not blocked either way. Leaving a course therefore
  does not hide existing connections. Removing a connection or blocking does.

### 4.2 Why this scope (decision rationale)

- `class` is fixed by admins (students cannot edit it), so it cannot be gamed to reach other age groups. It also
  separates 1ère students (≈15 y) from Bac students (≈18 y), which is a safeguarding benefit.
- Shared active course = real "classmates" (same teacher, same lives). It also excludes accounts with no paid or
  timed access, such as test accounts, abandoned signups and free-session-only users.
- Branch is **not** required by default. Shared courses already imply relevance, and some courses span branches.
  **[D]** The owner may prefer `class AND branch`.

### 4.3 Owner decisions on scope

| ID | Question | Recommendation |
|----|----------|----------------|
| D-1 | Require same branch in addition to same class + shared course? | No (shared course suffices) |
| D-2 | Should free-session participants with no paid course discover each other within a campaign? | Not in MVP |
| D-3 | Can admins (teachers) appear in discovery? | No. Teacher-assisted sessions come later via invitations |
| D-4 | Require `email_verified=true` to activate Camarades? | Yes: reduces throwaway accounts, and the reminder flow already exists |
| D-5 | Minimum age / parental consent handling (see §8.6) | Legal review before public release |

### 4.4 Discovery query (sketch, parameterized)

```sql
-- $1 = me, $2 = search prefix (normalized) or NULL, $3/$4 = keyset cursor, $5 = page size (≤ 20)
WITH me AS (SELECT id, class FROM users WHERE id = $1),
my_courses AS (
  SELECT e.course_id FROM enrollments e WHERE e.user_id = $1 AND <enrollmentAccess('e')>
),
candidates AS (
  SELECT DISTINCT e2.user_id
  FROM enrollments e2 JOIN my_courses mc ON mc.course_id = e2.course_id
  WHERE e2.user_id <> $1 AND <enrollmentAccess('e2')>
)
SELECT p.user_id, p.username, p.display_name, p.avatar_key, ...
FROM candidates c
JOIN student_profiles p ON p.user_id = c.user_id
JOIN users u ON u.id = p.user_id
JOIN me ON me.class = u.class
WHERE u.role = 'user' AND u.deactivated_at IS NULL
  AND p.social_status = 'active' AND p.discoverability = 'classmates'
  AND NOT EXISTS (SELECT 1 FROM student_blocks b
                  WHERE (b.blocker_id = $1 AND b.blocked_id = p.user_id)
                     OR (b.blocker_id = p.user_id AND b.blocked_id = $1))
  AND ($2::text IS NULL OR p.username LIKE $2 || '%' OR p.display_name_search LIKE $2 || '%')
  AND ($3::text IS NULL OR (p.display_name_search, p.user_id) > ($3, $4::uuid))
ORDER BY p.display_name_search, p.user_id
LIMIT $5;
```

- Uses existing `idx_enrollments_course` / `idx_enrollments_user`. The candidate set is bounded by course size
  (hundreds, not the platform). Expected cost: a few ms at current scale **[A]**: production row counts are
  unknown and must be measured with `EXPLAIN ANALYZE` on a restored backup before launch.
- No `pg_trgm`/`citext` dependency (extension availability on the Coolify Postgres is **[A]**). Prefix search uses
  `text_pattern_ops` btree indexes.
- No total counts are returned (anti-enumeration). The search requires ≥ 2 characters. Results are capped at 20 per
  page and 5 pages per query.

---

## 5. Student profile and avatar system

### 5.1 Profile model

| Field | Rule |
|-------|------|
| Stable identity | `student_profiles.user_id` (= `users.id`, UUID). The API exposes it only as the opaque target id in actions. Profile URLs use the username |
| `username` | Unique, ASCII `^[a-z0-9](?:[a-z0-9._]{1,18}[a-z0-9])$` (3–20), stored lowercase, no `..`/`__`, not purely numeric, not in reserved list. Change allowed once per 30 days (`username_changed_at`) |
| `display_name` | 2–30 chars after NFKC normalization and whitespace collapsing. Latin, Arabic and digits allowed. Bidi overrides, zero-width, control and emoji-only strings rejected. Default proposal = first name + initial of the last name from `users.name` (e.g. « Amine B. »); the student may edit it |
| `display_name_search` | Lowercased, accent-folded, Arabic-normalized form for search/sort (app-computed) |
| `avatar_key` | Nullable key from `config/avatars.js`. NULL = initials avatar |
| Academic info | Derived live from `users.class` (and `branch` if `show_academic_info`); **never copied**, so admin corrections apply immediately |
| Presence | From `student_presence`, filtered by `presence_visibility` |
| Privacy | `discoverability`, `invitation_permission`, `presence_visibility`, `show_academic_info` (§5.3) |
| Moderation | `social_status` (`active`, `restricted`, `hidden`), `social_restricted_until`, `moderation_note` (admin only) |
| Gamification-ready | No columns now. Future `student_xp_ledger` / `student_badges` tables key on `user_id`, and the API projection reserves a `progress` object (omitted in MVP) |

Reserved names (usernames and display names, after confusable folding): `synta`, `syntaacademy`, `admin`,
`administrateur`, `support`, `prof`, `professeur`, `enseignant`, `moderateur`, `bugi`, `system`, `officiel`, plus
Arabic equivalents and a small FR/AR/Tunisian-darija profanity list kept in `services/social/name-policy.js`.

**Never exposed** by any social endpoint: email, phone, `users.name` (full real name), balance, debt, payments,
enrollments list, grades/quiz results, Bugi history, `google_id`, verification/auth fields, `role` (only a computed
`isStaff` flag, which is false for students), creation date and IP.

### 5.2 Public projection (contract)

```json
{
  "id": "opaque-uuid",
  "username": "amine.b",
  "displayName": "Amine B.",
  "avatar": { "kind": "image", "key": "astro-03", "url": "/source/avatars/astro-03-128.webp" },
  "academic": { "class": "bac", "classLabel": "Bac", "branchLabel": "Informatique" },
  "presence": { "state": "online" },
  "relationship": { "state": "connected", "since": "2026-12-02" },
  "canInvite": true
}
```

`avatar` with `kind:"initials"` carries `{ "initials": "AB", "tone": 3 }`. The tone is derived from a hash of
`user_id`, never from the name. `academic` and `presence` are omitted entirely when hidden; they are never sent as null.

### 5.3 Privacy settings (defaults are protective)

| Setting | Values | Default |
|---------|--------|---------|
| `discoverability` | `classmates` · `nobody` (only existing connections and request parties see me) | `classmates` (the student opted into Camarades) **[D]** |
| `invitation_permission` (future activities) | `connections` · `nobody` | `connections` |
| `presence_visibility` | `connections` · `nobody` | `connections` |
| `show_academic_info` | branch shown or not (class is always implied by eligibility) | `true` |
| Connection requests | `classmates` · `nobody` (can still send) | `classmates` |

Settings live **in `student_profiles`** (one-to-one, always read together), not in a separate
`student_privacy_settings` table. A second table would add a join and a second init path with no benefit.

### 5.4 Initialization and backward compatibility

- **No backfill migration.** Existing students keep working unchanged and never see a required step.
- The first `GET /api/social/me` returns `{ activated:false, suggestions:{ username, displayName } }`. Activation
  (`POST /api/social/me/activate`) is a single `INSERT … ON CONFLICT (user_id) DO NOTHING RETURNING`. It retries a
  generated username up to 5 times on a unique violation (`23505` on the username index) and is idempotent, so a
  double tap creates one profile.
- Username suggestion: transliterated first name + `.` + last-name initial (+ 2 random digits on collision), e.g.
  `amine.b`, `amine.b42`. Falls back to `eleve` + 4 random digits for Arabic-only names.
- Students who never activate are never discoverable and cannot receive requests. This consent-by-action model fits
  minors best.
- **Rollback is clean**: dropping the social tables removes everything; `users` is untouched.

### 5.5 Avatar system

> **Superseded by §A.4** (admin-managed catalog in PostgreSQL + R2, owner-created assets). The static
> `config/avatars.js` design below is NOT implemented.

- `config/avatars.js` (server source of truth, also served as `GET /api/social/avatars`, cacheable):

```js
export const AVATARS = Object.freeze([
  { key: "astro-01", label: "Astronaute", set: "official", unlock: { type: "default" } },
  // ... 16–24 official illustrations at launch
  // future: { key: "bugi-gold", set: "official", unlock: { type: "badge", badge: "bac-champion" } }
]);
export const AVATAR_SIZES = [64, 128, 256];
```

- Assets: `public/source/avatars/<key>-<size>.webp`, ≤ 8 KB each at 128 px **[A]**. Illustrations must be original
  or properly licensed (a CC0 set or commissioned art), never photos of real people. They ship in the image and are
  cached by the browser/Cloudflare with versioned URLs. There is no R2 cost.
- Validation: `avatar_key` must exist in the catalogue **and** be unlocked for the user (every current entry is
  `default`). The DB stores only the key, with a CHECK on its format (`^[a-z0-9-]{2,40}$`). Retired keys fall back to
  initials at render time.
- One render helper (`avatarView(profileRow)`) is used by the Camarades page, the header, notifications and future
  collaboration sessions. Client code receives the computed `avatar` object and never builds URLs from user strings.
- **No uploads in this phase** (no moderation pipeline for images of minors).

---

## 6. Student relationship state machine

### 6.1 Representation

One row per **unordered pair** in `student_connections`, with `user_low < user_high` (UUID order) and a UNIQUE
`(user_low, user_high)`. Self-connections are impossible (CHECK) and a pair cannot have two rows. A bidirectional
duplicate (A→B and B→A) is also impossible.

| State (row) | Meaning |
|-------------|---------|
| *(no row)* | `none` |
| `pending` + `requester_id` | outgoing for requester, incoming for the other |
| `accepted` | connected (`accepted_at`) |
| `declined` | the recipient declined; kept for a cooldown (`declined_at`) so that re-requests are throttled. The requester sees it as « Demande envoyée » until the cooldown ends, then as `none` (silent decline) |

Blocks are a separate relation (`student_blocks`, directional) that **overrides** everything.

### 6.2 Transitions

| From | Action (by) | To | Guards |
|------|-------------|----|--------|
| none | `request` (A) | pending(A) | eligible (classmates), B accepts requests, no block either way, A under rate caps, B under pending-incoming cap (50) |
| pending(B→A) | `request` (A) | **accepted** | mutual intent: auto-accept, no duplicate |
| pending(A) | `cancel` (A) | none (row deleted) | |
| pending(A) | `accept` (B) | accepted | B still eligible to view A (not blocked, both active) |
| pending(A) | `decline` (B) | declined | |
| declined (A requester) | `request` (A) | pending(A) | only after 30 days; before that, an idempotent 200 that does nothing visible |
| declined | `request` (B, the decliner) | pending(B) | allowed (B changed their mind) |
| accepted | `remove` (A or B) | none (row deleted) | no notification to the other side |
| any | `block` (A→B) | none + block row | deletes the pair row, revokes pending invitations both ways, and marks related unread social notifications read |
| block(A→B) | `unblock` (A) | none | does not restore the previous connection |

Idempotency: repeating an action already in its target state returns `200` with the current state (e.g. a second
`accept`). An action invalid for the current state returns `409 {code:"INVALID_STATE", state}`.

### 6.3 Concurrency

Every mutation runs in one transaction:

1. `SELECT pg_advisory_xact_lock(hashtext('social-pair'), hashtext(user_low||user_high))`. This serializes all
   operations (request/accept/block) on one pair, including the "no row yet" case that `FOR UPDATE` cannot lock.
2. Re-check active status, blocks and eligibility **inside** the lock.
3. Read the pair row, apply the transition, write, and insert the notification via `notify(client, …)`.
4. `COMMIT`. On a unique violation (defense in depth), roll back and re-read, then return the current state.

Simultaneous A→B and B→A requests: the second transaction waits on the advisory lock, sees pending from the other
side, and auto-accepts. The result is exactly one accepted row and one "accepted" notification for each.

---

## 7. Centralized activity invitations (designed now, table built with the first consumer)

### 7.1 Concept

- **Connections** are long-lived relationships between two students.
- **Activity invitations** are short-lived, typed, single-purpose authorizations: "join *this* activity instance".
  Accepting one never creates a connection, and a connection never grants access to an activity by itself.

### 7.2 Table `activity_invitations` (proposed, Phase 2)

| Column | Type | Rule |
|--------|------|------|
| `id` | UUID PK | |
| `activity_type` | TEXT NOT NULL | CHECK `^[a-z][a-z0-9_]{2,40}$`; must exist in the code registry |
| `activity_id` | UUID NOT NULL | Instance id owned by the activity module (no polymorphic FK; the handler validates it) |
| `sender_id` / `recipient_id` | UUID FK users ON DELETE CASCADE | CHECK sender ≠ recipient |
| `status` | TEXT | `pending, accepted, declined, cancelled, revoked, expired` |
| `created_at`, `expires_at`, `responded_at` | TIMESTAMPTZ | `expires_at > created_at`, max 7 days (handler-specific default, e.g. 2 h for coding sessions) |
| `revoked_by` | UUID NULL | the activity owner or an admin |
| `metadata` | JSONB ≤ 1 KB | non-authoritative display hints only (e.g. a title snapshot) |

Indexes: partial UNIQUE `(activity_type, activity_id, recipient_id) WHERE status='pending'` (no duplicate pending
invitation); `(recipient_id, status, created_at DESC)`; `(sender_id, created_at DESC)`; `(expires_at) WHERE status='pending'`.

### 7.3 Typed handler registry

```js
// services/social/activity-registry.js
registerActivity({
  type: "code_pratique_session",
  defaultTtlMs: 2 * 60 * 60 * 1000,
  maxPendingPerActivity: 10,
  async loadForInvite(client, activityId, senderId) {},   // lock + verify sender may invite (owner/participant, open, not full)
  async canRecipientJoin(client, activity, recipientId) {}, // recipient's OWN entitlements (e.g. course access), capacity
  async onAccept(client, activity, recipientId) {},          // add membership in the activity's own table
  async onRevokeAll(client, activityId) {},                  // activity closed → revoke pending invitations
  describe(activity) { return { title, link }; }            // notification text/link, no private data
});
```

Engine rules:

- `invite`: requires `connected(sender, recipient)` (or `classmates` if the handler allows and the recipient's
  `invitation_permission` permits), no block, sender rate caps (30/day, 10 pending per activity), plus
  `loadForInvite` + `canRecipientJoin` **at invite time**.
- `accept`: in one transaction, lock the invitation (`FOR UPDATE`) and check `status='pending' AND expires_at > NOW()`.
  Then re-run `canRecipientJoin` (entitlements may have changed), run `onAccept`, set `accepted`, and notify the sender.
- **An invitation never grants course or offer access.** If the activity requires course X, `canRecipientJoin`
  checks the recipient's own `enrollmentAccess` for X and refuses otherwise. The invitation is only a "door key"
  to an activity the recipient is already allowed to use.
- Expiry: computed lazily (every read treats `expires_at <= NOW()` as expired). An hourly sweep in the existing
  `setInterval` pattern marks rows `expired`, and rows older than 30 days are deleted.
- Unknown `activity_type` → 400. A registered type whose module is disabled → 503.

---

## 8. Privacy, security and moderation threat model

### 8.1 Assets and actors

Assets: identity and contact data of minors, their academic placement, their social graph, presence. Actors: a
curious classmate, a harassing classmate, a scraper with a valid student account, an adult with a purchased account,
a compromised account, and admins.

### 8.2 Threats → controls

| Threat | Control |
|--------|---------|
| Enumerating all students | No global directory; discovery is scoped (§4); no counts; ≥ 2-char search; pages ≤ 20; search 30/min and 300/day per user (memory + DB counter); uniform 404 |
| Probing usernames to learn they exist | `GET /profiles/:username` returns the same 404 for nonexistent and ineligible; username availability check only during own activation/change, rate-limited 20/10 min |
| Leaking private data | Single explicit projection; integration test asserts that response keys ⊆ allow-list and contain no email, phone or full name |
| Request spam / harassment | Caps: 20 requests/day, 100 pending outgoing, 50 pending incoming per recipient; decline cooldown 30 days; block; report |
| Blocked user still interacting | Block check in every query (discovery, profile, request, accept, invite, presence); block deletes the pair row and revokes invitations in the same transaction |
| Impersonation (staff, other students) | Reserved names + confusable folding; display names are not unique but usernames are; staff identified only by role-derived `isStaff`, not by name or avatar; admins excluded from student discovery |
| Offensive names | Name policy + report reason `inappropriate_name`; admin "reset name" action |
| XSS via names | Strict character policy; client renders with `textContent` (already the case in the notification UI) |
| IDOR | All targets resolved from username/opaque id, then eligibility re-checked; "me" always from `req.user.id` |
| Race conditions | Pair advisory lock + unique constraints (§6.3) |
| Deactivated / suspended accounts | Global auth check (self); SQL filter on `deactivated_at` and `social_status` (others) |
| Presence stalking | Connections-only by default, coarse states only (`online` / `recently` / hidden, no timestamps to others), can be turned off |
| Adults contacting minors | Same-class scope limits age spread; no DMs; invitations only between connections; reports go to a human review queue. **[A]** Synta has no age data; class is the only proxy |
| Admin abuse | Moderation via `requireAdmin` APIs only; every action written to `admin_audit_log` |
| Data at rest | No new secrets. Reports store free text ≤ 500 chars; no images |

### 8.3 Reporting and moderation workflow

1. A student reports from a profile or request card: reason ∈ `harassment, inappropriate_name, inappropriate_avatar
   (future), spam, impersonation, other` + optional details (≤ 500). They may block in the same step (pre-ticked).
   Limit: 10 reports/day. A duplicate open report for the same target is merged.
2. Admin queue (`/admin/pages/moderation.html`, data via `GET /api/admin/social/reports`): open → reviewing →
   `actioned` / `dismissed`, with a resolution note.
3. Actions: reset display name / username to a neutral default; set `social_status='restricted'` (cannot send
   requests or invitations until `social_restricted_until`); `hidden` (invisible to all, keeps account access);
   deactivate the account (existing flow).
4. Every action creates an `admin_audit_log` row (admin_id, action, target_user_id, report_id, before/after JSON
   snapshot, created_at). The log is append-only for the application role (no UPDATE/DELETE in code).
5. The reporter is notified only "Ton signalement a été traité" (no details of the sanction).

### 8.4 Account lifecycle

- **Deactivated** student: disappears from discovery, profiles and request lists immediately (SQL filter). Rows are
  kept so that reactivation restores the graph.
- **Hard-deleted** student (rare; only without financial history): `ON DELETE CASCADE` on profiles, connections,
  blocks, presence and invitations. Reports use `ON DELETE SET NULL` on reporter/target with a `target_snapshot`
  (username + display name at report time) for safeguarding traceability.
- **Student-initiated "désactiver Camarades"**: deletes their profile, connections, blocks they made, presence and
  pending invitations. Reports *about* them are kept.

### 8.5 Retention (proposed defaults)

| Data | Retention |
|------|-----------|
| Declined connection rows | 30 days, then deleted (sweep) |
| Expired/closed invitations | 30 days |
| Presence | Single row overwritten; deleted when the profile is deleted |
| Reports | 2 years after resolution **[D]**, then details redacted |
| Admin audit log | 3 years **[D]** |
| Social notifications | Existing notifications policy (none defined today; capped at the last 50 in reads) |

### 8.6 Minors and legal (must be reviewed before public release)

- **[A] Requires qualified legal review.** Tunisia's personal-data law (Loi organique n° 2004-63 and the INPDP
  authority) has specific provisions on processing children's data, including guardian consent. The exact
  obligations for a social feature were **not** verified here. If EU-resident students are served, GDPR Art. 8 also
  applies.
- Practical safeguards recommended regardless: an opt-in step with plain-language rules in French and Arabic; a short
  note in the terms/privacy policy; easy block/report on every card; human moderation within a stated delay; no
  exposure of contact data, no free-text messaging, no images; class-scoped audience.
- **[D]** Whether a guardian notice or consent step is needed for students under 18 before activation.

---

## 9. Database and migration plan

All changes are **additive**. The proposed SQL lives in `database/pending-migrations/` until the owner approves it, and
no `ALTER TABLE` happens at runtime (rule 5). `users` is not modified.

### 9.1 Migration 1 — `2026XXXX0001_student_social_core.sql` (MVP)

```sql
-- Proposed. Not applied. Requires owner approval (AGENTS.md rule 1/2).
CREATE TABLE student_profiles (
  user_id               UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  username              TEXT NOT NULL CHECK (username ~ '^[a-z0-9](?:[a-z0-9._]{1,18}[a-z0-9])$'
                                             AND username !~ '[._]{2}' AND username !~ '^[0-9]+$'),
  display_name          TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 2 AND 30),
  display_name_search   TEXT NOT NULL CHECK (char_length(display_name_search) BETWEEN 1 AND 60),
  avatar_key            TEXT CHECK (avatar_key IS NULL OR avatar_key ~ '^[a-z0-9-]{2,40}$'),
  discoverability       TEXT NOT NULL DEFAULT 'classmates' CHECK (discoverability IN ('classmates','nobody')),
  request_permission    TEXT NOT NULL DEFAULT 'classmates' CHECK (request_permission IN ('classmates','nobody')),
  invitation_permission TEXT NOT NULL DEFAULT 'connections' CHECK (invitation_permission IN ('connections','nobody')),
  presence_visibility   TEXT NOT NULL DEFAULT 'connections' CHECK (presence_visibility IN ('connections','nobody')),
  show_academic_info    BOOLEAN NOT NULL DEFAULT true,
  social_status         TEXT NOT NULL DEFAULT 'active' CHECK (social_status IN ('active','restricted','hidden')),
  social_restricted_until TIMESTAMPTZ,
  rules_accepted_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  username_changed_at   TIMESTAMPTZ,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX student_profiles_username_key ON student_profiles (username);
CREATE INDEX idx_student_profiles_username_prefix ON student_profiles (username text_pattern_ops);
CREATE INDEX idx_student_profiles_name_prefix ON student_profiles (display_name_search text_pattern_ops, user_id);

CREATE TABLE student_connections (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_low      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_high     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  requester_id  UUID NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('pending','accepted','declined')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  responded_at  TIMESTAMPTZ,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (user_low < user_high),
  CHECK (requester_id IN (user_low, user_high)),
  CHECK ((status = 'pending') = (responded_at IS NULL)),
  UNIQUE (user_low, user_high)
);
CREATE INDEX idx_student_connections_high ON student_connections (user_high, status);
CREATE INDEX idx_student_connections_low  ON student_connections (user_low, status);
CREATE INDEX idx_student_connections_requester_day ON student_connections (requester_id, created_at);

CREATE TABLE student_blocks (
  blocker_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
CREATE INDEX idx_student_blocks_blocked ON student_blocks (blocked_id, blocker_id);

CREATE TABLE student_presence (
  user_id      UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
) WITH (fillfactor = 70);   -- HOT updates for the frequently-updated row

CREATE TABLE student_reports (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id     UUID REFERENCES users(id) ON DELETE SET NULL,
  target_user_id  UUID REFERENCES users(id) ON DELETE SET NULL,
  target_snapshot JSONB NOT NULL,            -- {username, displayName, avatarKey} at report time
  reason          TEXT NOT NULL CHECK (reason IN ('harassment','inappropriate_name','inappropriate_avatar','spam','impersonation','other')),
  details         TEXT CHECK (details IS NULL OR char_length(details) <= 500),
  context_type    TEXT CHECK (context_type IS NULL OR context_type ~ '^[a-z][a-z0-9_]{2,40}$'),
  context_id      UUID,
  status          TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','reviewing','actioned','dismissed')),
  resolution_note TEXT CHECK (resolution_note IS NULL OR char_length(resolution_note) <= 1000),
  reviewed_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_student_reports_queue ON student_reports (status, created_at);
CREATE INDEX idx_student_reports_target ON student_reports (target_user_id, created_at);
CREATE UNIQUE INDEX student_reports_one_open ON student_reports (reporter_id, target_user_id)
  WHERE status IN ('open','reviewing');
```

Notes:

- `requester_id` is constrained to the pair by CHECK instead of a third FK (the pair FKs already cover deletion).
- `student_connections` with an "accepted" lookup for "my connections" uses both `(user_low,status)` and
  `(user_high,status)` (a UNION of two index scans).
- No polymorphic FKs. `context_type/context_id` in reports are informational only.

### 9.2 Migration 2 — `2026XXXX0002_admin_audit_log.sql` (TASK-010, reused)

```sql
CREATE TABLE admin_audit_log (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  admin_id       UUID REFERENCES users(id) ON DELETE SET NULL,
  action         TEXT NOT NULL CHECK (action ~ '^[a-z][a-z0-9_.]{2,60}$'),
  target_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  subject_type   TEXT, subject_id TEXT,
  metadata       JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_admin_audit_target ON admin_audit_log (target_user_id, created_at DESC);
CREATE INDEX idx_admin_audit_created ON admin_audit_log (created_at DESC);
```

This first serves moderation. Other TASK-010 writers (magic login, payment confirmation, etc.) can adopt it later
without schema change.

### 9.3 Migration 3 (Phase 2) — `activity_invitations`

As specified in §7.2, shipped in the same release as the first activity module.

### 9.4 Transaction boundaries

| Operation | Transaction contents |
|-----------|----------------------|
| Activate profile | INSERT profile (ON CONFLICT DO NOTHING) |
| Update profile/settings | UPDATE profile WHERE user_id = me (username change: unique index + cooldown check in the same statement) |
| Request / accept / decline / cancel / remove | pair advisory lock → checks → connection write → notification insert |
| Block | pair lock → delete connection → insert block → revoke invitations both ways → mark related notifications read |
| Report | insert report (+ optional block in the same transaction) |
| Moderation action | lock profile `FOR UPDATE` → update → update report → insert audit log |
| Presence ping | single conditional UPSERT (autocommit) |

### 9.5 Pagination

Keyset (cursor) pagination everywhere, never `OFFSET`. Lists are ordered by `(display_name_search, user_id)` for
discovery and connections, and by `(created_at DESC, id)` for requests and reports. The cursor is an opaque base64 JSON.

### 9.6 Migration safety and rollback

- New tables only, so there are no locks on existing hot tables and no `users` rewrite. Each file runs in one
  transaction through the existing runner (checksummed, advisory-locked).
- Code ships before or with the migration and is gated by a schema probe (the existing `information_schema` pattern) +
  `SOCIAL_ENABLED`. If the migration fails, the runner aborts startup as today, so it must be rehearsed on a disposable
  PostgreSQL and the production-ledger compatibility test.
- **Rollback**: (1) set `SOCIAL_ENABLED=false` (instant, no data loss); (2) if needed, a reviewed `DROP TABLE`
  script in `pending-migrations/` (never auto-run). Applied migration files are never edited (checksum rule).
- Ledger tests (`session-migration-compatibility`, `production-readiness`) must be extended with the new files'
  expected inventory.

---

## 10. API contracts and authorization rules

All endpoints sit under `/api/social` in `routes/social-api.js` and use `authApiMiddleware` + `requireActiveAccount`
(writes) + `socialReady` (schema/flag gate → 503) + `requireSocialProfile` (except `me`, `activate` and `avatars`).
Responses are JSON with `Cache-Control: private, no-store`. Errors follow `{ error: "<français>", code: "<CODE>" }`.

| Method & path | Purpose | Notes / limits |
|---------------|---------|----------------|
| `GET /api/social/me` | own profile + settings, or `{activated:false, suggestions}` | |
| `POST /api/social/me/activate` | `{username, displayName, avatarKey?, acceptRules:true}` | idempotent; 5/10 min |
| `PATCH /api/social/me` | display name, avatar, privacy settings | 20/10 min |
| `PATCH /api/social/me/username` | change username | cooldown 30 d |
| `GET /api/social/username-available?u=` | own activation/change only | 20/10 min; returns only `{available}` |
| `DELETE /api/social/me` | deactivate Camarades (deletes social data) | confirmation token in body |
| `GET /api/social/avatars` | catalogue with `unlocked` flags | public to authenticated students |
| `GET /api/social/discover?q=&cursor=` | eligible classmates | q ≥ 2 chars or omitted; 30/min, 300/day |
| `GET /api/social/profiles/:username` | public projection + relationship | uniform 404 |
| `GET /api/social/connections?cursor=` | my connections (+ batched presence) | |
| `GET /api/social/requests/incoming` · `/outgoing` | pending lists | |
| `POST /api/social/connections` | `{targetId}` request (or auto-accept) | 20/day DB cap |
| `POST /api/social/connections/:targetId/accept` · `/decline` | | target = requester |
| `DELETE /api/social/connections/:targetId` | cancel outgoing or remove connection | semantics by state |
| `GET /api/social/blocks` · `POST /api/social/blocks {targetId}` · `DELETE /api/social/blocks/:targetId` | | block allowed for any user you have seen (requests, profiles); unknown target → still 204 (no oracle) |
| `POST /api/social/reports` | `{targetId, reason, details?, block?}` | 10/day |
| `POST /api/social/presence/ping` | heartbeat | 204; coalesced |
| *(Phase 2)* `POST /api/social/invitations`, `GET …/incoming`, `POST …/:id/accept`, `…/decline`, `DELETE …/:id` | generic invitations | handler-validated |

Admin (`requireAdmin`, in `admin-api.js` or a new `admin-social-api.js` mounted the same way):
`GET /api/admin/social/reports`, `PATCH /api/admin/social/reports/:id`, `POST /api/admin/social/users/:id/reset-name`,
`POST /api/admin/social/users/:id/restrict {until}`, `POST /api/admin/social/users/:id/hide`,
`GET /api/admin/social/users/:id` (profile, counts, report history; never sent to students). All write to `admin_audit_log`.

**Authorization invariants** (tested):

1. Identity always comes from `req.user.id`; `targetId` is only ever a *target*.
2. Every target-bearing endpoint checks: target social-active, no block either way, and an action-specific
   relationship (classmate for request; requester for accept; party for cancel/remove).
3. Responses about other students pass through `publicProfileProjection()` only.
4. No endpoint returns lists of another student's connections (no graph traversal).

---

## 11. Presence and performance strategy

### 11.1 Design

- `POST /api/social/presence/ping` is sent from `user.js` (all student pages) **only if the student has a social profile**
  (flag in page data), on page load and on `visibilitychange → visible`, with a client throttle of 60 s.
  Turbo navigations reuse the throttle, and **no interval timer runs while the tab is hidden**.
- Server write coalescing:

```sql
INSERT INTO student_presence (user_id, last_seen_at) VALUES ($1, NOW())
ON CONFLICT (user_id) DO UPDATE SET last_seen_at = NOW()
WHERE student_presence.last_seen_at < NOW() - INTERVAL '2 minutes';
```

  Result: **≤ 30 writes/hour per actively browsing student**, typically fewer. HOT updates (fillfactor 70, no
  index on `last_seen_at`) keep the bloat small.
- States shown to others: `online` (≤ 5 min), `recent` (≤ 24 h, shown as « Actif aujourd’hui »), otherwise nothing.
  No exact timestamps are given to other students.
- Batched read: connection and discovery lists LEFT JOIN `student_presence` in the same query (no N+1, no separate
  presence polling). The page refreshes presence only on a user action or when the tab becomes visible again.
- Mobile background: browsers suspend timers in the background, which is the desired behavior. The student simply
  becomes `recent` after 5 minutes.
- Learning player: an opened lesson already writes progress periodically (`course-details.js:2325`). The ping is
  independent and cheaper; they should not be coupled.

### 11.2 Load estimate method (no invented numbers)

Writes/hour ≈ (concurrently active students with Camarades) × ≤ 30. Production counts are **unknown [A]**; measure
`SELECT count(*) FROM users WHERE role='user'` and peak concurrent sessions (refresh-token activity) before launch.
For scale, 500 concurrent students would mean ≤ 15,000 single-row HOT updates per hour (≈ 4/s), which is comfortably
within one small PostgreSQL. The pool (max 10) is the tighter limit: the ping is a single short statement and must
never hold a client across awaits.

### 11.3 Other performance points

- Discovery is bounded by shared-course membership; indexes exist on `enrollments(course_id)` and `(user_id)` [V].
- Per-user request caps use `idx_student_connections_requester_day`.
- All lists are keyset-paginated, 20 items.
- Notifications reuse the existing bell; no new polling.
- **Future WebSockets** (Code Pratique Together): presence can move to in-memory connection state in the realtime
  process, with the table kept as a fallback for "recently active". The ping endpoint stays for non-WebSocket pages.

---

## 12. Mobile-first UX plan

Consistent with the current student shell (header, drawer sidebar, `sa-*` primitives, brand navy `#013047`, orange
`#F6851F`, turquoise `#219EBC`, French copy, Arabic names rendered with `dir="auto"`).

### 12.1 Navigation

- New sidebar entry **« Camarades »** (`fa-user-group`) after « Cours », shown only when `SOCIAL_ENABLED` and the
  schema are ready. A count badge shows pending incoming requests (served in page data, no polling).
- Route `GET /app/camarades` (`requireAuth` + `attachUserProfile`) → `views/pages/camarades/index.ejs`. Deep links:
  `?tab=decouvrir|mes|recues|envoyees`, profile sheet `?u=<username>`.

### 12.2 First visit (activation)

A three-step card: (1) what Camarades is and the rules (respect, no personal info, block/report), in plain FR with an
AR summary; (2) choose avatar (4-column grid on phones, 6 on desktop) and display name, with the username pre-filled
and an inline availability check; (3) privacy defaults shown with toggles. Primary CTA « Activer Camarades ».
A secondary « Plus tard » leaves no trace.

### 12.3 Camarades page

- A top segmented control (sticky under the header on phones): **Mes camarades · Découvrir · Reçues (n) · Envoyées**.
- Search field in « Découvrir » (and filter in « Mes camarades »), 300 ms debounce, minimum 2 characters, with the hint
  « Recherche parmi les élèves de tes cours ».
- Student card (one column on phones, 2–3 columns ≥ 768 px): avatar 48 px with presence dot, display name, `@username`,
  « Bac · Informatique » chip, and a status-dependent primary action:
  - none → « Ajouter » (`sa-btn--primary`)
  - outgoing pending → « Demande envoyée » + overflow « Annuler »
  - incoming → « Accepter » / « Refuser »
  - connected → « Camarade » badge + overflow (« Retirer », « Bloquer », « Signaler »)
- Overflow menu (`⋯`) on every card: Voir le profil, Bloquer, Signaler.
- States: skeleton cards (`sa-skeleton`) while loading; explicit empty states (« Aucun camarade pour l’instant —
  découvre les élèves de tes cours », « Aucune demande reçue », « Aucun résultat pour “…” », and for students with no
  active course « Les camarades apparaissent quand tu suis un cours ») ; an error state with « Réessayer ».
- Optimistic UI only for idempotent actions (cancel/decline); others wait for the server and show a toast on result.

### 12.4 Profile sheet

A bottom sheet on phones and a centered modal on desktop (existing popup patterns, Escape/focus trap): large avatar,
display name, @username, academic chip (if allowed), presence (if allowed), relationship actions, and a reserved
**« Progression »** area hidden in MVP (future XP/badges). Report and block sit behind the overflow menu, with a
confirmation step.

### 12.5 Settings (in `/app/profile`, new cards)

- **Profil Camarades**: avatar picker, display name, username (with cooldown hint).
- **Confidentialité**: « Qui peut me trouver », « Qui peut m’envoyer une demande », « Qui voit quand je suis en ligne »,
  « Afficher ma section », and future « Qui peut m’inviter ».
- **Élèves bloqués**: a list with « Débloquer ».
- **Désactiver Camarades**: a destructive action with confirmation.

### 12.6 Notifications

Reuse the bell: « Nouvelle demande de camarade » — « Amine B. veut t’ajouter » → `/app/camarades?tab=recues`;
« Demande acceptée » — « Amine B. et toi êtes maintenant camarades » → `?u=amine.b`. Future: « Invitation à une
séance Code Pratique » with expiry text. `user.js` `notificationPresentation()` gains a `social` kind icon
(presentation only).

### 12.7 Accessibility and responsiveness

Targets ≥ 44 px, tablist semantics on the segmented control, `aria-live` for action results, visible focus, reduced
motion respected, and no horizontal overflow from 320 px to 1920 px (same checks as `STUDENT_UI_MIGRATION.md`).

---

## 13. Testing and acceptance criteria

PostgreSQL-backed tests use the existing disposable-DB convention (`BUGI_QA_POSTGRES_PORT`); browser checks use local
Chrome at 320/375/390/430/768/1440 px.

| # | Scenario | Acceptance |
|---|----------|-----------|
| T1 | Existing account compatibility | Students without a profile: every existing page, login, renewal, purchase, course and live-access test passes unchanged; the full `npm test` suite stays green |
| T2 | Activation | One profile per user under 10 parallel activations; suggestions valid; rules required |
| T3 | Duplicate usernames | Case/whitespace variants rejected; concurrent claims of the same username → exactly one success, the other gets `USERNAME_TAKEN` |
| T4 | Name policy | Reserved, confusable, bidi-override, control, emoji-only and over-length names rejected; Arabic names accepted |
| T5 | Concurrent requests | A→B and B→A in parallel → one accepted row and two notifications; 20 parallel A→B → one pending row |
| T6 | Transitions | Every row of §6.2 incl. idempotent repeats and `409 INVALID_STATE` |
| T7 | Caps | Daily, pending-outgoing and pending-incoming caps enforced across a process restart (DB-backed) |
| T8 | Blocking | Block removes the connection, hides both ways in discovery/profile/lists, refuses requests both ways, revokes invitations; unblock does not reconnect |
| T9 | Unauthorized profile access | Nonexistent, other class, no shared course, `nobody` discoverability, blocked, hidden and deactivated targets all return an identical 404 body |
| T10 | Cross-group leakage | Student in course X/class bac never sees course Y or class 1ère students; expired/revoked grants drop eligibility immediately |
| T11 | Data minimization | Response key allow-list check on every endpoint: no email, phone, full name, balance or role |
| T12 | Suspended/deactivated | Deactivated self → 403 (existing); deactivated other → invisible; `restricted` cannot request/invite but can accept/decline/block/report |
| T13 | Notification consistency | Request/accept and notification are committed or rolled back together (fault injection after the connection write) |
| T14 | Privacy preferences | Each setting changes visibility exactly as specified, immediately |
| T15 | Presence | Ping writes ≤ 1 row per 2 minutes per user; hidden visibility never sends presence; states computed correctly |
| T16 | Invitations (Phase 2) | Duplicate pending refused; expiry at the boundary; accept re-checks entitlement; an invitation cannot grant course access; revoke on activity close |
| T17 | Moderation | Each admin action → audit row; non-admin → 403; reporter gets the generic notice |
| T18 | Mobile | No overflow at listed widths; segmented control, cards, sheet and avatar grid usable by touch and keyboard |
| T19 | Migration safety | Fresh DB, production-ledger shape, repeat run (no-op), failure mid-file (rolled back), checksum unchanged; rollback flag disables all routes (503) and the sidebar entry |
| T20 | Rate limits / enumeration | Search and profile lookups throttled; timing of 404 paths within the same order of magnitude |

---

## 14. Phased implementation roadmap

| Phase | Scope | Exit criteria |
|-------|-------|---------------|
| **0 (this doc)** | Audit + architecture | Owner approves the design and answers D-1…D-7 |
| **1A — Foundations** | Migrations 1–2 in `pending-migrations/`; services (profiles, eligibility, name policy, avatars config, notify, audit log); `SOCIAL_ENABLED` gate; unit + PG tests T1–T4, T9–T11, T19 | Tests green on disposable PG; nothing user-visible |
| **1B — Connections MVP** | Connections, blocks, reports, notifications, Camarades page, profile sheet, settings cards, avatar set; T5–T8, T12–T14, T18, T20 | Internal pilot with staff test accounts on a hosted test environment |
| **1C — Moderation + presence** | Admin moderation page and APIs, presence ping; T15, T17; legal/consent review complete; TASK-011 (admin page auth) strongly recommended | Owner go-live decision; pilot with one class/course, then wider |
| **2 — Invitations + Code Pratique Together** | `activity_invitations`, registry, first handler, realtime service | Separate plan and approval |
| **Later** | Study groups, collaborative quizzes, challenges, teacher-assisted sessions, XP/badges/ranks, unlockable avatars | Each reuses profiles, eligibility, blocks, invitations |

MVP = 1A + 1B + 1C. Everything in Phase 2 and later is a future feature.

---

## 15. Infrastructure cost estimate

| Item | Cost |
|------|------|
| Compute | Same Node container: **0** additional |
| Database | Same PostgreSQL. Storage ≈ profiles ~300 B/row, connections ~150 B/row, presence ~60 B/row (+ indexes). Negligible versus existing video/transaction data: **0** additional **[A]** exact sizes depend on volumes |
| Avatars | ~20 × 3 sizes × ≤ 8 KB ≈ < 0.5 MB in the image, cached by Cloudflare: **0** |
| Email | None (in-app notifications only): **0** |
| Third parties | None: **0** |
| Illustration licensing | One-off cost if avatars are commissioned **[D]**; 0 with a CC0 set |
| **Total monthly at launch** | **0 TND additional** |

Triggers to revisit: sustained DB CPU from discovery (add a materialized classmate set per course), more than one
app instance (move rate limits to PostgreSQL or Redis), or realtime collaboration (Phase 2 WebSocket process).

---

## 16. Future integration contract — Code Pratique Together

What Phase 2 can rely on from this phase:

1. **Identity**: `student_profiles.user_id` + `publicProfileProjection()` (display name, avatar) for participant lists
   and cursors. Never `users.name`.
2. **Relationship checks**: `connections.areConnected(client, a, b)` and `blocks.isBlockedEither(client, a, b)`.
3. **Invitations**: register `activity_type: "code_pratique_session"` with a handler that:
   - owns `code_practice_sessions (id, owner_id, status open|closed, max_participants ≤ 4, created_at, closed_at)` and
     `code_practice_participants (session_id, user_id, role owner|editor|viewer, joined_at)`;
   - `canRecipientJoin` = recipient social-active, not blocked with any participant, session open and not full, and,
     if the session is tied to a course resource, the recipient's own `enrollmentAccess` for that course;
   - `onAccept` inserts a participant row; closing the session revokes pending invitations.
4. **Realtime authorization**: the page obtains a short-lived (≤ 2 min) single-purpose ticket signed with a key derived
   from `JWT_SECRET` (the same derivation pattern as `services/password-reset.js`), containing `{sessionId, userId,
   role}`. The realtime service verifies the ticket and re-checks participation on connect. Cookies are never forwarded.
5. **Presence**: the realtime service reports "in session" in memory; `student_presence` remains the fallback.
6. **Safety**: no chat in the first collaboration release (code + cursors only); the report flow accepts
   `context_type: "code_pratique_session"`; owners can remove participants; all sessions keep an audit trail of joins.
7. **Runtime constraints** (from AGENTS.md): Python only (Web mode deferred), browser execution (Skulpt/Pyodide) stays
   per-student. Collaboration shares the *document*, not execution. A CRDT (e.g. Yjs, open source) over a self-hosted
   WebSocket inside or beside the existing container is a Phase 2 evaluation item, justified by measured needs.

---

## 17. Risks, tradeoffs and unknowns

| Item | Type | Note |
|------|------|------|
| Production volumes (students, courses, concurrency) | Unknown | Needed for EXPLAIN plans and presence load; obtain from the owner or a restored backup |
| Legal obligations for minors (Tunisia 2004-63 / INPDP, possibly GDPR) | Unknown / risk | Legal review before public release (D-5) |
| `class` is the only age proxy | Risk | Accounts with `class='other'` (adults, parents?) form their own pool; consider excluding `other` from social entirely **[D] D-6** |
| Opt-in lowers network effects | Tradeoff | Chosen for safeguarding; can be revisited with data |
| Silent decline | Tradeoff | Kinder UX and less retaliation, but senders may wait; the cooldown limits re-spam |
| Single-instance in-memory rate limits | Risk | DB-backed caps for the important limits; revisit if scaled horizontally |
| Admin static HTML without server auth (BUG-008) | Risk | Moderation data only via `requireAdmin` APIs; prioritize TASK-011 |
| Runtime DDL elsewhere (BUG-004) | Existing debt | Social code adds none |
| Extension availability (`citext`, `pg_trgm`) | Unknown | Design avoids them |
| Avatar artwork source/licence | Decision | **[D] D-7** |
| `GET /api/user/notifications` returns `SELECT *` | Minor | Social notifications store only display text and a link, no private data of others |

### Owner decisions requested

- **D-1** Same branch required for discovery? (recommend: no)
- **D-2** Free-session-only participants in social? (recommend: not in MVP)
- **D-3** Teachers/admins visible to students? (recommend: no)
- **D-4** Require verified email to activate? (recommend: yes)
- **D-5** Guardian notice/consent and legal review owner
- **D-6** Exclude `class='other'` accounts from Camarades? (recommend: yes, until clarified)
- **D-7** Avatar artwork: CC0 set vs commissioned
- Approval of migrations 1–2 (to be written into `database/pending-migrations/` only after this plan is approved)

---

## 18. Handoff note

- This document is the only file created by Phase 0. As requested, `CURRENT_STATE.md`, `CHANGELOG.md`,
  `DATABASE_SCHEMA.md`, `ARCHITECTURE.md` and `IMPLEMENTATION_PLAN.md` were **not** modified (strict read-only
  instruction). After approval, the implementing agent should add a TASK entry (suggested **TASK-025: Student social
  infrastructure**, dependent on TASK-010 for the audit log) and update those documents as usual.
- Nothing was committed, pushed or deployed.

---

## B. Phase 1A results (2026-11-28, local backend only, disabled by default)

**Implemented** = code and tests in the working tree (uncommitted). **Planned** = everything in §B.8 and later phases.

### B.1 Files

| Status | File |
|--------|------|
| new | `database/pending-migrations/202611280001_admin_audit_log.sql` (HELD) |
| new | `database/pending-migrations/202611280002_student_social_core.sql` (HELD) |
| new | `backend/services/social/{policy,flags,db,name-policy,eligibility,profiles,connections,safety,presence,avatar-image,avatars,moderation,maintenance,rate-limits}.js` |
| new | `backend/services/notify.js`, `backend/services/audit-log.js` |
| new | `backend/routes/social-api.js`, `backend/routes/admin-social-api.js` |
| new | `backend/tests/student-social.test.js` (added to `npm test`) |
| changed | `backend/server.js` (mounts, admin page guard, maintenance schedule, startup flag log) |
| changed | `backend/middleware/requireAdmin.js` (`adminSessionFromCookie`, `requireAdminPage`; `requireAdmin` unchanged) |
| changed | `backend/utils/homepageDelivery.js` (admin files `private, no-store`) |
| changed | `backend/package.json` (test list), `backend/.env.example` (flags) |
| docs | this file, `AGENTS.md`, `CURRENT_STATE.md`, `CHANGELOG.md`, `IMPLEMENTATION_PLAN.md`, `ARCHITECTURE.md`, `BUSINESS_RULES.md`, `DATABASE_SCHEMA.md` |

### B.2 Migrations (held; never promoted or run in production)

1. `202611280001_admin_audit_log.sql`: `admin_audit_log` (BIGINT identity PK; `admin_id` and `target_user_id` → users `ON DELETE SET NULL`;
   `action` CHECK `^[a-z][a-z0-9_.]{2,60}$`; `subject_type`/`subject_id`; `metadata` JSONB object ≤ 4 KB; indexes on
   `(created_at DESC, id DESC)`, target and subject).
2. `202611280002_student_social_core.sql` (fails closed without `users.deactivated_at` or `notifications`):
   - `avatar_catalog`: UUID `id`; unique immutable `slug`; `name` 1–60; `category`; unique `storage_key` matching
     `social-avatars/<slug>/<uuid>.(png|webp|jpg)`; `content_type`, `file_size` ≤ 1 MB, `width`/`height`; `display_order`;
     `is_active` (default **false**); `availability` free|unlockable; `unlock_rule` JSONB and `rarity` (future, unused);
     created/updated by/at. CHECKs: image columns all-or-nothing, active ⇒ image. Partial index of selectable avatars.
   - `student_profiles`: PK/FK `user_id` → users `ON DELETE CASCADE`; `username` (regex CHECK, unique index, prefix index);
     `display_name` 2–30 (no control chars) + `display_name_search` (prefix and sort indexes); `avatar_id` → avatar_catalog
     `ON DELETE SET NULL`; `discoverability`, `request_permission`, `invitation_permission`, `presence_visibility` (CHECK
     enums), `show_academic_info`; `social_status` active|restricted|hidden + `social_restricted_until` (only when restricted);
     `rules_version`, `rules_accepted_at`, `username_changed_at`, timestamps.
   - `student_connections`: `user_low < user_high` (CHECK), UNIQUE pair, `requester_id` ∈ pair (CHECK), `status`
     pending|accepted|declined, `requested_at`, `responded_at` (NULL ⇔ pending), `withdrawn_at` (declined only), timestamps.
     Indexes `(user_low,status)`, `(user_high,status)`, `(requester_id,status,requested_at DESC)`, sweep index.
   - `student_blocks`: PK `(blocker_id, blocked_id)`, CHECK not self, reverse index.
   - `student_presence`: PK `user_id`, `last_seen_at`, `fillfactor = 70`, no secondary index (HOT updates).
   - `student_reports`: reporter/target `ON DELETE SET NULL`, `target_snapshot` JSONB ≤ 1 KB, reason enum, `details` ≤ 500,
     optional `context_type/context_id`, workflow status, `resolution_note` ≤ 1000, reviewer, timestamps; partial unique
     index (one open report per reporter/target); queue and target indexes.
   - `rate_limit_counters`: PK `(bucket, window_start)`, `hits ≥ 0`, window index.
   - `notifications.social_actor_id` UUID NULL → users `ON DELETE CASCADE` + partial index.

### B.3 Endpoints and authorization

Student (`SOCIAL_ENABLED`; order: flag/schema gate → `authApiMiddleware` (JWT + deactivation) → pilot allowlist → in-memory
per-user limits; identity always from `req.user.id`; disabled ⇒ 404 identical to an unknown route):

| Endpoint | Rules |
|----------|-------|
| `GET /api/social/me` | own profile, settings, activation blockers, suggestions |
| `POST /api/social/me/activate` | gates: active account, student role, verified email, class 1ère–Bac, current `rulesVersion` accepted; idempotent; 409 `USERNAME_TAKEN` |
| `PATCH /api/social/me` | display name / avatar (only when status active; avatar must be selectable) and privacy settings (always allowed); unknown fields 400 |
| `PATCH /api/social/me/username` | 30-day cooldown + durable 3/day |
| `GET /api/social/username-available?u=` | `{available}` only; 20 per 10 min |
| `DELETE /api/social/me` | body `{confirm:"DESACTIVER"}`; opt-out (§A.3) |
| `GET /api/social/avatars`, `GET /api/social/avatars/:id/image` | selectable list (may be empty); 302 to a 1-hour signed R2 URL |
| `GET /api/social/discover?q&cursor&limit` | §A.2 discovery; q 2–30 chars, LIKE-escaped; ≤ 50 per page, keyset cursor; 30/min + 300/h; no totals |
| `GET /api/social/profiles/:username` | uniform 404 for every non-visible reason |
| `GET /api/social/connections`, `/requests/incoming`, `/requests/outgoing` | keyset pages; presence joined only for allowed connections; dormant rows excluded |
| `POST /api/social/connections {targetId}` | request / reciprocal auto-accept; caps 100 pending out, 50 pending in, durable daily limit (20) |
| `POST /api/social/connections/:targetId/accept` · `/decline`, `DELETE /api/social/connections/:targetId` | idempotent; decline silent |
| `GET/POST /api/social/blocks`, `DELETE /api/social/blocks/:targetId` | 204 whatever the target (no oracle) |
| `POST /api/social/reports` | 202; merged duplicates; durable 10/day; optional `block:true` in the same transaction |
| `POST /api/social/presence/ping` | 204; ≤ 1 write per 2 min |

Admin (`requireAdmin`): `/api/admin/social/avatars` (GET, POST, PATCH `/:id`, PUT `/:id/image` base64, DELETE `/:id`,
GET `/:id/image`) behind `SOCIAL_AVATAR_ADMIN_ENABLED`; `/api/admin/social/reports` (GET, PATCH `/:id`) and
`/api/admin/social/students/:id` (GET, POST `/moderation` with `reset_name|restrict|hide|restore`) behind
`SOCIAL_MODERATION_ENABLED` (default = `SOCIAL_ENABLED`); `GET /api/admin/audit-log` when any social flag is on.
All admin writes are audited in the same transaction.

### B.4 Feature flags

`SOCIAL_ENABLED` (default false) · `SOCIAL_PRODUCTION_ACK=legal-review-complete` (also required in production) ·
`SOCIAL_PILOT_USER_IDS` · `SOCIAL_AVATAR_ADMIN_ENABLED` · `SOCIAL_MODERATION_ENABLED` · optional policy overrides
(`SOCIAL_REQUESTS_PER_DAY`, `SOCIAL_REPORTS_PER_DAY`, `SOCIAL_DECLINE_COOLDOWN_DAYS`, `SOCIAL_PENDING_TTL_DAYS`,
`SOCIAL_MAX_PENDING_OUTGOING`, `SOCIAL_MAX_PENDING_INCOMING`). Routes also answer 503 `SOCIAL_NOT_READY` while the
held migrations are absent.

### B.5 Tests

`node --experimental-vm-modules --test tests/student-social.test.js` with `BUGI_QA_POSTGRES_PORT` → 32/32 (12 pure unit
tests always run; the PostgreSQL suite covers the 20 scenarios listed in the test file). Full regression (npm test list, PostgreSQL 17.6 + Chrome, --test-concurrency=1): 211 tests, 207 pass, 4 fail, 0 skipped. The failures are live-multi-audience (missing lesson-thumbnails stub, already documented) and the timed-offers 320px Chrome layout assertion (+2 parent tests). Both reproduce on an untouched copy of HEAD b010970; timed-offers passes 17/17 when run alone on the current tree. Synthetic plan check (20,000 students, 40 courses, local laptop, not a capacity claim): discovery ~13 ms median, connection list ~3.5 ms.

### B.6 Security issues fixed

- BUG-008 (admin HTML without server-side auth): fixed locally, tested (anonymous 401/302, student 403, forged and
  refresh tokens 401, admin 200, `private, no-store`). Not yet clicked through in a real browser against the admin panel.
- TASK-010 foundation in place for social moderation and avatar administration.

### B.7 Rollback

1. Instant: unset `SOCIAL_ENABLED` / `SOCIAL_AVATAR_ADMIN_ENABLED` / `SOCIAL_MODERATION_ENABLED` (routes become 404, the
   sweep stops). Code can stay deployed before the migrations are approved (routes answer 404, or 503 if a flag is on).
2. Code: revert the files in §B.1. The BUG-008 guard is independent and can be kept.
3. Schema (only if ever applied): a reviewed down-script would `DROP TABLE` the eight new tables and
   `ALTER TABLE notifications DROP COLUMN social_actor_id`. No existing row is modified by the up-migration, so the down
   path loses only social data. Do not edit applied migration files (checksum rule).

### B.8 Remaining risks and blockers

- Legal / minor-safeguarding review (D-5) blocks any production enablement.
- Held migrations need owner approval before promotion.
- Not measured: query plans and latency at production volume (no production data used); presence write volume
  under real traffic; real R2 upload/serving for avatars (fake storage in tests); R2 bucket CORS/public settings are unchanged.
- In-memory read limits are per process (single Coolify instance assumed).
- `GET /api/user/notifications` returns `SELECT *` (includes `social_actor_id`).
- `requireAdmin` (API) still trusts the JWT role for up to 1 h after a demotion; the page guard additionally checks
  deactivation.
- The starter offensive-word list is small; moderators should extend `services/social/name-policy.js`.
- No cost claim: zero *new services* are introduced, but the incremental database/CPU load has not been measured.

### B.9 Proposed Phase 1B (frontend) plan — not started

1. `GET /app/camarades` page route (`requireAuth`, `attachUserProfile`, 404 when the flag is off) and an EJS view using the
   existing shell, `sa-*` primitives and Font Awesome. Sidebar entry visible only when the feature is on for that student.
2. Activation card (rules FR + AR summary, username with live availability, display-name suggestion, avatar grid from
   `GET /api/social/avatars`, initials fallback when empty).
3. Tabs: Mes camarades · Découvrir (search) · Reçues · Envoyées, keyset « Voir plus », skeleton/empty/error states,
   relationship-aware action buttons, overflow menu (profil, bloquer, signaler).
4. Profile sheet (bottom sheet on phones), presence shown as « En ligne » / « Actif aujourd’hui » with « approximatif » wording.
5. Profile settings cards: Profil Camarades, Confidentialité, Élèves bloqués, Désactiver Camarades.
6. Notification kinds `social_*` in `user.js` (icon/link only); presence ping on load and on `visibilitychange`.
7. Admin pages: avatar catalog (upload, order, activate/deactivate, delete) and moderation queue, both behind the new
   server-side admin guard.
8. Verification: Chrome at 320/375/390/430/768/1440 px, keyboard/touch, no overflow, empty-catalog state, then a staff-only
   pilot through `SOCIAL_PILOT_USER_IDS` on a non-public environment.

---

## C. Phase 1A hardening + Phase 1B avatar administration (2026-11-28, local only)

Owner review approved §A.9 items 1, 2, 4, 5, 6 and 7; the 3-year audit retention stays provisional and is NOT
enforced. Items 3 (acceptance) and 9 (notification `SELECT *`) were corrected as below. Both migrations remain HELD in
`database/pending-migrations/`. Nothing was committed, promoted, deployed or written to production or to R2.

### C.1 Backend hardening (implemented)

- **Acceptance revalidation** (`eligibility.decide('accept')`): accepting — including the automatic acceptance of a
  reciprocal request — now requires, at decision time, both students participating (active account, verified email,
  eligible year, profile present and not hidden), no block either way, neither side restricted, and **current classmate
  status** (same year + a shared accessible non-free course). A refused request stays pending (it can be accepted if
  eligibility returns before it goes stale, or declined at any time). Accepted relationships are still preserved through
  subscription expiry (§A.3 unchanged).
- **Race prevention**: every pair mutation takes, in this order, the pair advisory lock → both `users` rows `FOR SHARE` →
  both `student_profiles` rows `FOR SHARE`, then reads the context. Deactivation and class changes (`UPDATE users`),
  opt-out and moderation (`FOR UPDATE` on the profile) and blocking (pair lock) are therefore serialized with acceptance.
  Enrollment changes are read at decision time, not locked. Deadlocks/serialization failures are retried (40P01/40001).
- **Notification projection** (`services/notify.js → listUserNotifications`, used by `GET /api/user/notifications`):
  explicit columns `id, user_id, title, message, type, is_read, link, created_at` plus the previously returned optional
  columns when present (`popup_session_id`, `popup_scheduled_at`, `popup_acknowledged_at`, `offer_access_grant_id`).
  Before the social migration the response has exactly the previous columns. After it, `social_actor_id` is returned only
  while the actor is still visible to the recipient (feature on, both participate, no block); otherwise the row keeps
  its id/read state/date and its title, message and link are replaced by « Camarades » / « Cette notification n’est plus
  disponible. » / null.
- **Current admin authorization** (`middleware/requireAdmin.js → adminDecision`, `requireAuth.currentAccount`): every
  `requireAdmin` API call and every guarded admin page reads the account's current `role`, email (`ADMIN_EMAILS`) and
  `deactivated_at`. Demotion and suspension apply immediately; an unknown account is refused; a database outage answers
  503 (fail closed). This applies to **all** admin APIs, not only the new ones. Without a configured database (unit tests
  only) the token claims are used.
- **BUG-008 guard review**: verified in Chrome that the dashboard and all 8 existing admin pages load every `/admin/**`
  asset for an admin (no 401/403), that the real admin login (`/admin/login.html` → `/api/auth/login` → dashboard)
  works through the guard, and that anonymous navigations are redirected. Feature pages (`/admin/pages/avatars.html`,
  `/admin/js/avatar-admin.js`) answer 404 while `SOCIAL_AVATAR_ADMIN_ENABLED` is off, even for admins.

### C.2 Migration review findings (exact SQL reviewed)

| Area | Finding |
|------|---------|
| Ordering | `202611280001` (audit) before `202611280002` (core). Core fails closed without `users.deactivated_at` (202611260003) and `notifications` |
| Production types | `users.id` is UUID in production: earlier production-applied migrations (`bugi_messages`, `offer_access_grants`) declare `UUID REFERENCES users(id)` successfully (ledger). No dynamic type copy needed |
| Foreign keys | Profiles/connections/blocks/presence `ON DELETE CASCADE` from users; reports and audit `SET NULL` (traceability); `avatar_id` `SET NULL`; `notifications.social_actor_id` `CASCADE`; `requester_id` constrained to the pair by CHECK |
| Constraints | Ordered pair, requester-in-pair, pending⇔no response, withdrawn only when declined, username/slug/category/key regexes, enum CHECKs, image columns all-or-nothing + active⇒image, restriction date only when restricted |
| **Fixed** | `pg_column_size(...)` in two CHECKs depends on storage/compression → replaced by `octet_length(x::text)` (immutable) |
| **Changed** | Avatar storage keys are now content-addressed (`<sha256>.<ext>`) with a new `image_sha256` column (idempotent bulk retries) |
| Indexes | Every query path has an index: pair lookups (unique), per-side status lists, requester counts, sweep, blocks both directions, profile username/prefix/sort, avatar usage, selectable avatars, reports queue/target, audit created/target/subject, notifications by actor, rate counters PK + window |
| Locking during migration | New tables only, plus `ALTER TABLE notifications ADD COLUMN … REFERENCES users` (metadata-only column; brief lock on `notifications`/`users` while the FK is validated over NULLs) and a partial index build on `notifications` (non-concurrent: the runner wraps each file in a transaction). Expected to be short for the current table size **[A: production row counts unknown]** |
| Idempotency | `IF NOT EXISTS` everywhere; runner checksum ledger prevents re-application; repeat of raw SQL verified |
| Transactions | The runner applies each file in BEGIN/COMMIT; the dependency guard raises and rolls back everything |
| Existing accounts | No row of any existing table is written; no backfill; verified by before/after snapshots of users and notifications |
| Suspension / deletion | Deactivated accounts become dormant (filtered by `deactivated_at`), hard deletion cascades social rows, reports keep a snapshot |
| Privacy | No contact data, full names or report text in audit metadata (sanitized keys); report details stay in `student_reports` (admin-only) |
| Rollback | **Disable the flags** (instant, data preserved). Dropping tables is NOT a routine rollback once students have social data. A down-script would only be written and reviewed for an emergency before any student data exists |

### C.3 PostgreSQL compatibility

- Verified on PostgreSQL **17.6** (disposable, loopback): both held migrations through the real runner, repeat runs and
  the whole social suite.
- PostgreSQL **18.6** (production major version): **not yet verified**. The only local 18.6 binaries are incomplete
  (no DLLs/`lib`, so `initdb` cannot start and PL/pgSQL is missing). Verification needs a disposable PG 18 installation,
  i.e. a download that has not been authorized. Static review found no feature whose behaviour differs between 17 and 18
  (`gen_random_uuid`, identity columns, partial unique indexes, `ON CONFLICT … WHERE` inference, `to_regclass`,
  `make_interval`, `fillfactor`, PL/pgSQL `DO` guard).

### C.4 Avatar administration (Phase 1B, implemented)

- Page `/admin/pages/avatars.html` + `/admin/js/avatar-admin.js` (vanilla, existing admin tokens/classes), dashboard entry
  « Gestion des avatars » shown only when `GET /api/admin/social/avatars` answers (flag on).
- Single and bulk upload (drop zone or picker), previews before upload, client pre-checks (format, ≤ 512 KB, square,
  128–1024 px; the server re-validates everything), per-file name/stable identifier, default category/availability and
  « Activer après l’envoi », per-file progress and result, **bounded concurrency (3)**, « Réessayer » for failed files and
  « Remplacer l’image existante » on identifier conflicts.
- Catalog grid with search, category and status filters (Tous, Actifs, Inactifs, Sans image, Attribués), pagination
  (24 per page), status chips, availability (Gratuit / À débloquer (prochainement)), future rarity, « Attribué à N
  élève(s) », edit dialog (identifier read-only), activation, deactivation confirmation stating how many students keep the
  avatar, replace image, delete (disabled while assigned). Loading, empty, no-result, error and disabled states.
- Server: `PUT /api/admin/social/avatars/by-slug/:slug` (idempotent bulk item), content-addressed keys, lossless metadata
  stripping (PNG text/time/EXIF chunks, JPEG APP1/APP13/COM, WebP EXIF/XMP; colour profiles kept), slug advisory lock,
  delete-only-if-unreferenced cleanup, audited orphans, local storage adapter for isolated testing.

### C.5 New / changed API contracts

| Endpoint | Contract |
|----------|----------|
| `GET /api/admin/social/avatars?q&category&status&page&limit` | `{ avatars[], total, page, limit, categories[{category,count}] }`; each avatar adds `image_sha256`, `image_url`, `usage_count` |
| `PUT /api/admin/social/avatars/by-slug/:slug` | body `{ name, category?, displayOrder?, availability?, rarity?, isActive?, replace?, data }` → 201 `{status:"created"}` or 200 `{status:"unchanged"|"image_attached"|"replaced"}`; 409 `AVATAR_EXISTS` when a different image exists and `replace` is false |
| `PUT /api/admin/social/avatars/:id/image` | now returns `{ status, avatar }` |
| `GET /api/admin/social/avatars/:id/image`, `GET /api/social/avatars/:id/image` | 302 to a signed R2 URL, or the bytes (`nosniff`, inline) with local storage |
| `GET /api/user/notifications` | explicit projection described in C.1 (no new fields before the migration) |
| Environment | `SOCIAL_AVATAR_STORAGE=local` + `SOCIAL_AVATAR_LOCAL_DIR` (refused in production) |

### C.6 Decisions taken without explicit approval (please confirm)

1. A **restricted acceptor** also cannot accept (not only a restricted requester).
2. Notifications from no-longer-visible students are **redacted, not deleted**; they are also redacted while the social
   feature is disabled.
3. The current-database admin check applies to **every** `requireAdmin` API (central fix); DB outage → 503.
4. Bulk-created avatars are **inactive by default** (the upload dialog offers « Activer après l’envoi »).
5. Admin avatar write limit raised to **300 per hour** (identical retries are free).
6. Metadata stripping is container-level only (no re-encoding: no image library exists in the project).
7. Denied admin requests are logged with the account ID instead of the email address.

### C.7 Promotion recommendation

Do **not** promote yet. Promote both files together, unchanged, only after: (1) a PostgreSQL 18.6 disposable run of
the runner + `tests/student-social.test.js` + `tests/avatar-admin-browser.test.js`; (2) your review of C.2/C.6. Promotion
does not enable anything (all flags default off). Student social stays disabled in production until the legal and
safeguarding review (D-5); avatar administration can be enabled independently once the migrations are applied and R2
upload/serving has been checked on a non-production bucket or an explicitly authorized test environment.

### C.8 Proposed next phase (student profiles and avatar selection) — not started

Camarades activation card and « Profil Camarades » settings in `/app/profile` (display name, username with availability,
avatar grid from `GET /api/social/avatars` with initials fallback, privacy toggles, blocked students, opt-out), the shared
avatar renderer for the header and notifications, Chrome checks from 320 px, then a staff-only pilot through
`SOCIAL_PILOT_USER_IDS` on a non-public environment. Discovery/requests UI (the full Camarades page) follows after that.

---

## D. PostgreSQL 18.6 validation + Phase 1C student profiles (2026-11-29, local only)

Owner approval (2026-11-29): C.6 decisions 1–7 approved; container-level metadata stripping accepted initially (no heavy
image dependency without a documented reason); PG 18.6 download authorized into an isolated temporary directory.
Restrictions unchanged: migrations stay pending, no production database/R2/environment change, no commit/deploy, social
features stay disabled in production, `SOCIAL_PRODUCTION_ACK` not set.

### D.1 PostgreSQL 18.6 validation

- Source: official EnterpriseDB Windows binaries linked from postgresql.org,
  `https://get.enterprisedb.com/postgresql/postgresql-18.6-2-windows-x64-binaries.zip` (343 811 176 bytes, size equal to
  the server's Content-Length, HTTPS). SHA-256 recorded locally: `41BB1496F60666D3745AE8A855753B877D14FA9E34667F266867635B790FC323`.
  Integrity limits: EDB publishes no checksum for this zip and the executables are not Authenticode-signed, so integrity
  rests on HTTPS from the official host plus the recorded hash.
- Installed only to `%TEMP%\synta-pg18` (no service, no PATH change, system PostgreSQL untouched); disposable cluster in the
  session scratchpad, loopback port 55434, synthetic credentials. `postgres --version` → **PostgreSQL 18.6**.
- Verified on 18.6: both held migrations through the real runner (`migration-runner-fixture.js` → `scripts/migrate.js`
  logic), ordering after every approved migration, second run is a no-op, pre-existing accounts/notifications unchanged
  (before/after snapshots), the dependency guard fails closed, `tests/student-social.test.js` (44/44),
  `tests/avatar-admin-browser.test.js` (8/8), new `tests/social-profile-browser.test.js` (17/17) and the full regression
  (see D.6). **No incompatibility found; no SQL change was needed.**
- One full-suite run showed a 10-second browser wait timing out in `free-session-funnel` (admin campaign page under load);
  a second run also hit it once together with a `videojs-mobile` wait; both suites passed 3/3 when re-run alone and the third full run passed 262/262 (D.6). Recorded as a load-sensitive harness wait, not a
  database incompatibility; no assertion was changed.

### D.2 Promotion recommendation

The technical blocker (18.6 verification) is cleared. Both files can be promoted **together and unchanged**
(`202611280001_admin_audit_log.sql`, then `202611280002_student_social_core.sql`) once you approve it. Promotion only
creates empty tables, one nullable column (`notifications.social_actor_id`, brief lock) and indexes; every flag stays off,
so nothing becomes visible. Recommended order: promote → deploy with all `SOCIAL_*` flags off → confirm the startup log
`[migrate] applied` lines → enable `SOCIAL_AVATAR_ADMIN_ENABLED` only after the isolated R2 check (D.5). Student social
remains disabled in production until the legal/safeguarding review (D-5).

### D.3 Phase 1C — student onboarding, profile and avatar component (implemented)

- **Visibility.** Everything is rendered only when the feature is enabled for the current student
  (`attachUserProfile` → `profile.social`: flag, pilot list, `role = 'user'`, schema ready). Otherwise the profile page,
  header and assets are byte-for-byte the previous ones and no `/api/social` request is made.
- **Onboarding** (`/app/profile`, card « Camarades »): explanation of what classmates see vs. what stays private,
  eligibility blockers (e.g. unconfirmed e-mail with a link to the existing confirmation card), then 3 short steps:
  display name + unique username (live availability, suggestions), avatar, privacy + live preview + community-rules
  acknowledgment. « Annuler » at any step sends nothing. Activation and privacy choices are saved in **one transaction**.
  Existing students are never forced to activate; non-activated students are never exposed.
- **Avatar selection**: responsive radio grid (keyboard-native), category chips, selected preview, « Actuel » badge,
  initials option, loading/error/empty states (« Les avatars arrivent bientôt »), a retired current avatar stays visible
  as « Avatar actuel · Plus proposé » until replaced, inactive/unlockable/imageless avatars are never offered and are
  refused by the API. Future unlockables: `availability` already exists; only `free` is selectable.
- **Shared avatar component**: `views/partials/avatar.ejs` (server) + `public/js/avatar.js` (`SyntaAvatar.create /
  updateSelf / clearSelf / hydrate`), sizes sm 32 / md 48 / lg 96, circular crop, initials layer under every image
  (missing-image recovery without layout shift), accessible label or `aria-hidden`, lazy/async loading, URLs versioned by
  image hash so the same image is fetched once. Used in the header (server-rendered on every page — no extra request),
  the profile picture, the Camarades summary/preview/picker/blocked list and authorized social notifications. Avatar
  changes update every `[data-avatar-self]` element without reload.
- **Profile settings**: display name, username (30-day cooldown explained), change avatar (save/cancel), discovery,
  requests, presence, invitations (for future group sessions), branch visibility, blocked students with unblock,
  opt-out with confirmation dialog (blocks kept, account untouched) and later reactivation. Restricted/hidden profiles
  keep privacy, blocking and opt-out available.
- **Guardian notice/consent**: not implemented (no legal mechanism invented). The rules checkbox is the existing
  community-rules acknowledgment (`rulesVersion`). A reviewed guardian step is added as a gate in
  `SOCIAL_POLICY.activationGates` plus one onboarding step.

### D.4 Security and privacy checks (tests)

Identity only from the session (`INVALID_FIELDS` for `userId`/`user_id`/`username`/`role` in PATCH bodies); username
normalization + uniqueness after normalization; reserved/impersonation names (`synta`, `admin`, leetspeak such as
`adm1n`, staff words, « Équipe Synta »); unauthorized avatars refused at activation and update; notifications expose
only `{displayName, avatar}` of a still-visible actor; disabled routes 404; pilot exclusion; account rows unchanged by
activation, cancellation and opt-out. Residual: usernames are unique by exact normalized value, not by confusable
skeleton (e.g. `amine.rn` vs `amine.m`); a skeleton uniqueness column would need a migration — proposed for Phase 2.

### D.5 Isolated R2 integration test plan (not executed; needs an authorized environment)

1. **Environment**: a dedicated bucket (e.g. `synta-social-avatars-test`) in a non-production Cloudflare account or a
   separate bucket with an API token scoped to *Object Read & Write on that bucket only*; never `R2_BUCKET` of production.
   Run the app locally (or on a non-public staging host) with that bucket, `SOCIAL_AVATAR_ADMIN_ENABLED=true`,
   `SOCIAL_ENABLED=true`, `NODE_ENV` ≠ production, a disposable database with the held migrations.
2. **Upload**: bulk-upload 10 owner test images (PNG/WebP/JPEG, 128–1024 px) → keys `social-avatars/<slug>/<sha256>.<ext>`
   exist in the bucket; object metadata has the right `Content-Type`; EXIF/text chunks absent (download and inspect).
3. **Signed delivery**: `GET /api/social/avatars/:id/image` → 302 to a signed URL valid ≤ 3600 s; the URL fails after
   expiry; the bucket is not publicly listable; responses are `private`.
4. **Replacement**: replace an image → new key, old key deleted only when unreferenced; versioned URL changes so browsers
   refresh; a student who selected it sees the new image.
5. **Cleanup**: delete an unused avatar → object removed; try deleting an assigned one → refused, object kept.
6. **Failure recovery**: revoke the token mid-upload / block network → no catalog row points to a missing object;
   delete failure → `social.avatar.orphan` audit entry; retry the bulk upload → `unchanged`/`created`, no duplicates.
7. **Teardown**: empty and delete the test bucket and revoke the token.
Until then the fake (unit) and local-directory (browser) adapters are used.

### D.6 Test commands and results (PostgreSQL 18.6 + Chrome)

```
$env:BUGI_QA_POSTGRES_PORT='55434'; $env:TIMED_QA_CHROME='C:\Program Files\Google\Chrome\Application\chrome.exe'
node --experimental-vm-modules --test --test-concurrency=1 <npm test list>
```

| Run | Scope | Result |
|-----|-------|--------|
| `tests/student-social.test.js` | backend social + migrations on 18.6 | **44/44** |
| `tests/avatar-admin-browser.test.js` | admin avatar UI, BUG-008 guard, admin login | **8/8** |
| `tests/social-profile-browser.test.js` (new) | Phase 1C in Chrome, 320/360/390/768/1024/1280/1440 px | **17/17** |
| Full list, run 1 (before Phase 1C, 243 tests) | 18.6 | 241/243 — `free-session-funnel` admin page wait (10 s) timed out |
| Full list, run 2 (262 tests) | 18.6 | 259/262 — same `free-session-funnel` wait + `videojs-mobile` « selected playback rate applied » wait |
| Full list, run 3 (262 tests) | 18.6 | **262/262, 0 failed, 0 skipped** |
| `free-session-funnel` / `videojs-mobile` alone | 18.6 | 6/6 runs each pass (3 + 3) |

The two intermittent failures are 10-second browser waits in suites that Phase 1C does not touch (`videojs-mobile` does
not use the database); they passed in isolation every time and in the final full run. No assertion or timeout was
changed. They are reported as load-sensitive waits worth a separate look, not as PostgreSQL incompatibilities.

### D.7 API changes

| Endpoint / surface | Change |
|--------------------|--------|
| `POST /api/social/me/activate` | optional `settings` `{discoverability, requestPermission, invitationPermission, presenceVisibility, showAcademicInfo}` saved atomically; unknown keys/values → 400 `INVALID_SETTING`, nothing created |
| Avatar views (`avatar` everywhere) | image views also carry `initials` and `tone` (fallback); `?v=` is the image hash prefix (same as the catalog list) |
| `GET /api/social/avatars/:id/image` | own memory limit `avatarImage` 300/min (was sharing `profileLookup` 60/min, too low for a picker page) |
| `GET /api/user/notifications` | social rows with a visible actor add `social_actor: { displayName, avatar }`; nothing else changes |
| Server-rendered pages | `profile.social` (`{ enabled, me: {displayName, avatar} | null }`) drives header/profile rendering; `social.css` + `avatar.js` load only when enabled |
| Fix | `routes/social-api.js` was saved double-encoded (mojibake in the French 500 message « Erreur interne. RÃ©essaie. »); re-encoded to UTF-8 |

### D.8 Decisions taken without explicit approval (please confirm)

1. Staff/admin accounts never see the Camarades card (consistent with D-3), even with the flag on.
2. The class label is always shown to classmates (existing public projection); only the branch is optional.
3. Onboarding privacy defaults are the schema defaults (discoverable to classmates, requests allowed, presence and
   invitations limited to connections, branch shown); the student can change each before activating.
4. Opt-out from the page uses a confirmation dialog (the API's `DESACTIVER` token is sent by the page).
5. The selected display-name suggestion is « Prénom N. », never the full name.
6. Category chips wrap instead of scrolling horizontally on small screens.

### D.9 Proposed Phase 2 — Camarades page (not started)

1. `/app/camarades` (sidebar entry only when enabled): tabs Suggestions · Demandes · Camarades; discovery from
   `GET /api/social/discover` (cursor pagination, search), profile sheet from `GET /api/social/profiles/:username`.
2. Request lifecycle UI: send, cancel, accept, decline (silent), remove, with optimistic states and server reconciliation;
   reciprocal auto-accept; limits and cooldown messages.
3. Safety UI: block and report from every card/profile (reasons from `SOCIAL_POLICY.reportReasons`), admin moderation
   page using the existing `/api/admin/social/*` endpoints and audit log.
4. Approximate presence: coalesced ping only while Camarades/Code Pratique is visible, shown only to allowed connections.
5. Social notifications (request received/accepted) linking to the Camarades page, rendered with the shared avatar.
6. Optional: confusable-skeleton username uniqueness (new held migration) and the free-session discovery scope (D-2).
7. Staff pilot via `SOCIAL_PILOT_USER_IDS` on a non-public environment; then the legal review gate before any student.

---

## E. Migration promotion + Phase 2 Camarades (2026-11-29, local only)

Owner approval (2026-11-29): repository-level promotion of both social migrations; Phase 1C decisions D.8 approved;
look-alike username investigation; free-session-only discovery stays excluded; Phase 2A/2B/2C authorized locally.
Unchanged restrictions: no production database/R2/environment change, no commit/push/deploy, flags off by default,
`SOCIAL_PRODUCTION_ACK` not set, legal/safeguarding review remains the public release gate.

### E.1 Migration promotion

- `202611280001_admin_audit_log.sql` and `202611280002_student_social_core.sql` moved **unchanged** (SHA-256 identical
  before/after) from `database/pending-migrations/` to `database/migrations/`. They sort after every existing migration
  and depend only on `202611260003_user_account_deactivation.sql` (guarded, fails closed) and `notifications`.
- **Consequence:** `database/migrations/` is copied into the Docker image and applied by `scripts/migrate.js` before the
  app starts, so the **next deploy will create these empty tables** (plus `notifications.social_actor_id`). No flag is
  turned on by it. Nothing was applied to production.
- Tests updated to the promoted location: `student-social` now asserts both files are promoted together and sort last;
  the production-ledger rehearsal (`session-migration-compatibility`) treats them like the other files promoted after
  the 2026-11-26 snapshot and now expects them in the exact list applied by the next upgrade (true expectation, not
  weakened). Verified on PostgreSQL **18.6**: ledger rehearsal, runner, repeat run, all suites (E.6).
- New **held** migration `database/pending-migrations/202611290001_username_skeleton_unique.sql` (E.2) — not promoted.

### E.2 Username impersonation and Unicode look-alikes (investigation + implementation)

- **Usernames are ASCII-only** (`[a-z0-9._]`), so Unicode confusables (Cyrillic « а », Greek « ο », full-width forms,
  invisible characters) cannot enter them at all. The remaining risk is ASCII look-alikes: `0/o`, `1/l/i`, `3/e`, `4/a`,
  `5/s`, `7/t`, `8/b`, `rn/m`, `vv/w`, and separators (`amira.bs` vs `amira_bs` vs `amirabs`).
- **Implemented (no dependency):** a username skeleton (`usernameSkeleton` / identical SQL `usernameSkeletonSql` in
  `services/social/name-policy.js`). Activation, username changes and the availability check refuse a username whose
  skeleton belongs to another student (`409 USERNAME_SIMILAR`, « Ce pseudo ressemble trop à un pseudo existant. »);
  claims are serialized by an advisory lock on the skeleton, so it is race-safe today without any schema change.
- **Held migration 202611290001** adds a unique expression index on the same skeleton (defence in depth + indexed
  lookup). Implications: brief write lock on `student_profiles` while the index builds (small table); a guard stops the
  migration with a clear message if look-alike duplicates already exist (none can, while the application check runs);
  rollback = `DROP INDEX student_profiles_username_skeleton_key` (no data change). Recommended to promote together
  with the first production enablement.
- **Display names** (Latin/Arabic, not unique by design) keep the existing protections: NFKC normalization, invisible
  and bidi control characters refused, one script family per name (Latin+Arabic only pairing), staff/brand words
  (« Synta », « admin », « modérateur », « professeur », Arabic equivalents) refused after confusable folding.
- **Libraries considered:** UTS #39 confusable-skeleton packages exist on npm, but none is part of Node/ICU's public
  API, the maintained ones are large data tables, and they add nothing for ASCII-only usernames. Decision: no new
  dependency; revisit only if usernames ever accept non-ASCII characters.

### E.3 Avatar collection support (no assets generated or downloaded)

- Categories are **free, owner-defined** (no hard-coded list). The admin form accepts labels such as « Étudiants »,
  « Bugi », « Gaming », « Space Explorers », « Legendary », « Special Edition » and stores a stable identifier
  (`etudiants`, `space-explorers`, …); students see the humanized identifier (« Space explorers »). Accents are not
  kept in the stored identifier (schema CHECK); a display-label column would need a separate migration (proposed, E.8).
- **Category, rarity and availability are independent fields.** Students can select only `is_active AND availability =
  'free' AND image present`. Legendary / special-edition avatars are managed in admin with `availability =
  'unlockable'`: visible in administration, never selectable or listed for students (tested). No XP, unlocking,
  achievements or payments were implemented.

### E.4 Phase 2A/2B — `/app/camarades`

- Route `/app/camarades` (pages.js) and a sidebar entry exist **only** when the feature is enabled for the current
  student (flag + pilot list + student role + schema); otherwise the route is the regular 404 and nothing is rendered.
- Not opted in → the same optional onboarding as the profile page; after activation the page reloads into the full view.
- Tabs « Mes camarades », « Découvrir », « Reçues » (count badge), « Envoyées »; keyboard tablist; `?tab=` deep links.
- Discovery: only same-year students sharing a non-free course who allow discovery (free-session-only excluded);
  20 per page with « Voir plus » (keyset cursor, no totals, no unrestricted directory); search by name or `@pseudo`
  (2–30 characters, debounced, rate-limited).
- Cards and a profile sheet (bottom sheet on mobile) built with the shared avatar component: display name, `@pseudo`,
  school year (+ branch if allowed), approximate presence (« Actif récemment » / « Actif dans les dernières 24 h »,
  tooltip « Indication approximative, pas en temps réel ») only for connections who allow it.
- Workflow: send, accept, decline (silent), cancel, remove (confirmation), block (confirmation), report (reason,
  optional details ≤ 500, optional block). One request per student at a time; buttons disabled while it runs; the page
  renders the state returned by the server and, on any refusal (withdrawn/expired request, block, eligibility or
  restriction change), shows the server's message and reloads the affected lists. Restricted/hidden students see why.
- Loading skeletons, empty states with a next step, error + « Réessayer », toasts in a live region.
- Presence: one coalesced `POST /api/social/presence/ping` when the page becomes visible and every 4 minutes while it
  stays visible (server writes at most every 120 s). No WebSocket, Redis or polling of other students.
- Notifications: existing bell. Request → « Nouvelle demande de camarade » linking to `?tab=recues`; acceptance →
  `?tab=mes`; the classmate's avatar is shown while visible; accepting/declining/cancelling deletes the related request
  notification server-side and the page refreshes the unread count. Duplicate notifications are prevented server-side
  (one pending request notification per pair). Historical redaction rules unchanged.

### E.5 Phase 2C — Admin « Modération Camarades »

- `/admin/pages/moderation.html` + `/admin/js/moderation-admin.js`, dashboard entry shown only when the moderation API
  answers; page and script are 404 behind the admin guard while `SOCIAL_MODERATION_ENABLED` (defaults to
  `SOCIAL_ENABLED`) is off.
- Queue by status (Ouverts / En cours / Sanctionnés / Classés), reason filter, « Charger plus » pagination, report
  details (reason, details, date, reporter `@pseudo`, context), reported student's public identity, status and report
  count. Student panel: status, restriction end, counts (connections, reports received, blocked by), creation date.
- Actions: take charge, dismiss, restrict (24 h / 7 days / 30 days / until lifted), hide, reset name+avatar, restore
  (« Lever la restriction »); every sanction requires an explicit confirmation checkbox and an optional internal note.
  Each write is audited in the same transaction; the audit history is shown per student or globally.
- Server-side: every call passes `requireAdmin` with the **current** database role (demotion → 403 immediately, tested).
  The reported student only receives a neutral « Profil Camarades modifié » notice; reports are never exposed to
  students. No e-mail, phone, full name or payment data is part of any moderation response.
- Fix found by the new tests: the report queue cursor lost microseconds and ignored ties, so the next page could repeat
  a report. It is now an opaque keyset cursor on `(created_at, id)`.

### E.6 Tests and results (PostgreSQL 18.6 + Chrome)

`$env:BUGI_QA_POSTGRES_PORT='55434'; $env:TIMED_QA_CHROME='…\chrome.exe'; node --experimental-vm-modules --test --test-concurrency=1 <npm test list>`
(29 files; disposable PostgreSQL **18.6** cluster).

| Suite | Result |
|-------|--------|
| `tests/student-social.test.js` (backend, migrations, look-alikes, moderation queue) | **46/46** |
| `tests/camarades-browser.test.js` (new, Phase 2A/2B/2C in Chrome, 320–1440 px) | **18/18** |
| `tests/social-profile-browser.test.js` | **17/17** |
| `tests/avatar-admin-browser.test.js` | **8/8** |
| `session-migration-compatibility`, `production-readiness` (ledger rehearsal with promoted files) | all pass |
| Full list, run 1 | **282/282, 0 failed, 0 skipped** |
| Full list, run 2 | **282/282, 0 failed, 0 skipped** |
| Monitored: `free-session-funnel`, `videojs-mobile` | passed in both runs (no timeout observed this time) |

Regression coverage of existing areas is part of the same full list (authentication/session renewal, courses and lesson
player, offers/timed offers, wallet/payments, live sessions and recordings, Video.js mobile playback, notifications).

### E.7 Decisions taken without explicit approval (please confirm)

1. Look-alike protection by ASCII skeleton (application check now; unique index held as 202611290001).
2. Category labels are stored as identifiers; students see a humanized identifier (accents not preserved).
3. Admins see the reporter's `@pseudo` in the moderation queue (never their contact data); students never see reports.
4. Presence ping only from `/app/camarades`, every 4 minutes while visible (not site-wide).
5. Decline remains silent; the sender's « Envoyées » keeps showing the request until it expires (existing rule).
6. Removing a classmate and blocking require a confirmation; sending, accepting and declining do not.
7. Restriction durations offered: 24 h, 7 days, 30 days or until lifted manually.

### E.8 Proposed production rollout plan

1. Merge and deploy with every `SOCIAL_*` flag off → the two promoted migrations create empty tables; check the
   `[migrate] applied` lines and that existing pages/notifications behave as before.
2. Run the isolated R2 plan (§D.5) on a dedicated test bucket; then upload the official avatar collection with
   `SOCIAL_AVATAR_ADMIN_ENABLED=true` (production R2 only after that check).
3. Decide on the held look-alike index (202611290001) and, optionally, a category display-label migration.
4. Staff pilot on a non-public environment: `SOCIAL_ENABLED=true` + `SOCIAL_PILOT_USER_IDS` (staff test accounts only).
5. Legal/safeguarding review (D-5), guardian notice if required, privacy notice update.
6. Only then `SOCIAL_PRODUCTION_ACK=legal-review-complete` with a small student pilot list, moderation staffed,
   monitoring of reports/rate-limit counters; widen gradually; instant rollback = flags off (data kept).

### E.9 Proposed next phase — Code Pratique Together (not started)

- Activity invitations table (`activity_invitations`, §7) and typed handler registry: invite an **accepted, currently
  eligible** classmate into a private session; re-check eligibility and blocks at accept time; expiring invitations;
  notifications through the existing bell (`social_invite`).
- Private collaborative Python rooms (2–4 students) reusing the browser Python runtime (Skulpt/Pyodide): shared code via
  a CRDT (Yjs) with a self-hosted relay (Hocuspocus) on existing infrastructure, room access checked by JWT + invitation;
  execution stays in each student's browser (no server-side Python).
- Moderation hooks (report from a room, room audit), teacher visibility rules, retention, and load tests before any
  enablement. Requires owner approval of the infrastructure choice (Yjs/Hocuspocus process) and cost check.
