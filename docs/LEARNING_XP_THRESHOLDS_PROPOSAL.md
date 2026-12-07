# Learning Engine — Phase 2: XP level thresholds

> Status: **APPROVED by the owner on 2026-12-08.** Lifetime XP keeps accumulating after level 100; an optional Prestige system may be considered later (not implemented).
> History: owner-chosen curve, 2026-12-07 (« Phase 2 review — targeted final adjustments »). It replaces the first proposal (`25·n + 9·n·(n − 1)`, level 100 = 89 793 XP).
>
> Where it lives:
> - seeded as data in the held migration `202612070001_learning_xp.sql`;
> - editable in « XP et niveaux » (with an impact preview).
>
> Final once the owner approves the migration. Supersedes the 20 levels / 5 tiers of `LEARNING_ENGINE_PHASE2_PLAN.md` §5.

## 1. Model

- **100 levels in 10 ranks**, 10 levels per rank:
  - Novice, Learner, Explorer, Achiever, Builder, Specialist, Expert, Master, Grandmaster, Legend.
  - Rank names don't depend on the subject.
  - Labels are stored per locale:
    - `fr`: Novice, Apprenti, Explorateur, Conquérant, Bâtisseur, Spécialiste, Expert, Maître, Grand Maître, Légende.
    - `ar`: مبتدئ، متعلّم، مستكشف، منجز، بنّاء، متخصّص، خبير، متمكّن، محترف، أسطورة.
    - `en`: the official names.
  - The app draws the name and the level number on top of the official rank WebP badges.
- **Curve:** `threshold(L) = 25·n + 2·n·(n − 1)`, where `n = L − 1`.
  - Level 2 needs 25 XP, and each next level needs 4 XP more than the previous one: 25, 29, 33…
  - The last gap (L99 → L100) is 417 XP.
- **Boundaries** (verified in `tests/learning-xp.test.js` against the seeded rows, and on staging through the admin API):

  | Level | XP |
  |---|---|
  | L1 | 0 |
  | L2 | 25 |
  | L11 | 430 |
  | L91 | 18 270 |
  | L100 | 21 879 |

- **Why:** an accessible progression that respects students' limited time and their other academic work. The first ranks come within weeks, not months.
- **Data-driven and extensible:** levels are rows.
  - Admins can change the two coefficients, or individual rows, in « XP et niveaux »: preview first; a change that would lower a student's level needs confirmation.
  - Level 101+ follows the same formula (L101 = 22 300) once the owner adds rows. The code never assumes 100 is the maximum.
- **No obligation:**
  - Nothing decays, there are no streaks, and missing days costs nothing.
  - The 150 XP daily cap (Africa/Tunis) is a limit, not a goal: the student sees only « Aujourd'hui : +N XP », never « N sur 150 ».
  - Once the cap is reached, the student reads « Objectif XP atteint ! Bravo, tu peux continuer à apprendre à ton rythme. »

## 2. Thresholds (total XP needed to reach each level)

| Rank | Levels | +0 | +1 | +2 | +3 | +4 | +5 | +6 | +7 | +8 | +9 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Novice | 1–10 | 0 | 25 | 54 | 87 | 124 | 165 | 210 | 259 | 312 | 369 |
| Learner | 11–20 | 430 | 495 | 564 | 637 | 714 | 795 | 880 | 969 | 1 062 | 1 159 |
| Explorer | 21–30 | 1 260 | 1 365 | 1 474 | 1 587 | 1 704 | 1 825 | 1 950 | 2 079 | 2 212 | 2 349 |
| Achiever | 31–40 | 2 490 | 2 635 | 2 784 | 2 937 | 3 094 | 3 255 | 3 420 | 3 589 | 3 762 | 3 939 |
| Builder | 41–50 | 4 120 | 4 305 | 4 494 | 4 687 | 4 884 | 5 085 | 5 290 | 5 499 | 5 712 | 5 929 |
| Specialist | 51–60 | 6 150 | 6 375 | 6 604 | 6 837 | 7 074 | 7 315 | 7 560 | 7 809 | 8 062 | 8 319 |
| Expert | 61–70 | 8 580 | 8 845 | 9 114 | 9 387 | 9 664 | 9 945 | 10 230 | 10 519 | 10 812 | 11 109 |
| Master | 71–80 | 11 410 | 11 715 | 12 024 | 12 337 | 12 654 | 12 975 | 13 300 | 13 629 | 13 962 | 14 299 |
| Grandmaster | 81–90 | 14 640 | 14 985 | 15 334 | 15 687 | 16 044 | 16 405 | 16 770 | 17 139 | 17 512 | 17 889 |
| Legend | 91–100 | 18 270 | 18 655 | 19 044 | 19 437 | 19 834 | 20 235 | 20 640 | 21 049 | 21 462 | 21 879 |

