## Teachers — migration 202612260002 (approved 2026-12-26)

`202612280002_staff_members.sql` (approved 2026-12-28): `staff_members` = PK `user_id` → users CASCADE, `job` (permissions in `services/staff.js`), `classes` TEXT[] (empty = every class), `created_by` → users SET NULL, `created_at`. An employee is a `users` row with `role = 'staff'`. Also adds `student_call_notes.result` (interested/callback/no_answer/not_interested, NULL = plain note), `callback_on` DATE, and an index on (`author_id`, `created_at`).

`202612280001_offer_renewal_reminders.sql` (`database/migrations/`): `offer_renewal_reminders` = PK (`grant_id` → offer_access_grants CASCADE, `stage` in soon/ended/last_day), `created_at`, `emailed_at`. One row per reminder step already created. Approved by the owner 2026-12-28, applied by the next deploy.

`202612260002_teacher_courses.sql` (`database/migrations/`): `teacher_courses` = PK (`teacher_id` → users CASCADE, `course_id` → courses CASCADE), `assigned_by` → users SET NULL, `created_at`; index on `course_id`. A teacher is a `users` row with `role = 'teacher'` (`users.role` is free text: no change to that table).

`202612260003_free_session_teacher.sql` (approved 2026-12-26): `free_sessions.teacher_id` UUID NULL → users SET NULL. Optional teacher of a free session; they see and host every date of it. NULL = no teacher (every existing row).

## New Year gift — migration 202612260001 (approved 2026-12-26)

`202612260001_new_year_gift.sql` (`database/migrations/`):

- `new_year_gift_settings`: one row (`singleton` PK), `enabled` (default false), `starts_on`, `ends_on`, `contents` JSONB `{class: {free|paid: {xp, message}}}`, `updated_by` → users SET NULL, `updated_at`.
- `new_year_gift_openings`: PK (`user_id` → users CASCADE, `season`), `class`, `paying`, `seen_at`, `opened_at` (NULL = not opened), `xp`.
- `xp_ledger.kind` adds `'gift'`; `xp_ledger_admin_shape` lets it skip the admin fields; `xp_ledger_gift_shape`: amount > 0, no event, reversal or admin, `rule_event_type = dedupe_key = 'gift.new_year_<year>'`.
- The badge is a `user_achievements` row, key `new_year_<year>`.

## Faculty course targeting

202612210002_faculty_course_audiences.sql widens courses_audience_type_check to include faculty. course_faculty_programs(course_id UUID REFERENCES courses ON DELETE CASCADE, program_code TEXT REFERENCES faculty_programs(code)) has a composite primary key. The admin editor saves one or more exact choices for a faculty course in the existing transaction. No backfill. Depends on 202612030001 and 202612210001.

## Faculty offer targeting

No DDL. For faculty offers, offers.target_classes contains only "faculty" and offers.target_branches stores one or more "licence:<faculty_programs.code>" keys. Codes must remain stable. Retire a choice using active=false. The marker also prevents a legacy lycée matcher from interpreting this audience as unrestricted.

## Faculté registration

202612210001_faculty_programs.sql adds faculty_programs(code text PK, category text, degree text, track text DEFAULT '', active boolean DEFAULT true). Degree and track jointly identify a choice. users.faculty_program_code is a nullable text FK to code. NULL preserves all previous profiles. Faculty accounts use other/other for legacy class and branch. Retire catalog entries with active=false to preserve history.

## Free session visibility

202612200001_free_session_pause.sql adds live_sessions.free_session_paused boolean NOT NULL DEFAULT false. Only campaign occurrences can be paused. The publication pointer, Zoom details and reservations remain intact.

## Dashboard appearance

202612190001_dashboard_theme.sql adds platform_settings.active_theme (default, winter, ramadan). The previous winter flag initializes the choice and is mirrored for rollback.

202612180003_winter_theme.sql adds a singleton platform_settings row (singleton boolean primary key constrained true, winter_theme_enabled boolean NOT NULL DEFAULT false). No student rows change.

## Short replay links

Proposed additive migration 202612180002_replay_links.sql. replay_links(slug text primary key, session_id uuid references live_sessions on delete set null, revision bigint identity unique). Highest revision is canonical. Older rows reserve previous links. No media or user data. A trigger assigns a default on free publication.

### PROMOTED 2026-12-09 — launch XP economy, 202612100001 — approved, not yet applied in production

Owner-approved promotion after confirming in production: `202612090001` applied, no `202612100001` row in `schema_migrations`, `xp_levels` = 100 rows (1…100), and a fresh backup. Moved unchanged; never edit it now. The next deploy applies it before the app starts.

File: `database/migrations/202612100001_xp_economy_launch.sql` (sha256 `b29ca4716aa3f567ea3ca60bd87ce44deb03a502ad16ef4f752f2f7c894d471a`, CRLF normalised as in `scripts/migrate.js`; corrected 2026-12-09, previously `986d8cb6…1762`, which the runner refused and was never applied). It contains no statement refused by the runner's destructive-statement guard. It requires `202612070001` and `202612090001` (fails closed), runs in one transaction and can be re-run with no effect. No new table or column.

| Object | Change |
|---|---|
| `xp_ledger` | `kind` adds `'bonus'`. `xp_ledger_admin_shape` lets 'award' and 'bonus' rows skip the admin fields. New `xp_ledger_bonus_shape`: amount > 0, no event, no reversal_of, no admin, `rule_event_type = 'discovery.<key>'` and `dedupe_key = 'discovery:<key>'`, so the existing UNIQUE (user_id, dedupe_key) allows one row per student and bonus |
| `xp_settings` | New `discovery_bonuses` = {first_practice 20, first_video 15, first_quiz 15, daily_quiz 30, lifetime_max 80}. The code grants no bonus while it is absent |
| `xp_levels` | Updated in place, without deleting rows, to (L − 1) × (L + 23) (L100 = 12 177). Two stages keep the UNIQUE threshold collision-free: levels > 1 are first shifted by +1 000 000 000, then given their final value. Missing levels up to 100 are added. |
| `xp_ranks` | `first_level` = 1, 8, 16, 25, 35, 46, 56, 67, 79, 92 (keys and labels unchanged) |
| Data | Bonus rows credited from non-reversed awards and « Sans faute » (`computation.history = true`), added to `user_xp_totals.total`. `celebrated_level` is raised to each student's recalculated level. Counters, events and learning days are untouched |

### HELD 2026-12-09 — achievements and learning streak (Phase 3D), 202612090001 — local only

File: `database/pending-migrations/202612090001_learning_achievements_streaks.sql` (sha256 `8b958f1ff76229098c469a3f4878cbbb65bd4ff378417e1b9f87b34fba23f6ae`). Not promoted; promotion needs owner approval. Additive only: 3 new tables and 1 partial index. No existing table, column or row changes, and there is no backfill in SQL: the application reconciles each student's history once (`services/learning/achievements.js`, `RECONCILE_VERSION`). It requires `learning_events` and `user_xp_totals` (fails closed without them). It can be re-run (`IF NOT EXISTS`). Until it is applied, the code detects the tables are missing and shows nothing.

| Table | Purpose / key constraints |
|---|---|
| `learning_days` | `(user_id, day)` PK; `user_id` → users CASCADE. One row per Africa/Tunis date with qualifying learning (server-graded success, passed mini-défi, verified video lesson, completed Quiz du jour). Never login, visits or browser-checked code |
| `user_achievements` | `(user_id, achievement_key)` PK (idempotent, concurrency-safe award); `verification` 'server' or 'browser' (personal milestone); `earned_at`; `seen_at` NULL = still to celebrate (reconciled history is stored as seen). Partial index on unseen rows |
| `learning_progress_state` | `user_id` PK; `reconciled_version` (which one-time history reconciliation has run) |

### PROMOTED 2026-12-08 — learning XP (Phase 2), 202612070001 — approved, not yet applied in production

