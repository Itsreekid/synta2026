# Learning engine Phase 3D — achievements, learning streak, header progression

Status: implemented locally on 2026-12-09, committed locally and not pushed. The migration is HELD. The feature is for pilot students only (`LEARNING_XP_ENABLED` and the pilot list), and adds no new flag.

## What changed

- **Engine:** `backend/services/learning/achievements.js`.
  - It contains the catalogue, the streak, idempotent awarding and a one-time quiet reconciliation of history.
  - It reuses `learning_events`, `learning_attempts`, `lesson_quiz_attempts`, `user_xp_totals` with `progressFor`, and Quiz du jour from the hub.
  - It adds no parallel XP, activity or reward system.
- **Hooks:**
  - practice submit;
  - lesson mini-défi finish;
  - verified video lesson completion;
  - Quiz du jour completion, detected in the hub.
  - Each hook runs in a savepoint inside the existing transaction, so a failure never breaks the learning action.
- **API:**
  - `/api/learning/xp/summary` also returns `streak` and the achievements to celebrate.
  - New `POST /api/learning/achievements/seen`.
  - New page `/app/succes`.
- **Header:**
  - The wallet balance is removed for everyone. The wallet page, checkout, balances and history are unchanged.
  - Pilot students see an XP button (official bolt and lifetime XP) and a streak button (official flame and current streak), each with a popover.
  - The popovers support Escape, outside click, one open at a time, focus return and aria labels.
  - Focus Mode still hides the whole header.
- **Celebration:** reuses the XP toast stack, with one note for everything unlocked together and the official artwork. It respects reduced motion and adds no dependency.
- **Links to « Mes succès »:** from the XP popover, the profile menu and the profile's « Ma progression ». No sidebar entry.

## Achievements actually supported

| Achievement | Condition | Evidence |
|---|---|---|
| Premier code | first passed « Défi de code » | browser-checked attempt (personal: no XP, no event, no day, no verified achievement) |
| Objectif atteint | 10 distinct exercises solved | server `activity.solved` |
| Pro de l'entraînement | 25 distinct exercises solved | server `activity.solved` |
| Apprentissage rapide | level 5 | XP total |
| Sans faute | completed Quiz du jour, every first submission of the day right | server-graded attempts |
| Série de 7 jours | 7 consecutive learning days | `learning_days` |
| Élite Synta | rank Légende | XP total |

**Postponed (not shown):**
- **Complete Course:** completion evidence exists only for video lessons (PDF and other lessons have none).
- **Course Master and Helper:** no evidence exists for them.

## Assets

- Source: the owner's pack `features 2027/Synta_Gamification_HD_Complete` (512 px, transparent).
- None of these files were in the repository before. They were resized with headless Chrome's canvas, keeping transparency, into `public/source/gamification/`:
  - `achievement-<name>-{96,192,320}.webp` for the 7 active achievements;
  - `streak-{inactive,warm,active}-{64,192}.webp`.
- Reused as they were: `xp-bolt.svg` and the rank badges.
- Locked achievements use the same file in grey (CSS).

## Migration

`database/pending-migrations/202612090001_learning_achievements_streaks.sql`
- SHA-256: `8b958f1ff76229098c469a3f4878cbbb65bd4ff378417e1b9f87b34fba23f6ae`.
- It adds 3 tables and 1 index. It changes nothing that exists and backfills nothing in SQL.
- Code deployed without this migration shows nothing new; the only visible change is that the wallet balance leaves the header.

## Known limitations

- Level and rank achievements are checked at the next learning action, not right after an admin bonus.
- « Sans faute » cannot be rebuilt for days before deployment. A Quiz du jour completed with wrong answers counts as a day only when the hub is opened again after the last answer.
- Lesson video completion counts as a day only the first time.
- The streak reads all of a student's learning days, one row per day.

## Tests

`tests/learning-achievements.test.js` passes 16/16 on PostgreSQL 18 with Chrome. It covers:
- before/after the migration, and the migration being idempotent;
- quiet reconciliation;
- live unlock seen once;
- concurrent awards (8 parallel requests give one row);
- Premier code with forged browser results;
- Tunis 23:59:59 / 00:00 day boundaries;
- same-day dedupe, missing days and the record;
- revision without XP;
- level, Légende and 7 days;
- Quiz du jour perfect and imperfect;
- class and subscription change;
- pilot and flag isolation;
- header markup and the wallet page;
- the « Mes succès » page;
- in Chrome: the header at 1280/375/320 px, the popovers (Escape, focus return, outside click), the live update without reload, the First Code celebration shown once, and the collection.

Regression results and the failures not caused by this phase are listed in `CURRENT_STATE.md`.
