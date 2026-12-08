# Learning engine Phase 2 — production state and staff pilot (2026-12-08)

Status: **pilot prepared, NOT activated.** Nothing in this document has been applied to production.
Rules: BR-36. Implementation and staging evidence: `docs/LEARNING_ENGINE_PHASE2_REPORT.md`.

## 1. Verified production state (2026-12-08, ~01:50 CET)

| Check | Result | How it was verified |
|---|---|---|
| Deployed commit | `origin/main` = `9b2bdc5` (built 2026-12-08 01:25 CET) | Production static files are byte-identical to `origin/main`. `css/auth-entry.css` differs from the local, unpushed `849f953`, so the local commits are not deployed. |
| Phase 2 code live | Yes | `/js/xp.js` and `/source/gamification/*` are served and match the repository. |
| Phase 1 migration `202612060003` | Applied (checksum `c30fbedd…e6b8`, 2026-12-07 23:38:43 UTC) | Owner confirmation from the `schema_migrations` query. |
| Phase 2 migration `202612070001` | Applied (inferred, needs one owner query) | The container runs `npm run migrate && npm start`. `scripts/migrate.js` aborts startup when an applied file's checksum differs or a file fails. The running image contains Phase 2 code, so its migration inventory was applied. The file is byte-identical to the approved one: no `database/` change since `5bb18ad`. |
| Health | `/health` → 200 | Direct request. |
| Studio, practice, XP, quiz grading flags | **Off** | Unauthenticated requests to `/api/admin/learning/meta`, `/api/learning/programmes`, `/app/entrainement`, `/api/learning/xp/summary` and `POST /api/learning/lesson-quiz/attempts` return 404. The flag check runs before authentication, so a 404 means the flag is off. |
| `LEARNING_LESSON_EVIDENCE`, `LEARNING_PRACTICE_XP_ENABLED`, `LEARNING_XP_ALL_STUDENTS`, `LEARNING_PILOT_USER_IDS` | Not observable from outside | Read them in Coolify (step 2.1). |

**Backup gap:** the Phase 2 deploy happened when `5bb18ad` and the later free-session commits were pushed (deployed 01:25 CET). No record in this repository shows a backup taken just before that deploy. The owner should confirm whether Coolify's scheduled backup ran beforehand. Either way, take a fresh backup before activating the pilot (step 2.2).

No further deploy or migration is required for Phase 2.

## 2. Staff pilot activation (awaiting owner approval)

### 2.1 Read-only checks by the owner (Coolify DB terminal)

```sql
SELECT filename, checksum, applied_at FROM schema_migrations
WHERE filename IN ('202612060003_learning_core.sql', '202612070001_learning_xp.sql') ORDER BY filename;
-- expected: c30fbedd87fd12eac11b19808cc1f36e6238e3c468c812206d6057af1efeb6e8
--           b82b6f6786a052cb5aaf87fba68b15bb35a14e27bd6844c9d7d5ed6244382d7b

SELECT count(*) AS levels FROM xp_levels;   -- expected 100
SELECT count(*) AS ranks  FROM xp_ranks;    -- expected 10
SELECT count(*) AS ledger FROM xp_ledger;   -- expected 0 (no backfill)

-- Candidate staff accounts. They must have role 'user': admins never see student features.
SELECT u.id, u.email, u.class, u.branch, u.role,
       EXISTS (SELECT 1 FROM enrollments e WHERE e.user_id = u.id) AS has_enrollment
FROM users u WHERE u.email IN ('<staff-free@…>', '<staff-premium@…>');
```

Also, in Coolify → production → Environment variables, check that every `LEARNING_*` variable below is currently `false` or empty.

**Pilot accounts needed** (staff-owned student accounts, role `user`):
- **A, free:** no enrollment.
- **B, premium:** at least one active enrollment with video lessons and a mini-défi.
- **Optional C:** a third account for the class-change test. It can also be A after an approved class change.

### 2.2 Activation configuration (proposed — apply only after approval)

Order matters. **The pilot list must be saved first.** With an empty list, `LEARNING_PRACTICE_ENABLED=true` would open practice to every student. Phase 2 features stay closed with an empty list because `LEARNING_XP_ALL_STUDENTS=false`.

