## Teacher space

`requireAdmin` still means admin. `routes/teacher.js`, mounted before the admin and live routes, holds the complete list of admin endpoints a teacher may use: it checks the current DB role and the target course, chapter, lesson, file or session (`services/teachers.js`), then calls `grantTeacherRequest(req)`, a one-request in-memory grant that `requireAdmin` honours, so existing handlers are reused. An admin endpoint missing from that file stays closed. Course, chapter and session lists have their own filtered answers. `createAdminPageGuard` lets teachers load only the Synta Studio files (`TEACHER_ADMIN_FILES`); `studio.html?teacher=1` hides what they cannot use (presentation only). The host link is a redirect (`/enseignant/seances/:id/lancer`, fresh from Zoom), never JSON. Admin side: `routes/admin-teachers.js` (`requireAdmin`, audited), `admin/pages/teachers.html`.

## New Year gift

`services/new-year-gift.js` decides eligibility for `routes/pages.js` (/dashboard; never throws) and `routes/new-year-gift.js`: `POST /api/new-year-gift/seen|open` (`authApiMiddleware`) and `GET|PUT /api/admin/new-year-gift` (`requireAdmin`, audited). Opening is one idempotent transaction: opening row, `grantGift` (services/learning/xp.js), badge. `public/js/new-year-gift.js` builds the dialog; the admin page reuses it as a preview that sends nothing.

## Faculty courses

Courses and offers share public/admin/js/faculty-picker.js and the authenticated admin offer catalog. The course editor submits raw faculty_program_codes. services/course-catalog.js validates these and replaces course_faculty_programs inside the course save transaction. The same SQL membership rule serves course discovery, details, and standalone enrolment. Session access still uses existing entitlements.

## Licence catalog

The registration and profile completion page handlers render active faculty_programs via the shared auth-profile-fields partial. Email signup and authenticated onboarding validate codes using utils/learnerProfile.js and store the reference with the profile write. Public access needs no new API. Existing lycée targeting continues to read class and branch.

## Short replay links

Public /replay/:slug forwards to a local dashboard return path. Authenticated replay listing resolves requested aliases only among accessible sessions. The course player or standalone viewer handles playback.

## Free replays on the student dashboard

Free replay access is checked separately in routes/live.js for the replay list, details, Python resources and view tracking. The existing liveSessionAccess and course policies are unchanged. A standalone replay uses a completed any_selected row with free_replay_only and no links. The deferred trigger permits that exception and rejects links for standalone replays. Source replacement clears targeting. Roll back application code with the migration retained. Do not revert the trigger while standalone rows exist.

## 2026-12-17 — Free campaign class groups

The free-session editor sends target_groups for two or more classes. campaignAudienceMatches checks each class with its own sections for live discovery and booking. Admin updates atomically mirror the first group in the single-class columns. Older application versions see only this first group, so avoid editing multi-class campaigns after downgrade.

## Zoom source retention after publication (2026-12-17)

The admin publish route commits first. The optional recording worker hook then runs services/zoom-published-trash.js once per publication request. It covers every file of the published occurrence: a video needs its own verified copy (bound occurrence, published replay, completed transfer, same start time and byte counts in Zoom, PostgreSQL and R2 HEAD); other views, audio, chat and subtitles follow the verified copy of their part. A video without a verified copy, a file Zoom is still processing and a file without an ID stay on Zoom. The admin button « Nettoyer Zoom » runs the same rules on one published session through POST /api/live/admin/recordings/zoom-cleanup/preview (read-only list) and /zoom-cleanup (confirmed file IDs, checked again). A short row lock protects the pointer during the file-specific Zoom trash request. Cleanup latency adds to the admin response time. Failures cannot roll back publication. No automatic retries. Check Zoom Trash before manually republishing the same selection after an ambiguous timeout.

Keep ZOOM_TRASH_AFTER_PUBLISH_ENABLED=false until Zoom Trash retention and host deletion are enabled and the server OAuth app has cloud_recording:delete:recording_file:admin. Keep ZOOM_RECORDING_IMPORT_ENABLED=true. The flag is an operator opt-in, not a runtime check of the Zoom account retention setting; the OAuth scope is checked (zoomCanTrashRecordings) and a missing one is explained in the admin. Never disable Zoom Trash while cleanup is enabled. Disable the flag to stop future cleanup. Recovery is through Zoom Trash, separate from the R2 review bin.

## Student profile completion

The shared learnerProfile validator determines readiness from the existing users fields. Protected pages use attachUserProfile, and protected API requests and live joining use currentAccount. Profile completion and verification remain accessible. Google sign-in and email login signal needsOnboarding. The completion service checks saved values again on update to avoid overwriting concurrent changes. Admin student rows carry a computed profile_incomplete boolean.

## Replay-only course sharing

`live_replay_course_shares` authorizes recording playback in a selected target course through the course live-session API. The server checks the target course is published and the viewer has current access. The original session API, meeting joins, live listings and resource authorization continue to use the source session policy. The shared projection contains title, date, duration and signed media only.

### Learning engine Phase 3D (achievements and learning streak) — 2026-12-09, local, migration HELD

- **Service:** `services/learning/achievements.js` (catalogue, readiness probe, streak, awarding, one-time reconciliation, reads). No new flag: visible when `learningFeatureFor(user, "xp")` (XP flag + pilot list) and the 202612090001 tables exist (`profile.progression`).
- **Hooks (inside the existing transactions, in a savepoint, never failing the action):** `practice.submitAttempt` (correct server-graded = learning day; correct browser code challenge = « Premier code » only), `lesson-quiz-attempts.finishLessonQuiz` (any pass), `lesson-evidence` (first completion). `practiceHub` records a completed Quiz du jour and « Sans faute » (first submission of the day right for every item).
- **Reads:** `/api/learning/xp/summary` now also returns `streak` and `achievements.celebrate` (one request per page, no polling). `POST /api/learning/achievements/seen`. `/app/succes` page (server-rendered, `views/pages/achievements/index.ejs`).
- **Header:** the wallet balance is removed for everyone. Pilot students see XP (bolt) and streak (flame) buttons with popovers, filled by `public/js/xp.js` (v3). Focus Mode still hides the whole header.
- **Assets:** official artwork from the owner's `Synta_Gamification_HD_Complete` pack, resized with alpha (achievements 96/192/320, streak 64/192) into `public/source/gamification/`.

### Code Pratique Algo and C — 2026-12-29

- `js/algo-python.js` is a pure two-way translator (one tree, two parsers, two generators). `js/algo-mode.js` owns the language switch and keeps the algorithm editor and the page's `pyEditor` in step; only in « Duo » (`duo`). Alone, the algorithm has its own draft; `beforeRun()` hands its translation to `runPython()` and `practiceCode()` returns the algorithm. On pages with the C button (faculty), « Duo » pairs the algorithm with the C editor of `js/c-mode.js` (`st.pair`): `js/algo-c.js` adds `toC` / `fromC` to the same tree, and Exécuter compiles that C.
- « Synta Studio » is the shell of that page (`css/code-studio.css`, scoped to `body.cp-studio`; `js/code-studio.js`: menu, phone symbols, active line, drafts shared between tabs, text a phone keyboard has not handed over yet). `js/code-workspace.js` places the panels and is the only one that measures the visible area (`--cp-focus-vh`, `--st-top`, `html.st-kb/.st-short/.st-tiny`); nothing else may subtract the phone keyboard again. `body.cp-in-site` (set by `routes/pages.js` unless `?plein=1` or Ensemble) keeps the site's menu and top bar around it; `--site-h` is the height of that bar, 0 when the Studio takes the whole screen.
- `js/c-mode.js` adds C with its own editor; `practiceCode()` returns the C program while it is open. `js/c-worker.js` compiles with a pinned Clang (jsDelivr) and runs the program with a console-only WASI. A read with nothing typed ends the run: the page asks, then replays the program with all answers, hiding what was already printed (clock and random are fixed for the run). Nothing is compiled on the server.
- `routes/pages.js` passes `cLanguage` for students with `profile.faculty` only. `/js/c-worker.js` is on the CSP eval list.

### Code Pratique workspace and Focus Mode — 2026-12-08, local
- **Layout only** (`public/js/code-workspace.js`, `public/css/code-workspace.css`; loaded on `/app/code-pratique` except `?embed=1`). In **Solo** the script moves the existing panels, without recreating CodeMirror, into this layout:
  - `#cp-brief` (the challenge statement, or the catalogue as a drawer) | vertical gutter | editor;
  - a horizontal gutter, then `.ws-dock`, with Console / Tests / Variables tabs (Tests only in a challenge).
- **Controls:** pointer and keyboard resizers (`role=separator`), collapse the statement, maximize the editor, expand the console, reset. Preferences are kept in `localStorage synta:cp-workspace`.
- **Phones (≤ 700 px):** Énoncé / Code / Résultats views, with the editor footer (Exécuter / Vérifier) kept under every view.
- **Page hooks:** the page's `switchMobilePane` / `showPythonResultOnMobile` are routed to the workspace. `code-challenges.js` talks to it through `window.syntaWorkspace` (`setChallenge`, `testsHost`, `showTab`, `setTestsBadge`).
- **Ensemble keeps its own layout.** Only Focus Mode applies there.
- **Focus Mode** (toolbar button « Mode focus »): `html.cp-focus` hides the site header and sidebar, and the workspace fills the viewport (`--cp-focus-vh` follows `visualViewport`).
  - It asks for the native Fullscreen API on `<html>` (`fullscreenchange` keeps the two in sync).
  - Without the Fullscreen API (older iOS Safari, or a refused request) the same class gives an immersive mode, exited by the button or Escape.
  - Nothing moves or reloads: code, cursor, undo history, console, results and running programs are kept.

### Learning engine Phase 3C v1 (« Défis de code ») — 2026-12-08, local, migration HELD

