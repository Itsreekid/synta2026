# Learning engine Phase 3B — « Quiz du jour » (2026-12-08, local, not pushed)

## 1. What the student sees

A warm orange **Quiz du jour** card sits right under the « Entraînement » hero. It shows:

- the date;
- the real number of questions;
- an estimated duration;
- one button.

The card has three states:

| State | What the card shows |
|---|---|
| Available | « C'est parti ! » |
| In progress | « Continuer mon quiz », « N questions sur M faites » and a progress bar based on real data |
| Completed | « Quiz du jour terminé ! » and « X bonnes réponses sur M. Un nouveau quiz sera prêt demain. », with no button |

When fewer than 2 activities are open for the student, the card is hidden. The Phase 3A hero, the modes and the programme cards are unchanged.

The quiz opens in the Phase 3A session player, so it keeps the existing formats, server grading, immediate correction, explanations, XP line, summary, exit, resume and Android back. Its URL is `?session=quiz:YYYY-MM-DD`.

## 2. Selection (`dailyQuiz`, `tunisDay` in `services/learning/practice-modes.js`)

The selection is pure and deterministic: no AI, no `Math.random`, and no teacher scheduling. The input is the hub's eligible cards:

- the programmes the student follows;
- published activities;
- activities matching the student's audience;
- across every subject.

Locked premium activities are never picked.

**Size:** up to 5 activities and about 5 minutes, measured with each activity's `estimated_seconds`. The pilot's activities take 45–150 s, so the pilot quiz has 3 questions.

**Order of preference:**
1. Previous mistakes and never-tried activities, alternating so that both appear.
2. Revision of solved activities, least recently practised first. On a small bank this gives useful revision.

Within each group, formats are mixed (one of each type first). The quiz is then ordered easiest first. Ties are broken by a hash of student, day and activity, so the choice among equal candidates changes from day to day.

**Daily consistency:** the day is the **Africa/Tunis** calendar day. The quiz depends only on the student, the day and the student's state *before* today. Answering during the day therefore never reshuffles the quiz, and a refresh gives the same one.

## 3. Completion tracking: no migration

Everything comes from the existing records, split at the Tunis midnight (two extra parameters in the existing `GET /api/learning/hub` query):

- **Before today**, from `learning_events.occurred_at` and `learning_attempts.submitted_at`: solved, tried and last practised. These choose the quiz.
- **Today**, from practice attempts submitted today: done and correct. These give the status.

**Resume:**
- The player's existing `sessionStorage` session holds the in-tab progress.
- Answers already given today, on another device or tab, are pre-filled from the server, so « Continuer » resumes at the first unanswered question.
- Yesterday's stored quiz is ignored.

## 4. XP and rules

- No new XP rule. Every activity earns its existing amount once, through the existing endpoints, and duplicates stay blocked by the `activity.solved` dedupe.
- There is no quiz completion bonus, streak, penalty or leaderboard.
- Pilot isolation is unchanged, because the card is part of the hub, which is behind the practice flag (404 for others).
- Teachers keep creating reusable activities in the Studio and importer. There is no new field and no daily authoring.

## 5. Changed files

- `backend/services/learning/practice-modes.js`: `tunisDay`, `dailyQuiz` and the constants.
- `backend/services/learning/practice.js`: `practiceHub(db, viewer, { now })` with the day-split columns and `dailyQuiz` in the payload. Internal fields are stripped from `activities`.
- `backend/public/js/practice-player.js`: `quizCard`, the quiz session plan, server answers pre-filled on resume, and the summary title.
- `backend/public/css/practice.css`: `.px-quiz` (desktop and mobile).
- `backend/views/pages/practice/index.ejs`: script `?v=3`.
- `backend/tests/learning-daily-quiz.test.js` (new).

## 6. Tests (run 2026-12-08, local PostgreSQL 18, headless Chrome)

All three suites ran and passed:

- `learning-daily-quiz` 7/7;
- `learning-practice-hub` 7/7 (Phase 3A unchanged);
- `learning-engine` 24/24.

**Pure tests:**
- the Tunis rollover at 23:00 UTC;
- determinism;
- priorities: a mistake comes back, no revision while unsolved activities remain, the oldest revision first;
- mixed formats, easiest first;
- today's answers change the status but not the selection;
- different days give different quizzes;
- small, one-activity and empty banks.

**Through the routes:**
- the same quiz on refresh and after answering;
- available → in progress (2 done, 1 right) → completed;
- the existing XP awarded once, with no award on a re-answer;
- the next Tunis day brings back the mistake and a never-tried activity, while the last second before midnight is still today;
- no quiz for another class;
- premium appears only with the course;
- non-pilot students get a 404.

**Browser:**
- the card is right under the hero at 1280 and 375;
- the official asset loads;
- 44px targets, no overflow;
- the start opens the session at `1 / M`;
- after 2 answers given elsewhere, the card reads « Continuer » and the session resumes at question 3;
- the completed card has no button;
- there is no card on an empty bank;
- no page errors.

## 7. Screenshots (`docs/learning-pilot/phase3b-screenshots/`)

| File | State |
|---|---|
| `7-quiz-available_1280.png`, `7-quiz-available_375.png` | Available |
| `8-quiz-in-progress_1280.png`, `8-quiz-in-progress_375.png` | In progress |
| `9-quiz-completed_1280.png`, `9-quiz-completed_375.png` | Completed |

In the « completed » shot, the level-up toast is visible because the test answered through the API. A real student finishing in the player sees it only in the summary.

## 8. Limitations

- Publishing, unpublishing or unlocking an activity during the day can change that day's quiz. The student's own answers never do.
- An activity done today in another mode counts as done in the quiz.
- The quiz is hidden when fewer than 2 activities are open.
- The 5-minute budget uses the authors' `estimated_seconds`, so generous estimates make shorter quizzes.
- The hero CTA stays the Phase 3A quick-session action.

## 9. Not started

Phase 3C Code Pratique Challenges (next priority, starting with an inspection of the execution environment), then 3D Achievements. Daily and weekly bonus rules are to be reviewed separately.
