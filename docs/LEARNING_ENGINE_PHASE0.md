# Learning & Gamification Engine — Phase 0 audit and architecture

> **Status:** Phase 0 only (audit and design). No code, migration, schema change, deployment or behaviour change was made.
> **Date:** 2026-12-06. **Author:** Claude (side session), for owner review.
> **Owner decision recorded 2026-12-06:** the launch freeze on XP, badges and ranks (BUSINESS_RULES « Launch Scope », deferred column) is lifted. The owner asked to start the engine and offered to draw the visual assets (XP icon, badges…). The asset list is in §21.
> **Update 2026-12-06 (owner review):** the owner answered §22 and added requirements (universal programmes, language fields, bulk JSON import/export, evidence and rollback rules). They are recorded in **Part II** at the end of this document, together with the consistency review. **Where Part II differs from Part I, Part II wins.** Phase 1 is approved on the basis of Part II.

Everything below was checked against the code at commit `e497c3e` (main, clean tree) unless a line says otherwise. File references are relative to the repository root.

---

## 0. Corrections to the brief (verified mismatches)

| # | The brief says | The code says | Consequence |
|---|---|---|---|
| M1 | « Next.js » | Express 4 (ESM) + EJS + vanilla JS + Turbo Drive 8, Tailwind/Preline-built `public/css/student-ui.css`, admin panel = static HTML in `backend/public/admin/` (`backend/package.json`, `ARCHITECTURE.md` §2/§4). AGENTS rule 19: no bundler or framework. | The design uses server routes in `backend/routes/`, services in `backend/services/`, EJS pages and vanilla JS modules. No React, no RSC, no API-route conventions from Next. |
| M2 | « Reuse the existing quiz evaluation engine » | Lesson quizzes (`lessons.type='quiz'`, payload in `lessons.content`) are **graded in the browser**. `GET /api/content/lesson/:id` (`routes/content.js:158–213`) sends the whole `content`, answers included. `course-details.js:2669–2676` computes `isCorrect` and POSTs it to `/api/tracking/response`. That route (`routes/tracking.js:14–36`) stores the client's `isCorrect` and `pointsEarned` as given and does not check lesson access. | There is no server-side lesson-quiz engine to reuse. Lesson quiz results cannot earn XP until grading moves to the server. The placement/free-session quiz **is** server-graded (`scoreAnswers` in `routes/session.js:81`, answers kept server-side), so its pattern is reused. |
| M3 | « Code solved / coding with test cases / SQL » as verified events | Code Pratique runs Python only in the browser (Skulpt, plus a lazy Pyodide sandbox iframe). The server never executes student code, and there is no SQL runtime at all. AGENTS « School-Compatible Python Runtime » requires execution to stay in the browser. | A browser result can be forged, so hidden/private test cases cannot be verified today. §9 proposes an honest split: coding work earns capped **engagement** XP as « auto-vérifié », never mastery credit, until a server runner is justified and approved. |
| M4 | « Lesson completed » as a server-verified event | `POST /api/tracking/progress` marks a lesson complete on one request with any `progress` value. It checks access but asks for no watch evidence. | Lesson-completion XP needs an evidence rule first (§11, §15). |
| M5 | « Configurable school levels and branches » | The vocabulary is hard-coded: `1ere/2eme/3eme/bac` × six branches (+ `other` for independent learners), with CHECK constraints in `course_audiences`, `course_subject_levels`, `academic_change_requests`, `free_sessions`, and validation in `utils/learnerProfile.js`, `services/course-catalog.js`, `services/academic-requests.js`. | Making the levels admin-creatable would rewrite `users.class` and five constraints. That is out of proportion. The admin configures **which** levels each roadmap, activity and challenge targets, using the existing vocabulary (§10). Adding a new level stays a reviewed, additive migration. |
| M6 | « Several academic years » | No school-year entity exists. School level = `users.class`. Timed offers store a school-year access cutoff on offer terms, not a shared calendar. | « Year » here means **school level** (1ère…Bac), which already exists. A calendar school year (2026–2027) is only needed for history and seasons. It is derived from dates and needs no table in the first release (§10). |
| M7 | « Daily quiz », « multiple choice » | Lesson quizzes are exactly 3 questions (client check `questions.length !== 3`, admin builder), with five types: `multiple_choice` (single answer), `true_false`, `code_drag_drop`, `ordering`, `matching`. Multi-select does not exist. | The activity bank must not inherit the 3-question limit. Multi-select is a new type. |
| M8 | « Workers » for scheduling | No worker processes, cron or Redis exist. There are in-process timers: the recording worker (`services/recording-jobs.js`, started from `server.js:304`), offer reminders (`server.js:316–321`) and social maintenance (`services/social/maintenance.js`). PostgreSQL advisory locks are used already. | Scheduling reuses that pattern (§12). No new infrastructure. |
| M9 | « Show premium value, restrict access » | AGENTS.md says no purchase CTAs on learning pages (future Android TWA). The owner already overrode that once for locked premium lives, contained in `pathLink` (`public/js/live-session-popup.js`) — see CURRENT_STATE 2026-12-06. | The same contained-link pattern is proposed for locked premium activities. This needs the owner to confirm the override extends to learning pages (§22 Q6). |

---

## 1. Current architecture assessment

**Runtime.** One Node 20 container (Docker multi-stage, Coolify). `CMD npm run migrate && npm start`: `scripts/migrate.js` applies `database/migrations/*.sql` in name order under `pg_advisory_lock`, recording SHA-256 checksums in `schema_migrations`. `database/pending-migrations/` is never copied into the image. One `pg.Pool` (`backend/config/db.js`, max 10 connections).

**Feature readiness pattern.** New features detect their tables at runtime (`courseCatalogReady`, `academicRequestsReady`, `detectLiveFeatures`, `socialFlags()` + schema checks), so code can be deployed before the migration and stays off (503 or hidden) until it is applied. The learning engine must follow this.

**Learning data today.**
- Catalogue: `courses` → `course_modules` (reusable modules, per-course order) → `modules` → `lessons` (video/pdf/quiz, JSONB `content`). `course_audiences` (class, branch NULL = all sections), `course_categories` (`subject`/`training`), `course_category_links`, `course_subject_levels`, `courses.audience_type` (`academic`/`general`/NULL) — `services/course-catalog.js`.
- Progress: `lesson_progress` (completed, %, `last_position`), `enrollments.progress/completed_lessons` recomputed in `/api/tracking/progress`.
- Quiz answers: `quiz_responses` (client-trusted, see M2). `user_weak_topics` is read by `GET /api/tracking/weak-topics` but nothing writes to it (BUG-007).
- Bugi: `bugi_messages`, `bugi_learning_evidence` with a controlled concept taxonomy (`BUGI_CONCEPTS` in `services/bugi-learning.js`: variables, loops, lists, recursion…), daily quota per Africa/Tunis day (`services/bugi-quota.js`, `TIMEZONE = "Africa/Tunis"`).

**Access.** `utils/offerAccess.js` holds the shared SQL predicates (`enrollmentAccess(alias)`, `offerEntitlement`, `timedCourseGrant`, `liveSessionAccess`, `matchesOfferTarget`). `checkLessonAccess` (middleware/auth.js) walks lesson → module → course → enrollment. Free preview = `lessons.is_preview`. Locked-but-visible discovery exists for lives (`services/live-discovery.js`, `GET /api/live/discover`).

**Admin.** Static pages in `backend/public/admin/pages/*.html` + `admin/js/*.js`, guarded server-side by `requireAdminPage` (current DB role/status). APIs under `/api/admin/*` with `requireAdmin`. Sensitive actions go to `admin_audit_log` via `recordAdminAction(client, …)` (`services/audit-log.js`), listed at `/api/admin/audit-log`.

**Social and avatars.** `avatar_catalog` (`availability` `free`/`unlockable`, `unlock_rule` JSONB « future, unused », `rarity` incl. `legendary`, `category`), `student_avatar_choices` (personal avatar, `SOCIAL_AVATARS_ENABLED`), Camarades behind `SOCIAL_ENABLED` + `SOCIAL_PRODUCTION_ACK`. Locked Légendes are refused by the personal-avatar picker today. Durable generic rate limiter: `rate_limit_counters` + `consumeDurable()` (`services/social/rate-limits.js`). The profile has a reserved slot: `views/pages/profile/index.ejs:83` « Badges, rank and XP will live here later ».

**Tests.** `node --test` list in `backend/package.json` (38 suites). DB suites need `BUGI_QA_POSTGRES_PORT`; browser suites use headless Chrome. This machine has no Node.js, so nothing can run here (see CURRENT_STATE).

**Assessment.** The codebase is a healthy modular monolith with good habits to copy: additive migrations, runtime readiness checks, transactions with row or advisory locks, append-only audit tables, Tunis-day accounting. The two weaknesses that matter for this engine are **client-trusted learning signals** (M2, M4) and **no server code execution** (M3). Both must be designed around, not ignored.

---

## 2. Systems to reuse as they are

| System | Reuse for |
|---|---|
| `users.class` / `users.branch` vocabulary, `class='other'` for independent learners | Audience of roadmaps, activities, challenges |
| `course_categories` (kind `subject`) + `course_subject_levels` | « Matière » of competencies, activities and roadmaps (no second subject table) |
| `(class, branch NULL = every section)` row pattern of `course_audiences` + `courses.audience_type` semantics (`academic` / `general`) | Audience tables of new entities |
| `lessons`, `modules`, `course_modules` | Roadmap steps can point at existing lessons/modules instead of copying them |
| `utils/offerAccess.js` `enrollmentAccess()` | Premium activity access (§14) |
| `scoreAnswers()` pattern (`routes/session.js`) | Server-graded deterministic answers |
| `admin_audit_log` / `recordAdminAction` | Every Studio mutation and every XP adjustment |
| `avatar_catalog` (`unlockable`, `rarity`, legendary category) + personal-avatar picker | Avatar rewards |
| `rate_limit_counters` / `consumeDurable` | Submission rate limits |
| In-process timer + `pg_try_advisory_lock` pattern | Challenge pre-generation (§12) |
| Africa/Tunis day helpers (`bugi-quota.js`) | Daily/weekly periods, caps, streak days |
| `requireAdminPage`, `requireAdmin`, `authApiMiddleware`, `requireAuth` | Auth for all new routes |
| Readiness detection (`to_regclass`) + env flags | Shipping code before migrations |
| `notifications` (+ popup columns) | « Nouveau défi », « Badge débloqué » notices |