- **Type:** `code_challenge` (`services/learning/types/code.js`, `evaluationMode: "browser"`). Content: statement, optional starter code, examples, hints. Evaluation: ≤ 10 visible tests (`lines-trimmed` comparison, 500–5000 ms per test). Solution: explanation + reference code. Authored with the existing Banque d'activités / JSON importer; Studio preview is read-only.
- **Where it runs:** only in Code Pratique Solo (`?defis=1[&matiere=]`, `?defi=<activity>&programme=<programme>`; `public/js/code-challenges.js`). « Exécuter » keeps Skulpt/Pyodide. « Vérifier ma solution » runs each test in a **fresh dedicated worker** (`public/js/code-challenge-worker.js`, vendored pinned Skulpt 1.2.0 in `public/js/vendor/skulpt/`), terminated by the page: scripted stdin, 10 000-character output cap, per-test and 30 s total limits, no network globals, imports limited to `math`/`random`, `match/case` and other imports refused with an explanation. No server-side Python.
- **Records:** the existing attempt routes. `submitAttempt` stores browser types with `verification = 'browser'` and never writes a learning event or XP (`practice.js`). Challenges are excluded from Entraînement modes, the Quiz du jour, programme lists and counts; the hub returns `codeChallenges {total, bySubject}` for its entry link. Catalogue: `GET /api/learning/challenges`.
- **Gate:** same flag, pilot list and readiness as Entraînement; hidden in Ensemble and lesson embeds. Drafts: `localStorage synta:code-pratique:challenge:<activityId>`, separate from the normal draft. Report: `docs/LEARNING_ENGINE_PHASE3C_REPORT.md`.

### Entraînement by matière — 2026-12-08, local, no migration

- **Model:** the hub groups activities by the matière (`course_categories` kind `subject`) of each followed school programme that contains them (`learning_programmes.subject_category_id`). The activity's own matière field is not used for grouping.
- **Data:** `hub.subjects[]` carries `practicePlan()` per matière.
- **Studio:** school programmes require kind `subject` (enforced on the server). `programmeWarnings()` compares the programme's audiences with `course_subject_levels`.
- **Access:** matières never grant access. Report: `docs/LEARNING_ENGINE_SUBJECTS_REPORT.md`.

### Learning engine Phase 3B (« Quiz du jour ») — 2026-12-08, local, no migration

- **Where:** `GET /api/learning/hub` returns `dailyQuiz`, computed by the pure `dailyQuiz()` / `tunisDay()` in `services/learning/practice-modes.js`. The hub query's attempt/event columns are split at Africa/Tunis midnight.
- **Selection** uses the student's state before today, so it is stable for the whole day. The **status** uses today's practice attempts.
- **Storage:** no table. The client plays the quiz as a Phase 3A session (`?session=quiz:<day>`) on the existing attempt endpoints.
- Full report: `docs/LEARNING_ENGINE_PHASE3B_REPORT.md`.

### Learning engine Phase 3A (« Entraînement » practice hub) — 2026-12-08, local, no migration

Report: `docs/LEARNING_ENGINE_PHASE3A_REPORT.md`. `GET /api/learning/hub` (practice guards: flag → auth → pilot/role → readiness) returns the programmes plus practice modes built by the pure, deterministic `services/learning/practice-modes.js` from the student's eligible activity cards. Plans contain unlocked activities only. Sessions are a front-end sequence over the existing `/api/learning/attempts` endpoints (grading, access re-checks and XP unchanged); the plan and step results are kept in `sessionStorage` per account.

### Learning engine Phase 2 (XP) — 2026-12-07, migration PROMOTED 2026-12-08, deployed 2026-12-08, flags pilot-only

Report: `docs/LEARNING_ENGINE_PHASE2_REPORT.md`.

**Flags** (`services/learning/flags.js`): `LEARNING_XP_ENABLED`, `LEARNING_QUIZ_SERVER_GRADING`, `LEARNING_LESSON_EVIDENCE` and `LEARNING_PRACTICE_XP_ENABLED`.
- `learningFeatureFor(user, flag)` covers the flag, the pilot list and role `user` only. For the Phase 2 features, an empty pilot list also needs `LEARNING_XP_ALL_STUDENTS=true`, so it is never an implicit « everyone ». Phase 1 practice is unchanged.
- How future achievements can derive level and rank milestones without a `level.reached` event: `docs/LEARNING_ENGINE_PHASE2_REPORT.md` §2.5.
- `xpReady` / `xpReadySafe` check the XP tables, so the code can ship before the migration.

**Services** (`services/learning/`):
- `xp.js`:
  - config is loaded from the DB and cached 30 s per process;
  - `awardForEvent(client, …)` runs inside the event's transaction. Lock order: source row → `user_xp_totals` → counters. It applies the rule and difficulty amount, then the per-rule and global daily caps (a partial award down to 0), and inserts the ledger row with `dedupe_key 'xp:'||event_id`;
  - student reads: summary, history, celebration acknowledgement;
  - admin operations: rules, settings, levels with preview/confirm, ranks, adjust, reverse, recompute. Each one is audited `learning.xp.*`.
- `lesson-quiz-attempts.js`: server-graded mini-défis. It starts or resumes an attempt (with a snapshot), grades each answer once, applies the integer pass rule on finish, and records a `quiz.passed` event (dedupe `quiz.passed:<lesson>`) with access re-checked.
- `lesson-evidence.js`: 100 played-segment buckets per video lesson, with a budget of 2.25 × wall seconds + 5 (first save 15 s). Completion needs ≥ 80 buckets and ≥ 50 % accepted seconds, and records `lesson.completed` (verification `browser`).
- `lesson-quiz.js`: shares `lessonForStudent` and `publicQuizContent` (questions without answers).
- `practice.js` awards XP on `activity.solved` inside the submit transaction.

**Routes:**
- `routes/learning-xp-api.js`:
  - `/api/learning/xp/{summary,history,celebrated}`;
  - `/api/learning/lesson-quiz/attempts[/:id/answers|/:id/finish]`.
  - Guards: flag 404 → `authApiMiddleware` → feature-for-user 404 → `xpReady` 503 → `no-store`.
- `routes/admin-learning-api.js`: `/api/admin/learning/xp/*` with the Studio guards (`requireAdmin` + `canManageLearning`) plus a 503 check on the XP tables. Admins can prepare settings while the student flag is off.
- `routes/tracking.js` `/position` records evidence when the evidence flag is on.
- `routes/content.js` sends `publicQuizContent` in server-quiz mode, and `evidence: true` for eligible video lessons.

**UI:**
- `public/css/xp.css`, `public/js/learning-sounds.js` (`window.SyntaSound`) and `public/js/xp.js` (`window.SyntaXP`) are loaded by `head.ejs` only when `profile.xp` (`attachUserProfile`).
- Placements:
  - the profile menu « Ma progression » (and « Sons »), the profile page `#progression` and the « Entraînement » header chip;
  - the practice and mini-défi result lines;
  - XP and streak rising from the header, compact level notes at the bottom;
  - one centered card for a new rank or success (Phase 3D polish), mounted in the fullscreen element when there is one.
- `learning-sounds.js` is the only place that plays learning sounds:
  - a priority map, 160 ms grouping and one sound at a time;
  - files in `/source/sounds/<event>.mp3`, requested only once they are listed in `AVAILABLE`;
  - it dispatches a `synta:sound` event for tests.
- The history sheet pushes a history entry, so Android back closes it.
- Admin: `public/admin/pages/learning-xp.html` and `js/learning-xp-admin.js`, feature-gated like the other Studio pages.
- Assets: `public/source/gamification/`.

**Deviation from the plan:** no `level.reached` event. A level-up is computed in the award and remembered with `user_xp_totals.celebrated_level`, which avoids a CHECK swap on the Phase 1 `learning_events` table.

### Learning engine Phase 1 — 2026-12-06, local, migration held, flags off

`backend/services/learning/`:
- `types/` — one module per activity type (`validate`, `publicView`, `grade`, `reveal`, `example`); `types/index.js` is the registry (`validateActivityBody`, `publicActivity`, `gradeResponse`, `revealCorrection`, `contentHash`, `typeCatalogue`). A new type = a new module + an entry in the migration's type CHECK + a renderer in `public/js/practice-renderers.js`.
- `flags.js` — `LEARNING_STUDIO_ENABLED`, `LEARNING_PRACTICE_ENABLED`, `LEARNING_PILOT_USER_IDS`; `learningReady` (cached `to_regclass` over the 14 tables); `learningGuard` (404 off / 503 before the migration).
- `common.js` — errors, transactions, SQL fragments for audience match, programme followed and premium unlock (reuses `enrollmentAccess`).
- `studio.js` — programmes, competencies, activity drafts/publish/archive/restore/delete-draft, bulk, preview, keyset listing. Every write is audited through `recordAdminAction` (`listAdminActions` gained `subjectType`/`subjectId` filters).
- `import-export.js` — `synta-activities` v1 (`docs/LEARNING_ACTIVITY_IMPORT_FORMAT.md`).
- `practice.js` — student programmes, join/leave, activity cards, `startAttempt`/`submitAttempt` (server context validation at start and submit, `FOR UPDATE` on submit, `activity.solved` event `ON CONFLICT DO NOTHING`, durable rate limits via `consumeDurable` when `rate_limit_counters` exists).
- `permissions.js` — `canManageLearning(user)`: the single place a future programme-scoped teacher role plugs in.

Routes:
- `routes/learning-api.js` — `/app/entrainement` (`requireAuth` + `attachUserProfile`) and `/api/learning/*` (`authApiMiddleware`, students only).
- `routes/admin-learning-api.js` — `/api/admin/learning/*` (`requireAdmin` + `canManageLearning`).
- Both are mounted in `server.js` before the admin and page routes. Admin pages `pages/learning-bank.html` and `pages/learning-programmes.html` plus `js/learning-studio.js` are feature-gated by `createAdminPageGuard` and shown in the dashboard nav only when the API answers.