File: `database/migrations/202612070001_learning_xp.sql` (sha256 `b82b6f6786a052cb5aaf87fba68b15bb35a14e27bd6844c9d7d5ed6244382d7b`; seed values from the owner's 2026-12-07 review: curve and Arabic labels). The owner authorized the promotion on 2026-12-08 after confirming `202612060003_learning_core.sql` in production `schema_migrations`. It was moved unchanged; never edit it now. The next deploy applies it before the app starts; `tests/learning-xp.test.js` asserts the checksum. It is additive only: 9 new tables, their indexes, 2 triggers and seed rows. No existing table, column or row changes, and no CHECK swap on `learning_events`. It requires `learning_events` and `lessons` (202612060003). It can be re-run (`IF NOT EXISTS`, `ON CONFLICT DO NOTHING`). It was rehearsed on a disposable Phase 1 staging copy: only `schema_migrations` changed among existing tables, and a second run was a no-op.

| Table | Purpose / key constraints |
|---|---|
| `xp_settings` | `key` PK, `value` JSONB. Seeds: `global_daily_cap` 150, `timezone` "Africa/Tunis", `lesson_quiz_pass` {numerator 2, denominator 3} |
| `xp_rules` | `event_type` PK, `label_fr`, `amount`, `amount_by_difficulty` JSONB, `daily_cap`, `active`, `revision`. Seeds: `activity.solved` 10 (1–2: 5, 3: 10, 4–5: 20; cap 100), `lesson.completed` 10 (cap 60), `quiz.passed` 15 (cap 60), `activity.practiced` 5 (cap 20, inactive), `challenge.completed` 25 and `weekly.completed` 60 (inactive, future) |
| `xp_levels` | `level` PK, `threshold` UNIQUE; level 1 = 0. 100 rows seeded from the owner's curve `25·n + 2·n·(n−1)`: L11 = 430, L91 = 18 270, L100 = 21 879 |
| `xp_ranks` | `position` PK, `key` UNIQUE, `first_level` UNIQUE, `labels` JSONB (`fr` required, `en`, `ar`). 10 rows seeded |
| `xp_ledger` | append-only identity id; `user_id` → users CASCADE. `kind` is award, adjustment or reversal, with sign CHECKs. `event_id` → learning_events (unique when set). `reversal_of` → self (unique). Also `rule_event_type`, `rule_revision`, `computation` JSONB, `reason` (10–300 characters for admin rows), `created_by` → users, `dedupe_key` UNIQUE per user. Trigger `xp_ledger_guard`: no UPDATE; DELETE only when the user row is gone (account deletion cascade) |
| `user_xp_totals` | cache: `user_id` PK, `total` ≥ 0, `celebrated_level` (last level-up the student has seen) |
| `xp_period_counters` | cache: (`user_id`, `scope` global or rule:<event>, `period_key` date in the XP timezone) → `amount` |
| `lesson_quiz_attempts` | server-graded mini-défi: snapshot `questions`, `quiz_hash`, `answers` object, `total`, `correct_count`, `passed`, `started_at`, `deadline_at`, `finished_at`. One open attempt per (user, lesson). Trigger `lesson_quiz_attempts_guard`: finished rows, identity and recorded answers are immutable |
| `lesson_watch_coverage` | video evidence: (`user_id`, `lesson_id`) PK, `duration_seconds`, `buckets` BIT(100), `accepted_seconds`, `last_save_at`, `completed_event_id` |

Rollback: turn the four flags off (data is kept). Drop the tables only on disposable databases or with explicit owner approval, a `pg_dump` backup and a dependency check.

### PROMOTED 2026-12-07 — learning engine core, 202612060003 (applied by the next deploy)

File: `database/migrations/202612060003_learning_core.sql` (written 2026-12-06, promoted unchanged with owner approval; checksum c30fbedd…). Never edit it. Additive only: 14 new tables, their indexes and triggers; no existing table, column or row changes. Requires `course_categories` (202612030001). Full design and rationale: `docs/LEARNING_ENGINE_PHASE0.md` Part II §II.6. Re-runnable (`IF NOT EXISTS`, guarded `DO` blocks); verified on PostgreSQL 18 after today's inventory by `tests/learning-engine.test.js`.

| Table | Purpose / key constraints |
|---|---|
| `learning_programmes` | `slug` unique, `kind` academic/independent, `subject_category_id` → course_categories, `content_locale`, `status` draft/published/archived, `sort_order` |
| `learning_programme_levels` | programme-specific levels (`code`, `label`); unique (programme_id, code) and (id, programme_id) for composite FKs |
| `learning_programme_audiences` | academic audience (class, branch NULL = all sections); same vocabulary as `course_audiences` |
| `learning_programme_memberships` | PK (user_id, programme_id), `status` active/left, `level_id` composite FK to the programme's own levels, `left_at` iff left. Not an enrollment |
| `learning_competencies` | shared: `slug` unique, `label`, `subject_category_id`, `parent_id` (one grouping level, enforced in code), `status` |
| `learning_programme_competencies` | competency ↔ programme |
| `learning_activities` | identity + listing data + editable `draft` (JSONB ≤ 64 KB): `external_id` unique, `type` (9 values; `code_challenge` becomes the 10th with the HELD migration `database/pending-migrations/202612080001_learning_code_challenge.sql`, which only replaces this CHECK), `content_locale`, `programming_language`, `difficulty` 1–5, `estimated_seconds`, `audience_type` general/academic, `access_level` free/premium, `status`, `current_version_id` (deferrable composite FK to its own version), `content_hash` |
| `learning_activity_versions` | immutable published content (trigger `learning_activity_versions_immutable`): `version` unique per activity, `type`, `schema_version`, `title`, `content`, `solution`, `evaluation`, `content_hash` |
| `learning_activity_audiences` / `_competencies` (weight 1–3) / `_programmes` (composite level FK, `sort_order`) / `_courses` | associations (not versioned, audited) |
| `learning_attempts` | every submission: composite FK (version, activity), `context_type` (Phase 1 writes `practice` only) + `context_id`, `attempt_kind` first/retry/revision, `revealed_before`, `status` started/submitted/abandoned, `response` ≤ 16 KB, `score`, `max_score`, `is_correct`, `verification`; one open attempt per (user, activity, context) (partial unique index); trigger `learning_attempts_guard` (closed attempts and identity immutable) |
| `learning_events` | verified events: `event_type` CHECK list, `source_type`/`source_id`, `dedupe_key` UNIQUE per user, `verification`, `attempt_id`, `metadata` ≤ 2 KB; immutable |

Rollback: turn the flags off (data kept). `DROP` only on disposable databases or with explicit owner approval, a `pg_dump` backup and a dependency check.

### PROMOTED 2026-12-03 — personalized course catalogue (« Public cible »), 202612030001

File: `database/migrations/202612030001_course_catalog_audiences.sql` — owner-approved and moved unchanged from `database/pending-migrations/` on 2026-12-03; applied by the next deploy. Do not edit it from now on. Additive only: no UPDATE/INSERT/DELETE of existing rows; every existing course stays unclassified (`audience_type IS NULL`) and keeps today's offer-based visibility. The code detects the tables at runtime (`courseCatalogReady`), so it can be deployed before the migration.

`courses.audience_type` TEXT NULL, CHECK (`courses_audience_type_check`) IN (`academic`, `general`). NULL = to classify (admin « Public cible à classer »).

`course_categories` (academic subjects and training categories, admin-managed):

| Column | Type | Notes |
|--------|------|-------|
| `id` | UUID PK | `gen_random_uuid()` |
| `kind` | TEXT NOT NULL | CHECK `subject` (Algorithmique, STI…) or `training` (Marketing, UI/UX…) |
| `label` | TEXT NOT NULL | trimmed, 1–60 chars; unique per kind, case-insensitive (`course_categories_kind_label_key (kind, lower(label))`) |
| `sort_order` | INTEGER NOT NULL | default 0 (API appends +10) |
| `created_at` | TIMESTAMPTZ | |

UNIQUE `(id, kind)` = target of the composite FK below.

`course_category_links` (subject of an academic course, categories of a general training):

| Column | Type | Notes |
|--------|------|-------|
| `course_id` | UUID NOT NULL | → `courses(id)` ON DELETE CASCADE |
| `category_id` | UUID NOT NULL | with `kind` → `course_categories(id, kind)` ON DELETE RESTRICT (a used category cannot be deleted; a training category cannot be linked as a subject) |
| `kind` | TEXT NOT NULL | copy of the category kind |

PK `(course_id, category_id)`; partial unique `course_category_links_one_subject (course_id) WHERE kind='subject'` (one subject per course); index on `category_id`.

`course_audiences` (school levels of an academic course; one course, several levels — no duplicated course rows):

| Column | Type | Notes |
|--------|------|-------|
| `course_id` | UUID NOT NULL | → `courses(id)` ON DELETE CASCADE |
| `class` | TEXT NOT NULL | CHECK `1ere`, `2eme`, `3eme`, `bac` (same vocabulary as `users.class`, « Autre » excluded) |
| `branch` | TEXT NULL | CHECK the six `users.branch` sections; NULL = every section of that year; must be NULL for `1ere` |

Unique `course_audiences_unique (course_id, class, COALESCE(branch,''))`; index `(class, branch)`.

`course_subject_levels` (school levels a matière is taught in — admin « Matières & formations » page):

| Column | Type | Notes |
|--------|------|-------|
| `category_id` | UUID NOT NULL | with `kind` → `course_categories(id, kind)` ON DELETE CASCADE |
| `kind` | TEXT NOT NULL | default/CHECK `subject` (training categories have no levels) |
| `class` | TEXT NOT NULL | CHECK `1ere`, `2eme`, `3eme`, `bac` |
| `branch` | TEXT NULL | six sections; NULL = every section; must be NULL for `1ere` |

Unique `course_subject_levels_unique (category_id, class, COALESCE(branch,''))`. No row = the matière fits every level. A school course may only use a matière whose levels cover all its levels (checked by `POST /api/admin/courses`); changing a matière's levels never modifies existing courses.

Consistency between `audience_type` and the rows (academic ⇒ ≥ 1 level + 1 subject taught at those levels; general ⇒ ≥ 1 training category; unclassified ⇒ none) is enforced by `POST /api/admin/courses` in one transaction. Rollback while nothing is classified: `DROP TABLE course_subject_levels; DROP TABLE course_audiences; DROP TABLE course_category_links; DROP TABLE course_categories; ALTER TABLE courses DROP COLUMN audience_type;`. Legacy `courses.category` and `courses.level` (difficulty) are kept unchanged; the admin hides the old « Catégorie » field once the migration is applied.

### PROMOTED 2026-11-30 (owner request) — class/branch change requests (202611300002) and student last activity (202611300003)

Both in `database/migrations/`, applied automatically at the next deploy. Additive; validated only on disposable PostgreSQL 18.6.

`academic_change_requests` (202611300002):

| Column | Type | Notes |
|--------|------|-------|
| `id` | UUID PK | `gen_random_uuid()` |
| `user_id` | UUID NOT NULL | → `users(id)` ON DELETE CASCADE |
| `current_class` / `current_branch` | TEXT | Snapshot of the account when the request was sent |
| `requested_class` | TEXT | Required for lycée. Promoted 202612220001 allows NULL only for licence requests with no requested branch. |
| `current_faculty_program_code` / `requested_faculty_program_code` | TEXT | Promoted 202612220001, FK faculty_programs(code). Both required and distinct for licence changes, both NULL for lycée requests. |
| `requested_branch` | TEXT | CHECK in `lettres`, `mathematiques`, `informatique`, `sciences`, `technique`, `economie`; NULL exactly when `requested_class = '1ere'` |
| `message` | TEXT | ≤ 500 chars (student's optional message) |
| `status` | TEXT NOT NULL | `pending` (default), `approved`, `rejected`, `cancelled` |
| `admin_note` | TEXT | ≤ 500 chars; shown to the student on rejection |
| `reviewed_by` | UUID | → `users(id)` ON DELETE SET NULL; NULL for pending/cancelled |
| `created_at` / `resolved_at` | TIMESTAMPTZ | `resolved_at` NULL exactly while pending |

Indexes: unique partial `academic_change_requests_one_pending (user_id) WHERE status='pending'`; `(status, created_at, id)`; `(user_id, created_at DESC)`. Rollback: `DROP TABLE academic_change_requests;`.

`users.last_active_at` TIMESTAMPTZ NULL (202611300003) + partial index `idx_users_last_active (last_active_at DESC NULLS LAST) WHERE role='user'`. Written by the auth middleware for students at most every 5 minutes; read only by admin endpoints (through `to_jsonb`, so the code runs before the migration). One-time backfill in the migration from existing activity (latest of: refresh_tokens created/used, lesson_progress.updated_at, enrollments.last_accessed, student Bugi messages, student_presence, deposit transactions; missing tables skipped). The admin list shows `GREATEST(last_active_at, created_at)` (sign-up counts as the first visit). Rollback: `ALTER TABLE users DROP COLUMN last_active_at;`.

### HELD — proposal 2026-12-06: welcome sheet closed per account, 202612060002

`database/pending-migrations/202612060002_welcome_dismissed.sql` adds nullable `users.welcome_dismissed_at TIMESTAMPTZ`. It is additive: no existing row changes. It would let the « Bienvenue » sheet stay closed on every device once a student closes it. Today that is remembered per browser, and `lesson_progress` ends the sheet everywhere. It needs owner approval, is not applied anywhere, and no code reads it yet.

### 2026-12-06 (owner request) — live attendance and replay views, 202612060001

`live_session_activity`:
- Columns: `user_id` UUID FK users ON DELETE CASCADE; `live_session_id` UUID FK live_sessions ON DELETE CASCADE; `kind` TEXT CHECK in ('join','replay'); `first_at` / `last_at` TIMESTAMPTZ default NOW(); `open_count` INTEGER ≥ 1, default 1.
- Primary key `(user_id, live_session_id, kind)`; index `(live_session_id, kind)`.
- Written fire-and-forget by `services/live-attendance.js`: `join` from the `/api/live/:id/join` redirect, `replay` from `POST /api/live/:id/replay-view`. Repeat opens within 5 minutes are ignored.
- Read only by the admin « Activité de l'étudiant » endpoint. The applied_at value for this file in `schema_migrations` marks when tracking started.
- Rollback: `DROP TABLE live_session_activity;`.

### PROMOTED 2026-11-30 (owner approval) — personal student avatar, 202611300001

`database/migrations/202611300001_student_avatar_choices.sql` (applied automatically at the next deploy) adds one table, used by `SOCIAL_AVATARS_ENABLED` (private avatar without Camarades):

| Column | Type | Notes |
|--------|------|-------|
| `user_id` | UUID PK | → `users(id)` ON DELETE CASCADE |
| `avatar_id` | UUID NOT NULL | → `avatar_catalog(id)` ON DELETE RESTRICT (admin delete refuses avatars in use) |
| `updated_at` | TIMESTAMPTZ | default `now()` |

Index `idx_student_avatar_choices_avatar (avatar_id)`. One row per student who picked an avatar; no row = initials. Read only by the student (`/api/avatars`) and by admins as a usage count. Independent of `student_profiles.avatar_id` (Camarades). Requires `avatar_catalog` (202611280002). Rollback: `DROP TABLE student_avatar_choices;`. Validated only in disposable PostgreSQL 18.6 tests.

> Note (2026-11-30): the Code Pratique Ensemble migration below was later promoted to `database/migrations/` (see CHANGELOG 2026-11-29).

### Code Pratique Ensemble schema (pending review)

202611290002_practice_ensemble.sql is in database/pending-migrations. It proposes practice_rooms, practice_room_members, practice_room_invitations, practice_personal_copies, ensemble_room_state and ensemble_room_updates. The current room UUID links durable binary state to the room, and the bounded update log cascades from that state. It was applied only in disposable PostgreSQL 18.6 tests. See CODE_PRATIQUE_PHASE4C.md.

### PROMOTED 2026-11-29 — student social schema

`202611280001_admin_audit_log.sql` and `202611280002_student_social_core.sql` are now in `database/migrations/` (unchanged; verified on PostgreSQL 17.6 and 18.6). They are applied automatically by the next deploy. Also promoted locally: `202611290001_username_skeleton_unique.sql` — unique expression index `student_profiles_username_skeleton_key` on the look-alike skeleton of `student_profiles.username` (guarded against existing duplicates; rollback = drop index).

### HELD — verified on PostgreSQL 18.6 (2026-11-29)

`202611280001_admin_audit_log.sql` and `202611280002_student_social_core.sql` unchanged; verified on disposable PostgreSQL 17.6 and 18.6 (runner, ordering, idempotent re-run, existing data). Still not applied to any production database; promotion awaits owner approval.

### HELD (revised 2026-11-28, still not applied anywhere but disposable databases)

`202611280002_student_social_core.sql`: `avatar_catalog.storage_key` is now `social-avatars/<slug>/<sha256>.<ext>` with new `image_sha256` (all-or-nothing image columns); JSON size CHECKs use `octet_length(x::text)` (also in `202611280001_admin_audit_log.sql`). Verified on PostgreSQL 17.6 only; 18.6 pending.

### HELD — student social core and admin audit log, 2026-11-28

Files: `database/pending-migrations/202611280001_admin_audit_log.sql` (admin_audit_log) and `202611280002_student_social_core.sql` (avatar_catalog, student_profiles, student_connections, student_blocks, student_presence, student_reports, rate_limit_counters, nullable notifications.social_actor_id). Additive; no backfill; fails closed without users.deactivated_at. Applied only to a disposable PostgreSQL 17.6 through the real runner (repeat = no-op). NOT promoted; production application requires owner approval. Column-level details: STUDENT_SOCIAL_ARCHITECTURE_PLAN.md §B.3.

### Free-session activation migrations promoted —26 November2026

Owner authorized deployment. 202611250004_free_session_funnel.sql and202611260005_free_campaign_public_occurrence.sql are in database/migrations unchanged. Ordered runner applies guest-attempt/reservation schema before public-occurrence/section-subset columns. Actual production application must be verified after deployment; no automatic publication or historical reservation movement. Earlier pending/local-only notes are superseded.

### APPROVED LOCAL / HELD — public occurrence and section subsets, 2026-11-26

Exact file: database/pending-migrations/202611260005_free_campaign_public_occurrence.sql. Local/disposable approval received; not promoted or production-applied. Depends on held250004 guest-attempt/reservation schema (explicit fail-closed guard), campaign schema and reviewed compatibility repair. Adds free_sessions.published_occurrence_id UUID NULL, target_branches TEXT[] NULL, unique live_sessions(free_session_id,id), composite FK (campaign id,published occurrence) to that key. CHECK validates one-dimensional nonempty allowed-vocabulary subset, no null entries and no conflicting scalar target_branch. Existing scalar/Toutes behavior retained. NULL publishes nothing; no historical row backfill/reservation movement. Local runner concurrency/repeat/failure tests preserve the supplied20 hashes. Earlier PROPOSED notes below are historical.

# DATABASE_SCHEMA.md — Synta Academy

> **Last audited:** 2026-11-05  
> **Source of truth:** `database/schema_postgres.sql` + versioned files in `database/migrations/`
> **Active database:** PostgreSQL (self-hosted via Coolify)

> [!IMPORTANT]
> This document describes the schema as defined in migration files. The **actual live database state may differ** because some columns are added at runtime via `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` in route files. Always verify against the live DB before making schema changes.

---

## 1. Schema Overview

```mermaid
erDiagram
    users ||--o{ enrollments : "has"
    users ||--o{ purchases : "has"
    users ||--o{ payments : "has"
    users ||--o{ transactions : "has"
    users ||--o{ lesson_progress : "tracks"
    users ||--o{ quiz_responses : "submits"
    users ||--o{ user_weak_topics : "has"
    users ||--o{ session_registrations : "linked to"
    users ||--o{ notifications : "receives"
    users ||--o{ lesson_feedback : "submits"
    users ||--o{ refresh_tokens : "signs in with"

    courses ||--o{ course_modules : "organizes"
    modules ||--o{ course_modules : "reused by"
    courses ||--o{ enrollments : "in"
    courses ||--o{ purchases : "purchased as"
    courses ||--o{ live_sessions : "has"
    courses }o--o{ offers : "bundled in"

    modules ||--o{ lessons : "contains"
    lessons ||--o{ lesson_progress : "tracked by"
    lessons ||--o{ learning_resources : "has practice files"
    live_sessions ||--o{ learning_resources : "has practice files"
    live_sessions ||--o{ zoom_recording_imports : "replay segments"
    lessons ||--o{ quiz_responses : "answered in"
    lessons ||--o{ lesson_feedback : "rated by"

    offers ||--o{ enrollments : "grants"
    offers ||--o{ payments : "paid via"
    offers ||--o{ live_sessions : "linked to"

    session_registrations ||--o{ session_submissions : "answers"
    session_questions ||--o{ session_submissions : "answered in"
```

---

## 2. Tables — Detailed Reference

### 2.1 `users`

**Purpose:** Central identity table. Stores all user accounts (students and admins).

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | UUID | PK, DEFAULT gen_random_uuid() | |
| `email` | TEXT | UNIQUE NOT NULL | Lowercased on insert |
| `password_hash` | TEXT | NULLABLE | NULL for Google-only accounts |
| `name` | TEXT | NOT NULL | Display name |
| `phone` | TEXT | NULLABLE | Tunisian phone number |
| `role` | TEXT | NOT NULL DEFAULT 'user' | `'user'` or `'admin'` |
| `balance` | NUMERIC(10,2) | NOT NULL DEFAULT 0 | Internal wallet balance (TND) |
| `class` | TEXT | NULLABLE | Academic level: `1ere`, `2eme`, `3eme`, `bac`, `other` |
| `branch` | TEXT | NULLABLE | Academic branch: `informatique`, `mathematiques`, `sciences`, `technique`, `lettres`, `economie`, `other` |
| `created_at` | TIMESTAMPTZ | NOT NULL DEFAULT NOW() | |

| `updated_at` | TIMESTAMPTZ | NOT NULL DEFAULT NOW() | |
| `google_id` | TEXT | UNIQUE, NULLABLE | Added by `add_google_auth.sql` |
| `email_verified` | BOOLEAN | NOT NULL DEFAULT false | Added by `add_email_verification.sql` |
| `verification_token` | TEXT | NULLABLE | 64-char hex, 24h expiry |
| `token_expires_at` | TIMESTAMPTZ | NULLABLE | Expiry for verification token |
| `debt` | NUMERIC(10,2) | DEFAULT 0, NULLABLE | Added at runtime in `admin-api.js` via ALTER TABLE |

**Indexes:**
- `idx_users_google_id` on `google_id` WHERE NOT NULL
- `idx_users_verification_token` on `verification_token` WHERE NOT NULL
- `idx_users_role` on `role` (from `add_admin_role.sql`, references old `public."Users"` table — may not be active)

> [!WARNING]
> The `debt` column is added at runtime by `ensureUsersSchema()` in `admin-api.js`, not in the base schema. This is an anti-pattern — the column may not exist until the first admin API call.

---

### 2.2 `courses`

**Purpose:** Learning content catalog. Each course contains modules → lessons.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | UUID | PK, DEFAULT gen_random_uuid() | |
| `title` | TEXT | NOT NULL | |
| `description` | TEXT | NULLABLE | |
| `category` | TEXT | NULLABLE | e.g., `bac-info`, `bac-math`, `web-dev` |
| `level` | TEXT | NULLABLE | `beginner`, `intermediate`, `advanced` |
| `price` | NUMERIC(10,2) | NOT NULL DEFAULT 0 | Individual course price (TND) |
| `is_free` | BOOLEAN | NOT NULL DEFAULT false | Marks free courses |
| `is_published` | BOOLEAN | NOT NULL DEFAULT false | Public visibility |
| `thumbnail_url` | TEXT | NULLABLE | Full URL or R2 key |
| `thumbnail_key` | TEXT | NULLABLE | R2 object key for thumbnail |
| `created_at` | TIMESTAMPTZ | NOT NULL DEFAULT NOW() | |
| `updated_at` | TIMESTAMPTZ | NOT NULL DEFAULT NOW() | |

> [!NOTE]
> `thumbnail_url` and `thumbnail_key` overlap — some older code stores full URLs, newer code stores R2 keys. Both fields exist to handle the transition.

---

### 2.3 `modules`

**Purpose:** Reusable educational chapters (for example, Variables or Arrays). Lessons belong to a module; course placement and ordering are represented by `course_modules`.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | UUID | PK, DEFAULT gen_random_uuid() | |
| `course_id` | UUID | NOT NULL REFERENCES courses(id) ON DELETE CASCADE | Legacy single-course link, retained during transition |
| `title` | TEXT | NOT NULL | |
| `description` | TEXT | NULLABLE | |
| `order_index` | INTEGER | NOT NULL DEFAULT 0 | Legacy order, copied to `course_modules` during migration |
| `created_at` | TIMESTAMPTZ | NOT NULL DEFAULT NOW() | |

---

### 2.3a `course_modules` (new)

**Purpose:** Maps reusable modules into one or more courses, with a separate display order per course. Migration `202611050002_create_course_modules.sql` backfills the existing `modules.course_id/order_index` values. Legacy columns remain for compatibility and are not authoritative for new course lookups.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `course_id` | UUID | NOT NULL REFERENCES courses(id) ON DELETE CASCADE | Course using the module |
| `module_id` | UUID | NOT NULL REFERENCES modules(id) ON DELETE CASCADE | Shared educational module |
| `order_index` | INTEGER | NOT NULL DEFAULT 0 | Position within this course |
| `created_at` | TIMESTAMPTZ | NOT NULL DEFAULT NOW() | |
| PRIMARY KEY | | (`course_id`, `module_id`) | Prevents duplicate placement |

Indexes: `idx_course_modules_module`; `idx_course_modules_course_order`.

### `schema_migrations`

Created automatically by the deployment runner. Tracks each applied migration filename and SHA-256 checksum; do not edit a migration after it has been applied.

---

### 2.4 `lessons`

**Purpose:** Individual learning units within a module. Supports video, PDF, and quiz types.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | UUID | PK, DEFAULT gen_random_uuid() | |
| `module_id` | UUID | NOT NULL REFERENCES modules(id) ON DELETE CASCADE | |
| `title` | TEXT | NOT NULL | |
| `description` | TEXT | NULLABLE | |
| `type` | TEXT | NULLABLE | `'video'`, `'pdf'`, `'quiz'` |
| `content` | JSONB | NOT NULL DEFAULT `{}` | Added by `202611050003_add_lesson_quiz_content.sql`; interactive quiz payload `{version: 1, questions: [...]}` |
| `video_key` | TEXT | NULLABLE | R2 object key OR full URL |
| `pdf_key` | TEXT | NULLABLE | R2 object key OR full URL |
| `duration` | INTEGER | NULLABLE | Video duration in seconds |
| `order_index` | INTEGER | NOT NULL DEFAULT 0 | Display order |
| `is_preview` | BOOLEAN | NOT NULL DEFAULT false | Free preview — bypasses enrollment check |
| `created_at` | TIMESTAMPTZ | NOT NULL DEFAULT NOW() | |

Admin lesson PDF/Word uploads use `pdf_key` for the private R2 object key. The student course-resource endpoint returns short-lived signed download URLs only after checking course enrollment.

### 2.4a `learning_resources`

**Purpose:** Multiple private practice-file attachments for a lesson or live session. Files live in R2; the database stores metadata and the object key. Migration: `202611050004_create_learning_resources.sql`.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | UUID | PK, DEFAULT gen_random_uuid() | |
| `lesson_id` | UUID | NULLABLE REFERENCES lessons(id) ON DELETE CASCADE | Exactly one of lesson/session owner is set |
| `live_session_id` | UUID | NULLABLE REFERENCES live_sessions(id) ON DELETE CASCADE | Exactly one of lesson/session owner is set |
| `title` | TEXT | NOT NULL | Display name |
| `file_name` | TEXT | NOT NULL | Original download name |
| `object_key` | TEXT | NOT NULL UNIQUE | Private R2 object key |
| `content_type` | TEXT | NOT NULL | Validated source/archive MIME type |
| `file_size` | BIGINT | NOT NULL CHECK > 0 | Maximum 25 MB per file enforced by API |
| `created_at` | TIMESTAMPTZ | NOT NULL DEFAULT NOW() | |

Check constraint `learning_resources_single_owner` ensures exactly one parent. Indexes: `idx_learning_resources_lesson`, `idx_learning_resources_live_session`.

---

### 2.5 `offers`

**Purpose:** Bundled pricing packages. An offer contains multiple courses at a fixed price. Supports targeted delivery by student class/branch.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | UUID | PK, DEFAULT gen_random_uuid() | |
| `title` | TEXT | NOT NULL | |
| `description` | TEXT | NULLABLE | |
| `fixed_price` | NUMERIC(10,2) | NULLABLE | Total price of the offer bundle |
| `price` | NUMERIC(10,2) | NULLABLE | Legacy; missing from the live database. Never read it in SQL, use `fixed_price` |
| `discount_percentage` | NUMERIC(5,2) | NULLABLE | Added by `admin-api.js` ensureOffersSchema() |
| `is_active` | BOOLEAN | NOT NULL DEFAULT true | |
| `valid_from` | TIMESTAMPTZ | NULLABLE | Offer availability start |
| `valid_until` | TIMESTAMPTZ | NULLABLE | Offer expiry |
| `target_classes` | TEXT[] | DEFAULT '{}' | Added by `add_offers_targeting.sql` |
| `target_branches` | TEXT[] | DEFAULT '{}' | Added by `add_offers_targeting.sql` |
| `features` | JSONB | DEFAULT '[]' | Added by `add_offers_features.sql` — e.g., `{live_access, exams, community}` |
| `is_best_seller` | BOOLEAN | DEFAULT false | Added at runtime in `admin-api.js` |
| `image_url` | TEXT | NULLABLE | Added at runtime in `admin-api.js` |
| `created_at` | TIMESTAMPTZ | NOT NULL DEFAULT NOW() | |

> [!WARNING]
> `discount_percentage`, `is_best_seller`, and `image_url` are added via `ensureOffersSchema()` at runtime in `admin-api.js`, not in the base schema file.

---

Offers can advertise Bugi tutoring with an active feature entry such as `{"key":"bugi","text":"Tutorat Bugi","active":true}`.

**Proposed, pending confirmation:** Add `users.bugi_free_replies_used` as a non-null integer defaulting to zero, constrained to 0–5. Reserve one slot atomically before a free Gemini reply and return the slot if generation fails. Check active Bugi offer entitlements before using a free slot.

### 2.6 `offer_courses`

**Purpose:** Many-to-many join between offers and courses.

| Column | Type | Constraints |
|--------|------|-------------|
| `offer_id` | UUID | REFERENCES offers(id) ON DELETE CASCADE |
| `course_id` | UUID | REFERENCES courses(id) ON DELETE CASCADE |
| PRIMARY KEY | | (offer_id, course_id) |

---

### 2.7 `enrollments`

**Purpose:** Records student access to courses. Created when a purchase completes or admin manually enrolls.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | UUID | PK, DEFAULT gen_random_uuid() | |
| `user_id` | UUID | NOT NULL REFERENCES users(id) ON DELETE CASCADE | |
| `course_id` | UUID | NOT NULL REFERENCES courses(id) ON DELETE CASCADE | |
| `offer_id` | UUID | NULLABLE REFERENCES offers(id) | Which offer triggered this enrollment |
| `payment_id` | TEXT | NULLABLE | External payment reference |
| `amount_paid` | NUMERIC(10,2) | NOT NULL DEFAULT 0 | Amount paid for this course slot |
| `progress` | NUMERIC(5,2) | NOT NULL DEFAULT 0 | Course completion % (0-100) |
| `completed` | BOOLEAN | NOT NULL DEFAULT false | 100% = completed |
| `completed_lessons` | INTEGER | NOT NULL DEFAULT 0 | Count of completed lessons |
| `enrolled_at` | TIMESTAMPTZ | NOT NULL DEFAULT NOW() | |
| `last_accessed` | TIMESTAMPTZ | NULLABLE | Last lesson access timestamp |
| `expires_at` | TIMESTAMPTZ | NULLABLE | NULL = lifetime access |
| UNIQUE | | (user_id, course_id) | One enrollment per user per course |

**Indexes:** `idx_enrollments_user`, `idx_enrollments_course`

---

### 2.8 `purchases`

**Purpose:** Transaction record for individual course purchases. **Partially overlaps with `transactions`.**

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | UUID | PK, DEFAULT gen_random_uuid() | |
| `user_id` | UUID | NOT NULL REFERENCES users(id) ON DELETE CASCADE | |
| `course_id` | UUID | NULLABLE REFERENCES courses(id) | |
| `amount` | NUMERIC(10,2) | NOT NULL | |
| `payment_status` | TEXT | NOT NULL DEFAULT 'pending' | `pending`, `completed`, `failed`, `refunded` |
| `transaction_id` | TEXT | NULLABLE | External reference |
| `purchased_at` | TIMESTAMPTZ | NOT NULL DEFAULT NOW() | |
| `confirmed_at` | TIMESTAMPTZ | NULLABLE | |

> [!WARNING]
> The `purchases` table is used by some routes but is **not the primary financial ledger**. The `transactions` table is used by the wallet/payment system. There is duplication and inconsistency.

---

### 2.9 `payments`

**Purpose:** Offer payment and authorization record. Wallet checkout writes `wallet_completed`; authorized admin installment enrollment writes `admin_authorized`. These records grant offer benefits independently of the single enrollment per user/course.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | UUID | PK, DEFAULT gen_random_uuid() | |
| `user_id` | UUID | NOT NULL REFERENCES users(id) ON DELETE CASCADE | |
| `offer_id` | UUID | NULLABLE REFERENCES offers(id) | |
| `amount` | NUMERIC(10,2) | NOT NULL | |
| `status` | TEXT | NOT NULL DEFAULT 'pending' | Active grants use `wallet_completed` or `admin_authorized`. `refunded`, `cancelled`, `canceled` and `expired` revoke legacy offer fallback. |
| `created_at` | TIMESTAMPTZ | NOT NULL DEFAULT NOW() | |

Migration `202611100003_unique_active_offer_payments.sql` adds a partial unique index on `(user_id, offer_id)` for the two active grant statuses. Historical rows are preserved. These dedicated statuses avoid reinterpreting unverified legacy payment rows as paid access. Currency remains the platform's fixed TND.

---

### 2.10 `transactions`

**Purpose:** Internal wallet ledger. Records all balance changes (deposits, purchases, refunds).

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | UUID | PK, DEFAULT gen_random_uuid() | |
| `user_id` | UUID | NOT NULL REFERENCES users(id) ON DELETE CASCADE | |
| `amount` | NUMERIC(10,2) | NOT NULL | |
| `type` | TEXT | NOT NULL | `'deposit'`, `'purchase'`, `'refund'`, `'withdrawal'` |
| `status` | TEXT | NOT NULL DEFAULT 'pending' | `'pending'`, `'completed'`, `'rejected'` |
| `payment_method` | TEXT | NULLABLE | e.g., `'CIB'`, `'D17'`, bank transfer name |
| `transaction_code` | TEXT | NULLABLE | Auto-generated `TXN-{timestamp}` or user-provided |
| `description` | TEXT | NULLABLE | Human-readable description |
| `is_confirmed` | BOOLEAN | NOT NULL DEFAULT false | Whether admin confirmed it |
| `processed_at` | TIMESTAMPTZ | NULLABLE | When admin confirmed/rejected |
| `receipt_url` | TEXT | NULLABLE | URL to payment proof image in R2 |
| `created_at` | TIMESTAMPTZ | NOT NULL DEFAULT NOW() | |

**Index:** `idx_transactions_user`

> [!NOTE]
> The status `'approved'` and `'cancelled'` appear in some admin queries as aliases for `'completed'` and `'rejected'`. The schema defines `'completed'` and `'rejected'` as canonical values.

---

### Offer receipt requests

`offer_receipt_requests` stores one verified checkout per deposit. transaction_id (UUID PK, cascading FK transactions), offer_id (UUID), title (text), due (numeric), terms (JSONB). The parent ledger row owns status and user. Deleted offers cannot be fulfilled. No backfill.

### 2.11 `lesson_progress`

**Purpose:** Tracks individual student progress on each lesson.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | UUID | PK, DEFAULT gen_random_uuid() | |
| `user_id` | UUID | NOT NULL REFERENCES users(id) ON DELETE CASCADE | |
| `lesson_id` | UUID | NOT NULL REFERENCES lessons(id) ON DELETE CASCADE | |
| `completed` | BOOLEAN | NOT NULL DEFAULT false | |
| `progress_percentage` | NUMERIC(5,2) | NOT NULL DEFAULT 0 | 0-100 |
| `last_position` | INTEGER | NOT NULL DEFAULT 0 | Video resume position in seconds |
| `completed_at` | TIMESTAMPTZ | NULLABLE | Timestamp when lesson was completed |
| `updated_at` | TIMESTAMPTZ | NOT NULL DEFAULT NOW() | |
| UNIQUE | | (user_id, lesson_id) | |

**Indexes:** `idx_lesson_progress_user`

---

### 2.12 `live_sessions`

**Replay-only course sharing** — `migrations/202612100002_live_replay_course_shares.sql` creates `live_replay_course_shares`. Its composite key links a session to a course, and both foreign keys cascade only to these share rows. `replay_key` and `part_keys` store the private recording objects approved for that share. The application requires an exact match to the current primary recording and only signs supplemental parts that are still published and were included in the approval. Sessions, recordings, and Zoom audiences retain their independent lifecycle.

**Promoted 2026-11-30 (owner approval), applied by the next deployment** — `migrations/202611200004_live_session_multi_audience.sql` adds `access_policy` (`legacy` by default, or `any_selected`) and allows `course_id` to be null for new OR sessions. Existing rows retain their course, offer, audience and access policy. New OR sessions use `live_session_courses(session_id, course_id)` and `live_session_offers(session_id, offer_id)`, each with a composite primary key, foreign keys and a reverse lookup index. `session_id` cascades on session deletion; course and offer deletion is restricted while selected. Invited students reuse `granted_student_ids` from held migration `202611200002`. Deferred constraints require at least one selected course or offer for OR sessions. Link mutations lock the parent session to serialize concurrent audience changes. Validated on disposable PostgreSQL 17.6 with 002 and 003 on 2026-11-21; no production execution.

**Purpose:** Scheduled Zoom sessions linked to a course (and optionally an offer).

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | UUID | PK, DEFAULT gen_random_uuid() | |
| `course_id` | UUID | NOT NULL REFERENCES courses(id) ON DELETE CASCADE | |
| `offer_id` | UUID | NULLABLE REFERENCES offers(id) | If set, only offer enrollees see this session |
| `audience_student_ids` | UUID[] | NULLABLE, nonempty when set | Further restricts access to the selected students with eligible enrollments |
| `additional_offer_ids` | UUID[] | NULLABLE; when set: nonempty and `offer_id` NOT NULL | Migration `202611200002` (promoted 2026-11-30). An active purchase of ANY of these offers also grants access |
| `granted_student_ids` | UUID[] | NULLABLE, nonempty when set | Migration `202611200002` (promoted 2026-11-30). Individual access without any purchase; bypasses the offer and audience checks for this session |
| `title` | TEXT | NOT NULL | |
| `description` | TEXT | NULLABLE | |
| `scheduled_at` | TIMESTAMPTZ | NOT NULL | |
| `duration_minutes` | INTEGER | NOT NULL DEFAULT 60 | |
| `status` | TEXT | NOT NULL DEFAULT 'scheduled' | `'scheduled'`, `'live'`, `'completed'`, `'cancelled'` |
| `zoom_meeting_id` | TEXT | NULLABLE | Zoom meeting ID |
| `zoom_join_url` | TEXT | NULLABLE | Student join link |
| `zoom_start_url` | TEXT | NULLABLE | 🔒 Host-only link — NEVER expose to students |
| `zoom_password` | TEXT | NULLABLE | |
| `replay_url` | TEXT | NULLABLE | External HTTPS URL or private R2 object key uploaded by an admin; students receive a short-lived signed URL |
| `created_at` | TIMESTAMPTZ | NOT NULL DEFAULT NOW() | |

**Indexes:** `idx_live_sessions_course`, `idx_live_sessions_scheduled`

Migration `202611100001_add_live_session_audience.sql` adds the nullable audience. Existing sessions retain their course and offer access rules. Audience IDs are validated against eligible enrollments when scheduling. Keeping the audience explicit after account deletion prevents a restricted session from becoming course-wide.

> [!CAUTION]
> `zoom_start_url` grants full host control of the Zoom meeting. It is correctly filtered from student-facing API responses but is stored in plaintext in the database.

---

### 2.13 `quiz_responses`

**Purpose:** Records individual student answers to quiz questions.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | UUID | PK, DEFAULT gen_random_uuid() | |
| `user_id` | UUID | NOT NULL REFERENCES users(id) ON DELETE CASCADE | |
| `lesson_id` | UUID | NULLABLE REFERENCES lessons(id) | |
| `question_id` | TEXT | NULLABLE | String ID of the question |
| `category` | TEXT | NULLABLE | Quiz topic category |
| `selected_option` | TEXT | NULLABLE | Student's selected answer |
| `is_correct` | BOOLEAN | NOT NULL DEFAULT false | |
| `points_earned` | INTEGER | NOT NULL DEFAULT 0 | |
| `created_at` | TIMESTAMPTZ | NOT NULL DEFAULT NOW() | |

**Index:** `idx_quiz_responses_user`

---

### 2.14 `user_weak_topics`

**Purpose:** Aggregated weak area analysis per student (for personalized AI recommendations).

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | UUID | PK, DEFAULT gen_random_uuid() | |
| `user_id` | UUID | NOT NULL REFERENCES users(id) ON DELETE CASCADE | |
| `category` | TEXT | NOT NULL | Quiz category name |
| `success_rate` | NUMERIC(5,2) | NOT NULL DEFAULT 0 | 0-100% |
| `attempts` | INTEGER | NOT NULL DEFAULT 0 | |
| `updated_at` | TIMESTAMPTZ | NOT NULL DEFAULT NOW() | |
| UNIQUE | | (user_id, category) | |

> [!NOTE]
> This table stores pre-computed analytics. No background job currently populates it automatically — it must be manually populated or populated via a trigger/function that is not implemented in the current schema.

---

#### Bugi conversation storage

- Migration `202611110001_create_bugi_messages.sql` creates `bugi_messages` with a generated bigint `id`, UUID `user_id` referencing `users.id` with deletion cascade, `role` (student or tutor), `message` (1–4,000 characters), `created_at` (timestamp with time zone), and `topics` (up to two controlled topic labels).
- Index by account and message order for authenticated, paginated retrieval. Use the verified session account for reads, writes, and deletion. Persist the visible chat transcript without automatically storing raw editor contents, uploaded Python files, or console output.
- Use repeated tutor topic labels as study suggestions, without writing them into quiz performance records. Deleting history also removes these conversation-derived suggestions.
- Send the current question, a bounded recent exchange, and up to two relevant topic labels to Gemini. Gather labels with the existing reply call to avoid a separate analysis request.

### 2.15 `notifications`

**Purpose:** Per-user notification messages (bell icon in UI).

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | UUID | PK, DEFAULT gen_random_uuid() | |
| `user_id` | UUID | NOT NULL REFERENCES users(id) ON DELETE CASCADE | |
| `title` | TEXT | NOT NULL | |
| `message` | TEXT | NOT NULL | |
| `type` | TEXT | DEFAULT 'info' | |
| `is_read` | BOOLEAN | NOT NULL DEFAULT false | |
| `link` | TEXT | NULLABLE | |
| `created_at` | TIMESTAMPTZ | NOT NULL DEFAULT NOW() | |

**Index:** `idx_notifications_user`

> Created by `database/migrations/202611050001_create_notifications.sql` during deployment; it is no longer created by the runtime connection pool.

---

### 2.16 `lesson_feedback`

**Purpose:** Unused. The student lesson-feedback feature was removed from the app on 2026-11-14. The table is not created by a numbered migration and the application no longer reads or writes it.

| Column | Type | Constraints |
|--------|------|-------------|
| `id` | UUID | PK, DEFAULT gen_random_uuid() |
| `user_id` | UUID | NULLABLE REFERENCES users(id) ON DELETE CASCADE |
| `lesson_id` | UUID | NULLABLE REFERENCES lessons(id) ON DELETE CASCADE |
| `reason` | TEXT | NOT NULL |
| `additional_notes` | TEXT | NULLABLE |
| `created_at` | TIMESTAMPTZ | DEFAULT NOW() |

**Source:** `database/add_feedback_table.sql`

---

### 2.17 `session_registrations`

**Purpose:** Pre-enrollment registration for the placement quiz session. Linked to a user account after password setup.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | UUID | PK, DEFAULT gen_random_uuid() | Identifier only. Browser authorization requires a signed, verified placement cookie. |
| `full_name` | TEXT | NOT NULL | |
| `email` | TEXT | UNIQUE NOT NULL | |
| `phone` | TEXT | NOT NULL | |
| `track` | TEXT | NULLABLE | Academic track selected |
| `filier` | TEXT | NULLABLE | Branch/specialization |
| `score` | INTEGER | NULLABLE | Quiz score |
| `tier` | TEXT | NULLABLE | `'explorer'`, `'challenger'`, `'elite'` |
| `group` | TEXT | NULLABLE | `'beginner'` or `'advanced'` (derived from perfect score) |
| `completed` | BOOLEAN | NOT NULL DEFAULT false | Quiz submitted |
| `account_activated` | BOOLEAN | NOT NULL DEFAULT false | User account created |
| `auth_user_id` | UUID | NULLABLE REFERENCES users(id) | Link to users table |
| `created_at` | TIMESTAMPTZ | NOT NULL DEFAULT NOW() | |
| `updated_at` | TIMESTAMPTZ | NOT NULL DEFAULT NOW() | |

Placement email proofs bind this registration ID, purpose and the exact `updated_at` revision. An atomic revision change consumes the proof once. JWTs use a placement-specific derived signing key, expire after 30 minutes and are never stored in the database. The verified HttpOnly cookie lasts one hour; activation locks the registration and sets `account_activated` and `auth_user_id` atomically.

---

### 2.18 `session_questions`

**Purpose:** Quiz questions for the placement session.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | UUID | PK, DEFAULT gen_random_uuid() | |
| `text` | TEXT | NOT NULL | Question text |
| `type` | TEXT | NOT NULL | `'multiple_choice'`, `'drag_drop'` |
| `options` | JSONB | NOT NULL | Answer options |
| `correct_answer` | JSONB | NOT NULL | Correct answer |
| `explanation` | TEXT | NULLABLE | |
| `order_index` | INTEGER | NOT NULL DEFAULT 0 | |
| `is_active` | BOOLEAN | NOT NULL DEFAULT true | |
| `created_at` | TIMESTAMPTZ | NOT NULL DEFAULT NOW() | |
| `updated_at` | TIMESTAMPTZ | NOT NULL DEFAULT NOW() | |

---

### 2.19 `session_submissions`

**Purpose:** Records each student's answer to each placement quiz question.

| Column | Type | Constraints |
|--------|------|-------------|
| `id` | UUID | PK, DEFAULT gen_random_uuid() |
| `registration_id` | UUID | NOT NULL REFERENCES session_registrations(id) ON DELETE CASCADE |
| `question_id` | UUID | NOT NULL REFERENCES session_questions(id) ON DELETE CASCADE |
| `answer` | JSONB | NULLABLE |
| `is_correct` | BOOLEAN | NOT NULL DEFAULT false |
| `created_at` | TIMESTAMPTZ | NOT NULL DEFAULT NOW() |
| UNIQUE | | (registration_id, question_id) |

---

### 2.20 `session_config`

**Purpose:** Singleton configuration for the placement session (date, subject).

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | INTEGER | PK DEFAULT 1 | Always 1 (singleton) |
| `session_date` | TIMESTAMPTZ | NULLABLE | Scheduled session date |
| `session_matiere` | TEXT | NULLABLE | Subject (e.g., "Mathématiques") |
| `updated_at` | TIMESTAMPTZ | NOT NULL DEFAULT NOW() | |

---

### 2.21 `refresh_tokens`

**Purpose:** Rotating refresh tokens for automatic session renewal (Batch 2B). Only the SHA-256 hash of each opaque token is stored; the raw value lives only in the student's HttpOnly `synta_refresh` cookie. All tokens issued from one sign-in share a `family_id`.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | UUID | PK DEFAULT gen_random_uuid() | |
| `user_id` | UUID | NOT NULL FK → users(id) ON DELETE CASCADE | |
| `family_id` | UUID | NOT NULL, indexed | One family per sign-in; revoked as a whole on logout or token reuse |
| `token_hash` | TEXT | NOT NULL UNIQUE, CHECK 64 lowercase hex chars | SHA-256 of the token |
| `created_at` | TIMESTAMPTZ | NOT NULL DEFAULT NOW() | |
| `expires_at` | TIMESTAMPTZ | NOT NULL | Idle limit: 7 days after issue, never beyond `family_expires_at` |
| `family_expires_at` | TIMESTAMPTZ | NOT NULL, CHECK `expires_at <= family_expires_at` | Absolute cap: 90 days after sign-in (was 30 before 2026-11-26); `expires_at` = 30 days of inactivity |
| `used_at` | TIMESTAMPTZ | NULLABLE | Set when exchanged; a reuse more than 20 s later revokes the family |
| `revoked_at` | TIMESTAMPTZ | NULLABLE | Set on logout, reuse detection, or a new sign-in from the same browser |

**Not yet in production.** Created by `database/migrations/202611200001_create_refresh_tokens.sql` (additive; no existing data touched). The owner approved promotion on 2026-11-26; the Docker runner applies it on the next deployment. Expired rows for a user are deleted when that user next signs in. If the table is missing, sign-in still works as a plain one-hour session.

---

### 2.22 `zoom_recording_imports`

**Purpose:** One row per Zoom cloud-recording MP4 segment, driving the durable Zoom → R2 import queue and the admin review of replays.

Discarded imports retain their `object_key` as a deletion tombstone. They are excluded from recording lists and cannot be manually reattached as a session replay. This is an application safeguard using existing columns; no new migration is required.

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | UUID | PK DEFAULT gen_random_uuid() | |
| `zoom_meeting_id` | TEXT | NOT NULL | Matches `live_sessions.zoom_meeting_id` |
| `zoom_meeting_uuid` | TEXT | NOT NULL, indexed | One Zoom meeting instance |
| `zoom_file_id` | TEXT | NOT NULL UNIQUE | Deduplicates repeated webhook deliveries |
| `recording_type` | TEXT | NULLABLE | Preferred view chosen per segment |
| `recording_start` / `recording_end` | TIMESTAMPTZ | start NOT NULL | Used to match the occurrence of a recurring meeting |
| `file_size` | BIGINT | NULLABLE, CHECK > 0 when set | Verified against the stored R2 object |
| `download_url` | TEXT | NOT NULL | 🔒 Zoom download link — never sent to students or the admin UI |
| `live_session_id` | UUID | NULLABLE FK → live_sessions(id) ON DELETE SET NULL, indexed | NULL = unassigned, waiting for the admin |
| `status` | TEXT | NOT NULL DEFAULT 'pending', CHECK in `pending`, `importing`, `needs_review`, `published`, `failed`, `discarded` | |
| `review_reason` | TEXT | NULLABLE | `multiple_segments`, `replay_exists`, `no_matching_session`, `ambiguous_session`, `not_selected` |
| `attempts` / `next_attempt_at` / `locked_until` | INTEGER NOT NULL DEFAULT 0 / TIMESTAMPTZ NOT NULL DEFAULT NOW() / TIMESTAMPTZ | | Retry schedule and worker lease; index on (`status`, `next_attempt_at`) |
| `object_key` | TEXT | NULLABLE | Private R2 key under `live-replays/` |
| `multipart_upload_id` / `bytes_transferred` | TEXT / BIGINT NOT NULL DEFAULT 0 | | Open R2 multipart upload (aborted on failure or restart) and progress |
| `last_error` | TEXT | NULLABLE | Sanitized; never contains URLs or tokens |
| `created_at` / `updated_at` | TIMESTAMPTZ | NOT NULL DEFAULT NOW() | |

**Not yet in production.** Created by `database/pending-migrations/202611200003_create_zoom_recording_imports.sql` (additive). Without it the webhook answers 503 and no import runs. Published segments set `live_sessions.replay_url` to the earliest chosen key; with several published segments, students see « Partie 1 », « Partie 2 »…

---

### 2.23 `users.deactivated_at` / `users.deactivated_by`

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `deactivated_at` | TIMESTAMPTZ | NULLABLE, partial index | Set by an admin. Blocks password/Google/admin-impersonation sign-in, session renewal, page access, purchases and deposit requests. NULL = active |
| `deactivated_by` | UUID | NULLABLE FK → users(id) ON DELETE SET NULL | Admin who deactivated |

**Promoted (owner approval 2026-11-26), not yet in production:** `database/migrations/202611260003_user_account_deactivation.sql` (additive), applied by the next deploy. Code reads the column through `to_jsonb(users)->>'deactivated_at'`, so it runs unchanged before the migration; until then the admin "Désactiver" button stays hidden and the API answers 503. Hard deletion of a student is refused whenever balance, debt or any row in `transactions`, `payments`, `purchases`, `offer_access_grants`, `offer_installment_arrangements`, `offer_upgrade_confirmations` or a paid `enrollments` row exists (`services/account-status.js`).

### 2.24 `bugi_question_usage`

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | BIGINT | PK GENERATED ALWAYS AS IDENTITY | |
| `user_id` | UUID | NOT NULL FK → users(id) ON DELETE CASCADE | |
| `usage_day` | DATE | NOT NULL | Africa/Tunis calendar day; index (`user_id`, `usage_day`) |
| `status` | TEXT | NOT NULL CHECK in `reserved`, `used` | `reserved` while Gemini answers (counts for 120 s), then `used`; deleted on failure |
| `created_at` | TIMESTAMPTZ | NOT NULL DEFAULT NOW() | |

**Promoted (owner approval 2026-11-26), not yet in production:** `database/migrations/202611260004_bugi_daily_usage.sql` (additive), applied by the next deploy. Also provides the platform-wide daily count for the shared Gemini budget. Until applied, the same quota is enforced in process memory (resets on restart). Separate from `bugi_messages`, so clearing chat history never resets the quota.

### `student_call_notes` — « Notes d'appel » (admin-only)

Private notes the admin writes when phoning a student (what was discussed), shown on the admin students page. Never returned to students. API: `routes/admin-student-notes.js` (requireAdmin).

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | UUID | PK DEFAULT gen_random_uuid() | |
| `student_id` | UUID | NOT NULL FK → users(id) ON DELETE CASCADE | index (`student_id`, `created_at` DESC) |
| `author_id` | UUID | FK → users(id) ON DELETE SET NULL | admin or employee who wrote the note |
| `note` | TEXT | NOT NULL CHECK 1–2000 chars after trim | |
| `created_at` | TIMESTAMPTZ | NOT NULL DEFAULT NOW() | |

**Promoted (owner approval 2026-12-11), not yet in production:** `database/migrations/202612110001_student_call_notes.sql` (additive), applied by the next deploy. Until it exists the notes endpoints answer 503 and the page hides the notes.

---

## 3. Migration Files Reference

| File | Purpose | Status |
|------|---------|--------|
| `schema_postgres.sql` | Base schema for self-hosted Postgres | ✅ Primary schema |
| `schema.sql` | Supabase-era schema (legacy) | ⚠️ Legacy — do not apply to Postgres |
| `schema-clean.sql` | Alternative clean schema | UNKNOWN |
| `schema-with-users.sql` | Supabase schema with users | ⚠️ Legacy |
| `add_admin_role.sql` | Adds `role` column (references old `"Users"` table) | ⚠️ May target wrong table |
| `add_email_verification.sql` | Adds `email_verified`, `verification_token`, `token_expires_at` | ✅ Required |
| `add_google_auth.sql` | Adds `google_id`, makes `password_hash` nullable | Legacy script. The versioned migration below applies these changes automatically. |
| `add_feedback_table.sql` | Creates `lesson_feedback` | ✅ Required |
| `add_lesson_content.sql` | UNKNOWN | NEEDS CLARIFICATION |
| `add_offers_features.sql` | Adds `features` JSONB to offers | ✅ Required |
| `add_offers_targeting.sql` | Adds `target_classes`, `target_branches` arrays to offers | ✅ Required |
| `add_transaction_automation.sql` | UNKNOWN trigger/automation | NEEDS CLARIFICATION |
| `create_live_sessions.sql` | Earlier version of live_sessions table | ⚠️ Superseded by schema_postgres.sql |
| `create_payments_system.sql` | Earlier payments system | ⚠️ Likely superseded |
| `create_quiz_tracking.sql` | Earlier quiz tracking | ⚠️ Likely superseded |
| `migrate_live_sessions_zoom.sql` | Adds Zoom columns to live_sessions | May be needed if upgrading from older schema |
| `transactions-table.sql` | Detailed transactions table | May be superseded by schema_postgres.sql |

---

### Versioned migrations — status on 2026-11-26

The Docker runner applies every file in `database/migrations/` in name order and records it in `schema_migrations` (checksums must never change). `database/pending-migrations/` is never copied or run. Production status comes from the owner-supplied ledger (`backend/tests/fixtures/production-migration-ledger-20261126.json`, 20 files, checksums verified).

| File | Status |
|------|--------|
| `202611050001_create_notifications.sql` | ✅ Applied in production (ledger) |
| `202611050002_create_course_modules.sql` | ✅ Applied in production (ledger) |
| `202611050003_add_lesson_quiz_content.sql` | ✅ Applied in production (ledger) |
| `202611050004_create_learning_resources.sql` | ✅ Applied in production (ledger) |
| `202611100001_add_live_session_audience.sql` | ✅ Applied in production (ledger) |
| `202611100002_ensure_google_auth_schema.sql` | ✅ Applied in production (ledger) |
| `202611100002_ensure_offer_payment_status.sql` | ✅ Applied in production (ledger) |
| `202611100003_unique_active_offer_payments.sql` | ✅ Applied in production (ledger) |
| `202611110001_create_bugi_messages.sql` | ✅ Applied in production (ledger) |
| `202611110002_create_bugi_learning_evidence.sql` | ✅ Applied in production (ledger) |
| `202611110003_add_bugi_history_revision.sql` | ✅ Applied in production (ledger) |
| `202611110004_add_timed_offer_access.sql` | ✅ Applied in production (ledger) |
| `202611120001_reconcile_timed_offer_terms.sql` | ✅ Applied in production (ledger) |
| `202611120002_offer_upgrade_credit.sql` | ✅ Applied in production (ledger) |
| `202611200001_create_refresh_tokens.sql` | ⏳ Owner approved; applied by the next deployment (not yet in production) |
| `202611200003_create_zoom_recording_imports.sql` | ✅ Applied in production (ledger) |
| `202611240001_zoom_recording_reliability.sql` | ✅ Applied in production (ledger) |
| `202611240002_recording_trash_retention.sql` | ✅ Applied in production (ledger) |
| `202611250001_notification_popup_acknowledgment.sql` | ✅ Applied in production (ledger) |
| `202611250002_free_session_campaigns.sql` | ✅ Applied in production (ledger) |
| `202611250003_custom_installment_amounts.sql` | ✅ Applied in production (ledger) |
| `202611260001_live_session_shape_compatibility.sql` | ⏳ Owner approved; applied by the next deployment (not yet in production) |
| `202611260002_free_session_slug_aliases.sql` | ⏳ Owner approved; applied by the next deployment (not yet in production) |
| `202611260003_user_account_deactivation.sql` | ⏳ Owner approved; applied by the next deployment (not yet in production) |
| `202611260004_bugi_daily_usage.sql` | ⏳ Owner approved; applied by the next deployment (not yet in production) |
| `202611200002_extend_live_session_access.sql` | ⏳ Promoted 2026-11-30 (owner approval); applied by the next deployment |
| `202611200004_live_session_multi_audience.sql` | ⏳ Promoted 2026-11-30 (owner approval); applied by the next deployment |
| `pending-migrations/202611250004_free_session_funnel.sql` | ⏸️ Held — not part of this release |

## 4. Identified Schema Problems

### P1 — Runtime Schema Modifications (CRITICAL)
The following columns are added at runtime by application code, not by migration files:
- `users.debt` — added by `admin-api.js:ensureUsersSchema()`
- `offers.discount_percentage`, `offers.is_best_seller`, `offers.image_url` — added by `admin-api.js:ensureOffersSchema()`
- `transactions.status`, `transactions.payment_method`, `transactions.transaction_code`, `transactions.is_confirmed`, `transactions.processed_at`, `transactions.receipt_url` — added by `user-api.js:ensureTransactionsSchema()`
- `notifications` table — created by deployment migration `202611050001_create_notifications.sql`

### P2 — Duplicate/Overlapping Financial Tables (HIGH)
Three tables track financial transactions with overlapping purposes:
- `purchases` — course-level transaction records
- `payments` — offer-level payment records (largely unused)
- `transactions` — wallet ledger (primary operational table)

### P3 — No Group/Cohort Model (HIGH)
The `session_registrations.group` field (`beginner`/`advanced`) classifies students after the placement quiz, but there is no `groups` table, no `group_memberships` table, and no mechanism to filter live session access by group. The concept exists in data but not in schema design.

### P4 — Inconsistent Field References (MEDIUM)
- `lesson_progress.progress_percentage` stored as NUMERIC in Postgres schema vs INTEGER in legacy `schema.sql`
- `courses.thumbnail_url` stores both full URLs and R2 keys depending on when the course was created

### P5 — No Cascading for `offer_id` in Enrollments (LOW)
`enrollments.offer_id` references `offers(id)` but has no ON DELETE behavior defined (defaults to RESTRICT). Deleting an offer would fail if enrollments reference it.

---

## 5. Proposed Future Schema Additions

> [!NOTE]
> These are **proposed** additions, not existing schema. Do not assume they exist.

```sql
-- Groups (cohorts for live sessions)
CREATE TABLE groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  offer_id UUID REFERENCES offers(id),
  level TEXT,  -- 'beginner' | 'advanced'
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Group memberships
CREATE TABLE group_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (group_id, user_id)
);

-- Live session attendance
CREATE TABLE live_session_attendance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES live_sessions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at TIMESTAMPTZ,
  left_at TIMESTAMPTZ,
  UNIQUE (session_id, user_id)
);
```


### Bugi learning evidence

Migration `202611110002_create_bugi_learning_evidence.sql` adds `bugi_learning_evidence`. The tutor message ID links to `bugi_messages.id` with cascading deletion. Each row stores a canonical concept, signal kind and SHA-256 fingerprint of supporting evidence. The primary key is (message_id, concept, kind). Profiles are derived from account-owned transcript evidence, so clearing history also clears the profile. No raw evidence excerpts or attachments are stored in this table.
### Bugi history revision

Migration `202611110003_add_bugi_history_revision.sql` adds `users.bugi_history_revision` (non-negative bigint, default zero). Clearing history advances this revision under the account row lock and deletes the transcript in one transaction. Reply persistence locks the same account row and rejects stale revisions before writing messages or evidence.
### Proposed monthly and school-year offer access (pending owner approval)

- Add an offer access mode for monthly or annual school-year access. Preserve the existing terms for legacy grants. Annual offers store an approved academic year and access cutoff, independently of sale dates. Monthly access uses a calendar month from confirmation or the current expiry when renewed early.
- Snapshot expiry per confirmed offer grant in `payments.access_expires_at` (nullable timestamp with time zone). Review the active-offer unique index and access checks so renewals preserve history and overlapping valid grants keep course access. Calendar edits do not retroactively change existing grants.
- Gemini calendar lookup would use only LEARNING_GEMINI_API_KEY and return draft dates and sources. Propose a shared academic calendar record keyed by school year to reuse reviewed suggestions. Admins choose or override the cutoff; only an explicitly approved value can determine student access.
- Propose a per-grant reminder deduplication key so a scheduled job inserts one existing in-app notification three days before expiry. No automatic wallet debit is proposed. Installment timing is pending owner confirmation.

## Timed offer access

Migration `202611110004_add_timed_offer_access.sql` adds offer terms, the enrollment `timed_access_only` marker, and independent grant, course snapshot, installment, payment, deadline audit and calendar draft tables. Legacy enrollments default to false for the new marker. Timed grant windows are half-open timestamp ranges. Notifications reference the grant through a nullable foreign key with a partial unique index. Existing payment and progress records retain their values. See [the technical plan](OFFER_ACCESS_TECHNICAL_PLAN.md) for the complete table and constraint inventory.

### Timed-offer reconciliation migration

`202611120001_reconcile_timed_offer_terms.sql` adds the nullable nominal monthly boundary month on grants, an actual payment date and globally unique normalized receipt reference on external installment payments, and the append-only `offer_installment_reversals` table. A reversal references one original external installment payment and records a unique request ID, reason, actor and timestamp. Existing grant windows and legacy payment metadata are preserved. The migration allows a confirmed arrangement's net paid amount to drop below its minimum after reversal. Confirmation still enforces the initial minimum.

### Offer upgrade credit migration

Migration `202611120002_offer_upgrade_credit.sql` adds offer schedule policy, source rules, confirmations, verified credit claims, corrections and scheduled installment rows. Grants have exactly one origin, either the original payment or a scheduled confirmation. A separate installment credit total reduces outstanding debt. The schedule balances view allocates credit and net cash to the earliest tranche. Monthly source claims and edits to historical grant provenance are rejected in PostgreSQL.

## Zoom recording reliability — approved local implementation, held migration 202611240001

Depends only on existing live_sessions/users and held 202611200003_create_zoom_recording_imports.sql. No existing replay pointer, import, or object is removed. zoom_recording_occurrences: occurrence_uuid TEXT primary key, meeting_id TEXT, live_session_id UUID nullable FK SET NULL, resolution TEXT (matched/ambiguous/unmatched/legacy_conflict/admin), resolved_by UUID FK users SET NULL, resolved_at and created_at timestamptz. Seed only unanimous legacy associations; retain conflicting legacy import associations for explicit review.

zoom_recording_imports gains claim_token UUID and delete_requested_at timestamptz, preserving all existing statuses. zoom_recording_transfers records each claim: token UUID primary key, import_id UUID FK, object_key TEXT UNIQUE, multipart_upload_id TEXT, expected_size BIGINT, completed_at/created_at timestamptz. Each claim owns a distinct key; completed attempts can be reconciled by HEAD without overwriting objects. zoom_recording_deletions: import_id UUID primary key FK, requested_by UUID FK users SET NULL, requested_at, completed_at, attempts, next_attempt_at, last_error. Intent commits before R2 deletion; failures remain retryable and cannot be published. No destructive down migration is proposed. Production execution requires separate approval.

### On-demand recording discovery and 48-hour Corbeille — held migration 202611240002

After 202611240001, zoom_recording_deletions gains purge_after TIMESTAMPTZ (minimum 48 hours), restored_at TIMESTAMPTZ, restored_by UUID FK users SET NULL. Existing unfinished intents receive at least 48 hours from migration execution. Append-only zoom_recording_deletion_events(id UUID PK, import_id UUID FK, action requested/restored/purged, actor_id UUID FK users SET NULL, created_at TIMESTAMPTZ) preserves deletion/restoration history. No existing objects or published pointers are modified. This is a separate held migration for review, tested only locally. Event-driven discovery introduces no database polling of Zoom.

### Event-driven recovery and Corbeille revision — 2026-11-24

- recording.completed remains the primary automatic trigger. No Zoom polling, scheduled recording scan or automatic historical import was added. The periodic worker processes local import/deletion queues only; download metadata refresh is bounded by the existing six import attempts.
- Rechercher sur Zoom now searches on demand by selected Synta session, reuses known exact UUIDs, or calls Zoom past instances when unknown. Multiple occurrences require admin selection. No binding or import is committed by discovery alone. Missing webhooks before deployment are supported when Zoom still exposes that session's meeting history/recordings.
- Search responses show safe MP4 timestamps, duration, size, import status and deleted status. Importer queues selected missing segments through the existing fenced queue. Actualiser reads local APIs only. Requests are coalesced/cached briefly, UI prevents concurrent searches and Zoom Retry-After is honored. Réessayer still targets one failed import.
- Corbeille now soft-deletes, excludes segments from the normal list and prevents discovery/webhooks from restoring them. A separate held migration 202611240002_recording_trash_retention.sql follows 003 and 202611240001. It guarantees at least 48 hours before purge (including unfinished preexisting intents from migration time), stores restore metadata and append-only deletion events, and adds a database minimum-retention constraint. Restoring uses the same stored object, never republishes or re-downloads it. Purge attempts are bounded at six; failure keeps the object for admin intervention. Already physically purged files are not restorable.
- Added admin trash list/restore APIs, authorization checks, mocked discovery/instance/rate-limit tests, minimum-retention/duplicate/restore/purge tests and 360/390/1440 browser checks, including Actualiser causing no Zoom requests. Latest results: see ZOOM_RECORDING_IMPLEMENTATION.md. No production migration, deployment, live Zoom/R2 call or credential change.

### 2026-11-24 — Local deployment commit prepared

- Owner approved promotion of exactly 202611200003_create_zoom_recording_imports.sql, 202611240001_zoom_recording_reliability.sql and 202611240002_recording_trash_retention.sql to database/migrations. SQL contents retained unchanged; startup runner will apply them on the next deployment. Imports flag does NOT disable migrations.
- Refresh-token migration 202611200001 and live-audience migrations 202611200002/202611200004 remain pending. Updated recording regression paths for promoted files; included all recording implementation/runtime/test files. No production access, migration execution, push or deployment.
- Production gate: backup, stop all old backend workers, deploy initially with ZOOM_RECORDING_IMPORT_ENABLED=false, verify schema/replays and then separately activate. Existing real Zoom/R2 validation and the previously documented unrelated offer-card full-suite failure remain outstanding. See ZOOM_RECORDING_IMPLEMENTATION.md.

### Approved — Important notification popup (2026-11-25)

Approved and verified on disposable PostgreSQL only; production execution not verified. See NOTIFICATION_POPUP_PLAN.md and database/migrations/202611250001_notification_popup_acknowledgment.sql. Additive notifications columns: popup_session_id UUID nullable FK live_sessions ON DELETE SET NULL; popup_scheduled_at TIMESTAMPTZ nullable; popup_acknowledged_at TIMESTAMPTZ nullable. Pending popup partial index on user_id/created_at/id. Existing notification IDs are per-student event IDs; is_read remains independent. Existing rows are not backfilled.


### Free-session campaigns — migration 202611250002 (owner-approved 2026-11-25)

Auto-applied by `scripts/migrate.js` on the next deployment (file is in `database/migrations/`). Additive; validated on disposable PostgreSQL 16 only (fresh runner run with legacy data, and both orders with held 202611200002/202611200004). Production execution not verified.

**`free_sessions`** — one public link each: `/session/<slug>`; the `is_default` campaign is also served at `/session`.
| Column | Type | Constraints / notes |
|--------|------|---------------------|
| `id` | UUID | PK |
| `slug` | TEXT | UNIQUE NOT NULL; `^[a-z0-9]+(-[a-z0-9]+)*$`, 2–60 chars, not `admin`/`api`/`verify`/`status`/`questions`/`submit`/`register` |
| `title`, `description`, `subject` | TEXT | title ≤150, description ≤2000, subject ≤100 (default `Informatique`) |
| `target_class`, `target_branch` | TEXT | NULL = student chooses; otherwise same vocabulary as `users.class` / `users.branch`; applied to accounts created through the link |
| `scheduled_at`, `duration_minutes` | TIMESTAMPTZ, INTEGER | Zoom schedule; duration 15–480 |
| `is_active`, `is_default` | BOOLEAN | partial unique index: at most one default |

**`free_session_participants`** — PK (`free_session_id`, `user_id`); `source` `new_signup` \| `existing_student`; `score`, `total`, `tier`, `group`, `answers` JSONB (existing students), `registration_id` (new sign-ups, answers stay in `session_submissions`), `joined_at`. Only participants may see/join the campaign's live session.

**New columns:** `session_questions.free_session_id`, `session_registrations.free_session_id` + `quiz_total`, `users.signup_source` (`'free_session'` or NULL = standard) + `users.signup_free_session_id` (set once at account creation, never changed when an existing student joins), `live_sessions.free_session_id`.

**`live_sessions.course_id` is now nullable** with CHECK `course_id IS NOT NULL OR free_session_id IS NOT NULL`; free-session rows have no course, offer or audience (CHECK `live_sessions_free_session_shape`). Unique index: one `scheduled`/`live` row per campaign. Course-based access never matches a NULL course, so free sessions are visible only through `free_session_participants` (`liveSessionAccess`, enabled by startup detection `liveFeatures.freeSessions`). Held 202611200004 was edited so its `live_session_policy_shape` accepts free-session rows; 202611250002 widens that constraint itself when 004 is already applied.

**Backfill:** campaign `decouverte` (default, from `session_config` id 1) receives all existing questions and registrations; activated registrations become `new_signup` participants and their users get `signup_source = 'free_session'`. `session_config` is kept but no longer read.

### Approved / implemented locally — Custom offer installment amounts (2026-11-25)

Migration: database/migrations/202611250003_custom_installment_amounts.sql; depends on 202611120002 and its access/reconciliation dependencies. Disposable PostgreSQL validated; production not executed.

- offers.installment_custom_amounts JSONB nullable. Keys "2"/"3" map to exact two-decimal positive string arrays. NULL/missing count retains equal splitting. CHECK with immutable valid_offer_custom_installments validates count, length, sum=fixed_price and first amount >= minimum_initial_payment. Price/minimum/max changes are constrained too.
- offers.installment_deadline_mode TEXT NOT NULL DEFAULT 'automatic', CHECK automatic/manual. Existing offset arrays retained. Future automatic annual quotes spread payments over remaining coverage, bounded by inclusive cutoff minus one calendar month. Manual quotes validate offsets against the same buffer. Too late => full payment only.
- Existing financial rows, confirmed schedules, access expiry and progress remain untouched. Existing NULL deadlines remain valid historical data. No new schedule/grant/payment columns. See CUSTOM_INSTALLMENT_AMOUNTS_PLAN.md.

### APPROVED LOCALLY / HELD — free-session guest attempts and occurrence reservations (2026-11-26)

Exact draft: database/pending-migrations/202611250004_free_session_funnel.sql. Approved for local implementation/testing; applied only on disposable PostgreSQL, not promoted or production-applied. Adds free_session_attempts (private snapshots, hashed guest capability/expiry, score and once-only verified owner), free_session_reservations (user + live-session PK), free_session_occurrence_events (admin audit), free_sessions.allow_result_reuse / diagnostic_rules and live_sessions.free_reservation_required. Reuses live_sessions for occurrences, retains old campaign membership and no fabricated history. Replaces the one-active-occurrence index after approval. See FREE_SESSION_FUNNEL_PLAN.md for migration dependencies, guest claims and legacy authorization transition.

### Approved focused session-shape compatibility correction — local validation 2026-11-26

202611260001_live_session_shape_compatibility.sql replaces the restrictive live_sessions_course_or_free_session CHECK: direct course, free campaign, or explicitly any_selected with no free campaign. Optional policy is read through the whole-row JSON projection so held audience migration may run before or after it without adding columns early. Existing policy-shape and deferred audience-link triggers continue enforcing OR audiences. The combined CHECK additionally rejects mixed free/OR policy; the original free-session shape CHECK and all audience-link triggers remain unchanged. No new tables/columns, financial changes or row backfills beyond the approved original campaign migration. Original SQL/checksum retained. Runner executes an explicitly pinned replacement at the original dependency position for unapplied originals; existing applied originals keep their ledger rows and receive constraint-only repair. Ledger records the actual replacement file; no fake original entry or checksum rewrite. Owner-supplied production ledger: all 20 hashes match, including the original; production takes the constraint-only branch. Physical schema/staging validation remains pending; production NO-GO.
### Approved for release — campaign slug aliases (2026-11-26)

`database/migrations/202611260002_free_session_slug_aliases.sql` (owner confirmed for the release on 2026-11-26; applied by the next deployment): `free_session_slug_aliases(slug TEXT PK, free_session_id UUID FK free_sessions ON DELETE RESTRICT, created_at TIMESTAMPTZ)`. Reserves canonical and historical links in one namespace, backfills existing slugs, and enforces atomic ownership and immutable aliases with triggers. No new user, payment or enrollment fields. Applied only in disposable PostgreSQL so far. See FREE_CAMPAIGN_FLEXIBILITY_IMPLEMENTATION.md.

### Production alias metadata verification — 2026-11-26

Owner-supplied metadata confirms UUID free_sessions key and unique non-null text slug. Alias SQL is promoted unchanged; no reservation-table dependency. Production legacy free_session_registrations (id/user_id UUID, academic_level/assigned_group TEXT, quiz_score INT4, quiz_details JSONB, registered_at TIMESTAMPTZ) is separate from session_registrations and preserved verbatim. target_branch remains scalar TEXT with its existing CHECK: one section or NULL/Toutes; arrays/comma lists are rejected. See final readiness runbook for exact combined migration inventory.

### PROPOSED ONLY — current public occurrence and allowed section subsets

Pending202611260005_free_campaign_public_occurrence.sql is NOT approved/applied/promoted. Adds free_sessions.published_occurrence_id UUID NULL and target_branches TEXT[] NULL. Campaign-owned composite FK references live_sessions(free_session_id,id) through an additive unique index. NULL publishes nothing; no backfill/reservation movement. Array CHECK retains scalar target_branch rules and existing profile vocabulary. Exact plan: FREE_SESSION_FINAL_FLOW_PLAN.md. AGENTS.md approval required before implementation/application.

### Exercise scheduling — database/migrations/202612160001_learning_releases.sql (promoted locally)
One learning_releases row per activity_id, programme_id, class and branch (empty branch for all sections). batch_id UUID groups a schedule, release_at timestamptz stores the instant, state is scheduled/paused/cancelled, mode is immediate/date/progressive. created_by references users. Optional competency_id groups a chapter. No existing activity is backfilled. Any activity with rows is closed except for matching due releases; cancellation retains the fence. Published versions are prepared through Studio in the same transaction. Do not roll back to a build unaware of these gates while managed content is published.

### Free campaign class groups — 202612170001

`free_sessions.target_groups JSONB` is nullable. NULL keeps the existing target_class/target_branch/target_branches policy. Multiple groups are an ordered array of {class, branches}, one per distinct class. Empty branches means all sections of that class. The first group is mirrored in legacy columns for older readers. No registration or reservation backfill.
### Free replay access — 202612180001

live_sessions.free_replay_targets (nullable text[]) stores exact class:branch pairs. live_sessions.free_replay_only (boolean, default false) identifies a standalone completed replay with no course, invitation or meeting. Only these rows may have an empty any_selected audience. Replacing a published source clears free sharing. Existing records keep their normal rights.