## 3. Systems that need extensions

| System | Extension | Phase |
|---|---|---|
| Lesson quiz grading | Server endpoint that grades `lessons.content` answers and returns the correction after submission; the client stops receiving answers before submitting. Behind a flag; the old path stays during transition. | 2 |
| `/api/tracking/response` | Check lesson access; ignore client `isCorrect`/`pointsEarned` for anything except legacy storage. | 2 |
| `/api/tracking/progress` | Record completion evidence (video `last_position` ≥ 80 % of `duration`, or minimum dwell time for PDFs) before emitting a `lesson.completed` event. The legacy completion behaviour is unchanged. | 2 |
| Personal avatar picker (`services/social/personal-avatars.js`) | Also offer `unlockable` avatars the student has unlocked (new `avatar_unlocks`). | 5 |
| `GET /api/tracking/weak-topics` | Read from `competency_progress`, keeping the response shape. Fixes BUG-007 without writing to `user_weak_topics`. | 4 |
| Profile « Progression » box | XP, level, badges | 2 / 5 |
| Admin sidebar | « Learning Studio » group, visible only when the flag is on and the tables exist (same rule as « Matières & formations ») | 1 |
| `rate_limit_counters` purge | Today it only runs when social flags are on (`server.js:313`); the learning engine must schedule the purge itself | 1 |

## 4. Conflicts and risks found

1. **Client-trusted learning signals** (M2, M4). Fixed in Phase 2 before any XP is awarded for quizzes or lessons.
2. **Unverifiable coding results** (M3). §9 policy.
3. **Hard-coded levels** (M5). Accepted: the vocabulary stays, targeting is configurable.
4. **Purchase CTAs on learning pages** (M9). Owner decision needed.
5. **Launch freeze on XP/badges.** Lifted by the owner on 2026-12-06. BUSINESS_RULES « Launch Scope » must be updated when Phase 1 is approved (documentation only).
6. **No public leaderboard.** Consistent with Camarades still being off pending legal review. No leaderboard in any phase of this plan; a private « ma semaine » view only.
7. **Two existing quiz models** (lesson quiz JSONB, placement `session_questions`). The activity bank becomes the third. To avoid a fourth, lesson quizzes are **not migrated** into the bank in Phase 1. A later optional step lets a lesson quiz reference bank activities (§16).
8. **Pool size 10.** Grading and XP must run as one short transaction per submission. No long transactions, no per-request Gemini calls in the submit path.
9. **`quiz_responses` and `user_weak_topics`** stay as legacy and are never read by the new engine.
10. **No Node here.** Every phase's tests must run on a machine with Node/PostgreSQL before deployment (as for current work).
11. **Migrations deploy fast** (memory: editing an applied migration caused a 503 on 2026-11-30). New SQL goes to `database/pending-migrations/`, and once promoted it is never edited.

---

## 5. Domain boundaries (modules inside the monolith)

```
backend/services/learning/
  curriculum.js        A  competencies, prerequisites, roadmaps, audiences (reuses course-catalog vocabulary)
  activities/          B  bank CRUD, versioning, public projection
    types/index.js        type registry
    types/choice.js       single + multi choice, true/false
    types/ordering.js     ordering, reorder-instructions, matching
    types/text-match.js   fill-in-code, predict-output, find-the-error
    types/code.js         coding with tests (browser-run, §9)
    types/project.js      manual review
  evaluation.js        B  grade(version, response) dispatch + attempt lifecycle
  challenges.js        C  templates, deterministic selection, lazy materialisation, calendar
  events.js            D  verified learning events (the only writer)
  xp.js                D  rules, caps, ledger, levels (only reacts to events)
  progression.js       E  competency/roadmap progress, recommendations
  achievements.js      F  conditions, unlocks, avatar rewards, active days
  access.js            H  free/premium predicates (wraps utils/offerAccess.js)
  flags.js                env flags + schema readiness
backend/routes/learning-api.js        student API  /api/learning/*
backend/routes/admin-learning-api.js  Studio API   /api/admin/learning/*
```

Dependency direction (no cycles): `curriculum` ← `activities` ← `evaluation` → `events` → (`xp`, `progression`, `achievements`). `challenges` depends on `activities` + `curriculum`. Only `events.js` is called by other domains; XP, progression and achievements subscribe through plain function calls inside the same transaction (no message bus). Existing routes (`tracking.js`, `content.js`) call `events.record()` once their evidence rules pass.

---

## 6. ERD

```mermaid
erDiagram
    course_categories ||--o{ competencies : "matière"
    competencies ||--o{ competency_prerequisites : "requires"
    competencies ||--o{ learning_activity_competencies : "tagged"
    learning_activities ||--o{ learning_activity_versions : "versions"
    learning_activities ||--o{ learning_activity_competencies : ""
    learning_activities ||--o{ learning_activity_audiences : "targets"
    learning_activities ||--o{ learning_activity_courses : "premium via"
    courses ||--o{ learning_activity_courses : ""
    course_categories ||--o{ learning_activities : "matière"

    learning_roadmaps ||--o{ roadmap_audiences : "targets"
    learning_roadmaps ||--o{ roadmap_steps : "ordered"
    roadmap_steps }o--o| learning_activities : "activity step"
    roadmap_steps }o--o| lessons : "lesson step"

    challenge_templates ||--o{ challenge_template_audiences : "targets"
    challenge_templates ||--o{ challenge_instances : "per period+audience"
    challenge_instances ||--o{ challenge_instance_items : "pinned versions"
    challenge_instances ||--o{ challenge_participations : ""
    learning_activity_versions ||--o{ challenge_instance_items : ""

    users ||--o{ learning_attempts : "submits"
    learning_activity_versions ||--o{ learning_attempts : "graded against"
    users ||--o{ learning_events : "verified"
    learning_events ||--o{ xp_ledger : "credits"
    xp_rules ||--o{ xp_ledger : "applied"
    users ||--|| user_xp_totals : "cached total"
    users ||--o{ xp_period_counters : "caps"
    xp_levels }o..o{ user_xp_totals : "derived level"

    users ||--o{ competency_progress : ""
    competencies ||--o{ competency_progress : ""
    users ||--o{ roadmap_progress : ""
    learning_roadmaps ||--o{ roadmap_progress : ""

    achievements ||--o{ user_achievements : "unlocked"
    avatar_catalog ||--o{ achievements : "reward"
    users ||--o{ avatar_unlocks : ""
    avatar_catalog ||--o{ avatar_unlocks : ""
    users ||--o{ user_active_days : "positive streaks"
```

---

## 7. Schema and relationships (proposed; nothing is created)

Conventions: UUID PKs with `gen_random_uuid()` for content, `BIGINT GENERATED ALWAYS AS IDENTITY` for high-volume logs. `TIMESTAMPTZ` everywhere. JSONB columns have a type CHECK and an `octet_length(x::text)` size CHECK, like `admin_audit_log`. Every table is new and additive. The class/branch CHECKs copy the existing vocabulary exactly.

### A. Curriculum (Phase 1)