Student UI:
- `views/pages/practice/index.ejs`, `public/js/practice-player.js` (URL is the state: `?programme=` / `&activite=`; the sheet is a history entry so Android back closes it) and `public/js/practice-renderers.js` (shared with the admin preview), `public/css/practice.css`.
- Sidebar entry « Entraînement » only when `req.userProfile.learning` (flag + pilot + tables).
- No dependency, no bundler.

### Synta Studio and grouped admin sidebar — 2026-12-10, no schema change

Synta Studio (`public/admin/pages/studio.html`, `js/studio.js`, `css/studio.css`) is one workspace per chapter (`modules`). Reads come from `routes/admin-studio.js` (`GET /api/admin/studio/chapters` and `/chapters/:id`, `requireAdmin`), backed by `services/admin-studio.js` (SELECT only). Chapter-level content: `course_modules` (linked courses), `lessons` (video, pdf, quiz → mini-défis) and `learning_resources` on those lessons. Course-level content, labelled as such in the UI because no chapter link exists in the schema: `learning_activities` via `learning_activity_courses` (only when those tables exist, `to_regclass`), and `live_sessions` by `course_id` plus `live_session_courses` when present. Writes reuse existing endpoints: `PATCH /api/admin/modules/:id` (rename), `POST/DELETE /api/admin/courses/:courseId/modules[/:moduleId]` (create, link, unlink); chapter deletion is `DELETE /api/admin/studio/chapters/:id` (`deleteStudioChapter`, transaction + audit log). Lessons are edited in Studio itself with the existing lesson endpoints (`/api/admin/modules/:id/lessons`, `/api/admin/lessons/:id[/video…]`, `/api/admin/resources…`) through `public/admin/js/lesson-tools.js`, shared with `pages/courses.html`; a mini-défi (quiz lesson) is shown under the lesson it follows in `order_index`. Activities are edited in the Banque d'activités editor embedded in a `<dialog>` (`learning-bank.html?embed=1&edit=…|new=…&courses=…`; `learning-studio.js` posts `{ source: 'synta-activity-editor', event: 'saved'|'closed' }` to the same-origin parent). Lesson, quiz and file editing stays in « Gestion des cours »: `courses.html?chapters=<courseId>` opens that course's chapter editor. `dashboard.html` sidebar is grouped (Pédagogie, Séances, Étudiants, Commercial, Gamification); `loadAdminPage(page, section, query)` accepts a query string; a group hides while all its feature-flagged pages are hidden.

### Personalized course catalogue (« Public cible ») — 2026-12-03, local, migration held

`services/course-catalog.js` owns the rules: `courseCatalogReady(db)` (cached table detection, negative answers re-probed), SQL builders `catalogVisibility(ready, alias, userParam)` and `catalogColumns(ready, alias)` (adds `audience_type`, `catalog_section` = `school` | `training` | `other`, `subject`, `training_categories` as JSON, in the same statement — no per-course query), and admin validation/writes (`parseCourseAudience`, `saveCourseAudience`, `parseCategoryInput`, `listCourseCategories`). `routes/courses.js` uses them for `GET /api/courses` and `GET /api/courses/:id` (the old inline offer-targeting SQL moved there unchanged as the rule for unclassified courses). `routes/admin-api.js`: `GET /api/admin/courses` adds `audience_type`, `audiences`, `subject_id`, `training_category_ids` and `catalog: { ready, categories }`; `POST /api/admin/courses` writes the course row + audience in one transaction (`audience_type` absent ⇒ audience untouched; 503 for a classification before the migration), offers handling unchanged. New `routes/admin-course-categories.js` (`POST/PATCH/DELETE /api/admin/course-categories[/:id]`, `requireAdmin`, 503 before the migration), mounted in `server.js`. Student page: `routes/pages.js` passes `catalogViewer` (academic flag + `academicLabel`) to `views/pages/courses/index.ejs` (data attributes only); `public/js/courses.js` v9 groups by `catalog_section`, builds per-section filters from the data and searches client-side on the loaded list (no refetch). Admin UI: `public/admin/js/course-audience.js` (« Public cible » fieldset in `public/admin/pages/courses.html` + shared school-level picker) and new page `public/admin/pages/matieres.html` (« Matières & formations », sidebar entry in `dashboard.html` shown only when `GET /api/admin/course-categories` answers 200, i.e. after the migration). Matière ↔ classes: `course_subject_levels`, written by `POST/PATCH /api/admin/course-categories` (`levels`), checked by `saveCourseAudience` (`levelCovered`). Course list filters: the old « Catégorie » select becomes « Public cible » (scolaire / formation / à classer / matière / catégorie) and `catalog-filters.js` filters classified courses by their own levels. No new student endpoint. Purchase routes untouched.

### Profile redesign, class/branch change requests, student last activity — 2026-11-30, local

`/app/profile` = identity card + tabs (`public/css/profile.css`, `public/js/profile-tabs.js`; tabs are real `#section` links so history/Android back work and existing deep links open the right tab). New route file `routes/academic-requests.js` (student `GET/POST/DELETE /api/user/academic-request` behind `authApiMiddleware` + student role; admin `GET /api/admin/academic-requests`, `POST /api/admin/academic-requests/:id/review` behind `requireAdmin`; 503 until migration 202611300002). Logic in `services/academic-requests.js`: request creation locks the user row; approval locks request + user, updates `users.class/branch`, writes the notification (`services/notify.js`) and `admin_audit_log` (`services/audit-log.js`) in one transaction. Profile UI `public/js/academic-request.js`; admin panel `public/admin/js/academic-requests-admin.js` injected on the students page. Last activity: `services/activity.js` called from `requireAuth`/`authApiMiddleware` (students only, ≤ 1 write / 5 min / student, fire-and-forget, skipped before migration 202611300003); `GET /api/admin/students` returns `last_active_at` and accepts `activityFilter` (recent, online, day, week, inactive).

### Code Pratique Together Phase 4C — local integration

The original Code Pratique template conditionally loads a separate Ensemble bundle. Existing Synta auth, Camarades eligibility and notifications drive a local API and a standalone multi-room relay. Isolation headers are scoped to the Ensemble document. The relay verifies room membership on connect and during use. See CODE_PRATIQUE_PHASE4C.md for contracts and rollout gates.

### Code Pratique Together Phase 4B — local prototype

The standalone development package in `collaboration/` hosts a synthetic student prototype, room-scoped Hocuspocus relay, PostgreSQL checkpointing and a cookie-free Pyodide worker origin. It reuses Synta account guards and Camarades eligibility without wiring new routes into the deployed app. See CODE_PRATIQUE_TOGETHER_PLAN.md for deployment prerequisites and phase boundaries.

### Student profile menu — 2026-11-29, local

`partials/header.ejs` renders the menu server-side from `req.userProfile` (no API call); the shared avatar CSS moved to `user.css` (loaded on every page). `user.js` owns open/close, keyboard navigation, mutual exclusion with the bell and the drawer, and `updateCamaradesMenuCount()` (from the notifications already fetched for the bell). `social-profile.js` handles `#camarades-avatar` / `#camarades-privacy` deep links and emits `synta:social-profile` so the menu identity updates without reload. Future entries (récompenses, rang, succès, XP, sessions collaboratives) are added as new `.profile-menu__section` blocks behind their own flags.

### Camarades page and moderation admin — 2026-11-29, local

`routes/pages.js` serves `/app/camarades` only when `req.userProfile.social.enabled` (otherwise the regular 404); `partials/sidebar.ejs` shows the entry under the same condition. `public/js/camarades.js` drives lists/discovery/actions against `/api/social/*` (server-authoritative, one request per student at a time, resync on refusal) and reuses `SyntaAvatar`. Admin: `public/admin/pages/moderation.html` + `js/moderation-admin.js` use `/api/admin/social/reports|students` and `/api/admin/audit-log`, gated by `createAdminPageGuard` feature gates and `requireAdmin` (current DB role). Username look-alikes: `usernameSkeleton`/`usernameSkeletonSql` in `services/social/name-policy.js` + advisory lock in `profiles.js`.

### Camarades profile UI and shared avatar component — 2026-11-29, local

`attachUserProfile` adds `profile.social` (`{ enabled, me }`) only when SOCIAL_ENABLED, the pilot list, the student role and the schema allow it (failures never block page access). `partials/head.ejs` then loads `/css/social.css` and `/js/avatar.js`; `partials/header.ejs` and the profile page render `partials/avatar.ejs` server-side; `partials/social-profile-section.ejs` + `/js/social-profile.js` drive onboarding/settings against `/api/social/*`. `SyntaAvatar` (create/updateSelf/clearSelf/hydrate) is the only avatar renderer; reuse it for Camarades, Code Pratique rooms, groups and leaderboards. Notifications add `social_actor` (public view) for visible actors only.

### Admin authorization and avatar administration — 2026-11-28, local

`middleware/requireAdmin.js`: `adminDecision()` reads the current account (`requireAuth.currentAccount`) for every admin API and admin page; `createAdminPageGuard({ featureGates })` hides feature pages while their flag is off. Avatar images: `services/social/avatar-storage.js` (R2 default, local test adapter), content-addressed keys, `services/social/avatar-image.js` validation + lossless metadata stripping, slug advisory lock and delete-only-if-unreferenced cleanup in `services/social/avatars.js`. Notifications read through `services/notify.js → listUserNotifications`.

### Student social infrastructure (Phase 1A) — 2026-11-28, local, disabled by default

