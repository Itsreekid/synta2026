# Learning Engine — Phase 1 final report (2026-12-07)

Scope: final verification before promotion, the 12 pre-existing test failures, staging validation, Bugi Knowledge Engine extension points, administration, rollout, rollback, commit plan and GO/NO-GO. The Phase 2 plan is in `docs/LEARNING_ENGINE_PHASE2_PLAN.md`. Design background: `docs/LEARNING_ENGINE_PHASE0.md` (Part II is authoritative for Phase 1).

Nothing was deployed. No production database was touched. Nothing is committed.

---

## 1. Final migration status

| Item | Status |
|---|---|
| File | `database/migrations/202612060003_learning_core.sql`, **promoted** (moved from `pending-migrations/` on 2026-12-07, owner approval) |
| Content | **Unchanged.** SHA-256 before and after the move: `C30FBEDD87FD12EAC11B19808CC1F36E6238E3C468C812206D6057AF1EFEB6E8`, identical to the runner's LF-normalized checksum recorded in `schema_migrations` (`c30fbedd…`) |
| Applied anywhere real | No. Applied only to disposable local databases (tests and the staging rehearsal), all dropped |
| Dependency | `course_categories` (202612030001, already promoted 2026-12-03). The runner applies files in sorted order, so a database missing both gets the catalogue first. If the catalogue were missing, the learning file fails inside its own transaction and leaves nothing (verified: one `BEGIN/COMMIT/ROLLBACK` per file in `scripts/migrate.js`) |
| Other held files | `pending-migrations/202612060002_welcome_dismissed.sql` (another task, `users.welcome_dismissed_at`) stays held. It is independent of the learning migration; applying 0003 before a later 0002 is supported by the runner (any unapplied file is applied, regardless of order) |
| Runner safety rules | No `DROP TABLE/SCHEMA/DATABASE`, `TRUNCATE`, `DELETE FROM` or `DROP COLUMN`. Only new tables, indexes, triggers and functions; no existing table is altered |

### Final verification checklist

| Check | Result | Evidence |
|---|---|---|
| 14 tables, dependencies, FK deletion policies | ✅ | Reviewed file. User-owned rows (`attempts`, `events`, `memberships`) cascade with the account. Shared content uses `RESTRICT` toward subjects, competencies and programmes, and `SET NULL` for `created_by`. Course links cascade, so deleting a course removes the premium link and the activity stays **locked** (fails closed). Staging listed 15 `learning_%` tables: the 14 new ones plus the pre-existing `learning_resources` (202611050004). No name collision |
| Indexes and uniqueness | ✅ | `external_id` unique, (`activity_id`,`version`) unique, partial unique « one open attempt », UNIQUE (`user_id`,`dedupe_key`) on events, composite uniques for the composite FKs |
| Activity ↔ version integrity | ✅ | Composite FK (`current_version_id`,`id`) and (`activity_version_id`,`activity_id`): a version or attempt can never point at another activity. The immutability triggers are tested (UPDATE refused) |
| Concurrent submissions / event dedup | ✅ | 6 parallel submits → 1 grading, 1 event; 5 parallel starts → 1 attempt (`learning-engine.test.js`) |
| Multi-programme participation | ✅ | Test + staging: Bac Info + independent programme at once; the same activity via the 2nd programme = `revision`, no second event |
| Independent programmes, no class restriction | ✅ | Test + staging: a learner with class « other » joins and solves. ⚠ See risk R1 (activity audience) |
| Activities shared across classes | ✅ | Bac Info and 3ème Info follow one programme and see the same activity (staging) |
| Premium after expiry or revocation | ✅ | New test: active timed grant opens; revoked → 403 even mid-attempt; expired → 403. Expired classic enrollment → 403 (test + staging). A timed-only enrollment alone never opens anything |
| Import idempotency and duplicates | ✅ | Re-import → `skip`; same content under another `externalId` detected; published versions never overwritten (test + staging) |
| Readiness when tables are absent | ✅ | Flags on, no migration → 503, nothing created |
| All flags disabled | ✅ | Every learning URL is 404 exactly like an unknown URL; no sidebar link; staging 40/40 before and after the migration |
| No production data modified | ✅ | Staging fingerprint (md5 of every row of `users`, `courses`, `enrollments`, `payments`, `offers`, `offer_access_grants`, `course_categories`, `transactions`): identical before/after; only `schema_migrations` gained one row |
| Checksums and inventory compatibility | ✅ | Runner applied it after 38 existing files; re-run is a no-op; `session-migration-compatibility` updated and green |
| Account deletion | ✅ | New test: `deleteStudentSafely` still deletes a student with learning history; their attempts/events/memberships go, shared content stays |
| Deleting a matière used by learning content | ✅ (fixed) | Was a 500 (code 23001 unmapped), now 409 with a clear message. New test |