**`competencies`** — `id`, `slug` (unique, `^[a-z0-9-]{2,60}$`), `label` (1–80), `description` (≤ 500), `subject_category_id` → `course_categories(id)` ON DELETE RESTRICT (nullable for cross-subject skills), `parent_id` → `competencies(id)` (one level of grouping), `bugi_concept` TEXT NULL UNIQUE (maps Bugi's taxonomy, lets Phase 6 use Bugi evidence), `status` (`active`/`archived`), `sort_order`, `created_at`, `updated_at`.

**`competency_prerequisites`** — PK (`competency_id`, `requires_id`), CHECK `competency_id <> requires_id`. The app rejects cycles before insert, inside a transaction holding an advisory lock. Prerequisites are **advisory** (shown as « conseillé avant »). They never hide content.

**`learning_roadmaps`** — `id`, `slug` unique, `title`, `description`, `subject_category_id` (nullable), `audience_type` (`academic`/`general`, same meaning as `courses.audience_type`; `general` = open to everyone including independent learners), `status` (`draft`/`published`/`archived`), `published_at`, `archived_at`, `created_by`, timestamps.

**`roadmap_audiences`** — (`roadmap_id`, `class`, `branch`), same CHECKs and unique `(roadmap_id, class, COALESCE(branch,''))` as `course_audiences`.

**`roadmap_steps`** — `id`, `roadmap_id` CASCADE, `position` INT, `kind` (`activity`/`lesson`/`checkpoint`), `activity_id` NULL → `learning_activities` RESTRICT, `lesson_id` NULL → `lessons` RESTRICT, `title_override`, `is_optional` BOOL. CHECK: exactly one target matches `kind`. Unique `(roadmap_id, position)` DEFERRABLE (reordering in one transaction). The same activity can appear in many roadmaps at different positions: that is the « different ordering per roadmap » requirement.

### B. Activity bank (Phase 1)

**`learning_activities`** (identity and listing data, mutable)
| Column | Notes |
|---|---|
| `id` UUID PK | |
| `type` TEXT | CHECK in the registry list (§9); new types = new CHECK via additive migration |
| `title` TEXT 1–150 | |
| `subject_category_id` | → `course_categories(id)` RESTRICT, nullable |
| `language` TEXT NULL | `python`, `sql`, `pseudo`, `none` |
| `difficulty` SMALLINT 1–5 | |
| `estimated_seconds` INT 10–7200 | |
| `audience_type` TEXT | `academic`/`general` |
| `access_level` TEXT | `free`/`premium` (default `free`) |
| `status` TEXT | `draft`/`published`/`archived` |
| `current_version_id` UUID NULL | → `learning_activity_versions(id)`; the published version students get |
| `draft` JSONB NULL | work-in-progress body + solution (admin only) |
| `created_by`, `updated_by` | → users SET NULL |
| `created_at`, `updated_at`, `published_at`, `archived_at` | |

Indexes: `(status, type)`, `(subject_category_id, status)`, `(difficulty)`, trigram not needed yet (title ILIKE with a 150-char cap is fine at bank sizes < 50k).

**`learning_activity_versions`** (immutable once written)
| Column | Notes |
|---|---|
| `id` UUID PK | |
| `activity_id` | CASCADE |
| `version` INT | unique `(activity_id, version)` |
| `schema_version` SMALLINT | body format version, for future type evolution |
| `body` JSONB | **public**: statement, options, starter code, public examples, hints |
| `solution` JSONB | **private**: answer key, accepted variants, explanation, hidden tests |
| `evaluation` JSONB | mode (`exact`/`normalized`/`browser_tests`/`manual`), scoring, normalization options |
| `created_by`, `created_at` | |

A trigger refuses UPDATE/DELETE on rows referenced by an attempt (or simply on all rows; restore = copy into a new version). Publishing = insert a new version + move `current_version_id`, in one transaction, audited.

**`learning_activity_competencies`** — PK (`activity_id`, `competency_id`), `weight` SMALLINT 1–3.
**`learning_activity_audiences`** — same shape as `course_audiences`.
**`learning_activity_courses`** — PK (`activity_id`, `course_id`); used only when `access_level='premium'`: an active enrollment in any linked course grants access (§14).

### C. Challenges (Phase 3)

**`challenge_templates`** — `id`, `title`, `cadence` (`daily`/`weekly`/`manual`), `status` (`draft`/`active`/`paused`/`archived`), `audience_type`, `audience_mode` (`per_audience` = one instance per class/branch row, `shared` = one instance for all eligible rows), `selection` JSONB (`{competencyIds[], subjectCategoryId, types[], difficulty:[min,max], items:1–5, poolSize:3–10, cooldownDays, freeOnly:true}`), `publish_local_time` TIME (Africa/Tunis, default 06:00), `starts_on`, `ends_on` DATE, timestamps, `created_by`.
**`challenge_template_audiences`** — same audience shape.
**`challenge_instances`** — `id`, `template_id` NULL (manual instances), `period_key` DATE (Tunis day, or Monday of the ISO week), `audience_key` TEXT (`bac:informatique`, `3eme:*`, `shared`), `publish_at`, `closes_at` TIMESTAMPTZ, `status` (`scheduled`/`published`/`empty`/`cancelled`), `source` (`auto`/`admin`), `empty_reason` TEXT NULL, `created_by` NULL, `created_at`. **Unique (`template_id`, `period_key`, `audience_key`)**: this makes lazy creation race-safe.
**`challenge_instance_items`** — PK (`instance_id`, `position`), `activity_id`, `activity_version_id` (pinned: editing the activity later never changes a past challenge).
**`challenge_participations`** — PK (`instance_id`, `user_id`), `item_position` (the pool item assigned to this student), `status` (`started`/`completed`), `started_at`, `completed_at`, `attempt_id`.

### D. Events and XP (events in Phase 1, XP in Phase 2)

**`learning_events`** — `id` BIGINT identity, `user_id` CASCADE, `event_type` TEXT CHECK (`lesson.completed`, `quiz.passed`, `activity.solved`, `activity.practiced`, `challenge.completed`, `chapter.completed`, `weekly.completed`, `roadmap.completed`, `project.approved`), `source_type`, `source_id` TEXT, `dedupe_key` TEXT **UNIQUE**, `verification` TEXT (`server`/`browser`/`admin`), `metadata` JSONB ≤ 2 KB, `occurred_at`. Index `(user_id, occurred_at DESC)`, `(event_type, occurred_at)`.
**`xp_rules`** — `id`, `event_type`, `label`, `xp` INT 0–500, `repeat_policy` (`once_per_source`/`once_per_period`), `daily_cap` INT NULL, `weekly_cap` INT NULL, `is_active`, `revision` INT, `updated_by`, `updated_at`. Rule edits bump `revision`. Past ledger rows keep the amount they got.
**`xp_ledger`** (append-only, trigger refuses UPDATE/DELETE) — `id` BIGINT identity, `user_id`, `amount` INT (≠ 0; negative only for `reversal`/`adjustment`), `kind` (`rule`/`adjustment`/`reversal`), `event_id` NULL → `learning_events`, `rule_id` NULL, `rule_revision` NULL, `admin_id` NULL, `reason` TEXT NULL (required for adjustments), `dedupe_key` TEXT UNIQUE, `created_at`. CHECK: `kind='rule'` ⇒ event and rule set; `kind='adjustment'` ⇒ admin and reason set.
**`user_xp_totals`** — `user_id` PK, `total_xp` INT ≥ 0, `updated_at`. This is the per-user lock row. The level is **derived** from `xp_levels` at read time, so editing thresholds never needs a backfill.
**`xp_period_counters`** — PK (`user_id`, `rule_id`, `period_key`), `xp` INT. Makes caps O(1) under the same lock.
**`xp_levels`** — `level` SMALLINT PK, `min_xp` INT UNIQUE, `label`, `badge_key` (asset path). CHECK level 1 has `min_xp = 0`.

### E. Progression (attempts in Phase 1, the rest in Phase 4)

**`learning_attempts`** — `id` UUID, `user_id`, `activity_id`, `activity_version_id`, `context_type` (`practice`/`challenge`/`roadmap`/`diagnostic`/`revision`/`quiz`), `context_id` UUID NULL, `status` (`started`/`submitted`/`abandoned`), `response` JSONB ≤ 16 KB, `score` NUMERIC(5,2), `max_score`, `is_correct` BOOL, `verification` (`server`/`browser`/`manual`), `started_at`, `submitted_at`, `review_status` NULL (`pending`/`approved`/`rejected`) for projects. Index `(user_id, activity_id, submitted_at DESC)`, `(activity_id, submitted_at)` for analytics. A partial unique index allows only one `started` attempt per (user, activity, context), which stops start-spam.
**`competency_progress`** — PK (`user_id`, `competency_id`), `attempts`, `correct`, `mastery` NUMERIC(4,3) 0–1, `status` (`new`/`practicing`/`fragile`/`solid`), `last_attempt_at`. Updated from **server-verified** attempts only.
**`roadmap_progress`** — PK (`user_id`, `roadmap_id`), `completed_steps` INT, `last_step_id`, `started_at`, `completed_at`.

### F. Achievements (Phase 5)

**`achievements`** — `id`, `slug` unique, `title`, `description`, `category` (`milestone`/`challenge`/`coding`/`consistency`/`mission`/`roadmap`), `condition` JSONB (closed list: `event_count`, `xp_total`, `level_reached`, `active_days_in_week`, `competency_solid`, `roadmap_completed`), `icon_key`, `reward_avatar_id` → `avatar_catalog` RESTRICT NULL, `status` (`draft`/`active`/`archived`), `sort_order`, timestamps.
**`user_achievements`** — PK (`user_id`, `achievement_id`), `unlocked_at`, `event_id`.
**`avatar_unlocks`** — PK (`user_id`, `avatar_id`), `source` (`achievement`/`admin`), `achievement_id` NULL, `granted_by` NULL, `unlocked_at`.
**`user_active_days`** — PK (`user_id`, `day` DATE Tunis). One row per day with ≥ 1 verified event. Used for positive streaks (« 4 jours actifs cette semaine », « meilleure série »). Nothing is ever taken away.

`avatar_catalog.unlock_rule` stays unused. The reward link lives on `achievements` (one source of truth); the doc comment is updated.

---

## 8. Reused vs new tables

| Reused unchanged (read) | Reused with new rows only | New (all additive) |
|---|---|---|
| `users` (class, branch, role, deactivated_at), `courses`, `course_categories`, `course_subject_levels`, `course_audiences`, `modules`, `course_modules`, `lessons`, `lesson_progress`, `enrollments`, `offers`, `offer_courses`, `payments`, timed-grant tables (via `offerAccess.js`), `avatar_catalog`, `student_avatar_choices` | `admin_audit_log`, `notifications`, `rate_limit_counters` | `competencies`, `competency_prerequisites`, `learning_roadmaps`, `roadmap_audiences`, `roadmap_steps`, `learning_activities`, `learning_activity_versions`, `learning_activity_competencies`, `learning_activity_audiences`, `learning_activity_courses`, `learning_attempts`, `learning_events` (Phase 1); `xp_rules`, `xp_ledger`, `user_xp_totals`, `xp_period_counters`, `xp_levels` (Phase 2); `challenge_templates`, `challenge_template_audiences`, `challenge_instances`, `challenge_instance_items`, `challenge_participations` (Phase 3); `competency_progress`, `roadmap_progress` (Phase 4); `achievements`, `user_achievements`, `avatar_unlocks`, `user_active_days` (Phase 5) |

**Not used by the engine:** `quiz_responses` and `user_weak_topics` (legacy, client-trusted or empty), `transactions` (money only; XP never shares a ledger with money), `session_questions` (placement campaigns keep their own model).

**No column is added to an existing table** in any phase. That keeps rollback to `DROP TABLE` and avoids touching hot rows such as `users`.

---

## 9. Activity evaluation architecture

**One registry, one grading entry point.** `services/learning/activities/types/index.js` maps each type to a module that exports:

```js
validate(body, solution, evaluation)   // admin save: throws a French message on invalid content
publicView(version)                    // what students may see BEFORE answering (never solution)
grade(version, response)               // → { score, maxScore, isCorrect, feedback[], reveal }
reveal(version)                        // explanation + correction, sent only AFTER submission
```

`evaluation.js` is the only caller: it loads the pinned version, checks access, calls `grade`, writes the attempt and calls `events.record()` in the same transaction.

| Type | Mode | Verified on server? | Built from |
|---|---|---|---|
| `single_choice`, `true_false` | exact | yes | lesson quiz `multiple_choice` / `true_false` shapes; `scoreAnswers` |
| `multi_choice` (new) | exact set, optional partial credit | yes | — |
| `ordering`, `reorder_instructions` | exact sequence | yes | lesson quiz `ordering` |
| `matching` | exact pairs | yes | lesson quiz `matching` |
| `fill_code` | normalized token match per blank (accepted variants list) | yes | lesson quiz `code_drag_drop` |
| `predict_output` | normalized text compare (trim, line endings, optional case/space folding) | yes | — |
| `find_error` | line number and/or choice of fix | yes | — |
| `algorithmic` | as `fill_code` / `ordering` / `predict_output` (pseudo-code in the statement) | yes | — |
| `coding` (Python with tests) | `browser_tests`: public tests run in the existing Skulpt/Pyodide runtime | **no** — `verification='browser'` | Code Pratique runtime |
| `sql` | deferred (no SQL runtime exists; a browser SQLite would be a new dependency) | — | — |
| `project` | `manual`: submission (text, link, or file via the existing R2 upload pattern), admin approves in the Studio | yes, at approval (`verification='manual'`) | `learning_resources` upload flow |

**Coding policy (honest version).**
- The browser runs the student's code against the **public** tests. The server receives the code and the claimed results, stores them, and records `activity.practiced` with `verification='browser'`.
- Browser-verified work earns **engagement XP only**, behind a dedicated rule with a low daily cap. It never updates `competency_progress` and never counts toward mastery achievements. The UI labels it « auto-vérifié ».
- Private/hidden tests are not shipped and not claimed in Phase 1–5.
- A server runner (Pyodide in a Node `worker_thread` with CPU/memory/time limits) becomes a decision only when there is demonstrated need: enough coding content and evidence of abuse or demand for certified coding results. It would be a new dependency and needs owner approval. The registry already has the `server_tests` mode slot, so adding it is not a rewrite.

**Secrets.** `publicView` builds a whitelist object (no spread of `body`). A unit test per type asserts that no `solution` key or value appears in `publicView` output. Premium bodies are only sent after `access.js` passes. Locked items return metadata only (§14).

**Reuse in many places.** An attempt carries `context_type`/`context_id`, so the same activity version is used in practice, challenges, roadmaps, diagnostics, revision and (later) lesson quizzes, with a single grading path.

**Lesson quizzes.** Phase 2 adds `POST /api/learning/lesson-quiz/:lessonId/submit`. It grades `lessons.content` on the server with the same graders (the five existing types map 1:1), returns per-question corrections, and emits `quiz.passed` when all 3 are correct (threshold configurable). The quiz player then fetches a stripped payload (no `answer` fields). Old clients keep working during a transition window behind `LEARNING_QUIZ_SERVER_GRADING`.

---

## 10. Multi-class curriculum and competency architecture

- **Levels.** The existing vocabulary (`1ere`, `2eme`, `3eme`, `bac` × `lettres`, `mathematiques`, `informatique`, `sciences`, `technique`, `economie`; `branch NULL` = every section; `1ere` has no branch) is reused in every audience table. Independent learners (`users.class='other'`) see only `audience_type='general'` content, exactly as the course catalogue does (BR-34). This keeps one definition of « who is this for » across courses, lives, activities, roadmaps and challenges.
- **Matching.** One SQL helper (`audienceMatch` style, from `services/course-catalog.js`) is generalized in `curriculum.js`: `academic` entity matches when a row has the student's class and (`branch IS NULL OR branch = student.branch`); `general` matches everyone.
- **Matière.** `course_categories` (kind `subject`) is the subject of competencies, activities and roadmaps. Its `course_subject_levels` restrict which levels may use it, with the same server check as courses.
- **Competencies** are shared, reusable and level-independent. Their level relevance comes from the activities that use them. A competency like « boucles for » serves 2ème, 3ème and Bac Info without duplication.
- **Roadmaps** are independent ordered lists of steps. They point at bank activities or existing lessons. Several roadmaps can share steps in different orders. Prerequisites are advisory.
- **School year (2026–2027).** It is derived from dates when needed (history filters, « saison »). There is no table until a real need appears, for example per-year roadmaps. Then it is an additive `academic_years` table and a nullable FK, with no rewrite.
- **Class change.** When an admin approves an `academic_change_request`, the student's new class immediately changes which content matches. Attempts, XP and achievements are kept: progress belongs to the student, not to the class.

---

## 11. XP event and transaction architecture

**Flow for one submission:**

```
POST /api/learning/attempts/:id/submit
 BEGIN
   SELECT … FROM learning_attempts WHERE id=$1 AND user_id=$2 AND status='started' FOR UPDATE
   access check (audience + premium)                     → 403
   grade(version, response)                              (pure, in memory)
   UPDATE learning_attempts SET status='submitted', …
   events.record({ type:'activity.solved', dedupe_key:'activity.solved:'||user||':'||activity })
     INSERT … ON CONFLICT (dedupe_key) DO NOTHING RETURNING id   -- repeat solves → no event
   if event inserted and XP enabled:
     SELECT … FROM user_xp_totals WHERE user_id=$1 FOR UPDATE   -- per-user serialization
       (INSERT … ON CONFLICT DO NOTHING first, to create the row)
     rule = cached xp_rules[event_type] (active)
     cap  = xp_period_counters for today/this week (Tunis)
     amount = min(rule.xp, remaining cap)  → 0 means « plafond atteint », no ledger row
     INSERT xp_ledger (… dedupe_key='xp:'||event_id)        -- second idempotency layer
     UPDATE xp_period_counters, user_xp_totals
   progression.apply(…)    achievements.check(…)          (same transaction, Phase 4/5)
 COMMIT
```

**Rules:**
- The frontend never sends an XP amount, a correctness flag that is trusted, or an event type. It sends answers.
- Idempotency at two levels: `learning_events.dedupe_key` (one event per source per student, or per period for periodic events, e.g. `challenge.completed:<instance>:<user>`) and `xp_ledger.dedupe_key`.
- Repeats: a second correct solve of the same activity is recorded as an attempt (useful for revision and mastery) but creates no new event and gives no XP.
- Caps: per rule per Tunis day and ISO week, stored in `xp_period_counters`. Caps apply equally to free and premium students.
- Concurrency: the `user_xp_totals` row lock serializes one student's XP writes (the same pattern as the wallet's `users` row lock). Different students never block each other.
- Adjustments: `POST /api/admin/learning/xp/adjustments` writes a `kind='adjustment'` row with admin and reason, plus an `admin_audit_log` entry. Corrections are reversals, never edits.
- Levels: derived from `xp_levels` thresholds at read time. Changing thresholds is immediate and needs no backfill.
- **Engagement vs mastery.** XP measures verified effort (engagement). Mastery lives in `competency_progress`, computed only from server-verified attempts. The UI never presents XP as a grade: « XP = ton effort ; Maîtrise = ce que tu sais faire ».

