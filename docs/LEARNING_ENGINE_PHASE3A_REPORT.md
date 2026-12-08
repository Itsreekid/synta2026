# Learning engine Phase 3A — « Entraînement » practice hub (2026-12-08, local, not pushed)

Status: **implemented locally for review.** No migration, no new flag, no XP change, nothing pushed or deployed. The page stays behind the existing `LEARNING_PRACTICE_ENABLED` flag and pilot list, so ordinary students are not affected.

## 1. What changed for the student

**Hub (`/app/entrainement`)**
- **Hero** (navy-to-teal gradient, Study Mini Bugi):
  - « Salut <prénom>, À toi de jouer ! » and the student's class;
  - the official rank badge, level, rank name and total XP with the XP bolt;
  - the bar toward the next level;
  - « N exercices réussis sur M ».

  The XP parts are filled by the existing `xp.js` (`data-xp-*`), so there is no second progression calculation. Without XP for the student (`profile.xp` false), only the solved count shows.
- **One main action:** « Commencer mon entraînement », « Continuer mon entraînement », or « Réviser mes exercices » when everything is solved. A hint gives the length (« 6 exercices, environ 9 min »). An unfinished session is offered first (« Continuer… : 2 sur 6 faits »).
- **Practice modes:** each one appears only when enough open content exists.
  - **Entraînement rapide:** 2–8 activities, about 10 minutes at most (sum of `estimated_seconds` ≤ 600 s). Not-yet-solved activities come first, formats are interleaved round robin, and the session runs from easiest to hardest. Solved activities fill the remaining room as revision.
  - **Par compétence:** the student's competencies with factual « x réussis sur y » and a bar, no mastery percentage. A competency needs ≥ 2 open activities to start a session.
  - **Logique algorithmique:** `predict_output`, `reorder_instructions`, `ordering` and `fill_code` (≥ 2 activities).
  - **Trouve l'erreur:** `find_error` (≥ 2 activities). With the pilot's single `find_error` it stays hidden, as intended.
- **Programme cards:**
  - the kind (« Programme de ta classe » or « Programme libre ») and the subject;
  - the number of activities, up to 4 competency chips, and a bar with « x / y »;
  - one action: Commencer, Continuer or Revoir.

  Inside a programme there is a new « Commencer / Continuer / Réviser ce programme » action, which starts a session over its open activities. The single-activity list is kept.
- **Empty states:**
  - no programme for the class → Mini Bugi, « Ton entraînement arrive bientôt » and a link to the courses;
  - programmes without enough open activities → a sentence that points to the programme.

**Session (reuses the activity sheet)**
- « 3 / 6 », with one segment per activity: current, right, to review or skipped.
- Each step shows the statement, the code and the existing answer interface for every type, then « Vérifier ».
- The correction and explanation appear immediately, then « Suivant ».
- « Passer » skips an activity. ✕ (or Android back) leaves the session, and the answers already given stay recorded.
- A wrong answer is a warm amber « Pas encore » with a lightbulb: « tu pourras le refaire, rien n'est perdu ». There are no lives and no XP loss.
- XP feedback is the inline « +N XP » line of the existing helper, or « XP déjà obtenus pour cet exercice ». In a session the per-answer XP toast is not repeated; level-up and rank-up notes still appear.
- **Summary:** « Bien joué ! Tu as terminé ton entraînement. »
  - three facts: done, right, XP gained (the sum of the server awards in this session);
  - the level change (« Tu passes du niveau 1 au niveau 3 ») with the official level-up emblem, or the current level;
  - which activities come back first;
  - « Terminer » and « Nouvel entraînement rapide ».

  Finishing a session awards nothing extra.
- **Leave and resume:** the plan and the step results are kept in `sessionStorage`, per account. Reopening the page, or returning from another page, resumes at the first unanswered step. Attempts, grades and XP live on the server as before, and a reopened activity resumes its started attempt.

## 2. Reused architecture

- **New endpoint:** `GET /api/learning/hub`, with the same guards as practice: flag first (404), `authApiMiddleware`, pilot/role check, readiness (503).
  - One SQL query lists the activities the student can see: followed published programme, published activity, matching audience, plus `unlocked`, `solved`, `attempted` and competencies.
  - It reuses `programmeFollowed`, `activityAudienceMatch` and `premiumUnlocked`.
  - The programme list is the existing `listStudentProgrammes`.
- **New pure module:** `services/learning/practice-modes.js`. It is deterministic (no randomness, no AI, no DB). Plans contain only **unlocked** activities, so premium content is never recommended.
- **Grading, attempts, XP:** unchanged. Every step goes through `POST /api/learning/attempts` and `/submit`, which re-check programme, audience and premium access at start **and** at submit. A direct URL to a premium activity is still refused (403).
- **Front end:** `practice-player.js` (vanilla JS, same router: URL = state, Android back), `practice-renderers.js` (unchanged), `xp.js` (unchanged) and `practice.css`. No framework, no dependency.

**Metadata check:**
- What already exists is enough: `type`, `difficulty`, `estimated_seconds`, competencies and programme order.
- « Logique algorithmique » is derived from the activity type, so teachers categorise nothing twice.
- If teachers later want to hand-pick activities for a mode, the smallest extension would be an optional per-activity tag list. It is **not** needed now and not proposed for this phase.

## 3. Changed files

| File | Change |
|---|---|
| `backend/services/learning/practice-modes.js` | new: pure session and mode planning |
| `backend/services/learning/practice.js` | `practiceHub()` |
| `backend/routes/learning-api.js` | `GET /api/learning/hub` |
| `backend/views/pages/practice/index.ejs` | hero, hub container, session chrome (steps, « Passer ») |
| `backend/public/js/practice-player.js` | hub, modes, programme cards, sessions, summary |
| `backend/public/css/practice.css` | hub, cards, session, summary; wrong-answer verdict in amber |
| `backend/tests/learning-practice-hub.test.js` | new focused test (pure + DB + browser) |
| `docs/learning-pilot/phase3a-screenshots/*.png` | screenshots below |