---

## 2. The 12 pre-existing failures

Baseline: the full suite before this verification had 12 failing tests (the parent tests count once each).

| # | Test | Actual failure reason | Kind | Phase 1 impact | Impact on eligibility / premium / timed offers / migration safety | Resolution |
|---|---|---|---|---|---|---|
| 1 | course-catalog › database constraints | Expected 23503, PostgreSQL reports ON DELETE RESTRICT as **23001** | Test expectation bug | None | None (the delete was always refused) | **Fixed** (expectation) |
| 2 | course-catalog › admin manages subjects | `DELETE /api/admin/course-categories/:id` returned **500** on 23001 | **Genuine app bug** | Yes: learning FKs to `course_categories` also raise 23001 | None on access; data was safe (refused delete); bad admin error | **Fixed**: 23001 → 409 in `routes/admin-course-categories.js`; covered by tests |
| 3 | course-catalog › browser | Fixture courses have no lessons/quiz/live, so they render as « Bientôt disponible » with no action (BR-34, after the fixture was written) | Stale fixture | None | Visibility only; access unaffected | **Open.** Recommended: give the fixture courses one lesson. Not changed (other team's test) |
| 4 | course-catalog (parent) | Rolls up 1–3 | — | — | — | Passes once #3 is fixed |
| 5 | timed-offers (parent) | Fixture DB lacked `users.email_verified` (production has it from the legacy `add_email_verification.sql`), so every request after `requireVerifiedEmail` (769f9c2) failed | Fixture bug that **hid** coverage of timed access | Indirect: premium relies on timed grants | Masked the timed-offer purchase/access tests | **Fixed** (fixture adds the column like production). **Whole file now green** (all subtests, incl. desktop/mobile Chrome) |
| 6 | session-migration-compatibility › 20-file ledger | Inventory list missing `202612060001_live_session_activity.sql` (promoted 2026-12-06) | Stale test inventory | Would also miss the learning file | Migration-safety test, not runner behavior | **Fixed**: both files added. **Green** |
| 7 | session-migration-compatibility (parent) | Rolls up 6 | — | — | — | Green |
| 8 | profile-menu-browser › keyboard/focus | New « Bienvenue » sheet (c600718) takes focus from the profile menu for a new student: focus lands on « Voir les cours de ma classe » | Genuine minor UX/a11y interaction, or the fixture needs a dismissed welcome | None | None | **Open.** Owner of the welcome sheet should decide: don't open the sheet while a menu is open, or dismiss it in the fixture |
| 9 | profile-menu-browser (parent) | Rolls up 8 | — | — | — | — |
| 10 | sidebar-rail-browser › rail tooltip | Hover tooltip opacity stays 0 in headless Chrome | Likely environmental (hover/transition timing) | None | None | **Open.** Re-check in a headed browser |
| 11 | sidebar-rail-browser › CodeMirror resize | Editor height 652 → 440 after collapse in headless | Likely environmental (layout timing) | None | None | **Open.** Same |
| 12 | sidebar-rail-browser (parent) | Rolls up 10–11 | — | — | — | — |

**No remaining failure is a release blocker for the learning engine.** None touches authorization, premium access or migration safety. The one genuine server bug (#2) is fixed. The full suite is **not** fully green, and I'm not claiming it is.

Promotion side effect, found and fixed: once the learning file was in `migrations/`, course-catalog's "database before the catalogue" model failed (it applied learning without `course_categories`). The test now leaves the learning file out of that older-database model. A real deploy is unaffected because of the sorted order. A flaky timeout in `free-session-funnel` (« allowed section controls ») appeared once and passed on rerun.

---

## 3. Actual test results (executed 2026-12-07, local PostgreSQL 18, Chrome)

| Run | Result |
|---|---|
| `learning-engine.test.js` + `learning-types.test.js` (with 4 new subtests: timed grant revoke/expire, class change, safe account deletion, matière delete 409) | **32/32 pass** (incl. real-browser subtest) |
| `timed-offers.test.js` | **all pass** (previously failing) |
| Full suite after promotion (`npm test` list) | **381 pass / 8 fail** of 389 |
| Targeted rerun after the course-catalog inventory fix: course-catalog + session-compat + free-session-funnel | 41 pass / 2 fail (only course-catalog browser #3 + its parent) |
| Expected full-suite state now (not re-run end to end after the last fix) | 7 failures: #3–4, #8–9, #10–12 |

---

## 4. Staging verification (disposable production-like database)

Setup: a copy of `backend/` **without `.env`** (the local `.env` holds a real `DATABASE_URL`, so it was excluded on purpose). I ran the real `server.js` and `scripts/migrate.js` against a fresh database: base schema, then the 38 promoted migrations, then production-shaped data (admin, 7 students, 2 courses, an active premium enrollment, an expired one, a revoked timed grant with payment, a matière). Then the deploy: the runner applied the learning migration, and the server was restarted between phases.

| Scenario | Result |
|---|---|
| Existing students, flags disabled, **before** migration | 40/40 (dashboard, courses, no link, 404 everywhere, admin pages hidden) |
| Deploy: runner applies the migration; second run is a no-op (restart) | ✅; existing data fingerprint identical |
| Same 40 checks, flags disabled, **after** migration and restart | 40/40 |
| Pilot: studio on, practice for 3 listed students | 30/31 + corrected scenario 5/5. Admin creates programmes, dry-run/import/re-import (idempotent), bulk publish; non-pilot 404 and no link; pilot link + page; premium student opens and solves premium; free student locked without content; multi-programme; independent learner; draft edited and v2 published while a student was answering (graded on v1, next attempt gets v2); someone else's attempt 404; client `isCorrect` ignored; anonymous 401; export 403 to students |
| The 1 failure | My scenario error, not a bug: an activity with an **academic** audience linked to the independent programme is hidden from a learner of class « other ». BR-35 says so (« matching their audience »). Re-run with a general-audience activity: 5/5. Logged as risk R1 |
| All students (empty pilot list), after restart | 8/8: expired subscription locked, revoked timed grant locked, locked card keeps its title, 3ème Info shares the programme, Bac sciences sees none, solved state survives restart |
| Student changing class (Bac sciences → Bac Info, as an approved request would) | 2/2: the programme appears at once; test suite also covers refusal of an attempt opened under the old class |
| Rollback by flags (both off) with learning data present | 40/40 identical to before; 8 attempts, 5 events, 4 versions kept |
| Desktop + mobile (375×812), built-in browser with network | Programme list, programme page, activity sheet, correct-answer state, browser Back closes the sheet, mobile layout: ✅ |
| Real icons | ✅ Font Awesome renders from cdnjs on the student page (sidebar « Entraînement » dumbbell, check marks) and in the admin bank (import/export/new). In the automated test browser the CDN is blocked, so icons are blank there |
| Server logs | No 5xx, no unhandled errors |

**Not covered:** a real production snapshot (not available to me), a physical Android device, HTTPS/secure cookies (staging ran `NODE_ENV=development` on http), Zoom/R2/e-mail integrations (no credentials, unrelated).

### Icons: self-host or keep the CDN?

Font Awesome 6 comes from `cdnjs.cloudflare.com` on every page today (not new in Phase 1). **Recommendation: self-host it in a separate small task**, not in this release:
- the future TWA/PWA (offline shell, service worker caching) works better with same-origin assets;
- one fewer third-party dependency and privacy surface, and no blank icons when the CDN is slow or blocked (school networks);
- tests then show icons as well.

Cost: about 100–300 KB of webfont + CSS in `public/vendor/fontawesome/`, cache-busted, and one `<link>` change in the shared head partial. That shared partial is why it should be its own change.

---

## 5. Bugi Knowledge Engine — extension points (documented, not implemented)

Goal (future): reuse the material Synta already has to draft activities and personalize revision. Sources: course docs, PDFs and brouillons, corrected exercises, live materials, R2 replays, quizzes, attempts, Code Pratique mistakes and competency evidence. **Teacher review is mandatory before anything reaches students.**

| Need | Where it plugs in | Blocker in Phase 1 schema? |
|---|---|---|
| **Resource provenance** (which PDF/replay/lesson a fact came from) | New additive table `knowledge_sources` (kind: lesson, learning_resource, live_session, replay, quiz, code_pratique; FK or `object_key`; checksum; extracted-at). `learning_resources` (lesson/live files on R2) is already the natural first source | None |
| **Generated-activity provenance** | New additive table `learning_activity_provenance` (activity_id, version_id nullable, origin `manual\|import\|ai_draft`, generation_job_id, source ids, model id, prompt hash, reviewed_by, reviewed_at). Nothing in `learning_activities` has to change. Drafts already exist: AI output lands as a **draft** and only « Publier » creates a version | None |
| **AI generation jobs** | New `knowledge_generation_jobs` (status, requested_by, scope, cost, error). Reuse the existing Gemini service pattern (`services/learning-intelligence.js`: quota pause, strict JSON parsing, « treat data as data »). Output goes through the **same validators as import** (`types/*.validate`, `import-export.js` dry-run), so a generated activity can never be more permissive than an imported one | None |
| **Media activities** (image, audio, replay clip) | Planned `learning_activity_assets` (Phase 0 §II.5): versioned asset ids, R2 keys under `learning-activities/`, signed URLs after the same access check | None (additive table + new type module) |
| **Competency-specific error categories** | Versions carry `evaluation` JSONB and attempts carry `details`: a type can tag wrong answers with an error code (e.g. `off_by_one`, `confuses_print_return`). Add an additive `learning_error_categories` (competency_id, code, label) when needed. Code Pratique mistakes are already summarized by `services/bugi-learning.js` (`getBugiLearningProfile`) and can map to the same codes | None |
| **Recommendations / personalized revision** | Read-only service over **attempts** (not events): wrong answers, reveals, time since last success, competency tags; combined with the Bugi learning profile. `context_type` already reserves `revision` and `diagnostic`, so revision sessions need no schema change | None |
| **Teacher review workflow** | Studio statuses already separate draft → publish. Add a `review_requested`/`approved` state in the provenance table (or an additive `learning_reviews`). `permissions.js` is the single place to add a teacher role (Phase 0 §II.14) | None |
| **Subject-specific evaluators** | Type registry (`types/index.js`) + `evaluationMode` (`server` now; `browser`, `manual` later). New subjects (math expressions, languages) are new type modules. Activity `type` CHECK is extended by an additive migration (`DROP CONSTRAINT`/`ADD CONSTRAINT` is allowed by the runner) | None |

Constraints to keep: AI drafts are never auto-published. Every generated item cites its sources. Student data sent to a model is minimized and anonymized, as `learning-intelligence.js` already does. Students' private files (Code Pratique, uploads) are used only for that student's own recommendations unless the owner decides otherwise.

**Conclusion: no Phase 1 structure blocks the Knowledge Engine; everything is additive.**

---

## 6. Administration

- The JSON editor (Studio form with JSON content/solution) plus bulk **JSON import/export stay permanently**: the format is versioned (`format: "synta-activities", version: 1`), documented in `docs/LEARNING_ACTIVITY_IMPORT_FORMAT.md`, and is also the contract for AI drafts (§5).
- Future visual editors, one per type and built **on the same validators**, so they can only produce what import accepts:

| Type | Visual editor (future) |
|---|---|
| single/multi choice, true/false | Option list with "correct" toggles, drag to reorder, live preview |
| ordering, reorder_instructions | Drag-and-drop lines in the right order; the editor stores order and the player shuffles |
| matching | Two columns + link lines, optional distractors |
| fill_code, find_error | Code editor (CodeMirror, already used by Code Pratique) with blank/error markers |
| predict_output | Code + "run in Pyodide to fill the expected output" button (admin side only) |

Not built now (scope kept).

---

## 7. Remaining risks

| Id | Risk | Severity | Mitigation |
|---|---|---|---|
| R1 | An activity whose audience is academic, linked to an independent programme, is invisible to non-matching learners (by design, BR-35). An admin could be surprised | Low | **Resolved 2026-12-07:** a non-blocking « À vérifier » warning in the Studio editor (open, save, publish) and in the import dry-run/report. Publication and import are still allowed |
| R2 | Admins who authored versions cannot be hard-deleted (immutable versions vs `SET NULL`) | Low | Fails closed; the app does not delete admins |
| R3 | `versions.type` consistency with `activities.type` is enforced in code, not by a constraint | Low | Single write path (`studio.js`); tested |
| R4 | Practice events lookup uses `source_id` instead of the indexed `dedupe_key` | Low (perf at scale) | Switch the EXISTS to `dedupe_key = 'activity.solved:' \|\| a.id` in Phase 2 |
| R5 | Font Awesome from a CDN | Low | Self-host (§4) |
| R6 | Staging was not a production snapshot | Medium | Repeat the §4 checklist on a restored backup in a real staging before enabling practice for all |
| R7 | 7 unrelated failing tests remain (§2) | Low for this release | Owners of those features |

---

## 8. Production rollout instructions (for the owner; nothing done automatically)

1. **Backup** the production database (point-in-time or `pg_dump`) and note the time.
2. Deploy the code with the flags **unset/false** (default). The Docker `CMD` runs `npm run migrate` (applies only `202612060003_learning_core.sql`, in one transaction) and then `npm start`.
3. Check the logs for `[migrate] applied: 202612060003_learning_core.sql` and no `deployment stopped`. Smoke test: the site behaves as before (no « Entraînement » link; `/app/entrainement` → 404).
4. Enable the Studio only: `LEARNING_STUDIO_ENABLED=true`. Admins create programmes, import and publish content.
5. Pilot: `LEARNING_PRACTICE_ENABLED=true` and `LEARNING_PILOT_USER_IDS=<uuid>,<uuid>,…` (a few real students). Watch the logs and feedback for a few days.
6. General availability: empty `LEARNING_PILOT_USER_IDS` (keep practice on). Restart after each env change.

### Feature flag configuration

| Variable | Default | Effect |
|---|---|---|
| `LEARNING_STUDIO_ENABLED` | `false` | Admin Studio (API + 2 admin pages). Off → 404 |
| `LEARNING_PRACTICE_ENABLED` | `false` | Student « Entraînement » (page, sidebar link, API). Off → 404, no link |
| `LEARNING_PILOT_USER_IDS` | empty | Comma-separated user ids. Non-empty → only these students see practice. Empty → every student when practice is on |

With flags on but the migration missing, the routes answer 503 and nothing is created.

### Rollback preserving student data

- **Normal rollback = flags off + restart.** Rehearsed in staging: identical behavior to before, with every attempt, event and version kept.
- **Code rollback** to the previous image is safe: older code never reads the new tables. Leave the migration applied; **do not drop the tables** (student history) and **never edit the applied file** (the checksum would stop the next deploy).
- If a table must ever be removed, that is a new, separately approved migration, after an export of the data.

---

## 9. Recommended Git commit organization

Commit only these files; other sessions' changes in the tree belong to them.

1. **Fix: matière deletion returns 409 on RESTRICT (23001)**: `backend/routes/admin-course-categories.js`, `backend/tests/course-catalog.test.js` (23001 expectation + learning file excluded from the older-database model).
2. **Test fixtures: timed offers get `email_verified`; migration inventory includes 202612060001**: `backend/tests/timed-offers.test.js`, `backend/tests/session-migration-compatibility.test.js`.
3. **Learning engine Phase 1 (flags off by default)**:
   - migration `database/migrations/202612060003_learning_core.sql`;
   - services and routes: `backend/services/learning/`, `backend/routes/learning-api.js`, `backend/routes/admin-learning-api.js`, `backend/server.js`, `backend/middleware/attachUserProfile.js`, `backend/services/audit-log.js`;
   - pages and assets: `backend/views/pages/practice/`, `backend/views/partials/sidebar.ejs`, `backend/public/js/practice-*.js`, `backend/public/css/practice.css`, `backend/public/admin/pages/learning-*.html`, `backend/public/admin/js/learning-studio.js`, `backend/public/admin/learning-studio.css`, `backend/public/admin/dashboard.html`;
   - tests and config: `backend/tests/learning-*.test.js`, `backend/package.json`, `backend/.env.example` (the three flags, off).
4. **Docs**: `docs/LEARNING_ENGINE_PHASE0.md`, `docs/LEARNING_ACTIVITY_IMPORT_FORMAT.md`, this report, `docs/LEARNING_ENGINE_PHASE2_PLAN.md`, plus the learning parts of `ARCHITECTURE.md`, `BUSINESS_RULES.md`, `DATABASE_SCHEMA.md`, `IMPLEMENTATION_PLAN.md`, `CHANGELOG.md`, `CURRENT_STATE.md`. Those root docs also hold other sessions' edits, so review the hunks with `git add -p`.

Commit 1 can ship alone. Commit 3 must ship with or after commit 1.

---

## 10. GO / NO-GO

**GO** to deploy Phase 1 with all learning flags **off**, then to enable the Studio, then a pilot. This is conditional on the owner taking a backup first and, ideally, repeating the §4 staging checklist on a restored production backup (R6).

**NO-GO** for enabling practice for **all** students until the pilot has run. (R1's Studio warning was added on 2026-12-07.)

No unresolved migration, data-integrity or security blocker was found.
