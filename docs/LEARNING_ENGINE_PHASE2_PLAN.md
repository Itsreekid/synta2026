# Learning Engine — Phase 2: Universal XP & Learning Progression (final plan for owner approval)

Revision 2, 2026-12-07. Replaces revision 1 of the same day; it adds the owner brief « Universal XP & Learning Progression Engine » and a fresh inspection of the code.

**Status (updated 2026-12-07): approved and implemented locally.** The owner's decisions D1–D6 replace the recommendations in §§2–5 where they differ. Implementation report: `docs/LEARNING_ENGINE_PHASE2_REPORT.md`. The migration is held, the flags are off and nothing is deployed.

Deviations from this plan:
- no `level.reached` event and no CHECK swap on `learning_events` (§5, §7.1). Level-ups are computed in the award and remembered in `user_xp_totals.celebrated_level`;
- levels and ranks follow `docs/LEARNING_XP_THRESHOLDS_PROPOSAL.md` (100 levels, 10 ranks), not §5's 20 levels in 5 tiers;
- the daily challenge, achievements and streaks are not built; they are Phase 3+.

*Original status: plan only. Nothing was implemented and no migration existed; implementation was to start only after the owner approved §§2–5.*

Related: `docs/LEARNING_ENGINE_PHASE0.md` (§11, §II.7, §II.9, §II.10), `docs/LEARNING_ENGINE_PHASE1_REPORT.md`, `docs/LEARNING_ACTIVITY_IMPORT_FORMAT.md`.

---

## 1. Phase 1 status (verified in Git on 2026-12-07)

| Check | Result |
|---|---|
| Phase 1 committed? | **No.** The last commit is `e497c3e` (« Show premium lives as locked… »), which predates Phase 1. All Phase 1 files are uncommitted or untracked, including the promoted `database/migrations/202612060003_learning_core.sql` |
| Deployed? | No. Production has no learning tables |
| Verified? | Yes, locally and in a staging rehearsal (report §3–4) |
| Consequence for Phase 2 | Phase 2 needs the Phase 1 code and schema. **Before Phase 2 implementation starts, Phase 1 must be committed** (four commit groups, report §9). Phase 2 also needs Phase 1 **deployed with flags off**, so the migration is applied, before the Phase 2 migration can be promoted |