**Initial rule proposal** (owner to adjust in the Studio):

| Event | XP | Repeat | Daily cap |
|---|---|---|---|
| `lesson.completed` (with evidence) | 10 | once per lesson | 60 |
| `quiz.passed` (server-graded) | 15 | once per quiz | 60 |
| `activity.solved` (server-verified) | 5–20 by difficulty | once per activity | 100 |
| `activity.practiced` (browser-verified code) | 5 | once per activity | 20 |
| `challenge.completed` (daily) | 25 | once per instance | — |
| `weekly.completed` | 60 | once per week | — |
| `chapter.completed` | 30 | once per chapter | — |
| `roadmap.completed` | 100 | once per roadmap | — |

---

## 12. Daily challenge selection and scheduling

**Selection (deterministic, explainable, no randomness that looks like gambling):**
1. Candidates: `status='published'`, matching the template audience, `access_level='free'` for daily challenges (H), filtered by competencies, types and difficulty range.
2. Cooldown: exclude activities used by this template in the last `cooldownDays` instances.
3. Order by `md5(template_id || period_key || activity_id)`. The same inputs always give the same pool, so the admin preview equals what students get, and concurrent creation agrees.
4. Take `poolSize` items (default 5). Pin their current versions in `challenge_instance_items`.
5. If there are fewer candidates than `items`, mark the instance `empty` with `empty_reason='not_enough_content'`. **Never** borrow content from another class unless the template is explicitly `shared` across those audiences.

**Per-student « not already completed »:** at the student's first open, the server assigns the first pool item the student has not already solved (`challenge_participations.item_position`). If the student already solved all the pool, they get the first item as revision, which counts for the challenge but gives no extra `activity.solved` XP. One shared instance per audience keeps the calendar readable, and personal assignment avoids repeats.

**Empty days.** The student sees a kind state: « Pas de défi pour ta classe aujourd'hui » with a link to their roadmap or revision. There is no penalty and no streak loss. The Studio calendar flags upcoming empty days in advance (14-day dry run) so the admin can add content or override.

**Scheduling on the current hosting (no cron, no worker):**
- **Lazy materialization (primary).** `GET /api/learning/today` computes the Tunis `period_key` with `(now() AT TIME ZONE 'Africa/Tunis')::date`. For each active template matching the student, it does `INSERT … ON CONFLICT (template_id, period_key, audience_key) DO NOTHING`, then reads the row. Visibility is `publish_at <= now()`, so nothing has to « flip » at 06:00. Correct even after a restart or downtime.
- **Pre-generation (optional).** An in-process ticker every 15 minutes (same style as `sendOfferExpiryReminders` in `server.js`), behind `LEARNING_CHALLENGE_SCHEDULER_ENABLED`, wrapped in `pg_try_advisory_lock` so a second container skips. It creates the next 2 days of instances and sends « Nouveau défi » notifications. If it is off or fails, lazy creation still works.
- **Admin overrides.** The admin can replace the items of a future or current instance (`source='admin'`, audited), cancel one, or create a manual instance. Past instances are read-only history.
- **Timezone.** All period math is done in SQL with `Africa/Tunis` (PostgreSQL tzdata), like `bugi-quota.js`. Tunisia has no DST today; using the zone name keeps it correct if that changes. Weekly period = ISO week starting Monday 00:00 Tunis.

---

## 13. Learning Studio architecture