1. Take a production backup: Coolify → Databases → Backups → *Backup now*. Check that it completed and has a non-zero size.
2. Set these variables, then redeploy or restart (environment variables are read at start-up):

```env
LEARNING_PILOT_USER_IDS=<uuid-A>,<uuid-B>[,<uuid-C>]
LEARNING_STUDIO_ENABLED=true          # admins only (role admin); needed for activities and the « XP et niveaux » page
LEARNING_PRACTICE_ENABLED=true        # pilot students only, because the list above is non-empty
LEARNING_XP_ENABLED=true              # pilot students only
LEARNING_QUIZ_SERVER_GRADING=true     # pilot students only; others keep the legacy mini-défi
LEARNING_LESSON_EVIDENCE=true         # pilot students only
LEARNING_PRACTICE_XP_ENABLED=false    # keep off (browser-reported coding XP not approved)
LEARNING_XP_ALL_STUDENTS=false        # keep off (no general availability)
```

3. Immediately check, signed out and as an ordinary student who is not in the pilot list:
   - `/app/entrainement` → 404;
   - `/api/learning/xp/summary` → 404;
   - no « Ma progression » / XP item in the profile menu.

**Rollback (no deploy of code, no data loss):** set `LEARNING_XP_ENABLED`, `LEARNING_QUIZ_SERVER_GRADING`, `LEARNING_LESSON_EVIDENCE`, `LEARNING_PRACTICE_ENABLED` and `LEARNING_STUDIO_ENABLED` to `false`, then restart. Legacy quiz and lesson flows return immediately; XP data stays in the tables.

## 3. Staff pilot acceptance checklist

Use accounts A, B (and C). Test on one phone (Android Chrome) and one desktop browser. Tick each item, note the account and device.

**Visibility and access**
- [ ] A non-pilot student sees no XP, practice or « Ma progression » UI. XP and practice URLs answer 404.
- [ ] A (free): free courses, chapters, lessons and offers behave exactly as before. Locked content stays locked.
- [ ] B (premium): enrolled courses, chapters and lessons open as before. Offers and wallet are unchanged.
- [ ] Practice lists only programmes and activities for the account's class/branch audience. Nothing from another class or an unrelated programme appears.

**Earning XP**
- [ ] Solve a practice activity → +XP toast; the history line names the activity.
- [ ] Mini-défi on a lesson is graded by the server. Answers are not in the lesson payload (DevTools → Network). Pass → +15 XP. Fail → no XP, and retry is allowed.
- [ ] Watch a video lesson to completion → lesson XP once. Skipping through it gives no XP.
- [ ] Repeating the same activity, mini-défi or video gives **no second award**. The history has no duplicate.
- [ ] Reaching the daily cap (150 XP, Africa/Tunis day): further activities still open and can be submitted; only XP stops. « Aujourd'hui : +N XP » shows the day's total. The next day, XP resumes.

**Progression**
- [ ] Level-up feedback appears once, as a toast and not a blocking dialog, then does not repeat after reload. A rank change shows the new rank badge (French/Arabic labels correct).
- [ ] Profile → « Ma progression »: level, rank, total XP with the bolt, progress to the next level, and private history (paginated). Another student cannot see it (`/api/learning/xp/history` returns only the signed-in student's own data).
- [ ] Admin « XP et niveaux »: the État page shows the flags and « Liste pilote : N élève(s) ». A pilot reward, if any, only as an audited adjustment.
- [ ] Class change (approved academic request on A or C): lifetime XP, level and rank are unchanged afterwards. Practice now shows the new class's activities.

**Unchanged areas**
- [ ] Existing paid live sessions: calendar, join button and access rules are unchanged.
- [ ] Existing free sessions: the public page, sign-up and reservation are unchanged.
- [ ] Dashboard, courses, offers and calendar load without console errors on mobile and desktop.

**Mobile and desktop**
- [ ] Toasts, profile menu and progression panel are usable on a phone: touch targets ≥ 44 px, no horizontal scroll, Android back closes sheets.

**Rollback drill**
- [ ] Set the five flags to false and restart. The pilot accounts lose the XP/practice UI, legacy mini-défis work, and nothing else changes. Turn the flags back on to continue the pilot.

Pilot exit: all items ticked with no blocking issue → owner decides on wider rollout. Do not set `LEARNING_XP_ALL_STUDENTS=true` before then.