Precondition **P0**: commit Phase 1 (on the owner's go), then deploy it with flags off. Phase 2 work can start on a branch right after the commit; production rollout waits for the deploy.

---

## 2. The six owner decisions (as documented in revision 1 §6) — recommendations

### Decision 1 — « Quiz pass mark (proposal 70 %) and XP for preview lessons (proposal: none). »

**Finding:** every lesson quiz (« mini-défi ») has **exactly 3 questions**: `isValidInteractiveQuiz` in `routes/admin-api.js` requires it, and `course-details.js` refuses others. The player already treats **2/3** as passed (`passed = score >= 2`). A 70 % mark would mean 3/3.

**Recommendation:**
- **Pass mark: 2 of 3 (≥ 67 %)**, the bar students already see (« Bien joué ! »). Store it as a rule setting (`pass_ratio = 0.67`) so longer quizzes in the future just work.
- **Preview lessons: yes, they earn XP under the same rules.** This replaces the revision 1 proposal.
  - Why: free students must have meaningful progression, and preview lessons are most of what they can do.
  - Abuse is already bounded: XP is earned once per lesson (dedupe), needs evidence, and is capped.
  - Tradeoff: none on fairness. A free student can farm only a handful of preview lessons, once each.

### Decision 2 — « Initial XP amounts and caps (Phase 0 §11 table; global daily cap proposal 150). »

**Recommendation:** use the owner's new table (§4 below), with **per-rule daily caps** and a **global daily cap of 150 XP** (Africa/Tunis day). No global weekly cap; the daily cap already bounds a week at 1 050.

Tradeoff:
- 150/day is about 15 easy activities, or 5 lessons + 4 quizzes + 4 intermediate activities.
- Higher caps reward marathons. Phase 0 explicitly wants healthy habits, so the cap is deliberately modest.
- It can be changed in the Studio without a deploy.

### Decision 3 — « Level thresholds and names (badges optional at launch). »

**Recommendation:** 20 universal levels in 5 tiers (§5), formula `threshold(n) = 25·n·(n−1)`, stored as data.
- **Launch with text labels + one temporary placeholder badge per tier.** Switch to the owner's official badges when they're delivered; that's a data change, not a code change.
- Tradeoff: tiers (5 badges) instead of 20 unique badges keep the asset work small; the level number is drawn by code.

### Decision 4 — « PDF lessons: no XP (proposal) or a different evidence rule. »

**Recommendation: no lesson XP for PDF lessons in Phase 2.** Same for **Google-Drive-embedded replays**, which I found in `course-details.js`: they play in a third-party iframe, so no playback evidence is possible.
- Their normal completion (checkmark, progress) is unchanged.
- PDF chapters can still earn XP through their mini-défi (quiz XP).
- Tradeoff: a student who only reads PDFs earns less. A reading-time rule would be easy to fake and invasive, so it's not worth it.
- Later option: « PDF + 3-question check » as the evidence.

### Decision 5 — « Whether Phase 1 `activity.solved` events are ever credited (default: no). »

**Recommendation: no automatic credit (default kept).**
- Phase 1 is not deployed, so only pilot students will ever have pre-XP events, probably a few dozen.
- If the owner wants to be generous to pilot testers, the safe path is one **audited admin adjustment per pilot student** (« Bonus testeur pilote ») through the normal adjustment tool, not a backfill job.
- Events created while XP is temporarily disabled are **not** credited later either (§7.3).

### Decision 6 — « Profile/Camarades visibility of XP (default: private). »

**Recommendation: private for Phase 2.**
- The student sees their own XP, level and history; admins see them in the Studio.
- Nothing in Camarades, no leaderboard (owner brief §11).
- Showing a **level badge** (not XP numbers) to accepted Camarades can be a later opt-in decision, after the Camarades pilot.

---

## 3. New architectural findings and decisions (from code inspection)

| # | Finding | Decision proposed |
|---|---|---|
| A1 | Lesson quizzes give **feedback after each question** (correct answer shown at once), have a **timer** (`timeLimitSeconds` 15–3600, default 90), and send each answer to `POST /api/tracking/response` with a client-computed `isCorrect` | Server grading must be **per question**: start an attempt → answer question k → server returns correctness + correction → finish. The server enforces the deadline (start + limit + 10 s grace). Same look and timing for the student |
| A2 | Lesson quizzes are **mutable JSON** in `lessons.content` (no versions) | Each quiz attempt stores the **snapshot of the questions it graded** (3 questions, ≤ 8 KB) + `quiz_hash`. Editing a quiz never re-grades or breaks an attempt in progress |
| A3 | Quiz question types (`multiple_choice`, `true_false`, `code_drag_drop`, `ordering`, `matching`) are close to Phase 1 types | Grade through an **adapter onto the Phase 1 type modules**, rather than a second grading code base: multiple_choice → single_choice, true_false → true_false, code_drag_drop → choice on the token, ordering → ordering, matching → matching. Moving mini-défis into the activity bank is a later Studio feature, not Phase 2 |
| A4 | `GET /api/content/lesson/:id` returns `content` **with the answers** | With `LEARNING_QUIZ_SERVER_GRADING` on, the lesson payload carries only the public quiz (no `answer`, matching pairs shuffled, ordering items shuffled). Off: unchanged |
| A5 | `POST /api/tracking/response` checks **no lesson access**, validates nothing (a non-UUID or unknown id gives a 500 via the FK), and stores client `is_correct`/`points_earned`. `quiz_responses` is **write-only** today (no code reads it) | **Independent small fix, recommended now, outside the XP flag:** require lesson access, validate ids and sizes, store `points_earned = 0` (never client-chosen). Historical rows stay as they are and are documented as **untrusted** (never XP or mastery evidence). With server grading on, the new player stops calling it |
| A6 | Activity `difficulty` (1–5) lives on `learning_activities` (mutable), not on the immutable version, and is not in the Phase 1 event metadata | At solve time, copy `difficulty` into the event `metadata` (a code change in `practice.js`, no schema change). XP uses the event's snapshot, so a later difficulty edit never changes earned or future XP for that event |
| A7 | Lesson videos save position every ~10 s (`persistLessonVideoPosition` → `/api/tracking/position`), and completion is client-triggered at 90 % or on `ended` | The evidence piggybacks on the **existing** position save (adds a compact list of played segments). No new timer, no extra requests |
| A8 | **Code Pratique is a free sandbox with no exercises or tests** | Browser coding XP (`activity.practiced`) has **no legitimate source yet**. The rule is created **inactive**, with its own flag and cap (5 XP, ≤ 20/day) ready for when Code Pratique gets exercises. No server execution service |
| A9 | `xp_ledger` must be append-only **and** user deletion must still cascade (`deleteStudentSafely` hard-deletes clean students) | The trigger refuses UPDATE always, and refuses DELETE **unless the user row no longer exists** (cascade case). Account deletion keeps working; nobody can delete a ledger row of a living account |
| A10 | Deadlock risk: activity submit, quiz answer and video heartbeat may award XP for the same student concurrently | Fixed lock order in every path: source row (attempt/coverage) → `user_xp_totals` row (always last). Covered by a concurrency test |
| A11 | Access can expire or be revoked; class can change | **XP is never revoked** when access ends, class changes or a purchase is refunded. XP rewards effort already made. Only an explicit audited admin reversal removes XP |
| A12 | The header profile menu already reserves a section for XP/rewards (`views/partials/header.ejs`), and the profile page keeps a gamification slot | Use these slots; don't redesign the dashboard |
| A13 | Phase 1 pilot list (`LEARNING_PILOT_USER_IDS`) | XP reuses it: when set, only pilot students earn and see XP |

---

## 4. Final XP rules and limits (proposal)

All values are rows in `xp_rules`, editable in « XP et niveaux ». Nothing is hard-coded outside the seed. Rules are **identical for free and premium students**: premium unlocks more activities (more *opportunities*), but the same per-item amounts and the same daily caps apply, so paying never accelerates XP beyond the cap.

| Rule (`event_type`) | Amount | Repeat eligibility | Daily cap | Active at launch |
|---|---|---|---|---|
| `activity.solved` (server-verified) | difficulty 1–2 → **5**, 3 → **10**, 4–5 → **20** | once per activity, whatever the programme | 100 | yes |
| `lesson.completed` (with evidence, §6.2) | **10** | once per lesson | 60 | yes (behind `LEARNING_LESSON_EVIDENCE`) |
| `quiz.passed` (server-graded, ≥ 2/3) | **15** | once per lesson quiz | 60 | yes (behind `LEARNING_QUIZ_SERVER_GRADING`) |
| `activity.practiced` (browser-reported code) | 5 | once per exercise | 20 | **no** (no source yet, A8) |
| `challenge.completed` (daily) | 25 | once per challenge instance | — | no (Phase 3) |
| `weekly.completed` | 60 | once per week | — | no (Phase 3) |
| `roadmap.milestone` | configurable | once per milestone | — | no (Phase 4) |
| `project.approved` (teacher-reviewed) | configurable | once per project | — | no (future) |

**Global daily cap: 150 XP** (Africa/Tunis day), set in `xp_settings`.

**Calculation:** `award = min(rule amount, rule daily remaining, global daily remaining)`.
- If the award is 0: the event is still recorded (history, future mastery) with no ledger row, and the student sees « Plafond du jour atteint — reviens demain ». No carry-over.
- A partial award is kept (e.g. 7 of 10) and labelled « plafond atteint ».

**Not rewarded, ever:**
- purchases, logins, page views, refreshes, repeats of an already-rewarded source;
- admin « Tester la correction »;
- Bugi conversations or Bugi's opinion of a student.

**Errors, retries, reveals, revisions** stay distinguishable in attempts (Phase 1: `attempt_kind`, `revealed_before`, `is_correct`). XP is earned on the **first correct server-verified** answer even after a reveal (Phase 0 §II.7); mastery (Phase 4) weighs those differently. Students may repeat anything as often as they like; repeats are stored and simply earn nothing.

**Rule changes:**
- Each change bumps `xp_rules.revision` and writes an audit entry.
- Every ledger row stores the rule revision and its computation (`{base, difficulty, capped_from}`), so past awards are self-describing and **never recomputed**.

---

## 5. Universal level model (proposal)

> **Superseded 2026-12-07 by owner Decision 3:** 100 levels in 10 ranks. See `LEARNING_XP_THRESHOLDS_PROPOSAL.md` for the proposed curve and simulations. The text below is kept as history.

- **Levels are data** (`xp_levels`: level, threshold, tier, labels per locale, badge key). Adding level 21+ = adding rows; the code never assumes a maximum.
- **Curve:** `threshold(n) = 25 · n · (n − 1)`. Each level needs 50 XP more than the previous one: early levels arrive in the first days, later ones reward a school year of steady work.
  - Estimate: a regular student (≈ 200 XP/week) reaches about level 8 after 2 months and level 16 after a school year.
  - Level 20 needs 9 500 XP (≈ 1½ years of steady work, or a very committed year).
- **Tiers** (names suit any subject, any age, and never call XP « mastery »; labels are stored with `fr`, `en`, `ar` fields, `ar` to be supplied by the owner):

| Levels | Tier (fr) | en | XP range |
|---|---|---|---|
| 1–4 | Curieux | Curious | 0 – 499 |
| 5–8 | Explorateur | Explorer | 500 – 1 799 |
| 9–12 | Aventurier | Adventurer | 1 800 – 3 899 |
| 13–16 | Pionnier | Pioneer | 3 900 – 6 799 |
| 17–20 | Légende | Legend | 6 800 and above |

  Exact thresholds: L1 0, L2 50, L3 150, L4 300, L5 500, L6 750, L7 1 050, L8 1 400, L9 1 800, L10 2 250, L11 2 750, L12 3 300, L13 3 900, L14 4 550, L15 5 250, L16 6 000, L17 6 800, L18 7 650, L19 8 550, L20 9 500.

- **Display:** « Explorateur · Niveau 6 », a progress bar to the next level (« 180 / 300 XP »), and the total XP.
- **Computed at read time** from `user_xp_totals.total` + cached levels, so threshold edits apply at once, with no back-fill. A safety rule: editing thresholds never *lowers* a displayed level silently; the admin preview shows how many students would change level.
- **Level-up:** detected in the award transaction (old level ≠ new level) and returned with the award response. It's shown as a calm in-sheet banner, not a modal. A `level.reached` event (dedupe `level.reached:<n>`) is recorded for future achievements and notifications.

---

## 6. Workstreams

### 6.1 Server-side lesson quiz grading (flag `LEARNING_QUIZ_SERVER_GRADING`)

Endpoints (auth `authApiMiddleware`, user from `req.user.id`, lesson access via `checkLessonAccess` / preview):
- `POST /api/learning/lessons/:lessonId/quiz/attempts`: creates (or resumes an unfinished, unexpired) attempt, snapshots the 3 questions and the deadline, and returns the public questions (no answers, items shuffled with a per-attempt seed).
- `POST /api/learning/lesson-quiz-attempts/:id/answers`: body `{index, response}`. Grades question `index` once (a re-send returns the stored result: network-retry safe), returns `{isCorrect, correction}`. Refused after the deadline.
- `POST /api/learning/lesson-quiz-attempts/:id/finish`: closes the attempt (also auto-closed by the next start or after the deadline) and returns score, passed, `xp` (award or « plafond » or « déjà obtenu ») and level change. Emits `quiz.passed` once per student per lesson (`dedupe_key = 'quiz.passed:<lessonId>'`).
- Client: `course-details.js` quiz modal switches to these calls when the flag is on. It keeps the same screens, timer and feedback; on a network error it shows « Connexion perdue — réessayer » and retries the same `index`.
- Old `quiz_responses` rows are never used as evidence. Server-graded answers also write `quiz_responses` (`points_earned = 0`) only if needed for continuity. Proposal: no, the new table suffices.

### 6.2 Lesson completion evidence (flag `LEARNING_LESSON_EVIDENCE`)

- Eligible: **native video lessons** (R2 `video_key`) with a known duration. Not eligible: PDF lessons, Drive-embedded replays, lessons without a duration (Decision 4).
- The player keeps a list of **played segments** (`timeupdate` while not seeking, in whole seconds) and sends them with the existing position save (`/api/tracking/position`, about every 10 s and on pause). Payload: at most 20 segments.
- Server (`lesson_watch_coverage`):
  - merges segments into 100 coverage buckets;
  - accepts new seconds only up to `2.25 × wall-clock seconds since the previous save` (2× speed + tolerance), so a seek or a forged jump adds nothing;
  - repeated buckets add nothing.
- Evidence = **≥ 80 % of buckets covered and ≥ 50 % of the duration in accepted seconds.** That emits `lesson.completed` (`dedupe_key = 'lesson.completed:<lessonId>'`) and the XP award in the same transaction.
- **Unchanged:** the « terminé » checkmark, course progress, `/api/tracking/progress` and the 90 % client completion. The evidence is used for XP only.
- Honesty: this is **plausibility-checked client telemetry**, not proof of attention.
  - No camera, no focus or visibility tracking, no keystroke monitoring.
  - Background tabs and mobile pauses simply send fewer saves; nothing is penalized.

### 6.3 XP core (`services/learning/xp.js`, flag `LEARNING_XP_ENABLED`)

- `awardForEvent(client, event)`: called **inside the transaction that inserted the event** (activity submit, quiz finish, coverage save). It runs only when the event insert returned a row.
  1. Lock `user_xp_totals` (insert-if-missing first). Always the last lock taken (A10).
  2. Read the cached rule + settings, compute the amount, and apply the per-rule and global daily counters (`xp_period_counters`, Africa/Tunis day key).
  3. Insert into `xp_ledger` with `dedupe_key = 'xp:' || event_id` (second idempotency layer), and update counters and totals.
  4. Return `{awarded, capped, total, level, previousLevel}`.
- Events are inserted as in Phase 1, whatever the XP flag. The XP flag only decides whether `awardForEvent` runs.
- The XP engine knows nothing about class, subject, course, language, subscription or renderer: it reads only `event_type`, the event metadata (`difficulty`) and the rules.
- **Future event types** plug in by (1) adding the type to the `learning_events.event_type` CHECK (additive migration), (2) emitting it from its own server-verified service, (3) adding an `xp_rules` row. Daily challenges, weekly missions, roadmap milestones, teacher-approved projects and AI-generated activities (same validation, evaluation and event path as teacher-made ones) all fit without touching the XP service. **Bugi never emits events.**
- Practice change: add `difficulty` to `activity.solved` metadata (A6), and switch the « solved » lookup to the indexed `dedupe_key` (Phase 1 risk R4).

### 6.4 Admin « XP et niveaux » (Studio section; flag `LEARNING_STUDIO_ENABLED`, `requireAdmin` on every route)

- **Règles:** table editor (amount, difficulty amounts, daily cap, active), the global daily cap, a « simulation d'une semaine type » preview, audit on save.
- **Niveaux:** threshold/label/tier editor with validation (strictly increasing; level 1 = 0) and an impact preview.
- **Élève:** search a student, see total, level, today's counters and the paginated ledger. **Ajustement** (± amount, mandatory reason ≥ 10 chars, cannot make the total negative) and **Annuler une attribution** (a reversal linked to the original row, at most one per row). Both are audited in `admin_audit_log`.
- **État:** flags, migration readiness, counts (events today, XP today, capped awards), and a consistency check (`user_xp_totals` = ledger sum) with a « recalculer » action (audited, rebuilds the cache from the ledger).

### 6.5 Student experience (flag `LEARNING_XP_ENABLED`; pilot list applies)

Same design system (Tailwind/Preline + existing CSS), mobile-first, touch targets ≥ 44 px, works in the future TWA.
- **XP chip** in the « Entraînement » header and in the reserved profile-menu section: XP icon + total + tier badge.
- **After an answer:** inside the existing result banner, « +10 XP » (aria-live polite), « Déjà obtenu », or « Plafond du jour atteint ». A short count-up animation, none under `prefers-reduced-motion`.
- **Level-up:** a calm banner in the same sheet (« Niveau 6 — Explorateur ») with the badge; it dismisses itself. No modal, no confetti storm, no sound.
- **Profile « Progression » section:** badge, level, progress bar to the next level, total XP, « XP du jour : 45 / 150 », and a link to the **private history** (a sheet with a history entry, so Android Back closes it): « +10 XP · Exercice réussi · Boucles for · hier ».
- **Not built:** leaderboards, streak punishments, random rewards, loot boxes, timers to « don't miss out », multipliers.

### 6.6 Bugi compatibility (nothing implemented)

- The XP engine has no AI dependency.
- AI-drafted activities go through Studio validation, a teacher's « Publier » and normal server grading. They earn XP exactly like teacher-made ones, and only through verified events.
- Bugi's opinion of a student never creates events, XP or mastery.
- The Knowledge Engine extension points are unchanged (report §5).

---

## 7. Database migration and rollback strategy

### 7.1 One held migration: `database/pending-migrations/2026MMDDNNNN_learning_xp.sql`

Created only after approval; additive; requires `202612060003` (fails closed otherwise). It contains:

| Table | Key points |
|---|---|
| `xp_settings` | key/value JSONB (`global_daily_cap`, `timezone`), admin-edited, audited |
| `xp_rules` | `event_type` PK; `amount`, `amount_by_difficulty` JSONB (1–5), `daily_cap`, `weekly_cap` (nullable, unused at launch), `repeat_scope`, `active`, `revision`, `updated_by` |
| `xp_levels` | `level` PK, `threshold` (CHECK ≥ 0, unique), `tier`, `labels` JSONB (fr/en/ar), `badge_key` |
| `xp_ledger` | bigserial id; `user_id` → users CASCADE; `kind` award / adjustment / reversal; `amount` (award > 0; adjustment ≠ 0; reversal < 0); `event_id` → learning_events (unique when not null); `reversal_of` → xp_ledger (unique); `rule_event_type`, `rule_revision`, `computation` JSONB; `reason`; `created_by`; `dedupe_key`, UNIQUE (`user_id`, `dedupe_key`); `created_at`. Trigger: no UPDATE; DELETE only when the user is gone (A9) |
| `user_xp_totals` | `user_id` PK → users CASCADE; `total` ≥ 0; `updated_at`. A cache, rebuildable from the ledger |
| `xp_period_counters` | PK (`user_id`, `scope`, `period_key`); `amount` |
| `lesson_quiz_attempts` | `user_id`, `lesson_id` → lessons CASCADE; `questions` snapshot JSONB ≤ 8 KB; `quiz_hash`; `seed`; `answers` JSONB; `score`; `passed`; `started_at`, `deadline_at`, `finished_at`. Partial unique index « one open attempt per user+lesson ». Trigger: finished rows immutable; an answer can never be overwritten |
| `lesson_watch_coverage` | PK (`user_id`, `lesson_id`); `buckets` BIT(100); `accepted_seconds`; `last_media_time`; `last_save_at`; `evidence_event_id` |

`learning_events.event_type` already allows `lesson.completed`, `quiz.passed` and `activity.practiced`. Adding `level.reached` needs an additive CHECK swap in the same file (`DROP CONSTRAINT … / ADD CONSTRAINT …`, allowed by the runner; no data rewrite).

Seeds:
- the rules of §4 (Phase 3+ rules inactive);
- the 20 levels of §5;
- `global_daily_cap = 150`.

Seeds use `ON CONFLICT DO NOTHING`, so a re-run never overrides admin edits.

### 7.2 Flags (all default off, independent)

| Flag | Effect |
|---|---|
| `LEARNING_XP_ENABLED` | awards + XP UI + history (pilot list applies) |
| `LEARNING_QUIZ_SERVER_GRADING` | server-graded mini-défis, answers removed from lesson payloads |
| `LEARNING_LESSON_EVIDENCE` | coverage collection + `lesson.completed` |
| `LEARNING_PRACTICE_XP_ENABLED` | browser coding XP (stays off; no source yet) |

Readiness: any flag on without the tables → 503 for XP endpoints; the quiz falls back to the legacy behaviour (never broken for students).

### 7.3 Rollout and rollback

1. P0 (Phase 1 committed and deployed, flags off) → commit Phase 2 → owner promotes the held file → backup → deploy, all flags off → smoke test.
2. Studio: review and adjust rules and levels.
3. `LEARNING_XP_ENABLED` for the pilot list → `LEARNING_QUIZ_SERVER_GRADING` (pilot) → `LEARNING_LESSON_EVIDENCE` (pilot) → everyone.

**Rollback = flags off + restart.** The ledger, totals, events, quiz attempts and coverage are all kept; turning back on resumes from the ledger.
- Events created while XP was off are **not** credited later (no catch-up; consistent with Decision 5).
- Code rollback to the previous image is safe: older code never reads the new tables.
- Never drop tables, never edit the applied file. Money tables (`users.balance`, `transactions`, `payments`, offers) are never read or written by XP code.

---

## 8. Implementation sequence (after approval)

| Step | Content | Depends on |
|---|---|---|
| 0 | Commit Phase 1 (four groups); deploy with flags off | owner |
| 1 | **Independent fix A5** (`/api/tracking/response` access + validation + `points_earned = 0`) as its own small commit | owner go |
| 2 | Held migration + `DATABASE_SCHEMA.md` + readiness checks | 0 |
| 3 | XP core: rules/settings/levels cache, `awardForEvent`, ledger, counters, totals; practice hook (difficulty snapshot, dedupe lookup); tests | 2 |
| 4 | Admin « XP et niveaux » API + Studio pages; tests | 3 |
| 5 | Server-graded mini-défis (endpoints, adapter onto type modules, payload stripping, client switch); tests | 3 |
| 6 | Lesson evidence (segments in the position save, coverage, event); tests | 3 |
| 7 | Student UI: chip, after-answer feedback, level-up banner, profile section, history sheet, profile-menu slot; browser tests (desktop + mobile) | 3–6 |
| 8 | Staging rehearsal (same method as Phase 1) + full regression + report + GO/NO-GO | all |

Assets from the owner are needed at step 7. Placeholders are used until then.

---

## 9. Visual assets requested from the owner

Delivered as **optimized SVG** (single file each, transparent, ≤ 15 KB, no embedded raster, **no text baked in** so labels can be translated), plus a PNG fallback at 2× and 3×. They must read clearly at the smallest size on both light (#F5F7FB) and dark (#0F172A) backgrounds.

| Asset | Count | Canvas | Displayed at | Notes |
|---|---|---|---|---|
| Synta XP icon | 1 | 64×64 viewBox | 16, 20, 24, 32 px | Next to numbers (« 120 XP »); simple shape, 2 colours max |
| Tier badges (Curieux, Explorateur, Aventurier, Pionnier, Légende) | 5 | 128×128 viewBox, 8 px safe margin | 24 (menu), 40 (chip), 96 (profile), 160 (level-up) | The level number is drawn by code on/next to the badge; leave a clear zone (bottom-centre ≈ 40×24) or none, owner's choice |
| Locked/next-tier silhouette | 1 | 128×128 | 40, 96 | Shows the next tier on the profile |
| Level-up illustration (optional) | 1 | 320×200, WebP ≤ 40 KB | 160–240 px wide | E.g. Bugi celebrating; skipped under reduced motion |
| Future Android notification icon (later, TWA phase) | 1 | 96×96 monochrome PNG | system | Not needed in Phase 2 |

Temporary placeholders (built by us, replaced by data): a neutral star-like XP glyph and 5 plain geometric tier shapes in the brand palette.

---

## 10. Testing and acceptance plan

All tests run on disposable PostgreSQL + headless Chrome, like Phase 1. **Results are reported as executed; nothing is claimed unexecuted.**

| Area | Test file | Cases |
|---|---|---|
| XP core | `tests/learning-xp.test.js` | correct activity → award by difficulty (5/10/20); wrong answer → no event, no XP; repeats/refresh/re-submit → no extra XP; 10 concurrent submits → 1 ledger row; same activity in 2 programmes → 1 award; free vs premium → identical amounts; per-rule cap; global daily cap; partial award; Tunis day boundary; rule update → old rows unchanged, new awards use the new revision; difficulty edited after solve → award uses the snapshot; class change / expired / revoked access → no extra XP and no reversal; ledger UPDATE/DELETE refused; account deletion still works (cascade); totals = ledger sum; lock-order deadlock test (submit + heartbeat + quiz in parallel) |
| Levels | same | thresholds formula, boundaries (49/50/51), threshold edit at read time, level-up detection, `level.reached` once |
| Admin | `tests/learning-xp-admin.test.js` | requireAdmin (401/403); rule/level validation; adjustment + reason + audit; reversal once; no negative total; recompute; students can't reach any admin route |
| Mini-défis | `tests/lesson-quiz-grading.test.js` | flag off → legacy payload unchanged; flag on → no `answer` in any payload; access (no enrollment → 403; preview allowed; expired → 403); per-question grading; resend same index → same result; deadline enforced; quiz edited mid-attempt → snapshot used; 2/3 pass, 1/3 fail; `quiz.passed` once; forged `isCorrect`/`points` ignored |
| Legacy endpoint (A5) | `tests/tracking-response.test.js` | no access → 403; bad id → 400; client points ignored |
| Evidence | `tests/lesson-evidence.test.js` | normal watch → event; seek to 90 % → none; 3× speed segments → clipped; replayed saves → nothing; pause/background → no penalty; PDF/Drive → never; flag off → position API unchanged |
| Coding XP | in `learning-xp.test.js` | rule inactive + flag off → no award; when enabled in the test, browser verification capped and distinct from `server` |
| Flags/readiness | all files | every flag off → today's behaviour; tables missing → 503 / legacy quiz |
| UI | `tests/learning-xp-browser.test.js` | 375 px and 1280 px: chip, after-answer XP, level-up banner (and none under reduced motion), profile section, history sheet + Android Back, 44 px targets, no overflow |
| Regression | `npm test` | full suite, compared with the Phase 1 baseline (7 known unrelated failures) |
| Staging | rehearsal script (scratch, like Phase 1) | migration on production-shaped data, data fingerprint unchanged, pilot/all/rollback scenarios |

**Acceptance (GO for pilot):**
- every Phase 2 test file green;
- full suite with no new failures;
- staging rehearsal green with existing data unchanged;
- answers absent from all student payloads with the quiz flag on;
- one ledger row per event under concurrency;
- rollback rehearsed with data kept.

---

## 11. What I need from the owner to start

1. Approve or change Decisions 1–6 (§2).
2. Approve the rules and caps (§4), the level model and names (§5), and the asset list (§9).
3. Go for step 0 (commit Phase 1) and step 1 (independent `/api/tracking/response` fix).
4. Confirm that Phase 2 implementation may then begin. Nothing is deployed or migrated without a separate approval.