- **Pages** (static HTML + vanilla JS, same design system and `admin.css`, `requireAdminPage`): `admin/pages/learning-programmes.html` (Programmes scolaires: matières × levels, reusing « Matières & formations » data), `learning-roadmaps.html`, `learning-competencies.html`, `learning-bank.html`, `learning-challenges.html` (templates + Calendrier de publication), `learning-xp.html` (rules + levels + adjustments), `learning-achievements.html` (achievements + reward avatars), `learning-analytics.html`. One page per section keeps deep links stable and pages small. The sidebar group « Learning Studio » appears only when the flag is on and the Phase 1 tables exist.
- **Shared admin JS:** `admin/js/learning-studio.js` (list table with search, filters, keyset pagination, bulk bar, status chips) and `admin/js/learning-activity-editor.js` (type-specific forms from the registry's admin schema).
- **Drafts and versions.** Editing writes `learning_activities.draft`. « Publier » validates and creates an immutable version. « Historique » lists versions with author and date. « Restaurer » copies an old version into the draft. « Archiver » hides the activity from new selections, while past attempts and challenge items still resolve.
- **Preview.** « Aperçu élève » renders the `publicView` with the student component in a dialog, and « Tester la correction » runs `grade` on a sample answer without saving an attempt.
- **Bulk actions:** publish, archive, set competency, set audience, set access level. Each action is one transaction with one audit entry listing the IDs (capped at 100 per request).
- **Audit.** Every mutation calls `recordAdminAction` with `subject_type` `learning_activity`/`roadmap`/`challenge`/`xp_rule`/`achievement`, and the item page shows its audit history (`/api/admin/audit-log?subject=…`, small extension of `listAdminActions`).
- **Analytics** (Phase 6): success rate and median time per activity, weak competencies by class, challenge participation per day, empty-day count. These are read-only SQL aggregates over indexed columns.

---

## 14. Free and premium strategy

- **Free students get real value:** published `free` activities, every daily challenge (forced free), free roadmap steps, XP, levels, achievements, avatar rewards, and the existing Bugi free quota (unchanged, 3/day).
- **Premium adds** (unchanged): structured courses, lives, replays, the Bugi offer quota. **New:** `premium` bank activities (comprehensive revision sets, full roadmaps) linked to courses through `learning_activity_courses`. Access = an active enrollment in any linked course, using `enrollmentAccess('e')`. So it automatically follows offers, timed grants, expiry and revocation. No new payment logic.
- **Locked, not hidden.** A premium item shows title, type, duration, difficulty and competencies with a lock and « Inclus dans une offre Premium ». The body, hints and solution are never sent. The link to offers goes through one contained helper (the `pathLink` pattern), so a future Android build can hide it in one place. This needs owner confirmation (§22 Q6).
- **No paid XP advantage.** The same rules and caps apply to everyone, and daily challenges (the main XP source) are free. Premium students can reach their caps on more varied content, but not exceed them.
- **Purchases.** No change to offers, payments, enrollments or `/api/purchase/*`.

---

## 15. Security and anti-abuse

| Threat | Control |
|---|---|
| Forged correctness or XP | Server grading only; client sends answers; XP computed from rules; `browser` results never give mastery |
| Answer leakage | Whitelisted `publicView`; correction only after submit; per-type leak tests; premium bodies only after access check |
| Replay / double submit | Attempt row lock + `status='started'` check; event and ledger `dedupe_key` UNIQUE |
| Answer enumeration (submit, see correction, retry) | Correction reveal ends that attempt; a new attempt on a solved activity gives no XP; a second-try-correct still counts for mastery with a lower weight |
| Start/submit spam | `consumeDurable` limits (e.g. 30 submits / 5 min per student), one open attempt per activity/context, 16 KB response cap |
| Fake lesson completion | `lesson.completed` event requires `last_position ≥ 0.8 × duration` for videos (already saved by `/api/tracking/position`) or ≥ 60 s between open and completion for other lessons |
| Speed farming | Server measures `submitted_at - started_at`; suspiciously fast correct submissions still count but are flagged for analytics, never auto-punished |
| Audience/premium bypass by ID | `access.js` check on start AND submit; 404 for unpublished items |
| Admin abuse | `requireAdmin` + `requireAdminPage`; every change and every XP adjustment audited with reason |
| Identity | `req.user.id` only (AGENTS rule 7); deactivated accounts already blocked by `authApiMiddleware` |
| Wellbeing | No loot boxes, random rewards, countdown pressure, public ranking, or losses for missed days; streaks are positive-only; copy never shames (« Pas grave, reprends quand tu veux ») |

---

## 16. Migration and backward compatibility

- Each phase ships **one** SQL file written to `database/pending-migrations/` (e.g. `2026MMDD0001_learning_core.sql`). It is promoted to `database/migrations/` unchanged only after owner approval, and never edited afterwards.
- All files are additive: `CREATE TABLE IF NOT EXISTS`, new indexes, triggers on new tables only. There are no `ALTER` on existing tables, no backfill of existing rows, and no `DROP`.
- Code first: routes return 404 while the flag is off and 503 while the tables are missing (`flags.js` readiness check). Existing pages are unchanged until the flag is on.
- Flags: `LEARNING_ENGINE_ENABLED` (student API + Studio), `LEARNING_XP_ENABLED`, `LEARNING_CHALLENGES_ENABLED`, `LEARNING_CHALLENGE_SCHEDULER_ENABLED`, `LEARNING_QUIZ_SERVER_GRADING`, `LEARNING_ACHIEVEMENTS_ENABLED`. A pilot list (like `SOCIAL_PILOT_USER_IDS`) allows testing with a few accounts in production.
- Lesson quizzes: `lessons.content` is unchanged. The server-graded path reads the same JSON, so no data migration is needed. The old client path stays until the new one is verified, then is removed in a later commit.
- `tests/session-migration-compatibility.test.js` and `production-readiness.test.js` list the migration inventory and must be updated with each promoted file (this was missed before; see CURRENT_STATE 2026-12-04).
- Rollback per phase = turn the flag off (instant), then if needed `DROP TABLE` the phase's tables in reverse dependency order. No existing data depends on them.

## 17. Performance

- Hot paths: `GET /api/learning/today` (≤ 3 queries, uses unique-key lookups), submit (one transaction, ≈ 8 short statements). Both fit the 10-connection pool at the current scale.
- Config tables (`xp_rules`, `xp_levels`, active templates) are cached in process for 60 s and invalidated on Studio writes. With several containers, the 60 s TTL bounds staleness.
- Volume: 2,000 active students × 15 attempts/day ≈ 30k attempts/day ≈ 11M/year. Indexed lookups stay fast. Plan: partition `learning_attempts` by month or aggregate older rows when it passes ~20M rows (Phase 6 decision, not now).
- JSONB size CHECKs prevent oversized rows. Bank listing uses keyset pagination (`updated_at, id`), never OFFSET over large sets.
- Student pages load data with one fetch and keep JS small. Code Pratique stays lazily loaded only for coding activities (AGENTS runtime rule).
- Mobile-first: activity player built for 320 px+, 44 px targets, works with the virtual keyboard (`visualViewport`), Android back closes sheets via `history.pushState` (AGENTS Android rules).

## 18. API contracts

All JSON, French user-facing `error` messages, `Cache-Control: private, no-store`. Identity always from the JWT.

**Student** (`routes/learning-api.js`, `authApiMiddleware`):

| Method & path | Request | Response | Errors |
|---|---|---|---|
| `GET /api/learning/today` | — | `{ periodKey, daily:{instanceId, status:'available'|'completed'|'empty', activity?:PublicActivity, emptyMessage?}, weekly:… }` | 404 flag off, 503 not migrated |
| `GET /api/learning/activities/:id` | — | `{ activity: PublicActivity }` or `{ locked:true, meta }` | 404 unpublished/not in audience |
| `POST /api/learning/attempts` | `{ activityId, context:{type,id?} }` | `{ attemptId, startedAt, activity: PublicActivity }` (reuses the open attempt if one exists) | 403 premium, 404, 429 |
| `POST /api/learning/attempts/:id/submit` | `{ response }` (type-specific, ≤ 16 KB) | `{ score, maxScore, isCorrect, feedback[], reveal, xp:{awarded, capped, total, level}, achievements:[…] }` | 409 already submitted (returns the stored result), 422 invalid shape, 429 |
| `POST /api/learning/lesson-quiz/:lessonId/submit` (Phase 2) | `{ answers:[…3] }` | `{ results:[{correct, correction}], passed, xp }` | 403, 404 |
| `GET /api/learning/progress` | — | `{ xp:{total, level, next}, week:{activeDays[]}, competencies:[{id,label,status}] }` | |
| `GET /api/learning/xp/history?before=` | — | keyset page of ledger rows (amount, label, date) | |
| `GET /api/learning/roadmaps` / `:id` | — | audience-filtered list / steps with per-step state and lock metadata | |
| `GET /api/learning/achievements` | — | all active achievements with `unlockedAt` or progress hint | |

**Admin** (`routes/admin-learning-api.js`, `requireAdmin`, every write audited):
`GET/POST/PUT /api/admin/learning/competencies[/:id]`, `POST …/:id/archive`;
`GET /api/admin/learning/activities?q=&type=&status=&competency=&class=&branch=&access=&cursor=`, `POST` (create draft), `PUT /:id/draft`, `POST /:id/publish`, `POST /:id/archive`, `GET /:id/versions`, `POST /:id/versions/:v/restore`, `POST /:id/preview-grade`, `POST /bulk` `{action, ids[≤100], value}`;
`GET/POST/PUT /api/admin/learning/roadmaps[/:id]`, `PUT /:id/steps` (whole ordered list, transactional);
`GET/POST/PUT /api/admin/learning/challenge-templates[/:id]`, `GET /api/admin/learning/challenges/calendar?from=&to=` (includes dry-run for future days), `PUT /challenges/instances/:id/items`, `POST /challenges/instances/:id/cancel`;
`GET/PUT /api/admin/learning/xp/rules`, `GET/PUT /xp/levels`, `POST /xp/adjustments {userId, amount, reason}`, `GET /xp/users/:id/ledger`;
`GET/POST/PUT /api/admin/learning/achievements[/:id]`;
`GET /api/admin/learning/analytics/{activities|competencies|challenges}`.

## 19. Testing and acceptance

- **Pure unit tests (no DB):** every grader (correct, wrong, malformed, normalization edge cases, Arabic/French text), `publicView` leak tests, selection determinism, Tunis period keys (23:30 UTC = next Tunis day; ISO week boundaries), cap arithmetic, level derivation.
- **DB suites** (`BUGI_QA_POSTGRES_PORT`): migration applies twice cleanly through `scripts/migrate.js`; append-only triggers; two concurrent submits of the same attempt → one event, one ledger row; two concurrent `today` calls → one instance; caps under concurrency; premium access follows enrollment expiry and revocation; audience after a class change.
- **Security suite additions:** no new route without auth middleware (the existing route inventory test); student cannot reach `/api/admin/learning/*`; `zoom_start_url`/`password_hash` never appear (existing checks).
- **Browser suites:** activity player and Studio at 320/375/390/768/1280/1440, no horizontal overflow, 44 px targets, keyboard focus, back closes dialogs.
- **Regression:** the full `npm test` list must stay green, especially `course-catalog`, `learning-player`, `lesson-completion`, `security`, `personal-avatars`, `session-migration-compatibility`, `production-readiness`.

## 20. Phased roadmap

The proposed order is kept, with one evidence-based change: the **verified event log moves into Phase 1**. Attempts recorded from day one then carry trustworthy events, so Phase 2 only adds the ledger on top. It never has to reconstruct history, and XP for work done between Phase 1 and Phase 2 can be credited from real events if the owner wants that.

### Phase 1 — Curriculum, competencies, activity bank, attempts, event log
- **Scope:** competencies + prerequisites; activity bank with versioning, audiences, competencies and free/premium; graders for the deterministic types (single/multi choice, true/false, ordering, reorder, matching, fill_code, predict_output, find_error); attempts and `learning_events` (no XP); Studio pages Compétences + Banque d'exercices (search, filters, keyset pagination, bulk, preview, drafts, versions, archive, audit); a minimal student « Entraînement » player at `/app/entrainement` (deep-linkable, behind flag + pilot list). Roadmap tables are created but have no UI yet.
- **Dependencies:** owner answers §22 Q1–Q3, Q6.
- **Files:** `services/learning/{flags,curriculum,access,evaluation,events}.js`, `services/learning/activities/**`, `routes/learning-api.js`, `routes/admin-learning-api.js`, mount in `server.js`, `routes/pages.js` (page), `views/pages/learning/*.ejs`, `public/js/learning-player.js`, `public/admin/pages/learning-{competencies,bank}.html`, `public/admin/js/learning-*.js`, sidebar partials, tests.
- **DB:** pending `…_learning_core.sql`: `competencies`, `competency_prerequisites`, `learning_roadmaps`, `roadmap_audiences`, `roadmap_steps`, `learning_activities`, `learning_activity_versions`, `learning_activity_competencies`, `learning_activity_audiences`, `learning_activity_courses`, `learning_attempts`, `learning_events`.
- **Risks:** type registry design locks in the JSON shapes (mitigated by `schema_version`); Studio scope creep.
- **Acceptance:** an admin creates, previews, publishes, edits (new version) and archives an activity of each deterministic type; a pilot student solves it; the result is server-graded; no solution reaches the browser before submit; one `activity.solved` event per student and activity.
- **Regression tests:** full `npm test`; new `learning-graders`, `learning-bank-db`, `learning-api-security`, `learning-player-browser` suites.
- **Rollback:** flag off; `DROP` the 12 tables in reverse order.

### Phase 2 — Verified legacy signals, XP ledger, levels
- **Scope:** server grading for lesson quizzes + stripped payload; access check on `/api/tracking/response`; evidence rule for `lesson.completed`; `xp_rules`, ledger, totals, period counters, levels; Studio « XP et niveaux » + adjustments; profile « Progression » box shows XP and level (the reserved slot); XP toast after a submit.
- **Dependencies:** Phase 1; owner XP values; **assets: XP icon, level badges** (§21).
- **DB:** pending `…_learning_xp.sql` (5 tables).
- **Risks:** changing quiz grading touches a live student feature (flagged, both paths tested); perceived XP inflation (caps).
- **Acceptance:** concurrent double submit → one ledger row; cap reached → 0 XP with « plafond du jour atteint »; adjustment audited; level changes when thresholds change, with no backfill; the quiz looks and behaves as before, except that each answer is checked by the server (a network error shows a retry instead of a silent client-side result).
- **Rollback:** flags off (`LEARNING_XP_ENABLED`, `LEARNING_QUIZ_SERVER_GRADING`) restore today's behaviour; drop XP tables.

### Phase 3 — Daily and weekly challenges
- **Scope:** templates, deterministic selection, lazy materialization, optional scheduler, per-student assignment, empty-day handling, Studio « Défis » + « Calendrier de publication » with 14-day dry run and overrides, dashboard « Défi du jour » card, notifications.
- **Dependencies:** Phase 1 (bank), Phase 2 (XP for `challenge.completed`; challenges can ship without XP if needed).
- **DB:** pending `…_learning_challenges.sql` (5 tables).
- **Risks:** not enough content per class (empty days are visible in advance in the calendar); timezone bugs (dedicated tests).
- **Acceptance:** two simultaneous first visits create one instance; 23:59 vs 00:01 Tunis give different instances; a class without content sees the empty state, never another class's content; an admin override is audited and shows to students.
- **Rollback:** flag off; drop tables.

### Phase 4 — Roadmaps and competency progression
- **Scope:** roadmap Studio (ordering, steps from bank or lessons, audiences), student roadmap pages with per-step state, `competency_progress` updates from server-verified attempts, `roadmap_progress`, `chapter.completed`/`roadmap.completed` events, rule-based recommendations, `GET /api/tracking/weak-topics` served from competencies (BUG-007 closed).
- **DB:** pending `…_learning_progression.sql` (2 tables).
- **Acceptance:** the same activity in two roadmaps with different positions; mastery moves only with server-verified attempts; recommendations never suggest premium-locked items as the main action.
- **Rollback:** flag off; drop tables; weak-topics route falls back to the legacy query.

### Phase 5 — Achievements, rewards, avatars, positive streaks
- **Scope:** achievement conditions (closed list), unlock checks in the submit transaction, `avatar_unlocks` + picker integration (legendary avatars become reachable), weekly active days, profile badges, Studio « Achievements » + « Récompenses ».
- **Dependencies:** Phase 2; **assets: badge frame + icons, unlockable avatars** (§21).
- **DB:** pending `…_learning_achievements.sql` (4 tables).
- **Acceptance:** an unlock is granted once under concurrency; a reward avatar appears in the picker only after its unlock; nothing is removed after missed days.
- **Rollback:** flag off; picker returns to free-only; drop tables (avatars stay in the catalogue).

### Phase 6 — Adaptive learning, analytics, conversion
- **Scope:** Studio analytics; diagnostics (an activity set mapped to competencies) feeding recommendations; optional Bugi evidence via `competencies.bugi_concept`; measured, non-pushy premium discovery (locked items in revision sets). The server coding runner is reconsidered only here, with evidence.
- **DB:** possibly none; aggregates or partitioning decided on real volumes.

---

## 21. Assets the owner offered to create

| Asset | For | Format suggestion | Needed by |
|---|---|---|---|
| XP icon (small, works at 16–24 px) | toasts, profile, history | SVG, single colour + brand orange variant | Phase 2 |
| Level badges (e.g. 10 levels, same family, increasing richness) | profile « Progression », level-up dialog | SVG or transparent WebP 256×256, < 30 KB each | Phase 2 |
| « Défi du jour » / « Défi de la semaine » icons | dashboard card, calendar | SVG | Phase 3 |
| Mini Bugi for empty days (« pas de défi aujourd'hui ») and challenge done | empty/success states | transparent WebP, ≤ 640 px wide | Phase 3 |
| Achievement badge frame + ~12 icons (first lesson, first challenge, 7 active days, first roadmap, coding, weekly mission…) | profile badges | SVG preferred, or WebP 256×256 | Phase 5 |
| Unlockable avatars (Légendes already exist in the catalogue) | rewards | existing avatar upload flow | Phase 5 |

The brand colours, Tajawal and the Mini Bugi style already used on the dashboard keep everything consistent.

## 22. Decisions needed from the owner before Phase 1

1. **First audience and subject:** which classes and branches (e.g. Bac Informatique + 3ème Informatique) and which matière get the first bank content?
2. **Premium mapping:** link premium activities to courses (recommended: they follow existing offers and expiry automatically), or « any active paid offer »?
3. **Coding XP:** accept that browser-checked coding earns small, capped engagement XP labelled « auto-vérifié » and no mastery credit until a server runner is justified?
4. **Daily challenge shape:** how many activities per day (1 recommended for a 5-minute habit), publish time (06:00 Tunis proposed), week starting Monday?
5. **Lesson quizzes:** approve moving their grading to the server in Phase 2 (same UI; needs the network when answering)?
6. **Locked premium items in learning pages** with a contained « Découvrir l'offre » link, as already accepted for lives (AGENTS.md conflict)?
7. **Visibility:** XP and badges private to the student (no leaderboard, not shown in Camarades) — confirm?

---
---

# Part II — Owner decisions and revised architecture (2026-12-06)

## II.1 Owner answers to §22

| Q | Decision | Effect on the design |
|---|---|---|
| Q1 | First content: informatique for 2ème Info, 3ème Info, Bac Info and Bac scientifique branches. The core must support **every** academic audience and independent learners from day one. New subjects, programmes, competencies and activities are created in the admin, without code. A new official class or branch may need a reviewed migration. | No launch audience is hard-coded anywhere. Audiences are rows (§II.3). |
| Q2 | Premium activities are linked to specific courses and inherit those courses' offers, enrollment, expiry and entitlements. Several courses per activity are allowed. Buying « any offer » never opens all premium activities. | `learning_activity_courses` + `enrollmentAccess()` (unchanged from Part I §14). |
| Q3 | Browser coding: 5 XP per eligible activity, at most 20 browser-practice XP per day, no repeat XP, **no mastery credit**, no verified coding achievement from browser results. Configurable and independently disableable. Provenance stored. No server runner in Phase 1. | `verification` column on attempts and events (`server` / `browser` / `manual`). Browser coding is not in Phase 1. |
| Q4 | One daily challenge per student, one activity, published 06:00 Africa/Tunis, weeks start Monday, always free, automatic + manual scheduling, audited overrides that keep history, shared across compatible classes, never irrelevant content. Must grow to multi-activity challenges. Lazy creation, no cron/Redis/worker. | Participation schema revised in §II.8 (item-level progress). Phase 3. |
| Q5 | Move lesson-quiz grading to the server in Phase 2, as a **security fix**: no answers before an authorized submission, lesson access checked, client correctness/XP ignored, flags and regression tests. Report independent access weaknesses. | §II.10 lists the weaknesses to fix regardless of the engine. |
| Q6 | « Don't hide value. Restrict access. » Locked premium items show metadata only, with a contextual « Découvrir l'offre » through the contained `pathLink`-style helper, hideable for Android/TWA. No aggressive sales popups. | Player shows a lock card; one helper owns the link (§II.11). |
| Q7 | XP, ranks, badges, achievements and statistics stay **private**. No leaderboard, nothing published to Camarades. A future opt-in privacy setting is possible but not built. | No `visibility` column now; a future `learning_privacy_settings` table is additive. |

## II.2 Consistency review — result

The owner's requirements fit the Part I architecture **without an incompatible database change or a duplicated system**. One concept was missing and is added: the **learning programme** (§II.3). It is a learning container, not a second course or enrollment system:

| Concept | Where it lives | Owns |
|---|---|---|
| School class and branch | `users.class` / `users.branch` (unchanged) | Eligibility for academic content only |
| Educational subject | `course_categories` (`subject` and `training` kinds, unchanged) | Taxonomy shared by courses, programmes, competencies, activities |
| Learning programme | **new** `learning_programmes` | A coherent path of learning: « Bac Informatique », « English », « Cybersécurité » |
| Programme-specific level | **new** `learning_programme_levels` | « Bac », « B1 », « Débutant »… per programme |
| Course and commercial entitlement | `courses`, `offers`, `enrollments`, timed grants (unchanged) | Who paid for what; premium access |
| Roadmap | Phase 4 `learning_roadmaps`, now **belonging to a programme** | An ordered route inside one programme |
| Student participation | **new** `learning_programme_memberships` | « I follow English B1 », free, joinable and leavable |

Why memberships do not duplicate `enrollments`: an enrollment is a **commercial entitlement to a course** (it carries `amount_paid`, `offer_id`, expiry, and is created by purchases and admin authorizations). A membership is a **free learning choice** with no money, no course and no expiry. Joining or leaving a programme never touches enrollments, offers, payments or the school profile, and premium items inside a programme still require their own course entitlement.

Why `course_categories` is not reused as the programme: a category is a catalogue label (« Marketing »). It has no levels, no participation, no status, and courses already rely on its semantics. A programme points at a category as its subject.

**Conflicts that remain (none blocking):**
1. New official classes or branches still need a reviewed migration (accepted by the owner in Q1).
2. AGENTS.md purchase-CTA rule vs. locked premium links: overridden by the owner (Q6), contained in one helper.
3. Playback telemetry cannot prove attention (§II.9): accepted and labelled as such.

## II.3 Universal programme model

- **Academic programme** (`kind='academic'`, e.g. « Bac Informatique »): followed **automatically** by every student whose class and branch match one of its `learning_programme_audiences` rows. There is no membership row to create. School class is the eligibility dimension.
- **Independent programme** (`kind='independent'`, e.g. « English », « Cybersécurité », a professional formation): open to every learner, including students with a school class, but followed **only after an explicit « Rejoindre »**. A published general programme is *discoverable*, never automatically *active* for everyone.
- Joining creates or reactivates a membership row (`status='active'`, optional starting level). « Quitter » sets `status='left'`: history, attempts and events are kept, and re-joining restores them.
- A student can follow any number of programmes at once. The mandatory scenario — Bac Info roadmap + English B1 + Cybersécurité + a professional formation — is: one academic programme matched by class, plus three memberships. Each programme has its own competencies (through `learning_programme_competencies`), its own activity list (through `learning_activity_programmes`) and its own progress view. The account keeps **one** XP balance, one level and one reward inventory (Phase 2/5 tables are per user, not per programme).
- **Competencies are shared, programme membership of a competency is a link.** « Boucles » can belong to « Bac Informatique » and to « Python pour débutants » without being duplicated. Mastery (Phase 4) is per competency per student. A programme's progress is the aggregate over its own competencies and activities, so programmes stay independent while a skill learnt once counts everywhere it is relevant. Tradeoff: two programmes cannot hold two different mastery values for the same skill; that is intended (one skill, one truth).
- **Activities can serve several programmes**, each with its own optional level (`learning_activity_programmes.level_id`) and order. Activity history is per activity; a programme view filters it by the programme's activities, so history is not duplicated and one solve counts once for rewards.
- Discovery UI in Phase 1 is minimal: the « Entraînement » page lists « Mes programmes » (followed) and « Découvrir » (joinable independent programmes) with Rejoindre/Quitter. Richer discovery (catalogue integration, recommendations) comes later.

## II.4 Language, subject and level are separate fields

| Concept | Column | Values |
|---|---|---|
| Content language (the language the student reads) | `content_locale` on programmes and activities | `fr`, `ar`, `en`, … (BCP-47 short form, CHECK `^[a-z]{2}(-[A-Z]{2})?$`) |
| Programming language (only for code content) | `programming_language` on activities, NULL otherwise | `python`, `sql`, `javascript`, … |
| Educational subject | `subject_category_id` → `course_categories` | Informatique, Anglais, Marketing… |
| Educational level | academic: audience rows (class/branch); programme-specific: `learning_programme_levels` (CEFR `b1`, `debutant`…); generic: `difficulty` 1–5 | |

There is no single ambiguous « language » field.

## II.5 Universal activity contract and extension points

The core tables (`learning_activities`, versions, attempts, events) contain **no programming-specific column** other than the optional `programming_language` tag. Everything type-specific lives in the versioned `content` / `solution` / `evaluation` JSON, owned by the type module.

A type module (`backend/services/learning/types/<type>.js`) provides:
- `validate(content, solution)` → normalized `{content, solution, evaluation}` or path-precise errors (also used by import);
- `publicView(version, seed)` → whitelist object for students (no solution fields; deterministic shuffles);
- `grade(version, response, seed)` → `{score, maxScore, isCorrect, details}`;
- `reveal(version)` → correction + explanation, only after submission;
- `example` → used by the import template;
- `evaluationMode` → `server` (Phase 1 types), later `browser`, `manual`.

The student renderer is a matching function in `public/js/practice-player.js` (`renderers[type]`), the admin form a matching builder in `public/admin/js/learning-bank.js`. **Adding a type = one server module + one renderer + one admin form + a CHECK value in an additive migration.** Attempts, events, XP, challenges and progression never change.

Documented future types and their needs:

| Future type | Mode | Extra need |
|---|---|---|
| Vocabulary, sentence ordering, text comprehension | `server` (exact / normalized) | none |
| Image-based question | `server` | media assets |
| Audio listening | `server` | media assets (audio) |
| Writing, speaking, teacher-reviewed assignment, file submission, practical project | `manual` | review queue + uploads |
| Coding with tests, SQL | `browser` (Q3 rules) | Code Pratique runtime |

**Media plan (not built now):** an additive `learning_activity_assets` table (activity version, kind, R2 `object_key` under `learning-activities/`, content type, size), uploads through short-lived signed PUT URLs and downloads through short-lived signed GET URLs after the same access check as the activity, exactly like `learning_resources`. Version rows reference asset IDs, so an old version keeps its media.

## II.6 Phase 1 schema (authoritative; replaces Part I §7 A, B and E for Phase 1)

One file: `database/migrations/202612060003_learning_core.sql` (held in `pending-migrations/` until promoted unchanged on 2026-12-07 with owner approval; see `docs/LEARNING_ENGINE_PHASE1_REPORT.md`). Additive, `IF NOT EXISTS`, fails closed if `course_categories` (202612030001) is missing. Roadmap, prerequisite, XP, challenge and achievement tables are **not** in Phase 1.

| Table | Purpose | Key constraints |
|---|---|---|
| `learning_programmes` | Programmes | `slug` unique; `kind` academic/independent; `status` draft/published/archived; `subject_category_id` → course_categories RESTRICT; `content_locale` |
| `learning_programme_levels` | Levels per programme | unique (`programme_id`, `code`); unique (`id`, `programme_id`) for composite FKs |
| `learning_programme_audiences` | Eligibility of academic programmes | same CHECKs and unique key as `course_audiences` |
| `learning_programme_memberships` | Opt-in participation | PK (`user_id`, `programme_id`); `status` active/left; level FK is composite (`level_id`, `programme_id`) so a level from another programme is impossible |
| `learning_competencies` | Shared competencies | `slug` unique; subject; `parent_id` (one level of grouping); `status` active/archived |
| `learning_programme_competencies` | Competency ↔ programme | PK; both cascade |
| `learning_activities` | Identity + listing data + draft | `external_id` unique (import key); `type` CHECK; `content_locale`; `programming_language`; `difficulty` 1–5; `audience_type`; `access_level`; `status`; `draft` JSONB ≤ 64 KB; composite FK (`current_version_id`, `id`) → versions (`id`, `activity_id`), deferrable — **the current version always belongs to its activity**; CHECK published ⇒ current version set |
| `learning_activity_versions` | Immutable published content | unique (`activity_id`, `version`); unique (`id`, `activity_id`); `content`/`solution`/`evaluation` JSONB with size CHECKs; trigger refuses any UPDATE |
| `learning_activity_audiences` | Academic eligibility | as `course_audiences` |
| `learning_activity_competencies` | Tags | competency RESTRICT (a used competency cannot be deleted); weight 1–3 |
| `learning_activity_programmes` | Activity ↔ programme | programme RESTRICT; optional composite level FK; `sort_order` |
| `learning_activity_courses` | Premium entitlement source | PK (`activity_id`, `course_id`) |
| `learning_attempts` | Academic history (every attempt) | composite FK (`activity_version_id`, `activity_id`) → versions: **an attempt can never point at another activity's version**; `context_type` CHECK lists future contexts but Phase 1 code accepts only `practice`; `attempt_kind` first/retry/revision; `revealed_before`; `verification`; one open attempt per (user, activity, context) by partial unique index; trigger: a submitted/abandoned attempt can never change, and identity columns never change |
| `learning_events` | Reward-eligible verified events | UNIQUE (`user_id`, `dedupe_key`); `verification`; `attempt_id`; trigger refuses UPDATE |

`users` deletion still cascades to the student's rows (account deletion already refuses students with financial history). No existing table is altered.

## II.7 Attempts, events, retries and rewards (refines Part I §11)

- **Attempts are the academic history**: every legitimate verified submission is stored, including repeats. Phase 4 progression reads **attempts**, not events, so repeated practice improves mastery even when it earns nothing.
- **Events are reward eligibility**: at most one `activity.solved` per student per activity, **across all programmes and contexts** (`dedupe_key = 'activity.solved:<activity_id>'`). Solving the same activity from another programme or roadmap creates no new event and, later, no XP.
- **Attempt kinds:** `first` (no earlier submitted attempt on this activity), `retry` (earlier attempts, never solved), `revision` (already solved before). `revealed_before` = the correction of this activity was shown to the student earlier (every submission reveals it).
- **Mastery policy for Phase 4** (data stored now): first-try correct = full weight; correct after a reveal = low weight (0.3) unless at least 24 h later (0.7, spaced recall); wrong answers lower confidence; manual reviews count only when approved; `browser` attempts count zero.
- **XP policy for Phase 2:** `activity.solved` is awarded once, on the **first correct server-verified** submission, even if it came after a reveal (the student did the work; mastery, not XP, captures the difference). A challenge's own reward (`challenge.completed`) is a **separate** event for participating in that dated challenge, so completing a challenge with a never-solved activity may legitimately earn both; with an already-solved activity it earns only the challenge reward.
- **XP schema refinements for Phase 2:** `xp_rules.amount_by_difficulty` (JSONB 1–5 → XP) in addition to a flat amount; counters keyed (`user_id`, `scope`, `period_kind`, `period_key`) where scope is a rule or `global`, so per-rule daily/weekly caps and a **configurable global daily XP limit** share one mechanism; separate rule and cap for `activity.practiced` (browser, Q3). No XP for purchases, ever. No automatic historical XP backfill: crediting Phase 1 events requires an explicit owner decision and an audited one-off job.
- **Context is never trusted:** the start endpoint receives `{activityId, programmeId}` and the server checks that the programme is published, that the student follows it (academic audience or active membership), that the activity is linked to it, and that the student may open the activity. The attempt row stores the validated context; submit re-checks access. Challenge and roadmap contexts (later phases) will be validated by their own services, so no client can claim a completion.

## II.8 Challenges with several activities (revises Part I §12, Phase 3)

`challenge_instance_items` keeps several pinned items. `challenge_participations` (PK instance + user) holds only `status`, `started_at`, `completed_at`. A new `challenge_participation_items` (PK instance + user + item position) holds each item's assigned activity version, the `attempt_id` that completed it, and `completed_at`. Completion rule: a participation is complete when every required item has a correct server-verified attempt **made inside that challenge context**; `challenge.completed` is emitted then, once (`dedupe_key = 'challenge.completed:<instance>'`). One item per challenge is just the first case.

## II.9 Lesson completion evidence (refines Part I §15, Phase 2)

Reaching 80 % of the playback position proves nothing (a seek does it). Proposed strategy, clearly labelled **client telemetry, plausibility-checked — not proof of attention**:
- The player records **watched coverage**: merged intervals of media time actually played at normal flow (seeks create gaps; time jumped over is not counted). Coverage is sent with the existing periodic position saves as compact buckets (e.g. 100 buckets per video).
- The server keeps per-student per-lesson coverage (Phase 2 table) and accepts a heartbeat only if the media time claimed since the previous heartbeat is ≤ 2.25 × the wall-clock time elapsed (max playback speed 2× + tolerance). Repeated identical heartbeats add nothing.
- Evidence for `lesson.completed`: coverage ≥ 80 % of buckets **and** total accepted watch time ≥ 50 % of the duration. Mobile browsers that pause in the background simply send fewer heartbeats; nothing is penalized, the student continues later.
- The legacy « terminé » checkbox and progress bars keep today's behaviour. Only the reward uses the evidence. Lesson XP stays small and capped because it is telemetry.

## II.10 Access-control weaknesses to fix independently (Q5)

1. `POST /api/tracking/response` (`routes/tracking.js:14–36`) accepts any `lessonId` without checking lesson access, and stores client `isCorrect`/`pointsEarned`. Any signed-in student can write rows for any lesson. Fix independently: check access, and stop trusting `pointsEarned` (store 0/1 derived server-side once grading moves).
2. `GET /api/content/lesson/:id` returns quiz `answer` fields to entitled students before they answer. It is an answer leak, not an access bypass; fixed by Phase 2 server grading.
3. `POST /api/tracking/progress` accepts any `progress` value and marks the lesson completed without evidence. Not an access bypass (access is checked), but completion data is client-controlled; handled by §II.9 for rewards.
4. `GET /api/tracking/course-progress/:courseId` returns counts for any course ID without an enrollment check. Low sensitivity (counts of the caller's own progress), noted for the next security pass.

These are reported, not changed, in Phase 1 (they belong to Phase 2 or an owner-approved security pass).

## II.11 Free/premium in the player

Locked premium activity (no entitlement through any linked course): the student sees title, type, difficulty, duration, subject, competencies and « Premium » with « Découvrir l'offre ». It links to `/app/offers?course=<id>` through one helper (`practiceOfferLink()` in `public/js/practice-player.js`), so an Android build can return nothing there. No content, hint, solution or resource is sent. A start or submit on a locked activity gets 403. No popups.

## II.12 Bulk JSON import and export (Phase 1 requirement)

Specification: `docs/LEARNING_ACTIVITY_IMPORT_FORMAT.md` (written with the implementation). Summary:
- Format `{"format":"synta-activities","version":1,"activities":[…]}`. Each activity has a stable `externalId`, `type`, `title`, `contentLocale`, optional `programmingLanguage`, `subject` (label or ID), `difficulty`, `estimatedSeconds`, `access`, `courses`, `audience` (`general`, or `academic` + class/branch levels), `competencies` (slugs), `programmes` (slug + optional level code), and type-specific `content` / `solution`.
- `POST /api/admin/learning/import` with `dryRun: true` validates everything and returns, per activity, the action (`create`, `update_draft`, `skip`) or field-precise errors (`activities[3].solution.answer: …`). The same call with `dryRun: false` saves.
- Imported activities are **drafts**. A re-import with the same `externalId` updates the **draft only**; the published version and every historical version are never overwritten. `onExisting: "skip"` (default) or `"update_draft"` is explicit. Content duplicates without `externalId` are detected by a SHA-256 content hash and reported; `onDuplicateContent: "skip"` (default) or `"create"`.
- Limits: 200 activities and 2 MB per request. Each activity is saved in its own short transaction, so a large file never becomes one huge transaction and a retry is safe (idempotent by `externalId`).
- Export (`GET /api/admin/learning/export?…`) uses the same format, so an exported file can be edited (by hand or with ChatGPT/Claude) and re-imported. Template download: `GET /api/admin/learning/import-template` (one example per type, generated from the type modules).
- Every import, publication, archive and bulk change is written to `admin_audit_log`.
- CSV: deferred; JSON covers every type.

## II.13 Migration, backup and rollback policy (replaces Part I §16 rollback lines)

- New SQL is written to `database/pending-migrations/`, reviewed, and promoted unchanged only after explicit owner approval. Promoted files are never edited.
- **Production rollback = disable the flag** (`LEARNING_PRACTICE_ENABLED`, `LEARNING_STUDIO_ENABLED`): the feature disappears, the data stays. `DROP TABLE` is **not** a production rollback once students have used the feature. It is allowed only in disposable databases, or after explicit owner approval, a fresh `pg_dump` backup and a dependency check.
- Promotion procedure: (1) run the full suite and the DB suites on disposable PostgreSQL with the file promoted; (2) take a `pg_dump -Fc` backup before the deploy; (3) deploy with flags off; (4) check `[migrate] applied` and `schema_migrations`; (5) enable the Studio flag only; (6) after content review, enable practice for pilot accounts, then everyone.
- Recovery: if the migration fails, the runner's transaction leaves the schema unchanged and the app does not start (existing behaviour); fix forward with a **new** migration file. If data is damaged, restore from the backup taken in step 2.

## II.14 Future teacher scope (prepared, not built)

All Studio authorization goes through one function, `canManageLearning(admin, { programmeIds })` in `services/learning/permissions.js`. Today it returns true for admins (`requireAdmin` still guards every route). Because activities, competencies and programmes are linked to programmes, a future `learning_staff_scopes (user_id, programme_id, role)` table and a `teacher` role can restrict an English teacher to English content without touching payments, students or informatique. No multi-tenancy.

## II.15 Feature flags (Phase 1)

| Flag | Effect |
|---|---|
| `LEARNING_STUDIO_ENABLED=true` | Admin Studio API and pages (404 otherwise; 503 before the migration) |
| `LEARNING_PRACTICE_ENABLED=true` | Student API and `/app/entrainement` |
| `LEARNING_PILOT_USER_IDS=uuid,…` | Optional: only these students see practice |

With both flags unset (the default), no route, page, sidebar entry or query of the engine runs: production behaviour is unchanged.

## II.16 Phase 1 testing gate

Phase 1 is « done locally » when the following have actually run (results go into CURRENT_STATE with real counts): migration compatibility on disposable PostgreSQL, the existing full suite, server evaluation for each type, authorization and premium access, version integrity, multi-class reuse, independent programmes, duplicate-safe events (concurrent submits), import validation and idempotent re-import, the mobile and desktop player, admin create/preview/edit/publish, answer leakage, and flags-off behaviour. It is **not production-ready** until the owner promotes the migration and checks staging.
