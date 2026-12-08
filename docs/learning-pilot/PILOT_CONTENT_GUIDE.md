# 3ème Sciences pilot programme — content setup and learning-loop test (2026-12-08)

This guide uses only what is already built: Learning Studio, `synta-activities` v1 import, and the Phase 2 XP rules (BR-36). It adds no feature and no migration, and nothing is published automatically. Every step below is done by an admin in production.

Sample file: `docs/learning-pilot/3eme-sciences-info-pilote.json`. It holds 3 competencies and 6 activities and was validated with the server's own parser (0 errors).

## Why « Entraînement » shows no programme today

A student sees a programme only when:
- it is **published**;
- it is **academic**;
- one of its audiences matches the student's class and section (`3eme` + `sciences`).

Inside it, a student sees only **published** activities whose audience also matches. No such programme exists yet. Practice stays limited to `LEARNING_PILOT_USER_IDS`, so whatever you publish is seen only by the pilot accounts.

## 1. Create and publish the programme (Admin → « Programmes & compétences »)

1. Click **Nouveau programme** and fill in:
   - **Identifiant (slug):** `3eme-sciences-info-pilote`. It must be exactly this: the import file refers to it.
   - **Titre:** `Informatique — 3ème Sciences (pilote)`.
   - **Type:** « Scolaire (suit la classe) ». The type cannot be changed later.
   - **Classes (programme scolaire):** 3ème, section **Sciences**.
   - **Niveaux:** none needed.
   - **Statut:** Brouillon for now.
2. Save. Create the programme **before** importing: the import refuses unknown programme slugs.
3. After the activities are imported and published (§2), set the programme's status to **Publié**.

**Before any general rollout:** archive this pilot programme, or rename it as real content. Once practice opens to everyone, every 3ème Sciences student would see it.

## 2. Competencies and activities

