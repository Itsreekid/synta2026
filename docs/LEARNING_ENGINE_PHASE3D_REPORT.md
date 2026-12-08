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
- **Celebration:** a centered card replaces the bottom note (see « UX and sound polish » below).
- **Links to « Mes succès »:** from the XP popover, the profile menu and the profile's « Ma progression ». No sidebar entry.

## UX and sound polish (2026-12-09)

Achievement conditions, XP, streak rules, flags, pilot isolation and the migration are unchanged.

**Reward hierarchy** (`public/js/xp.js` v3, `public/css/xp.css` v3):

| Event | Feedback |
|---|---|
| Correct / incorrect answer | the existing inline verdict, plus a sound |
| XP earned | a small « +N XP » with the official bolt rises from the header bolt, which pops (top centre when the header is hidden, as in Focus Mode); announced to screen readers. It replaces the XP toast. |
| Streak extended | the header flame pops and a small flame with the new count rises (only when today becomes a learning day after an action) |
| Quiz completed | the existing summary; its artwork pops, with a gold glow when every answer is right |
| Level up | the compact note, its badge pops |
| New rank, new success | one centered card: large official badge, a short label, title, one sentence, « Continuer » |

- **Centered card:**
  - It is a modal dialog: focus goes to « Continuer » and stays there. Escape, « Continuer » or a click outside closes it, and focus returns to where it was (in Code Pratique, the editor keeps its text, cursor and undo history).
  - It is mounted inside the fullscreen element when that element is not `<html>`. Code Pratique's native fullscreen is `<html>`, so `body` works.
  - Successes unlocked together share one card: the first is large, the others in a row. Anything unlocked while it is open joins it.
  - A level note waits until the card closes, and notes already shown are hidden while it is open.
  - Only successes the server returns as unseen are shown, once. Reconciled history is never shown.
  - Reduced motion keeps only fades.
- **Streak popover (compact, about 280 × 150 px on desktop):** the 46 px flame beside the number and the record, the 7 days below, and one short status line. On phones it adapts to the screen width (at most 320 px). The rule (« Une journée compte dès que… ») sits behind an (i) button with `aria-expanded`.
- **« Mes succès »:** a gallery of badge tiles: the badge (grey when locked), a short title and a compact status (« Obtenu », progress, or « À débloquer »), plus a « Personnel » chip for Premier code.
  - Tapping a tile opens a native `<dialog>` with the requirement, the meaning, the status or date, and how it is verified (personal and browser-checked, or server-verified).
  - Android Back closes it through a history entry. Inactive achievements are still not shown.

**Sound service** (`public/js/learning-sounds.js`, loaded with xp.js):
- `window.SyntaSound.play(event)` handles `answer-correct`, `answer-incorrect`, `xp-gained`, `streak-extended`, `quiz-complete`, `level-up` and `achievement-unlocked`. New ranks use `achievement-unlocked`.
- Events within 160 ms play only the highest priority one. A playing sound is never interrupted by a lower or equal one.
- Volume is 0.45, or 0.55–0.6 for level-up and successes. A refused `play()` (autoplay policy) or a missing file is ignored.
- Sounds follow a student action only: never a page load, a Turbo visit, a replay or a reconciliation.
- « Sons » in the profile menu (Préférences) is a `menuitemcheckbox`, stored on the device (`localStorage` `synta.sounds`, on by default).
- No dependency, no external call.
- **Official pack installed (2026-12-09):**
  - `Synta_Official_Sounds_V3.zip`, original synthesized audio supplied by the owner.
  - The seven MP3 files are in `backend/public/source/sounds/` (73 KB in total), all registered in `AVAILABLE`. Durations: answer-correct 0.30 s, answer-incorrect 0.32 s, xp-gained 0.40 s, streak-extended 0.56 s, quiz-complete 0.81 s, level-up 1.02 s, achievement-unlocked 1.62 s.
- **Verified in Chrome (`learning-achievements`):**
  - Real playback after student actions (sent as user gestures): it starts and time advances. This covers the streak sound after a practice answer, and the success sound in CSS Focus Mode and in native fullscreen on the 375 px mobile profile.
  - Never two sounds at once, and simultaneous rewards play only the highest priority one.
  - Muted: no playback, and turning sounds off stops a sound in progress.
  - Never played on page load, for a pending rank-up or success found at load, for reconciled history, or for a duplicate reward.
  - Not covered: a physical Android or iOS device. Chrome's mobile emulation and `canPlayType('audio/mpeg')` were checked instead.

**Code challenge fix found while investigating the mobile test timeout** (`public/js/code-challenges.js` v4):
- This was a genuine student-facing bug, not a flaky test.
- A direct challenge link (`/app/code-pratique?defi=…`) booted twice: once on `DOMContentLoaded`, then on Turbo's first `turbo:load`. The second boot opened a second attempt. When it finished, it re-rendered the challenge in the middle of « Vérifier ma solution », and the verification was silently abandoned.
- Phones showed it first because students tap « Vérifier » right away, but desktop direct links were affected too.
- Fix: one load per challenge, and a late response is ignored once the student has moved on. The execution engine and the test assertions are unchanged; the test gained a check that a direct link opens exactly one attempt.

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
- « Sans faute » cannot be rebuilt for days before deployment.
- A completed Quiz du jour, including one finished with wrong answers, is recorded as soon as its last answer is graded, whether or not the student comes back to the hub.
  - After each server-graded practice submission (once committed), `recordDailyQuizProgress` in `practice.js` rebuilds today's quiz. It uses the same query, shared with the hub as `HUB_ACTIVITIES_SQL`, and the same `dailyQuiz` rules, then records the day (and « Sans faute » when it applies) if the quiz is completed.
  - It runs only for students with progression, and never throws. It adds one catalogue query per server-graded answer for those students.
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
- in Chrome:
  - the header at 1280/375/320 px;
  - the popovers (Escape, focus return, outside click, the streak info control);
  - the « Sons » toggle persisted and muting, and highest-priority-only sound grouping;
  - the live update without reload (floating XP and flame, no XP toast, no sound on page load);
  - the pending rank-up card on page load (silent);
  - First Code at page load (silent, once);
  - **First Code right after the action inside Code Pratique**, in CSS Focus Mode (1280) and in native fullscreen (375, Fullscreen API stand-in). The card covers the workspace and fits the phone, « Continuer » is ≥ 44 px, nothing is stacked, Focus Mode survives Escape, and the code, cursor and undo history are kept;
  - the gallery and its details dialog (Escape, Android Back) at 1280 and 375.

Regression results and the failures not caused by this phase are listed in `CURRENT_STATE.md`.
