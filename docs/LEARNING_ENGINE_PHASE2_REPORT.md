# Learning Engine — Phase 2 (XP, levels, ranks): implementation report

2026-12-07. Implemented locally on the owner's approval (« Phase 1 Commit Approval & Phase 2 Implementation Approval », decisions D1–D6).
**The migration is HELD, every flag is off, nothing is pushed or deployed.** Rules: BR-36. Architecture: ARCHITECTURE.md « Learning engine Phase 2 ». Schema: DATABASE_SCHEMA.md « HELD 2026-12-07 ».

## 1. What was built

| Part | Flag | Summary |
|---|---|---|
| XP core | `LEARNING_XP_ENABLED` | Append-only ledger, rule and difficulty amounts, per-rule caps and a global 150/day cap (Africa/Tunis), awarded inside the event transaction, idempotent at three layers: the event's `dedupe_key`, a unique `event_id`, and the ledger's `dedupe_key` |
| Practice XP | `LEARNING_XP_ENABLED` | First correct answer to an activity: 5 / 10 / 20 XP by difficulty. A revision earns no XP. Phase 1 solves are never credited (no backfill) |
| Mini-défis graded by the server | `LEARNING_QUIZ_SERVER_GRADING` | Answers are never sent to the browser. Each answer is graded once, the deadline is enforced by the server, the 2/3 rule is compared with integers, `quiz.passed` is recorded once per lesson (15 XP), and preview lessons count |
| Video watch evidence | `LEARNING_LESSON_EVIDENCE` | Played segments go into 100 buckets, limited by real time. Completion at ≥ 80 % earns `lesson.completed` (10 XP). PDFs and Drive replays earn nothing |
| Levels and ranks | data | 100 levels and 10 ranks seeded from the **proposal** (`docs/LEARNING_XP_THRESHOLDS_PROPOSAL.md`), editable with an impact preview, and extensible beyond 100 |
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

## 3. Remaining risks

1. **Video evidence comes from the browser** (`verification: 'browser'`):
   - a determined student can script the position endpoint;
   - the limit is real time: about 2 minutes for a 5-minute video, and 10 XP per lesson, within the 60/day lesson cap.
   - Acceptable for XP; not proof of learning.
2. **Duration:** when an admin left `lessons.duration` empty, the first duration reported by the browser is pinned for that student.
3. **Config cache:** the cache is per process, so rule and cap changes take up to 30 s to apply on each instance.
4. **Thresholds are a proposal:** they are seeded data until the owner approves them; editing them later raises or lowers levels (with a preview and confirmation).
5. **Arabic rank labels are empty** until the owner supplies them; the French label is shown.
6. **Pilot students in « Entraînement »:** practice and the XP UI are both gated by `LEARNING_PILOT_USER_IDS`. Turning XP on with an empty pilot list would enable it for **every** student. Always set the pilot list first.
7. **Novice and Explorer badges look alike** (asset note in the thresholds doc).
8. **Pyodide/Code Pratique:** not touched; browser-coding XP stays inactive.

## 4. Rollout (only after separate approvals)

1. The owner approves the thresholds (or adjusts the coefficients) and the migration.
2. Move `202612070001_learning_xp.sql` unchanged to `database/migrations/` (checksum 3fdbd140…), back up, and deploy with every flag off.
3. Set `LEARNING_PILOT_USER_IDS` (staff), then turn on `LEARNING_QUIZ_SERVER_GRADING`, `LEARNING_LESSON_EVIDENCE` and `LEARNING_XP_ENABLED`.
4. Watch « XP et niveaux » → État, and `admin_audit_log`. Give any pilot reward as an audited adjustment.

**Rollback:** turn the flags off. The data is kept and the legacy quiz and lesson flows come back immediately.

## 5. GO / NO-GO

- **GO** for a staff pilot, once the owner has approved the thresholds and separately approved promoting the migration.
- **NO-GO** for all students, and for deploying anything until those approvals.
- No Phase 3 functionality was introduced: no challenges, achievements, streaks or browser-coding XP.