**Recommended: import (« Banque d'activités » → « Importer (JSON) »)**
1. Choose `3eme-sciences-info-pilote.json`.
2. Click **Vérifier** (dry run, nothing written). Expect:
   - 3 competencies;
   - 6 activities with action `create`;
   - 0 errors.

   « programme introuvable » means step 1 was skipped or the slug differs.
3. Click **Importer**. The activities arrive as **drafts**. Each written item gets an `admin_audit_log` entry.
4. Open each activity and use **Aperçu** to check the student view. Then select the 6 activities and use bulk **Publier**.

Re-importing the same file is harmless: every item is `skip`.

**Alternative: by hand**
- « Programmes & compétences » → **Nouvelle compétence**: slug, label and programme.
- « Banque d'activités » → **Nouvelle activité**: type, title, difficulty, audience (Scolaire → 3ème Sciences), accès gratuit, compétences, programme, then content and solution as JSON (same shapes as the file).
- Publishing requires a programme, at least one class, and a course when access is premium.

## 3. The six activities (Python, algorithmique — 3ème Sciences)

All are free, academic 3ème + sciences, in the pilot programme. The XP column follows the current amounts (unchanged).

| # | Type | Difficulty | XP | Content | Correct answer |
|---|---|---|---|---|---|
| 1 | single_choice | 1 (easy) | 5 | `print(17 // 5)` | `3` |
| 2 | true_false | 2 (easy) | 5 | `"5" + "3"` prints 8? | **Faux** (it prints `53`) |
| 3 | matching | 3 (medium) | 10 | `len("bac")`, `int("12") + 1`, `"ab" * 2`, `10 % 3` | 3, 13, "abab", 1 |
| 4 | fill_code | 3 (medium) | 10 | Admis / Ajourné with a condition | `if`, `else` |
| 5 | find_error | 4 (hard) | 20 | Sum 1…n with `range(1, n)` | Line **3** |
| 6 | predict_output | 4 (hard) | 20 | Digit sum of 2047 with `while` | `13` |

Total for the six activities: **70 XP**. That is under the activities cap (100/day) and the global cap (150/day).

## 4. Video lesson XP — conditions and how to verify

**Eligible** (`LEARNING_LESSON_EVIDENCE` on, pilot account):
- A **native video lesson**: type video, uploaded to Synta storage. PDFs, Drive-embedded replays and quizzes never earn video XP. Mini-défis inside them still do.
- The video lasts at least 30 seconds.
- The student has normal access: a free preview lesson, or an active enrollment for a premium lesson.
- The player reports the segments actually played. The server accepts at most about 2.25× the real elapsed time, so seeking forward adds nothing.
- XP is awarded when at least **80 %** of the video is covered **and** at least **50 %** of its duration was really played: **+10 XP, once per student and lesson, ever**.
- Lessons cap: 60 XP/day. The « terminé » checkmark and course progress are unaffected.

**Positive test (pilot account, a native video lesson of a few minutes):**
1. Play from the start to the end, at 1× or up to 2×. Short pauses are fine.
2. Wait for the end of the video or pause it, so the position is saved.
3. « Ma progression » → history shows the lesson with **+10 XP**. « Aujourd'hui » increased by 10.

**Negative tests:**
- Another video lesson: drag the cursor straight to the end. No XP.
- Watch the first video again fully. No second +10.
- A non-pilot account, or a PDF or Drive lesson: no XP, and the lesson behaves as before.

## 5. Manual test sequence (pilot account, currently 15 XP, level 1)

Thresholds: level 2 = 25, level 3 = 54, level 4 = 87 XP. Rank 2 (Apprenti) starts at level 11 (430 XP).

| Step | Action | Expected |
|---|---|---|
| 1 | « Entraînement » | The programme appears under the student's programmes with 6 activities. A non-pilot 3ème Sciences account sees nothing. |
| 2 | Activity 1: answer `3.4` (wrong) | Correction shown, **no XP**. |
| 3 | Activity 1: retry, answer `3` | **+5** toast → 20 XP. |
| 4 | Activity 2: Faux | **+5** → 25 XP. **Level 2** note at the bottom of the screen (no dialog). |
| 5 | Reload the page | The level-up note does **not** appear again. The bar shows level 2, 0/29 toward level 3. |
| 6 | Activities 3 and 4 | +10 each → 45 XP. |
| 7 | Activity 5 (line 3) | +20 → 65 XP → **Level 3** note. |
| 8 | Activity 6 (`13`) | +20 → 85 XP. |
| 9 | Video lesson (§4) | +10 → 95 XP → **Level 4** note. |
| 10 | Redo activity 1 correctly, and the same mini-défi | Graded, but **no XP**. History unchanged, no duplicate lines. |
| 11 | « Ma progression » → history | One line per award, newest first (mini-défi 15, activities 5/5/10/10/20/20, video 10), with neutral labels. Total 95. « Aujourd'hui » shows today's sum. |
| 12 | Second pilot account opens `/api/learning/xp/history` | Only its own data. Nothing appears on Camarades or public profiles. |
| 13 | Admin « XP et niveaux » → the student | Same total and ledger as the student sees. |

**Rank-up feedback (optional):** it cannot be reached in one day within the caps. To check it, give the staff account an **audited adjustment** of +335 XP in « XP et niveaux » (95 → 430 = level 11, Apprenti). Write the reason: « Test pilote rank-up ». The student sees « Bonus de l'équipe Synta ». This is a test adjustment on a staff account, not a change to the XP economy. Skip it if you prefer clean pilot data.

**Daily cap (optional, next day):** keep going past 150 XP in one day. Activities stay playable and graded; only XP stops, with « Objectif XP atteint ! … ».

**Rollback check:** set `LEARNING_XP_ENABLED=false` and restart. The XP UI disappears, practice still works, and the data is kept. Set it back to `true` and the same totals return.

Not in scope: Code Pratique XP (`LEARNING_PRACTICE_XP_ENABLED` stays false), XP amount changes, Phase 3.
