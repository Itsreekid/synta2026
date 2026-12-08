# Release readiness — learning features 3A to 3C and the Code Pratique workspace

Prepared 2026-12-08. Nothing has been pushed, promoted or deployed for this release. This is not an architecture audit.

## 1. Commits

`origin/main` is at `3026550` (Phase 3A). Four local commits are not pushed:

| Commit | Content | Migration | New flag |
|--------|---------|-----------|----------|
| `3026550` (already on origin) | Phase 3A Entraînement hub, modes, session player, summary | none | none |
| `a60cdea` | Phase 3B Quiz du jour | none | none |
| `30136f0` | Entraînement organised by matières; Studio requires a matière for school programmes | none | none |
| `2870e60` | Phase 3C « Défis de code » (type `code_challenge`, browser verification, vendored Skulpt 1.2.0) | **held** (see §2) | none |
| `b956138` | Code Pratique split workspace and Focus Mode | none | none |

**To confirm in Coolify before the release:** which commit production is running. The last recorded deployed build is `9b2bdc5`. It is not recorded whether `3026550` was deployed.

## 2. Migrations

| File | Location | SHA-256 | Status |
|------|----------|---------|--------|
| `202612080001_learning_code_challenge.sql` | `database/pending-migrations/` | `ec87f17c0777b5ba33e13f998a341210d1fc150fde3a472933c99739f6abd149` (re-checked 2026-12-08) | **Held.** It only extends the activity-type check. Needed only to create and publish code challenges |
| `202612060002_welcome_dismissed.sql` | `database/pending-migrations/` | `63164be0…a97e00` | Unrelated to this release. Stays held |
| `202612070001_learning_xp.sql` (Phase 2) | `database/migrations/` | `b82b6f67…2d7b` | Applied by the earlier deploy. The owner's `schema_migrations` query is still open |

**Without the 3C migration:**
- the Studio and the importer refuse the `code_challenge` type with a clear message;
- the challenge catalogue is empty;
- everything else works.

So the code can be deployed before the migration is promoted.

**How deploys apply migrations:** the image runs `migrate && start`. Only `database/migrations/` is applied, and the runner stops on any failure or checksum mismatch.

## 3. Feature flags (existing variables; this release adds none)

| Variable | Pilot value | Effect |
|----------|-------------|--------|
| `LEARNING_STUDIO_ENABLED` | `true` (staff only, as in Phase 2) | Studio, import, publishing |
| `LEARNING_PRACTICE_ENABLED` | `true` | Entraînement, Quiz du jour, matières filter, « Défis de code » |
| `LEARNING_PILOT_USER_IDS` | the staff and pilot student ids — **must not be empty** | **Limits the learning features to those accounts.** Empty turns off only the XP features; Entraînement, Quiz du jour and « Défis de code » then go to **every** student (`learningFeatureFor` in `services/learning/flags.js`) |
| `LEARNING_XP_ALL_STUDENTS` | `false` | Must stay false during the pilot |
| `LEARNING_XP_ENABLED`, `LEARNING_QUIZ_SERVER_GRADING`, `LEARNING_LESSON_EVIDENCE` | keep the Phase 2 pilot values | Phase 2 behaviour, unchanged |
| `LEARNING_PRACTICE_XP_ENABLED` | **`false`** | Browser coding gives no XP. Challenge results are history only |
| `PRACTICE_ENSEMBLE_ENABLED`, `SOCIAL_ENABLED` | unchanged | Ensemble only |

**Not behind a flag:** the Code Pratique workspace and Focus Mode apply to **every** Code Pratique user on deploy, not only the pilot list. They are layout only: the engines, drafts and course handoff are unchanged. **Owner decision (2026-12-08): accepted.** All students get the workspace, Focus Mode, resizable editor/console, the mobile views and the existing Bugi help with unchanged quotas. Défis de code, Entraînement, Quiz du jour and XP/levels/ranks stay pilot-only. Quiz du jour is planned to become free for all eligible students after validation. Achievements are not implemented.

## 4. Deployment order