## 3. Simulations

The XP amounts used are the approved ones:
- activity difficulty 1–2: 5 XP; difficulty 3: 10 XP; difficulty 4–5: 20 XP;
- eligible video: 10 XP;
- passed mini-défi: 15 XP;
- global cap: 150 XP per day.

A year has 36 school weeks and 16 holiday weeks. "1 month" means 4.35 weeks; "3 months" means 13 weeks.

**Profiles (weekly XP during school weeks / holiday weeks):**
- **A. Occasional free learner, 50 / 15.**
- **B. Regular free learner, 240 / 70.**
- **C. Active premium learner, 600 / 180.**
- **D. Adult weekend learner, 140 / 140.**
- **E. Theoretical maximum, 1 050 / 1 050.** The cap is reached every day.

| Profile | 1 week | 1 month | 3 months | 1 school year | 2 years |
|---|---|---|---|---|---|
| A. Occasional free | 50 · L2 Novice | 217 · L7 Novice | 650 · L14 Learner | 2 040 · L27 Explorer | 4 080 · L40 Achiever |
| B. Regular free | 240 · L7 Novice | 1 044 · L18 Learner | 3 120 · L35 Achiever | 9 760 · L65 Expert | 19 520 · L94 Legend |
| C. Active premium | 600 · L13 Learner | 2 610 · L31 Achiever | 7 800 · L57 Specialist | 24 480 · L100 Legend | 48 960 · L100 Legend |
| D. Adult weekend | 140 · L5 Novice | 609 · L13 Learner | 1 820 · L25 Explorer | 7 280 · L55 Specialist | 14 560 · L80 Master |
| E. Daily cap reached every day | 1 050 · L18 Learner | 4 567 · L43 Builder | 13 650 · L78 Master | 54 600 · L100 Legend | 109 200 · L100 Legend |

**Reading:**
- **Accessible early progress:**
  - An occasional learner sees level 2 in the first session, and Apprenti within about 3 months.
  - A regular learner reaches Apprenti within the first month.
- **Consequence to keep in mind:** the top of the scale is now reachable in one school year by an active premium learner (C), and in about 146 days by a student who reaches the cap every day (E).
  - Their later XP still counts in the total, but their level stops at 100 until rows 101+ are added.
  - This is a data change, so no code or migration is needed: the formula extends (L101 = 22 300).
  - Premium learners progress faster only because they have more to learn, never through a multiplier.
- **Holidays:** nothing is lost and nothing decays.

## 4. Decided by the owner (2026-12-07)

1. Curve `25·n + 2·n·(n − 1)`, 100 levels, 10 official ranks.
2. French labels as above, Arabic labels as above (both seeded).

## 5. Asset notes (official ZIP, verified 2026-12-07)

- **Contents:** 28 WebP files and 1 SVG.
  - Ranks, shield and level-up: 512 × 512. XP bolt: 128 × 128.
  - Every file is truly transparent (corner alpha 0; 45–69 % of the pixels fully transparent).
- **Responsive copies** in `backend/public/source/gamification/` (WebP q 0.86, originals unchanged, about 412 KB in total):
  - each rank in 96, 192 and 320 px (the 96 px version weighs about 3–5 KB);
  - XP shield in 96 and 192 px;
  - level-up in 192 and 320 px;
  - XP bolt as `xp-bolt-64.webp`, plus `xp-bolt.svg` and the original `xp-bolt.webp`.
- **Not copied yet**, reserved for Phase 3+: challenge, streak and achievement assets.
- **Format notes:**
  1. `level-up.webp` is 203 KB at 512 px. Only the 192 and 320 px copies (15 and 33 KB) are served.
  2. `xp-shield.webp` has « XP » baked into the artwork. That is acceptable for an icon, but it can't be translated.
  3. `xp-bolt.svg` uses generic gradient ids (`gold`, `edge`). Inlined twice in a page, the ids would collide, so it is used as an `<img>` and never inlined.
  4. **Novice and Explorer look alike** (two slate shields; only the star differs). They are 20 levels apart and are never shown side by side as "current", but the owner may want a distinct colour for one of them.
