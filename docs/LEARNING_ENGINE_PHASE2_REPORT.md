# Learning Engine — Phase 2 (XP, levels, ranks): implementation report

2026-12-07. Implemented locally on the owner's approval (« Phase 1 Commit Approval & Phase 2 Implementation Approval », decisions D1–D6).
**The migration was PROMOTED to `database/migrations/` on 2026-12-08 (owner authorization, unchanged). Every flag is off; nothing is pushed or deployed.** Rules: BR-36. Architecture: ARCHITECTURE.md « Learning engine Phase 2 ». Schema: DATABASE_SCHEMA.md « PROMOTED 2026-12-08 ».

## 1. What was built

| Part | Flag | Summary |
|---|---|---|
| XP core | `LEARNING_XP_ENABLED` | Append-only ledger, rule and difficulty amounts, per-rule caps and a global 150/day cap (Africa/Tunis), awarded inside the event transaction, idempotent at three layers: the event's `dedupe_key`, a unique `event_id`, and the ledger's `dedupe_key` |
| Practice XP | `LEARNING_XP_ENABLED` | First correct answer to an activity: 5 / 10 / 20 XP by difficulty. A revision earns no XP. Phase 1 solves are never credited (no backfill) |
| Mini-défis graded by the server | `LEARNING_QUIZ_SERVER_GRADING` | Answers are never sent to the browser. Each answer is graded once, the deadline is enforced by the server, the 2/3 rule is compared with integers, `quiz.passed` is recorded once per lesson (15 XP), and preview lessons count |
| Video watch evidence | `LEARNING_LESSON_EVIDENCE` | Played segments go into 100 buckets, limited by real time. Completion at ≥ 80 % earns `lesson.completed` (10 XP). PDFs and Drive replays earn nothing |
| Levels and ranks | data | 100 levels (owner's curve `25·n + 2·n·(n − 1)`, L100 = 21 879) and 10 ranks with fr/en/ar labels, seeded (`docs/LEARNING_XP_THRESHOLDS_PROPOSAL.md`). Editable with an impact preview and extensible beyond 100 |
| Student UI | `LEARNING_XP_ENABLED` + pilot | Profile menu « Ma progression », profile panel (badge, level, rank, progress, today's XP, rank list with locked ranks greyed out), private history sheet, « Entraînement » chip, result lines, bottom toasts (XP, level-up, and a more distinctive rank-up). No dialog, no sound, reduced motion respected |
| Admin « XP et niveaux » | `LEARNING_STUDIO_ENABLED` | Status, settings, rules, level curve with preview, rank labels (fr/en/ar), student search, audited adjustment and reversal, total recompute |

Official assets: the rank badges (96/192/320 px), the XP shield, the XP bolt (SVG/WebP) and the level-up emblem, in `backend/public/source/gamification/`. Challenge, streak and achievement assets are not used (Phase 3+).

**Deviation from the plan:** no `level.reached` event. Adding it would have needed a CHECK swap on the Phase 1 table `learning_events`. A level-up is computed in each award, and the last one celebrated is stored in `user_xp_totals.celebrated_level`. An achievement system can add the event later in its own migration.

## 2. Tests (actually run on 2026-12-07, PostgreSQL 18 on port 55436 and headless Chrome)

- `tests/learning-xp.test.js` (new, added to `npm test`): **18/18 pass**:
  - pure helpers, plus one database test with 17 subtests;
  - covered: flags off, 503 before the migration, migration, practice XP, concurrency, caps, ledger guard, both mini-défi tests, legacy `/response`, evidence, summary/history, pilot, lock order, admin, rollback.
- Combined run of `learning-xp`, `learning-engine`, `tracking-response` and `learning-types`: 56/56 pass.
- Full `npm test` regression: see §2.1.

### 2.1 Full regression

- **Final run: 424 tests, 417 pass, 7 fail.** The 7 failures are exactly the Phase 1 baseline set (406 tests, 7 failures):
  - sidebar rail and collapsible sidebar;
  - course catalogue browser test;
  - Code Pratique CodeMirror resize;
  - profile-menu keyboard test.
  
  They are pre-existing browser and layout tests, unrelated to XP. Nothing new fails.
- **First run: 13 failures.** Two were real fallout from Phase 2:
  - `security.test.js` and `live-multi-audience.test.js` load `routes/content.js` through an explicit module map, which lacked the new `services/learning/flags.js` and `lesson-quiz.js` imports;
  - fixed with flag-off doubles, so the legacy payload is still the one tested.
- The four other new failures (`production-readiness` « terminating connection », and `free-session-funnel` browser timeouts) passed 83/83 when re-run alone, and did not recur in the final full run. They are load-dependent flakes of the parallel suite.

### 2.2 Staging rehearsal (disposable copy, real `server.js` on :3999, no `.env`)

- **Migration:**
  - setup: Phase 1 state + Phase 1-era solve, then `node scripts/migrate.js`;
  - first run: only `202612070001` was applied; a second run was a no-op;
  - fingerprint of existing tables before and after: **only `schema_migrations` changed**. `lessons`, `learning_events`, `learning_attempts` and `lesson_progress` were byte-identical.
- **XP flags off after the migration: 13/13.**
  - The XP and quiz APIs answer 404 and the pages load no XP assets.
  - The legacy quiz payload and the legacy `/api/tracking/response` work.
  - Practice works without XP.
  - Admins can already prepare settings.
- **Pilot (s_premium, s_free):**
  - Checked:
    - non-pilot students 404;
    - level 1 at start;
    - quiz payload without answers;
    - answer graded once;
    - 2/3 passes for 15 XP; a second finish and a re-pass give nothing;
    - free student: premium mini-défi 403, preview mini-défi 15 XP;
    - someone else's attempt 404;
    - PDF earns no XP;
    - admin 403 for students, overview, level preview, reason ≥ 10 characters;
    - +1100 adjustment → level 11 « Apprenti » with the celebration pending;
    - the student sees a neutral label;
    - the adjustment is audited;
    - double reversal refused;
    - recompute finds nothing to fix.
  - The first pass scored 28/37. All 9 failures came from my own staging seed (activity options stored as plain strings, which the Phase 1 validator never accepts) or wrong expectations in my script:
    - the level API takes rows, not coefficients;
    - the audit-log route is gated by the social flags, so I checked the audit table instead.
  - Practice re-run after republishing corrected v2 versions through the Studio: 17/18:
    - Phase 1 solve not re-credited;
    - difficulty 5 = 20, difficulty 3 = 10;
    - level-up 1→2 reported;
    - celebration capped at the real level;
    - history 15/20/10;
    - reversal 45→35;
    - the cap lowered to 40 gave 15 + 20 + **5 partial** with the cap message, and the answer was still graded.
  - The one failure was a re-run artifact: that student had already earned the 20 XP for that activity in the previous run.
  - Attempts left open on the broken v1 had to be closed by SQL (staging only). This is the Phase 1 rule "an open attempt keeps its version" working as designed.
- **Video in real time: 4/4.**
  - 11 saves, 10 s apart: 10 XP once coverage was sufficient, after ≥ 90 s of real time.
  - Re-watching gives nothing.
- **Rollback by flags on the populated database: 13/13.** No server errors were logged.
- **Audit rows:** `learning.xp.adjust`, `reverse`, `recompute` and `settings_update`.

### 2.3 Screenshots (staging, real data)

Desktop 1280 px and mobile 375 px:
- rank-up toast;
- profile progression panel;
- history sheet;
- mobile panel (no horizontal overflow; every control ≥ 44 px);
- level-up toast;
- profile menu;
- practice reward toast (mobile);
- admin rules and ranks.

The screenshots led to three fixes:
1. Rank names overlapped in the narrow desktop column. The grid now auto-fits; a check confirmed no overflow at 375 and 1280 px.
2. The close buttons used a Font Awesome glyph. They now use an inline SVG, so they never depend on the CDN.
3. The level-up copy « ta régularité paie » implied consistency pressure. It now reads « Bien joué ! Chaque exercice réussi te fait progresser. »

## 2.4 Final adjustments (owner review, 2026-12-07)

**Changes:**
- **Curve:** `25·n + 2·n·(n − 1)`.
  - Seeded in the held migration.
  - Admin default b = 2.
  - Tests check L1/L2/L11/L91/L100 = 0/25/430/18 270/21 879.
  - On staging, the curve was applied through the admin API (preview: raised only, none lowered), with the same boundaries.
- **Arabic labels:** seeded and tested. On staging they were stored through the admin API, and the change was audited.
- **Progression card:**
  - total XP with the official bolt (« ⚡ 1 145 XP au total »);
  - « Aujourd'hui : +45 XP » instead of « 45 XP sur 150 ». The cap is a limit, not a goal; the cap message is unchanged.
  - Screenshots 10 (desktop) and 11 (mobile, no overflow).
- **Pilot safety:** `LEARNING_XP_ALL_STUDENTS` (see §3 risk 6).
  - Unit test: an empty list without the flag → XP 404 and the legacy quiz.
  - Unit test: Phase 1 practice is unchanged.
- **Focused tests:** `learning-xp`, `learning-types`, `learning-engine` and `tracking-response` = **56/56**.
- **One final full regression:** 424 tests, 415 pass, 9 fail.
  - 7 are the unchanged Phase 1 baseline set.
  - The other 2 are one `student-social` test (« look-alike usernames … races ») and its parent. It passed **46/46** when re-run alone, and no social code was changed: it is a load-dependent flake.

**Clarifications:**
1. **The one staging assertion that failed (practice re-run, 17/18):**
   - It expected s_free's first solve of « Boucles imbriquées » to give 20 XP. s_free had already earned those 20 XP in the previous run, so the re-run was a revision (no XP, correct), and the check read `null`.
   - The cap itself had behaved correctly: 15 + 20 + 5 partial = 40.
   - Targeted re-check with a student who had never solved anything (s_expired, cap set to 25): **5/5**. It gave 20 XP, then **5 of 10 (partial)** with « Objectif XP atteint ! », then **0 (capped)** with the answer still graded correct and still a first solve. The total was 25 and today was marked reached. The cap was then restored to 150.
2. **The +5 XP in the practice screenshot:**
   - That was s_free solving « Affichage » for the first time, during the screenshot run, on 2026-12-07 at 15:46:27. It earned difficulty 2 = 5 XP, recorded in the same transaction as the solve.
   - The Phase 1 solve of that activity belongs to **s_premium** (2026-12-05), and it has **no** ledger row. When s_premium solved it again after XP was on, the response was `firstSolve: false` with no XP.
   - The rule: XP is awarded only inside the transaction that creates a *new* `activity.solved` event. The migration inserts no ledger rows, and nothing reads past events to award XP, so there is no backfill.
   - Every student gets XP for their own future first solves, including students who first solve an activity someone else solved in Phase 1.
3. **Blank icons in the screenshots:** these come from the environment.
   - The headless test browser (`tests/timed-offer-browser.js`, isolated profile) cannot reach the CDN: `fetch(cdnjs …)` gives « Failed to fetch », and the lock icon is 0 px wide.
   - The same server opened in a normal browser reaches cdnjs, and the host machine gets HTTP 200.
   - Font Awesome is loaded from cdnjs by the existing `head.ejs`, which Phase 2 did not change. The XP close buttons now use an inline SVG anyway.

## 2.5 How future achievements can use level and rank milestones (design note, not implemented)

There is no `level.reached` event. The milestones can still be derived, with no new schema in Phase 2:

1. **Live, at award time:**
   - `awardForEvent` already returns `levelUp {from, to}` and `rankUp` for each award, computed inside the award transaction under the `user_xp_totals` row lock.
   - A future achievements service can be called from the same place, inside the same transaction. It would record its own rows, for example `user_achievements (user_id, key, …)` UNIQUE on (user_id, key) with keys like `level:25` and `rank:explorer`.
   - `ON CONFLICT DO NOTHING` makes it exactly-once, like XP.
2. **History and catch-up:** the ledger is append-only and ordered. The level a student had after each entry is
   `SUM(amount) OVER (PARTITION BY user_id ORDER BY id)` compared with the `xp_levels` thresholds.
   This lets the future migration or job:
   - grant milestones already reached before achievements existed (an explicit, owner-approved backfill, like Decision 5);
   - find *when* each threshold was crossed (the `created_at` of the crossing entry).
3. **Threshold edits:** a milestone should be keyed by level or rank number and recorded once, at crossing time. A later curve change must not revoke achievements already granted. (Levels themselves are always recomputed from the total.)
4. `user_xp_totals.celebrated_level` is only for the UI (which celebration the student has seen). Achievements must not rely on it.

If an event stream is ever preferred, a later migration can add `level.reached` to the `learning_events` CHECK, in its own approved migration, and emit it from the same award path.

## 2.6 Release status (2026-12-08, owner approval of the final adjustments)

**Approved:**
- the curve `25·n + 2·n·(n − 1)`;
- 100 levels and the 10 official ranks;
- the current XP amounts;
- the Arabic labels;
- the progression card;
- private progression.

**Lifetime XP keeps accumulating after level 100:**
- `user_xp_totals.total` is a BIGINT, awards never depend on the last level, and the card shows the running total.
- A future optional Prestige system is out of scope.

**Migration promotion: PROMOTED 2026-12-08 (owner authorization), committed locally, not pushed or deployed.**
- The condition was that the Phase 1 prerequisite `202612060003_learning_core.sql` is applied in production.
- The owner confirmed it on 2026-12-08: `schema_migrations` holds it with checksum `c30fbedd87fd12eac11b19808cc1f36e6238e3c468c812206d6057af1efeb6e8`, applied `2026-12-07 23:38:43 UTC`.
- `202612070001_learning_xp.sql` was moved with `git mv` to `database/migrations/` without any content change. The sha256 was re-checked after the move: `b82b6f67…2d7b`, identical to the approved value.
- Test fixtures that model a database before Phase 1 (`learning-engine`, `course-catalog`, `session-migration-compatibility`) now leave the XP file out too; `learning-xp` asserts the approved checksum. Targeted run on 2026-12-08: learning-xp 18/18, learning-engine 23/23, tracking-response 6/6, learning-types 9/9, production-readiness 4/4, session-migration-compatibility 14/14, student-social 46/46, course-catalog 10/10. The full regression was not repeated.

**Pre-promotion checks (done, 2026-12-08):**
- Checksum:
  - the committed blob and the working file are identical;
  - sha256 `b82b6f6786a052cb5aaf87fba68b15bb35a14e27bd6844c9d7d5ed6244382d7b`;
  - this is the value `scripts/migrate.js` will record.
- Committed state: clean working tree. The file is committed in `8108b94` and was never applied outside disposable databases.
- Dependencies:
  - `users`, `lessons` and `learning_events`;
  - a `to_regclass` guard raises an error if Phase 1 is missing, so it can never half-apply.
  - It sorts after `202612060003`, so the runner applies them in order even within one deploy.
- No DROP, TRUNCATE, DELETE or ALTER TABLE.

**Required sequence:**
1. ~~**Confirm Phase 1 in production**~~ — DONE 2026-12-08 (owner; checksum and `applied_at` above).
2. ~~**Promote**~~ — DONE 2026-12-08, committed locally. **Push only with the owner's approval.**
3. **Back up** the production database (`pg_dump`). Then **deploy** with every learning flag off. The migration runs before the app starts. Check `schema_migrations` for `202612070001_learning_xp.sql` with the checksum above.
4. **Staff pilot:** see « Staff pilot » below.

**Staff pilot (production; each step only with the owner's go):**
1. Pick the staff student accounts (role `user`). Set `LEARNING_PILOT_USER_IDS=<uuid>,<uuid>`. Keep `LEARNING_XP_ALL_STUDENTS=false` (general availability stays disabled).
2. Make sure the Studio and practice flags are as the Phase 1 rollout left them; XP needs `LEARNING_PRACTICE_ENABLED` for practice XP. Then turn on `LEARNING_QUIZ_SERVER_GRADING=true`, `LEARNING_LESSON_EVIDENCE=true` and `LEARNING_XP_ENABLED=true`. Keep `LEARNING_PRACTICE_XP_ENABLED=false`.
3. Check, as a pilot account:
   - profile → « Ma progression » shows level 1 and 0 XP;
   - solve one activity → +XP toast;
   - pass one mini-défi → +15;
   - the history shows both.
4. Check, as a non-pilot account: no XP UI, and XP routes answer 404.
5. Admin « XP et niveaux » → État shows the flags and « Liste pilote : N élève(s) ». Give any pilot reward only as an audited adjustment.
6. **Rollback:** set the three flags to false (data is kept; legacy quiz and lesson flows return immediately).

**Known test failures (pre-existing or intermittent; none from Phase 2):**

| Test | Failure | Status |
|---|---|---|
| `course-catalog.test.js:347` (browser: sections, filters…) | card buttons `['Continuer']` instead of `['Commencer','Continuer','Découvrir le cours']` | pre-existing (Phase 1 baseline) |
| `sidebar-rail-browser.test.js:96` (rail collapse) | « tooltip on hover » `'0' !== '1'` | pre-existing |
| `sidebar-rail-browser.test.js:124` (Code Pratique CodeMirror resize) | « editor grew with the content area (652 → 440) » | pre-existing |
| `profile-menu-browser.test.js:192` (keyboard / outside click / Escape) | « focus moves into the menu » | pre-existing |
| (their parent suites) | — | count as the other failures of the 7 |
| `student-social.test.js` look-alike usernames | an EXPLAIN plan expected `student_profiles_username_skeleton_key`; got a Bitmap Heap Scan | **intermittent**: depends on planner statistics under parallel load; 46/46 when run alone. Not a functional failure |

These are recorded, not fixed (outside Phase 2 scope). Each needs its own targeted fix later.

## 3. Remaining risks

1. **Video evidence comes from the browser** (`verification: 'browser'`):
   - a determined student can script the position endpoint;
   - the limit is real time: about 2 minutes for a 5-minute video, and 10 XP per lesson, within the 60/day lesson cap.
   - Acceptable for XP; not proof of learning.
2. **Duration:** when an admin left `lessons.duration` empty, the first duration reported by the browser is pinned for that student.
3. **Config cache:** the cache is per process, so rule and cap changes take up to 30 s to apply on each instance.
4. **Top of the scale (owner's curve):** with 21 879 XP at level 100, an active premium learner reaches Legend within one school year, and a student who reaches the cap every day gets there in about 146 days. More XP still counts in the total; add rows 101+ (data only) if that happens. See the thresholds doc §3.
5. *(Resolved 2026-12-07)* The Arabic rank labels are seeded.
6. *(Resolved 2026-12-07)* **Pilot safety:**
   - an empty `LEARNING_PILOT_USER_IDS` no longer enables the Phase 2 features for everyone;
   - general availability needs the explicit `LEARNING_XP_ALL_STUDENTS=true`;
   - Phase 1 practice keeps its own rule (an empty list = all students), unchanged.
7. **Novice and Explorer badges look alike** (asset note in the thresholds doc).
8. **Pyodide/Code Pratique:** not touched; browser-coding XP stays inactive.

## 4. Rollout (only after separate approvals)

1. The owner approves the migration. The thresholds were chosen by the owner on 2026-12-07.
2. Move `202612070001_learning_xp.sql` unchanged to `database/migrations/` (working-tree sha256 b82b6f67…), back up, and deploy with every flag off.
3. Set `LEARNING_PILOT_USER_IDS` (staff), then turn on `LEARNING_QUIZ_SERVER_GRADING`, `LEARNING_LESSON_EVIDENCE` and `LEARNING_XP_ENABLED`. Keep `LEARNING_XP_ALL_STUDENTS=false`.
4. Watch « XP et niveaux » → État, and `admin_audit_log`. Give any pilot reward as an audited adjustment.
5. General availability, later and as its own decision: empty the pilot list **and** set `LEARNING_XP_ALL_STUDENTS=true`.

**Rollback:** turn the flags off. The data is kept and the legacy quiz and lesson flows come back immediately.

## 5. GO / NO-GO

- **GO** for a staff pilot, once Phase 1 is confirmed applied in production and the migration is promoted (§2.6). Thresholds and promotion are approved by the owner (2026-12-08).
- **NO-GO** for all students, and for deploying anything until those approvals.
- No Phase 3 functionality was introduced: no challenges, achievements, streaks or browser-coding XP.