## 4. Tests (run 2026-12-08, local PostgreSQL 18, headless Chrome)

| Test file | Result |
|---|---|
| `learning-practice-hub.test.js` (new) | 7/7 |
| `learning-engine.test.js` (with its browser pass) | 24/24 |
| `learning-xp.test.js` | 18/18 |
| `learning-types.test.js` | 9/9 |

The full regression was not rerun: the change is confined to the practice page, its endpoint and a new module.

`learning-practice-hub.test.js` imports the real pilot file through the Studio importer and covers:
- every pilot type graded through the existing endpoints, with XP 5/5/10/10/20/20 once only;
- a wrong answer changes nothing;
- the premium activity is counted but never planned, and its direct URL returns 403;
- with an entitlement, the premium activity becomes plannable;
- pilot isolation: hub and page return 404 for a non-pilot student;
- the empty state;
- in the browser: hub at 1280/375/320 (no overflow, targets ≥ 44 px), a session with wrong and right answers, leave + reload + resume at step 3, the remaining four types, a summary of 6 done / 5 right / +65 XP / level 1 → 3 that matches the ledger, Android back and the empty state.

## 5. Screenshots (`docs/learning-pilot/phase3a-screenshots/`)

| File | Shows |
|---|---|
| `1-hub_1280.png`, `1-hub_375.png` | hub on desktop and mobile |
| `3-session_1280.png`, `3b-session_375.png` | active session |
| `4a-incorrect_1280.png`, `4b-correct_1280.png` | wrong and right feedback |
| `5-summary_1280.png` | completion summary |
| `6-empty_1280.png` | empty state |

The essential icons are inline SVG and do not depend on the Font Awesome CDN: the close button ✕, the mode icons, the chevrons, and the solved and locked marks. They render in the offline headless browser. Only decorative icons from the shared header and sidebar still come out blank there.

### 5b. Visual polish (2026-12-08, after the owner's review)

- **Desktop hero:** Mini Bugi has its own grid column between the text and the XP panel, so it no longer overlaps the panel. A test checks this at 1280px.
- **Mobile hero:** it is more compact (padding, title size, badge) and Bugi is smaller. The main CTA stays visible without scrolling at 375px, which a test also checks.
- **Session modal:** its height now adapts to the content, up to `min(92dvh, 900px)`. The body scrolls for longer exercises. On mobile it stays full screen.
- **Single celebration:**
  - inside a session, the per-answer and level-up toasts are suppressed;
  - the completion summary shows the level-up emblem, or the new rank badge, with « Tu passes du niveau A au niveau B. »;
  - it then acknowledges the level through `POST /api/learning/xp/celebrated`, so the level-up does not pop up again later.

  A test checks that no XP toast appears after the summary and that `celebrated_level` is updated.
- **Grammar:** the summary now has singular and plural forms: « 1 exercice reste à revoir : il reviendra… » and « N exercices restent à revoir : ils reviendront… ». The no-XP note has both forms too.

## 6. Known limitations

- The session plan is kept per browser tab (`sessionStorage`). On another device the student starts a new plan, which still puts unsolved activities first. Nothing recorded is lost.
- A programme session holds at most 10 activities, and the hub query reads at most 2,000 activity rows.
- An activity linked to several followed programmes counts once in the modes; its first programme is the attempt context.
- `solved_count` on programme cards keeps its Phase 1 definition (activities of that programme solved anywhere).
- The empty-state hero still says « À toi de jouer ! », with no action.

## 7. Phase 2 pilot checks still open (none blocks Phase 3A)

Video lesson XP (positive and negative), the class change keeping lifetime XP, the daily cap on the next day, the rollback drill, and a pass on a real phone. See `docs/learning-pilot/PILOT_CONTENT_GUIDE.md` §4–5 and `docs/LEARNING_ENGINE_PHASE2_PILOT.md` §3.

## 8. Owner's direction for the next phases (2026-12-08, none started)

- **3B, Quiz du jour:** short daily quizzes assembled automatically from the published activity bank, with the existing audience and access rules.
- **3C, Code Pratique Challenges:** inspect the execution environment before proposing any automatic evaluation.
- **3D, Achievements:** use the official assets, including `achievement-first-code`.
- **Out of scope:** a roadmap editor, a curriculum system, complex unlocking rules and AI infrastructure.
- **Preserve:** the XP rules, content permissions, pilot isolation and activity evaluation.

The notes below were written before this direction. They are still useful technical background.

## 9. Earlier readiness notes (not implemented)

- **3B, challenges:**
  - `practice-modes.js` can take a deterministic « défi du jour / de la semaine » plan from the same eligible cards;
  - progress can count `learning_events` (`activity.solved`, `quiz.passed`, `lesson.completed`), which are already deduplicated per student and source;
  - a challenge reward would be a new rule in the existing XP ledger with its own dedupe key (a migration then, separately approved);
  - no streak penalty and no leaderboard, consistent with BR-36.
- **3C, achievements:** the assets, including `achievement-first-code`, exist only in the owner's asset folder (`features 2027/Synta_Gamification_HD_Assets/`). They are **not** in the repository, and nothing implements achievements.
  - « First practice activity » and « first mini-défi » can derive from existing events.
  - « First code run » needs execution evidence from Code Pratique, which today is browser-reported only. It should be designed separately from Code Pratique XP (still off).