1. **Backup:** take a database backup and note its time. No backup was recorded before the Phase 2 deploy.
2. **Confirm the current state:**
   - the production commit;
   - the Phase 2 `schema_migrations` row (`202612070001`, checksum `b82b6f67…`);
   - the flag values in Coolify.
3. **Push and deploy the code** (`a60cdea`, `30136f0`, `2870e60`, `b956138`), with the migration still held.
   Smoke test:
   - Entraînement hub, Quiz du jour and the matières filter, as a pilot account;
   - Code Pratique Solo: run, `input()`, a course `.py` file, Focus Mode;
   - Ensemble, if it is enabled;
   - a non-pilot student sees no learning features.
4. **Promote the migration** in its own commit:
   - `git mv` the file to `database/migrations/`, with its content unchanged;
   - check that the SHA-256 is still `ec87f17c…abd149`;
   - push and deploy;
   - confirm the `schema_migrations` row.
5. **Pilot content:** import `docs/learning-pilot/code-challenges-pilote.json` in the Studio as staff (do a dry run first). Publish it only in the pilot programme.
6. **Pilot pass:** do it on a real phone and a desktop (§5).

**Rollback:**
- Code-only steps: redeploy the previous commit.
- The 3C migration only widens a check constraint, so older code ignores it. Removing it requires that no `code_challenge` rows remain.

## 5. Open items before or during the pilot

### Blockers (decide or do before step 3)
1. ~~Workspace and Focus Mode go to every student~~ — accepted by the owner on 2026-12-08.
2. **Database backup** before deploying (step 1).
3. **Confirm the production commit and the Phase 2 `schema_migrations` row** (step 2).
4. **Confirm `LEARNING_PILOT_USER_IDS` is set in Coolify** (not empty). With `LEARNING_PRACTICE_ENABLED=true`, an empty list releases Entraînement, Quiz du jour and Défis de code to every student.

### Phase 2 pilot checks still open
(See `docs/LEARNING_ENGINE_PHASE2_PILOT.md` §3 and `docs/learning-pilot/PILOT_CONTENT_GUIDE.md` §4–5.)
- Video lesson XP, positive and negative cases.
- A class change keeps lifetime XP.
- The daily XP cap resets the next day.
- Rollback drill.
- A pass on a real phone.

### To check by hand in the pilot (could not be automated)
- **Native fullscreen** in a real browser (Chrome, Safari, Android). Headless Chrome refused it; only its events were tested, with a stand-in.
- **Real phone keyboard** in Code Pratique, in normal and Focus Mode: the editor, the `input()` prompt and the Exécuter/Vérifier bar.
- **A live Ensemble session** with the new Focus Mode button. Only the page itself was tested.
- **« Vérifier ma solution »** on a slow phone: the first verification downloads the vendored Skulpt (≈ 0.95 MB, cached afterwards).
- **The free-session work** (already pushed): publish the session date and check the public page on a phone.

### Known limitations (accepted, not blockers)
See the reports for 3A §6, 3B, 3C and the workspace (`docs/CODE_PRATIQUE_WORKSPACE_REPORT.md`). In short:
- the session plan is per browser tab;
- challenge verification supports basic Python with `math` and `random` only;
- Bugi floats over the bottom-right corner on phones.

## 6. Tests

**Local runs** (disposable PostgreSQL 18, headless Chrome), all passing:
- `code-workspace-browser`;
- `learning-code-challenges` 9/9;
- `learning-types` 9/9;
- `learning-practice-hub` 7/7;
- `learning-daily-quiz` 7/7;
- `learning-player`;
- `content-security-policy` 7/7;
- `security` 41/41.

**Earlier in the cycle:** `learning-practice-subjects` 6/6, `learning-engine` 24/24 and `learning-xp` 18/18. These were not rerun after the workspace commit, which does not touch them.

**Existing browser failures** (they also fail on unchanged commits, so not regressions from this release):
- `sidebar-rail-browser`: the « tooltip on hover » check, and the CodeMirror width check that follows it (that check is covered in `code-workspace-browser`);
- `profile-menu-browser`: the « focus moves into the menu » check on `/dashboard`.

**New regressions:** none found.