New route files `routes/social-api.js` (/api/social/*: socialGate → authApiMiddleware → pilot gate → per-user in-memory limits) and `routes/admin-social-api.js` (requireAdmin; avatar catalog, moderation, audit log). Logic lives in `services/social/*`: `policy.js` (all limits and rules), `flags.js` (flags + schema probe), `eligibility.js` (shared SQL fragments, one-query pair context, pure `decide()`), `connections.js` (pair advisory lock → profile share locks → decide → write + notification in one transaction), `safety.js`, `presence.js` (coalesced upsert), `avatars.js` (private R2 objects, signed-URL redirects, injectable storage), `moderation.js`, `maintenance.js` (hourly sweep). `services/notify.js` and `services/audit-log.js` are shared helpers. Durable rate limits use `rate_limit_counters` (atomic upsert inside the action transaction). `/admin/**` static files are now guarded server-side by `requireAdminPage` (BUG-008). Details: STUDENT_SOCIAL_ARCHITECTURE_PLAN.md.

### Deferred free-session email confirmation —26 November2026, local

POST/api/session/guest/activate is authenticated by the existing short-lived HttpOnly completed guest-attempt capability and its immutable bound registration, not a body userId/registrationId. It reuses the same transactional password/account/reservation handler as the verified path, but writes email_verified=false and normal verification-token fields. Registration-first/attempt-second row-lock ordering matches bind/activation. Authenticated verification/status and verification/reminder endpoints derive identity solely from req.user.id. Existing email helper/verification page are reused; profile adds a non-blocking resend control. No new schema/package/deployment variable.

Simple free-session booking (2026-12-08): `GET /api/session/member/booking` and `POST /api/session/member/book` (`authApiMiddleware`, identity from `req.user.id`) call `bookingStatus()`/`bookFreeSession()` in `services/free-session-funnel.js`. They reuse the published occurrence, `free_session_participants` and `free_session_reservations` (`attempt_id` NULL), so `liveSessionAccess()` and `/api/live/:id/join` are unchanged. `services/live-discovery.js` now hides a campaign date only when the student can already open it (was: any past participation), and adds `reserve_slug` for in-place booking from the calendar popup. No schema change.

### Admin-owned public occurrence — local implementation 2026-11-26

Existing free-campaigns/funnel services, session routes, auth and vanilla UI are reused. Published occurrence lookup is campaign-owned; publication and reservation lock the campaign before the live row. Composite FK enforces ownership. API metadata uses to_jsonb for safe pending-schema detection and HttpOnly capability-presence hints at the existing narrow cookie path; private/no-store caching. No new providers, packages or environment variables. No polling or parallel reservation system. See FREE_SESSION_FINAL_FLOW_IMPLEMENTATION.md.

### Readiness clarification — 2026-11-26

Alias migration is promoted, not held. Existing runner/ESM/vanilla architecture retained. Public campaign bootstrap sends only placement-cookie presence to avoid an anonymous protected-status probe; capability validation remains server-side. Player navigation stores the existing API-derived access result in client state; backend authorization remains authoritative. No new runtime variable. See final release runbook.

### Campaign slug resolution and targeted onboarding — 2026-11-26, local only

services/free-campaigns.js centralizes canonical/alias resolution. Held alias table provides a unique immutable namespace and transaction-safe slug reservation. Page redirects are temporary/no-store; API lookup returns the same campaign ID. Normal and campaign Google onboarding reuse services/learner-onboarding.js. JWT-protected /api/session/member/profile also verifies the existing HttpOnly guest capability without widening its /api/session cookie path. Draft keys use campaign UUIDs. Existing auth/Zoom/quiz/paid authorization architecture retained; no new runtime variable. See FREE_CAMPAIGN_FLEXIBILITY_IMPLEMENTATION.md.

### Exact migration supersession — 2026-11-26

One hash-pinned original/replacement mapping executes session compatibility at the original dependency position. Applied originals stay immutable; unapplied originals are superseded without fake receipts. Ledger stores actual correction execution. Advisory locking, transactional files and fail-closed startup retained; inventory checksums are prevalidated. No new ledger columns. See SESSION_MIGRATION_COMPATIBILITY.md.

### Free-session guest funnel — 2026-11-26, local only

Existing session router/page/admin editor reused. free-session-funnel service uses the central database client. Hashed HttpOnly guest capabilities bind immutable private snapshots to verified registration/JWT identity. Exact-date reservations protect new occurrences through shared liveSessionAccess; old campaign membership remains valid. Existing Zoom/notifications reused, no recording polling. See FREE_SESSION_FUNNEL_IMPLEMENTATION.md.

### Calendar presentation refresh — 2026-11-25

Calendar cards and date controls retain the existing vanilla renderer and timetable lane positioning. The shared LIVE reminder controller publishes its already-authorized upcoming response as a browser synta:live-sessions CustomEvent. Calendar revision comparison reuses that data without another polling loop, preserves scroll/focus and updates changed times/statuses. No API/schema/authorization change. Scoped calendar CSS preserves mobile agenda, tablet week rows and desktop timetable.

### Unified student popup timing — 2026-11-25

Existing calendar #event-modal renderer is shared across pages via public/js/live-session-popup.js, styled with important reschedule card through scoped popups.css. Reminder orchestration consumes server-authorized upcoming data. Backend is the sole five-minute window source and returns opening/end/server timestamps; join redirect remains authoritative. Browser-local per-student/session/schedule phase keys and Web Locks/lease suppress duplicate LIVE reminders. Existing PostgreSQL reschedule acknowledgments remain independent. Polling is 60s outside/15s inside the joinable window plus boundary and lifecycle wakes; no Zoom polling. See UNIFIED_POPUPS_IMPLEMENTATION.md.

### Important notification popup — 2026-11-25

GET /api/user/notifications/important and POST /api/user/notifications/:id/acknowledge reuse cookie auth and notifications rows. Current session access/time is checked on listing; acknowledgment is ownership-constrained/idempotent and independent of is_read. Three additive popup fields link the existing notification to the current reschedule snapshot. Missing columns leave the popup dormant and preserve reschedule/bell behavior. Native dialog controller in shared user.js refreshes on lifecycle events without polling.

Docker already gates app startup on the versioned migration runner; checksum ledger, advisory lock and per-file transactions remain. Common destructive pending statements are rejected; safe error codes are logged. See NOTIFICATION_POPUP_DEPLOYMENT.md.

### Reschedule provider correction — 2026-11-24

The reschedule endpoint derives shared_meeting from existing local rows sharing zoom_meeting_id. App-created shared no-fixed-time meetings need no provider schedule update; standalone meetings use PATCH directly without GET/read permission. Provider failures are classified into safe diagnostic codes. Earlier documentation about checking provider meeting type is superseded. Zoom update permission remains required for standalone meetings.

### Manual completion — 2026-11-24

PATCH /api/live/:sessionId/finish (requireAdmin) atomically updates existing started scheduled/live row status to completed and treats repeat completion as success. It makes no Zoom/storage call. Completion is respected by upcoming/join APIs and metadata-editor guards while original scheduling coordinates remain available to occurrence matching. No schema change.

### Upcoming reschedule endpoint — 2026-11-24

PATCH /api/live/:sessionId/reschedule uses requireAdmin, row locking, expectedStartTime optimistic concurrency and the existing liveSessionAccess predicate to insert notifications once per student in the same transaction as the new scheduled_at. Zoom type 2 is patched; type 3 retains its no-fixed-time meeting. Original identifiers and recording occurrence associations are preserved. Provider success followed by DB/network failure still requires reconciliation; this is not a distributed transaction. No schema change.

# ARCHITECTURE.md — Synta Academy

PATCH /api/live/:sessionId/details (requireAdmin) transactionally corrects title, description, Tunis date/time, duration and course of completed imported replays without Zoom. It preserves replay/resource references and rejects scheduling edits to Zoom-backed or offer-specific sessions.


The course details API includes replay_previews (id/title/scheduled_at/duration_minutes only) for the course's published replays, Zoom ones and offer ones included, except sessions reserved for chosen students and free-session campaigns. Existing course visibility checks run first; all playable URLs and resources still come from the authorized live-session API.

Historical replay entry uses POST /api/live/replays (requireAdmin) to create a completed course-scoped live_sessions row without Zoom. Date, title, course and duration use existing columns. Video and resource uploads reuse current endpoints; the browser retries creation with a stable UUID. No new schema or import pipeline.

Course description formatting uses a shared browser-only, restricted Markdown renderer (public/js/course-markdown.js) on the catalogue and course details templates. It builds text/formatting DOM and then sanitizes with an attribute-free tag allowlist. Course API/storage contracts remain plain text, unchanged; no remote Markdown library is loaded.

> **Last audited:** 2026-11-05  
> **Audited by:** Senior Software Architect (AI documentation audit)  
> **Status:** Reflects ACTUAL codebase — not aspirational

---

## 1. Project Overview

### Security remediation — 2026-11-10

Placement email proofs and verified placement cookies use a purpose-specific key derived from `JWT_SECRET`. The email proof binds a registration revision and expires after 30 minutes. An atomic revision update consumes it. Activation uses a transaction and row lock, creates only a new verified user and links the registration. The public registration response contains no registration credentials.

Wallet checkout is authoritative for paid courses. Offer checkout additionally writes an independent `payments` grant, linked to the wallet ledger by a server-generated `wallet-offer:<payment UUID>` transaction code. The user row lock serializes purchases; a partial unique index enforces one active grant per user/offer. Shared SQL authorization in `utils/offerAccess.js` enforces course expiry, offer rights, selected audiences and cancellation across student surfaces.

Recurring Zoom meetings use shared no-fixed-time IDs. Cancellation serializes on an advisory transaction lock for that meeting ID. A local occurrence can be cancelled while the meeting remains for other dates. Final-date or series cancellation confirms provider deletion before committing local cancelled status. An already-deleted Zoom meeting is safe to retry after an interrupted database commit.

Synta Academy is a **Tunisian e-learning platform** targeting high-school students (Bac Informatique, Bac Mathématiques, etc.) and their parents. It sells structured courses (video + PDF + quiz), bundled as "Offers", with live Zoom sessions for enrolled students. The platform is built in **French/Arabic** (UI multilingual) and uses **Tunisian Dinars (TND)** as currency.

**Core value propositions:**
- Self-paced course content (video, PDF, quizzes)
- Live Zoom sessions for enrolled students
- Internal wallet system for balance/purchases
- Admin-managed student enrollment and payment confirmation
- AI code debugger ("Bugi") for Bac Informatique students
- Pre-enrollment scoring session (placement quiz)

---

## 2. Technology Stack

### Backend
| Component | Technology | Version |
|-----------|-----------|---------|
| Runtime | Node.js | ≥18.x |
| Framework | Express.js | ^4.18.2 |
| Database ORM | Raw SQL via `pg` | ^8.23.0 |
| Authentication | JWT (jsonwebtoken) | ^9.0.3 |
| Password hashing | bcrypt | ^6.0.0 |
| Template engine | EJS | ^6.0.1 |
| Email | Resend | ^6.28.1 |
| AI integration | @google/genai (Gemini) | ^2.23.0 |
| Cookie handling | cookie-parser | ^1.4.7 |
| Security headers | Helmet | ^7.1.0 |
| CORS | cors | ^2.8.5 |
| OAuth | google-auth-library | ^11.1.0 |
| Object storage SDK | @aws-sdk/client-s3 | ^3.490.0 |
| Signed URLs | @aws-sdk/s3-request-presigner | ^3.490.0 |

### Database
| Component | Technology |
|-----------|-----------|
| Database | PostgreSQL (self-hosted via Coolify) |
| Client | `pg` (node-postgres) Pool |
| Migrations | Versioned SQL files in `/database/migrations/`, applied by the container before app start |

### Storage
| Component | Technology |
|-----------|-----------|
| Object storage | Cloudflare R2 (S3-compatible) |
| Access method | Pre-signed URLs (5-minute expiry default) |
| Content types | MP4 video, PDF, images (thumbnails, receipts) |
| Admin uploads | Short-lived signed R2 PUT URLs; lesson documents are stored in `lessons.pdf_key`, uploaded live replays reuse `live_sessions.replay_url` to store a private R2 object key |

### Frontend
| Component | Technology |
|-----------|-----------|
| Landing page | Static HTML (`backend/public/index.html`) |
| App pages | EJS templates (`backend/views/`) |
| Styling | Custom CSS (no framework) |
| Client JS | Vanilla JavaScript (no bundler/framework) |
| Admin panel | Static HTML + vanilla JS (`admin/`) |

### Student course visibility

The published course catalog and course-detail API filter offer-linked courses using the authenticated student's `users.class` and `users.branch`, and only consider active offers inside their validity window. A course linked to several offers appears when at least one active offer matches. A student with an active enrollment can continue to see that course even if targeting later changes. Published courses with no `offer_courses` association remain open in the catalog for public/free formations such as AI or web development. Course enrollment checks continue to govern actual lesson access.

### Interactive chapter quizzes

Lessons store an optional structured payload in `lessons.content` (JSONB). Interactive quizzes have exactly three questions and support `multiple_choice`, `true_false`, `code_drag_drop`, `ordering`, and `matching`. Admins create/edit them in the chapter manager and reorder them among lessons; students load payloads through the authenticated lesson-content endpoint and complete the quiz in the course page. Migration `202611050003_add_lesson_quiz_content.sql` adds the column.

### Lesson and live-session practice files

Admins can attach multiple common teaching resources to a lesson or live session in one multi-file selection: PDF and office documents, slides, spreadsheets, images, text/notes, programming source files, and ZIP archives. Uploads use short-lived R2 PUT URLs; `learning_resources` stores metadata and private object keys. Entitled students receive expiring signed links. Legacy single-PDF lesson attachments and new resources are displayed together in one compact lesson resource section; PDFs can be previewed or downloaded, and Python exercises can open in Code Pratique. Authenticated lesson and session Python-source endpoints read small .py objects server-side, so editor loading does not depend on browser-to-R2 CORS. Live-session resources appear in the replay player. Uploads remain limited to 25 MB per file and editor loading to 1 MB. Migration `202611050004_create_learning_resources.sql` creates the resource table.

### Infrastructure
| Component | Technology |
|-----------|-----------|
| Containerization | Docker (multi-stage, Node 20 Alpine) |
| Deployment | Coolify (self-hosted PaaS) |
| DNS/CDN | Cloudflare |
| Live sessions | Zoom (Server-to-Server OAuth) |
| Zoom token caching | In-memory (1-hour lifetime) |

---

## 3. High-Level System Architecture

```mermaid
flowchart TD
    subgraph Client["Browser / Client"]
        LP["Landing Page\n(public/index.html)"]
        EJS["EJS App Pages\n(/dashboard, /app/*)"]
        ADMIN["Admin Panel\n(/admin/*.html)"]
    end

    subgraph Backend["Express Backend (Node.js)"]
        SRV["server.js\n(Port 3000)"]
        AUTH["Auth Routes\n(/api/auth/*)"]
        GOOGLE["Google OAuth\n(/api/auth/google)"]
        USR["User API\n(/api/user/*)"]
        CRS["Courses API\n(/api/courses/*)"]
        ENR["Enrollment API\n(/api/enrollment/*)"]
        PUR["Purchase API\n(/api/purchase/*)"]
        OFF["Offers API\n(/api/offers/*)"]
        LIV["Live Sessions API\n(/api/live/*)"]
        TRK["Tracking API\n(/api/tracking/*)"]
        CNT["Content API\n(/api/content/*)"]
        ADM["Admin API\n(/api/admin/*)"]
        SES["Session Onboarding API\n(/api/session/*)"]
        AI["AI API\n(/api/ai/*)"]
        PGS["Page Routes\n(EJS rendering)"]
    end

    subgraph Services["External Services"]
        PG[("PostgreSQL\n(Coolify)")]
        R2["Cloudflare R2\n(Object Storage)"]
        ZOOM["Zoom API\n(S2S OAuth)"]
        GEMINI["Google Gemini API\n(AI Chatbot)"]
        RESEND["Resend\n(Email)"]
        GOAUTH["Google OAuth\n(Sign-In)"]
    end

    Client --> SRV
    SRV --> AUTH
    SRV --> GOOGLE
    SRV --> USR
    SRV --> CRS
    SRV --> ENR
    SRV --> PUR
    SRV --> OFF
    SRV --> LIV
    SRV --> TRK
    SRV --> CNT
    SRV --> ADM
    SRV --> SES
    SRV --> AI
    SRV --> PGS

    AUTH --> PG
    USR --> PG
    CRS --> PG
    ENR --> PG
    PUR --> PG
    OFF --> PG
    LIV --> PG
    TRK --> PG
    CNT --> PG
    ADM --> PG
    SES --> PG

    CNT --> R2
    USR --> R2
    ADM --> R2
    LIV --> ZOOM
    AI --> GEMINI
    AUTH --> RESEND
    GOOGLE --> GOAUTH
```

---

## 4. Frontend Architecture

### Structure
The frontend is a **hybrid architecture** mixing static HTML and EJS templates:

```
backend/public/          ← Static assets served directly
  index.html             ← Landing/home page
  Accueil.html           ← Alternative landing (French)
  admin/                 ← Admin panel (static HTML + vanilla JS)
  js/                    ← Client-side JavaScript
  css/                   ← Stylesheets
  source/                ← Images, icons

backend/views/           ← EJS templates (server-rendered)
  pages/
    auth/                ← login, register, verify-email, complete-profile, password-reset
    dashboard/           ← Student dashboard
    courses/             ← Course list + details
    calendar/            ← Event calendar
    profile/             ← User profile
    wallet/              ← Balance / payment page
    offers/              ← Offer listing
    contact/             ← Contact form
    code/                ← Python code editor (Bugi AI)
    session/             ← Onboarding placement quiz
  partials/
    head.ejs             ← HTML head
    header.ejs           ← Navigation header
    sidebar.ejs          ← Sidebar
```

### Client-side JavaScript (vanilla)

The public homepage uses the existing WebP assets and content-hashed URLs. `utils/homepageDelivery.js` serves only root/index HTML, the landing stylesheet and its menu script with cached Brotli/gzip representations. It refreshes the homepage's versioned asset URLs from file contents on the first load after process startup. HTML uses conditional revalidation, while versioned public assets use immutable caching. Unversioned assets keep Express defaults. Range requests fall through to normal static serving, and private pages/APIs remain outside this delivery path.
Key files in `backend/public/js/`:
- `api-client.js` — Thin HTTP wrapper for all API calls
- `auth.js` / `authentication.js` — Login/register logic, session management
- `dashboard.js` — Dashboard data loading
- `courses.js` / `course-details.js` — Course browsing and lesson player
- `offers.js` — Offer listing and purchase
- `paiement.js` — Wallet top-up with receipt upload
- `profile.js` — Profile editing
- `calendar.js` — Event/live session calendar
- `chatbot.js` — Bugi AI code debugger UI
- `google-auth.js` — Google Sign-In integration
- `session.js` — Onboarding quiz flow
- `offers-config.js` — Static offer configuration data

### Student course navigation and player
Authenticated app navigation uses Turbo Drive from the shared head partial; the six student navigation destinations remain in the shared sidebar. Course detail data is fetched by `course-details.js`. Course structure and access checks run concurrently, followed by concurrent session, resource, and progress reads when the student has access. Lesson and replay media share the course main area. Lesson playback has chapter navigation; replay playback replaces that sidebar with the student's month-grouped replay list and switches recordings in place. Player controls return to the matching course panel. Lesson position is restored from the authenticated lesson-content response and saved periodically/on pause through `POST /api/tracking/position`; that endpoint checks preview/enrollment access and updates only `last_position`.

The app is server-rendered EJS with vanilla JavaScript; no client-side bundler or framework is used. Keep navigation and page behavior compatible with Turbo page visits and `turbo:load` lifecycles.

### Code Pratique Python runtimes
Code Pratique keeps Skulpt for short Python exercises without imports or `match/case`. Code containing imports or structural pattern matching is sent to a lazily created sandboxed iframe at `backend/public/pyodide-runner.html`, which loads pinned Pyodide 0.29.2 from jsDelivr. The runner uses `loadPackagesFromImports()` so packages such as NumPy are downloaded only when the student imports them. It returns console output, errors, and a simple variable snapshot to the EJS page. `input()` in this path uses the browser's native prompt; the existing Skulpt path keeps the custom input modal. The iframe has `allow-scripts allow-modals` sandbox permissions and does not receive same-origin access. Pyodide currently runs on the iframe's main thread, so long synchronous code can still affect responsiveness; a Worker solution must preserve interactive input before replacing this approach. While Web mode is deferred, the HTML/CSS/JavaScript mode selector and its “Aperçu” tab are hidden; the preview control should return only with Web mode.

### Admin Panel
Located at `admin/`. Entirely **static HTML + vanilla JS**, no server-side rendering. Authenticates by calling the same `/api/admin/*` endpoints as the backend. Main pages:
- `dashboard.html` / `overview.html` — Stats overview
- `students.html` — Student management
- `courses.html` — Course/module/lesson management
- `sessions.html` — Live session scheduling
- `offers.html` — Offer CRUD
- `free-session.html` — Placement quiz management

---

## 5. Backend Architecture

### Request Lifecycle
```
Request → CORS → Helmet → CSP report-only header (no nonce) → cookieParser → Zoom webhook (raw body)
       → static/admin page guard → Logger
       → CSP nonce (GET pages only: per-browser httpOnly cookie synta_csp → res.locals.cspNonce,
         header re-sent with 'nonce-…'; middleware/contentSecurityPolicy.js)
       → session renewal → JSON body (middleware/bodyLimits.js: 1 MB; 28 MB only for
         POST /api/user/transactions receipts and /api/admin/* with an admin token)
       → cspReportRoutes (POST /api/csp-report, public, rate-limited, logs distinct violations)
       → authApiRoutes → googleAuthRoutes → userApiRoutes
       → /api/content → /api/courses → /api/enrollment → /api/purchase
       → /api/offers → /api/live → /api/tracking → /api/ai
       → adminApiRoutes → /api/session
       → pageRoutes (EJS)
       → 404 handler → error handler

Content-Security-Policy (since 2026-12-04, REPORT-ONLY, nothing is blocked): every inline
<script> in EJS views carries nonce="<%= locals.cspNonce %>"; head.ejs exposes <meta name="csp-nonce">
for Turbo. 'unsafe-eval'/'wasm-unsafe-eval' only on /app/code-pratique and /pyodide-runner.html.
Before enforcing: move inline onclick=… handlers into scripts, hash or move the inline scripts of the
static pages (index.html, Accueil.html, admin/*.html), and nonce the deferred Web preview.
```

### Route Files
| Route file | Mount path | Auth required |
|------------|-----------|---------------|
| `auth-api.js` | `/api/auth/*` | Mixed (login/register = public) |
| `google-auth.js` | `/api/auth/google` | Public |
| `csp-report.js` | `POST /api/csp-report` | Public by design (browsers send reports without a session); rate-limited per IP, 16 KB bodies, returns 204 only |
| `user-api.js` | `/api/user/*`, `/api/events` | Required |
| `content.js` | `/api/content/*` | Required |
| `courses.js` | `/api/courses/*` | Mixed |
| `enrollment.js` | `/api/enrollment/*` | Mixed |
| `purchase.js` | `/api/purchase/*` | `authApiMiddleware` (JWT cookie) |
| `offers.js` | `/api/offers/*` | Optional |
| `live.js` | `/api/live/*` | Mixed |
| `tracking.js` | `/api/tracking/*` | Required |
| `admin-api.js` | `/api/admin/*` | Admin only |
| `session.js` | `/api/session/*` | Mixed |
| `ai-api.js` | `/api/ai/*` | Mixed (`/debug` requires `authApiMiddleware`; model diagnostic remains public) |
| `pages.js` | Various HTML routes | Mixed |

### Middleware Stack
| Middleware | Purpose |
|-----------|---------|
| `requireAuth` | Redirects unauthenticated page requests to `/login?next=<page>` (`utils/returnPath.js` validates destinations; `&reason=expired` when a session existed) |
| `authApiMiddleware` | Returns 401 JSON for unauthenticated API requests; 403 when the account is deactivated (checked on every request once `server.js` calls `configureAccountChecks(pool)`; `requireAuth`, `auth.js` and the live join guard use the same `accountAllowed`) |
| `authMiddleware` | Optional auth — sets `req.user` or null |
| `requireAdmin` | Checks JWT role=admin or ADMIN_EMAILS list |
| `attachUserProfile` | Fetches DB user profile, attaches to `req.userProfile` |
| `checkLessonAccess` | Checks enrollment for lesson content access |

Client side, `head.ejs` loads `public/js/session-guard.js` on signed-in app pages, together with a `synta-session-expires-in` meta tag (seconds left on the access token). The guard wraps `fetch`:
- A same-origin `/api/*` 401 (excluding `/api/auth/*`) opens the session-expired dialog.
- Failed `/api/tracking/progress` and `/api/tracking/response` saves are kept in `sessionStorage` and replayed after re-login.
- A banner warns the student 5 minutes before expiry.

It does not renew sessions; renewal is roadmap P0-4.

---

## 6. Database Architecture

**Database:** PostgreSQL (self-hosted via Coolify Docker)  
**Connection:** Single `pg.Pool` instance (10 max connections, 30s idle timeout)  
**SSL:** Disabled for same-server Docker networking, configurable via `DB_SSL=true`

Schema is defined in `/database/schema_postgres.sql` and supplemented by incremental migration files in `/database/`.

**Notable design choices:**
- No ORM — all queries are raw SQL with parameterized inputs
- Deploy migrations are numbered SQL files in `database/migrations/`; the container runner applies new files transactionally before starting Express
- Some columns are added at runtime via `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` in route files (anti-pattern)
- Existing runtime `ALTER TABLE` calls in route files remain and are tracked in TASK-004; notifications table creation has moved to a deployment migration

---

## 7. Authentication Architecture

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Server
    participant DB as PostgreSQL

    Note over B,S: Email/Password Flow
    B->>S: POST /api/auth/register (email, password, name, phone, class, branch)
    S->>DB: INSERT users (email_verified=false, verification_token)
    S->>B: 201 (no session cookie yet)
    B->>S: GET /auth/verify-email?token=<hex>
    S->>DB: UPDATE users SET email_verified=true
    B->>S: POST /api/auth/login (email, password)
    S->>DB: SELECT user WHERE email_verified=true
    S->>DB: INSERT refresh_tokens (sha256 hash, new family)
    S->>B: Set-Cookie: synta_access (1h JWT) + synta_refresh (opaque, rotating)

    Note over B,S: Automatic renewal (any request)
    B->>S: Request with expired synta_access + synta_refresh
    S->>DB: SELECT refresh_tokens FOR UPDATE, mark used, INSERT next token
    S->>B: Request served normally + new synta_access + new synta_refresh

    Note over B,S: Google OAuth Flow
    B->>S: POST /api/auth/google (credential=<Google ID token>)
    S->>S: Verify token with google-auth-library
    S->>DB: UPSERT user (google_id, email_verified=true)
    S->>B: Set-Cookie: synta_access + synta_refresh + {needsOnboarding}
    opt needsOnboarding
        B->>S: GET /auth/complete-profile
        B->>S: POST /api/auth/complete-profile (phone, class, branch)
        S->>DB: UPDATE users SET phone, class, branch
    end
```

**Token mechanics:**
- Access token: 1-hour JWT (payload: id, email, name, role)
- Refresh token: opaque 32-byte random value; only its SHA-256 hash is stored in `refresh_tokens`. All sign-in paths (password, Google popup and iPhone callback, placement `/set-password`) call `startSession()` in `services/sessions.js`.
- Both cookies are HttpOnly, `Secure` in production and `SameSite=Lax` (links from WhatsApp or email keep the student signed in; cross-site POSTs carry no cookie).
- Renewal: `sessionRenewal(pool)` from `middleware/requireAuth.js` is mounted in `server.js` before all routes. When the access token is missing or expired and a refresh cookie is present (outside `/api/auth/*`), it rotates the token in a transaction and continues the request with the new access token, so `requireAuth`, `authApiMiddleware`, `requireAdmin` and `auth.js` need no changes.
- Rotation rules: each refresh token works once; a token reused within 20 seconds (parallel tabs) gets an access token only; a reuse after that revokes the whole family. Refresh inactivity window 30 days, absolute cap 90 days after sign-in (owner decision 2026-11-26; was 14 / 30). The window advances on successful renewal, not every page click. Startup checks report missing refresh-token storage without creating it. Fixed-session countdowns are cleared when Turbo navigation enters a renewable session. Logout revokes the family. Failed renewals are throttled per IP (30 per 15 minutes).
- Pre-2B refresh JWTs (`type="refresh"`) are accepted once, recorded as used, and converted into a new family.
- Fail-safe: if the database or table is unavailable, renewal is skipped without clearing the refresh cookie (the student sees the normal login redirect or 401), and sign-in falls back to a plain one-hour session.
- Magic login: Admin can generate a 5-minute JWT to log in as any user (no audit log). These sessions are not renewable: no refresh token is issued and the admin's own refresh family in that browser is revoked. Only non-renewable sessions get the `synta-session-expires-in` warning meta.

---

## 8. Authorization Architecture

| Role | Value in DB | Access |
|------|------------|--------|
| Student | `user` | Own data, enrolled content |
| Admin | `admin` | All admin endpoints, all student data |

**Admin detection (dual mechanism — potential confusion):**
1. `role = 'admin'` in JWT payload (set at login from DB)
2. Email in `ADMIN_EMAILS` environment variable

Both mechanisms work in `requireAdmin.js`. This can lead to situations where a user promoted via email env var cannot access admin features after re-login if their DB role is still `user`.

**Content access control:**
- Lesson content requires enrollment in the parent course OR `is_preview = true`
- Access checked in `checkLessonAccess()` via SQL join through modules → enrollments
- Enrollment expiry is checked (`expires_at IS NULL OR expires_at > NOW()`)

---

## 9. API Communication

### Protocol
- REST API over HTTP/HTTPS
- JSON request/response bodies
- Cookie-based authentication (HttpOnly)
- CORS configured via `ALLOWED_ORIGINS` env var

### Key API Groups
```
/api/auth/*          Authentication (register, login, logout, verify-email, google)
/api/user/*          User profile, stats, balance, activity, transactions, notifications
/api/courses/*       Course catalog, enrollment status, progress
/api/content/*       Lesson content (signed URLs), progress updates, thumbnails
                     (/lesson-thumbnails?ids= → signed URLs of lesson video frames stored at
                      R2 lesson-thumbnails/<lessonId>.jpg, captured in the admin browser)
/api/enrollment/*    Enroll in course/offer, list enrollments
/api/purchase/*      Balance-based course/offer purchase
/api/offers/*        Offer catalog with per-user targeting
/api/live/*          Course sessions/replays, upcoming sessions, join check (/:id/join), admin scheduling, replay links and Zoom recording review
/api/zoom/webhook    Zoom event receiver (signature-verified; raw body, mounted before express.json)
/api/tracking/*      Quiz responses, weak topics, lesson progress, feedback
/api/admin/*         Student management, payment confirmation, course/offer admin, notifications
/api/session/*       Placement quiz flow (register, questions, submit, set-password)
/api/ai/debug        Gemini-powered tutor; stores successful exchanges
/api/ai/history      Signed-in student transcript pagination and deletion (GET/DELETE)
/api/events          Calendar events (static + live sessions)
/health              Health check
```
### Bugi learning intelligence

The Gemini system instructions include only the matching local summary from `backend/services/bugi-curriculum.js`. The selection uses the server-loaded class and branch without a runtime web request. This is tutoring guidance, independent of course authorization.

The signed-in debug handler fetches academic context, the latest three exchanges for questions and code reviews (600 characters per message), and up to 300 learning observations from the previous 180 days in parallel. `backend/services/bugi-learning.js` normalizes the Python taxonomy, derives the account's learning profile from distinct observations, and selects relevant observations and explicit preferences. The prompt uses a conservative UTF-8 byte cap as a token-budget proxy. `BUGI_LEARNING_CONTEXT_TOKENS` is optional (64–1200, default 720).

Gemini can append structured metadata to its normal reply. The backend strips it before saving the transcript and validates signal kinds, concept keys and excerpts from the current student input. It stores only canonical keys and fingerprints, linked to the tutor reply. A learning write failure does not fail the reply. History deletion advances the account revision and cascades to evidence in the same transaction. Reply persistence locks the account row and checks the captured revision before writing the transcript and evidence. The Gemini call runs outside the transaction. A stale reply retains the HTTP success response shape with an empty saved array. Raw attachments and excerpts are never written into evidence records.

Future quiz selection can call `getBugiLearningProfile(pool, verifiedStudentId)` and `getBugiPracticeRecommendations(profile)` from the backend. No quiz endpoint is exposed.
The internal on-demand deep analysis entry point is `analyzeStudentLearning(pool, verifiedStudentId)` in `backend/services/learning-intelligence.js`. It sends a bounded summary of supported difficulties, progress and explicit preferences, without IDs, transcripts or code. It uses only `LEARNING_GEMINI_API_KEY`, rejects reuse of the chat key, and pauses independently on a provider quota error. Use a separate Gemini project for a separate quota. Set `LEARNING_GEMINI_ENABLED=false` to disable it. The normal chat path continues to use `GEMINI_API_KEY` and never invokes deep analysis.

---

## 10. External Integrations

### Cloudflare R2 (Object Storage)

The admin course editor can select an associated offer image, list recent raster images under the existing `Courses-th/` prefix, or upload a raster image there (up to 5 MiB). It stores the selected reference in `courses.thumbnail_url`. The session-protected `/api/content/course-image/:key` route redirects only raster keys in that image folder directly to R2 without buffering image bytes through the backend. Image-only signed links last 24 hours; redirects and image responses cache privately for 23 hours. Protected video/document signing limits are unchanged. Uploaded replacements use UUID keys, avoiding stale cached replacements. External image URLs retain provider cache policies. Removing a course thumbnail clears the reference on save and preserves shared R2 objects.
- Used for: course videos, PDFs, thumbnails, payment receipts
- Access: Private bucket with signed URLs (5-minute default expiry)
- SDK: AWS SDK v3 (S3-compatible)
- Upload: Backend only (admin adds content)
- Receipts upload: Students upload base64 → server uploads to R2

### Zoom (Live Sessions)

The admin sessions page uses `admin/js/session-manager.js` and `admin/css/session-manager.css` for its native management dialog. It delegates publishing, retry, uploads and file operations to the existing handlers and APIs. The existing admin sessions response includes a current replay source, a short-lived replay preview and signed resource links under requireAdmin, with no-store caching. Imported replay parts are attached only when the session's current replay still matches a published Zoom segment, preserving manual replacements. The recording import queue, worker, publication storage and student authorization predicate are unchanged by the UI work.

New OR sessions use `live_session_courses` and `live_session_offers` associations under an explicit `any_selected` access policy. Legacy rows retain the previous SQL authorization branch. Startup detects both the tables and the policy column. `LIVE_MULTI_AUDIENCE_ENABLED` gates creation only, so disabling it preserves reads of existing sessions. Course/session lists use `EXISTS` to avoid duplicates and nullable course metadata to retain offer-only sessions. The authenticated `/api/live/session/:sessionId` endpoint rechecks the shared access rule before signing replay and resource links. Dashboard replay links for sessions without a primary course open the existing Calendar session dialog. This lets individual invitees watch replays and open session files without altering course permissions. Shared browser media creation is in `public/js/replay-player.js`. Pending migration 004 remains excluded from production image migration discovery until separately approved.
- Authentication: Server-to-Server OAuth (account-level, no user auth)
- Token caching: In-memory, refreshed 60 seconds before 1-hour expiry
- Operations: Create meeting, delete meeting
- Security: `zoom_start_url` (host link) stored in DB but **never sent to students**. Students don't receive `zoom_join_url` either: they get `/api/live/:id/join`, which re-checks access and the join window (5 minutes before the start until the scheduled end) and then redirects.
- Access rule: one SQL fragment, `liveSessionAccess` in `utils/offerAccess.js`, is shared by every student endpoint (upcoming, course sessions, replays, calendar events, join, resources). Discovery (2026-12-06): `GET /api/live/discover` (`services/live-discovery.js`) lists the sessions a student can see but not join (`NOT liveSessionAccess`: locked premium sessions with the offers that open them, plus free campaign sessions to book). It returns only public fields, never join/replay/resource data, and is kept separate from `/upcoming` so the reminder popup and every access-based client stay unchanged. `services/live-features.js` detects at startup whether held migration `202611200002` is applied; until it is, the SQL is identical to the previous rule.
- Replay: `replay_url` can be set manually, or automatically by the Zoom → R2 import:
  - `POST /api/zoom/webhook` (`routes/zoom-webhook.js`) verifies the `x-zm-signature` HMAC with `ZOOM_WEBHOOK_SECRET_TOKEN` and a 5-minute timestamp window. It answers `endpoint.url_validation` and queues one `zoom_recording_imports` row per MP4 segment, deduplicated by Zoom file ID. Meetings unknown to Synta are ignored.
  - `services/zoom-recordings.js` holds the logic. `services/recording-worker.js` runs it in-process on a 30-second timer, plus an immediate kick after each webhook.
  - The worker claims a job with `FOR UPDATE SKIP LOCKED` and a 15-minute lease, renewed on every part. It streams the MP4 from Zoom (bearer token, which is never forwarded to the storage redirect) into an R2 multipart upload in 16 MiB parts, so memory stays flat. It then verifies the size with a HEAD request.
  - Retries come after 1 m, 5 m, 30 m, 2 h and 6 h, with 6 tries maximum. Unfinished multipart uploads are aborted on failure and when a stale job is reclaimed after a restart.
  - Every new segment requires admin publication. Exact occurrence UUID bindings persist association; scheduled time is only an initial candidate. Existing published pointers are preserved. Zoom recordings are never deleted.
  - Enabled only when the table exists and `ZOOM_RECORDING_IMPORT_ENABLED=true`; otherwise the webhook answers 503 so Zoom retries later.
  - R2 helpers: `createR2MultipartUpload`, `uploadR2Part`, `completeR2MultipartUpload`, `abortR2MultipartUpload` in `utils/r2Utils.js`. Zoom download: `openZoomRecordingDownload` in `utils/zoomClient.js` (https `zoom.us` hosts only).
  - Playback reuses the one-hour signed R2 GET URLs, with native Range support. The course player fetches a fresh link once per minute per session when a signed link expires.

### Google Gemini API (AI)
- Used for: "Bugi" code debugger (Python code analysis)
- Models: Fallback chain — `gemini-3.6-flash` → `gemini-3.5-flash-lite` → `gemini-3.5-flash`
- Language: Responds in Tunisian Darja (Arabic script)
- No authentication required on the endpoint (⚠️ open to abuse)

### Resend (Email)
- Used for: Email verification links
- From address: `contact@syntaacademy.tn`
- Template: Arabic RTL HTML email
- Domain: `syntaacademy.tn`

### Google OAuth
- Used for: Google Sign-In on login/register pages
- Library: `google-auth-library` (server-side token verification)
- Flow: Google-rendered button on login and registration, with a same-origin JSON popup callback or iOS form redirect. The redirect validates Google's CSRF cookie and form field before verifying the ID token. The browser and verifier share Coolify's `GOOGLE_CLIENT_ID`.

---

## 11. File Storage Architecture

```
Cloudflare R2 Bucket
├── courses/
│   └── {courseId}/
│       └── {moduleId}/
│           └── {lessonId}/
│               ├── video.mp4        (video_key in lessons table)
│               └── notes.pdf        (pdf_key in lessons table)
├── thumbnails/
│   └── {filename}.webp              (thumbnail_key in courses table)
└── receipts/
    └── {userId}-{timestamp}.{ext}   (receipt_url in transactions table)
```

**Access pattern:** Server generates signed URL → returns to client → client fetches directly from R2.  
**Signed URL expiry:** 300s (5 min) for content, 3600s (1 hr) for thumbnails.

---

## 12. Known Architectural Problems

### 🔴 Critical
1. **Schema migrations via runtime ALTER TABLE** — Several routes run `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` on each startup. This is fragile, unversioned, and masks schema drift.
2. ~~**No refresh token redemption**~~ — Resolved 2026-11-20 (Batch 2B): rotating refresh tokens renew sessions automatically. Renewal needs `database/pending-migrations/202611200001_create_refresh_tokens.sql`. The file is held outside `database/migrations/` so the Docker runner cannot apply it; until the owner approves and moves it, sessions last one hour as before.
3. **Magic login has no audit log** — Admin can impersonate any user with no trace.

### 🟡 High
4. **Duplicate middleware for auth** — Two separate auth systems (`authMiddleware` in `auth.js` using Bearer + Cookie, `authApiMiddleware` in `requireAuth.js` using Cookie only). Inconsistently applied.
5. **Session audiences** — `live_sessions` link to courses and can include a list of eligible student IDs. The live API and student calendar enforce this audience alongside active course and optional offer enrollment. Reusable group memberships remain part of TASK-013.
6. **No versioned migration system** — SQL files in `/database/` are not tracked, ordered, or reversible.
7. **Admin panel is unauthenticated on first load** — The admin HTML files are served as static files with no server-side auth check. Auth is enforced only via API calls.
8. **`purchases` table is partially duplicated** — Both `purchases` and `transactions` track financial operations inconsistently.

### 🟠 Medium
9. **No rate limiting** — No protection against brute-force on `/api/auth/login` or `/api/ai/debug`.
10. **No input sanitization library** — Relies on parameterized queries (safe for SQL injection) but no XSS/validation library.
11. **Static events file** — `/api/events` loads from `backend/public/data/events.js` as static JS. No DB-backed event management.
14. **`password_hash` can be NULL** — Google users have `NULL` password, schema allows it, but login route doesn't handle this cleanly.

---

## 13. Recommended Future Improvements

| Priority | Improvement |
|----------|------------|
| ~~CRITICAL~~ | ~~Implement refresh token redemption flow~~ — done 2026-11-20 (Batch 2B) |
| HIGH | Migrate to versioned migrations (Knex migrations or plain numbered SQL files) |
| HIGH | Add `groups` and `group_memberships` tables for cohort management |
| HIGH | Add rate limiting (express-rate-limit) |
| HIGH | Audit and unify the dual middleware systems |
| HIGH | Add audit log for admin impersonation (magic login) |
| MEDIUM | Add a `formations` layer (a bundle of related courses) |
| MEDIUM | Implement attendance tracking for live sessions |
| MEDIUM | Add webhook handling for Zoom cloud recordings → auto-set `replay_url` |
| MEDIUM | Move static events to a database table |
| LOW | Add Stripe or Flouci payment gateway integration |
| LOW | Add TypeScript for type safety |
| LOW | Add automated tests (Jest + supertest) |


## Timed offer architecture

The timed router runs before the legacy purchase router and forwards legacy request bodies. The backend revalidates signed quotes under database locks and writes grants, payments and wallet changes in one transaction. Course authorization checks active grant snapshots and legacy enrollment rights independently. A guarded reminder worker inserts notifications with database deduplication. The calendar suggestion route uses only the dedicated Learning Gemini credential and stores admin-review drafts. See [the technical plan](OFFER_ACCESS_TECHNICAL_PLAN.md) for routes and rollout.

### Timed-offer reconciliation

The admin overview separates confirmed deposit transactions, purchase transactions net of installment reversals, and remaining confirmed installment balances. The historical purchases register is displayed separately because historical rows may lack a verified ledger mapping. Existing R2 links remain bearer URLs until their signed expiry. Protected application requests recheck authorization. Joined Zoom meetings and external media follow provider behavior.

### Offer upgrade credit

The existing timed-offer router serves signed upgrade quotes, atomic confirmations, admin policy and correction operations, and wallet collection of the next scheduled tranche. The shared student row lock serializes source collection, reversal and credit use. Unique payment claims and grant-origin constraints provide database enforcement. The original legacy path remains available for unconfigured offers. The new sales paths require both TIMED_OFFER_SALES_ENABLED and TIMED_OFFER_UPGRADES_ENABLED.

### Admin catalog organization

The existing Courses/Offers HTML pages share public/admin/js/catalog-filters.js and css/catalog-filters.css. Filtering is client-side using existing authenticated admin APIs, with per-page sessionStorage state. Course audiences derive from offers_ids and target_classes/target_branches; no additional database queries, tables, permissions or student-access changes are introduced. Native labeled controls, counts and reset preserve desktop/mobile workflows.

### Shared educational media controls (2026-11-23)

public/js/learning-player.js now adapts self-hosted Video.js 10.6.0 browser modules (public/vendor/videojs/10.6.0) in Courses and Calendar, retaining the original HTMLVideoElement and existing signed sources, progress/resume listeners, quiz checkpoints and resources. Library modules load only when a native player is requested; versioned vendor assets cache immutably. No frontend bundler or npm runtime dependency was introduced. The stock video skin owns playback controls, gestures, menus, captions and fullscreen; a small pinned-skin mobile CSS override hides volume/cast/PiP and keeps central controls large. The official @videojs/core orientation controller is included with its two predicate imports inlined, responding to library fullscreen/native presentation events. It ignores unsupported/rejected locks and releases late locks after exit. Video.js and observer listeners clean up on removal. A failed module load leaves native controls usable. Provider iframes are unchanged. No new APIs, schema changes, Gemini calls or authorization changes.

### Zoom recording reliability (2026-11-24)

Existing services/zoom-recordings.js retains signature/segment helpers and exports the fenced queue/worker implementation in services/recording-jobs.js. Occurrence advisory locks serialize atomic intake, explicit association, settlement and publication. Per-claim transfer keys and fenced database writes prevent stale owners changing a reclaimed job. A 30-second lease heartbeat covers slow R2 operations. Transfer ledgers reconcile completed objects after restart. Durable deletion intent commits before storage deletion, with retry backoff; deletion failures do not block other imports. No object sweep or Zoom deletion occurs.

utils/recording-download.js DNS-validates and pins every HTTPS hop, rejects private addresses and strips OAuth after redirects. Metadata refresh and selected historical discovery use exact occurrence UUIDs through utils/zoomClient.js. Existing admin popup and private student authorization remain; diagnostics distinguish schema/configuration/flag/worker state. Held migration 202611240001 depends on 003 only, and is outside Docker migration discovery. See ZOOM_RECORDING_IMPLEMENTATION.md for contracts, staging evidence, rollout and rollback.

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

### Recording presentation adapter (2026-11-24)

public/admin/js/recording-ui.js provides escaped, shared presentation helpers for recorded segments and discovery results. The existing session manager groups occurrences separately from parts and uses the existing local trash/status APIs. Discovery metadata projection gains only available topic/summary fields and known MP4 format; session title is read from the existing authenticated session query. No new endpoints, provider calls, schema changes or worker behavior. Native details hide UUIDs and trash contents, with no extra polling. Cache pins: manager JS v5, CSS v3, recording-ui v1.

### Custom installments — local implementation 2026-11-25

Existing offer-upgrades service owns exact amount validation and Tunis civil-date scheduling. Existing admin metadata POST can receive payment_policy and use the same client transaction as saveUpgradePolicy, locking offers in sorted order. The database validates custom amounts against price/minimum/max in the same UPDATE. Existing quote fingerprints and confirmation snapshots preserve historical terms. Additive migration 202611250003 is included in the established deployment runner; no new page, worker or financial ledger.

### Shared-course live authorization — 2026-11-25

The existing liveSessionAccess SQL helper is reused across live lists, calendar events, join, replay/resources and notification eligibility. Legacy course sessions now accept active same-course paid rights via other linked offers or an independently valid timed course snapshot, inside the original audience/status guards. No new route or schema.

## Student CSS build (added 2026-11-27)

Student pages (every view that includes `views/partials/head.ejs`) load `public/css/student-ui.css` last. It is compiled from `backend/styles/student-ui.css` with Tailwind CSS 3.4 + the Preline 2.7 plugin (`backend/tailwind.config.cjs`, `npm run build:css`; both are devDependencies). Utilities use the `tw-` prefix, Preflight is disabled, shared primitives are `sa-*` classes. The Docker image builds it in an `assets` stage and copies only the CSS into the runtime image. No client bundler and no Preline JavaScript. Admin, auth, landing and free-session pages do not load it. Details: `STUDENT_UI_MIGRATION.md`.
### Learning Studio release calendar (local, 2026-12-16)
The authenticated Studio router previews and confirms releases under /api/admin/learning/releases. Each batch locks activities in UUID order and publishes validated versions and their release gates in one transaction. Practice uses PostgreSQL statement time for listing, counts, daily quiz, challenges, attempts and submission. No polling or additional worker. Missing optional migration leaves existing behaviour and disables planning. Deploy gate-aware readers everywhere before creating any batch. Older binaries expose staged versions. Never roll back to them while managed publications are active. Preserve learning_releases when backing up or restoring.
