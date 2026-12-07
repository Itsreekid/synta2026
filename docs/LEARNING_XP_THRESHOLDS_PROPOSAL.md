# Learning Engine — Phase 2: proposed XP level thresholds (for owner approval)

> Status: **PROPOSAL — 2026-12-07.** Seeded as data in the held Phase 2 migration and editable in « XP et niveaux ».
> Nothing here is final until the owner approves it. Supersedes the 20 levels / 5 tiers of `LEARNING_ENGINE_PHASE2_PLAN.md` §5 (owner Decision 3).

## 1. Model

- **100 levels in 10 ranks**, 10 levels per rank:
  - Novice, Learner, Explorer, Achiever, Builder, Specialist, Expert, Master, Grandmaster, Legend.
  - Rank names don't depend on the subject.
  - Labels are stored per locale (`fr`, `en`, `ar`), and the app draws the name and the level number.
  - Badges are the official rank WebP files.
- **Curve:** `threshold(L) = 25·n + 9·n·(n − 1)`, where `n = L − 1`.
  - Level 2 needs 25 XP. Each level after that needs 18 XP more than the previous one.
  - Gaps: 25, 43, 61, 79… The last gap (L99 → L100) is 1 789 XP.
- **Why this curve rather than extending the earlier one:** the earlier `25·n·(n−1)` grows too fast; level 100 would need 247 500 XP, about 4½ years at the daily cap. The new curve has a gentler slope and a larger first step:
  - the first levels come from real sessions, not from logging in;
  - level 100 takes about two years for a student who reaches the cap every day;
  - no realistic student hits a wall.
- **Extensible:** levels are rows. Level 101+ follows the same formula (L101 = 91 600) when the owner adds rows. The code never assumes 100 is the maximum.
- **No obligation:** nothing decays, there are no streaks, and missing days costs nothing. The 150 XP daily cap (Africa/Tunis) limits speed, not learning. Once the cap is reached, the student sees « Objectif XP atteint ! Bravo, tu peux continuer à apprendre à ton rythme. »

## 2. Thresholds (total XP needed to reach each level)

| Rank | Levels | +0 | +1 | +2 | +3 | +4 | +5 | +6 | +7 | +8 | +9 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Novice | 1–10 | 0 | 25 | 68 | 129 | 208 | 305 | 420 | 553 | 704 | 873 |
| Learner | 11–20 | 1 060 | 1 265 | 1 488 | 1 729 | 1 988 | 2 265 | 2 560 | 2 873 | 3 204 | 3 553 |
| Explorer | 21–30 | 3 920 | 4 305 | 4 708 | 5 129 | 5 568 | 6 025 | 6 500 | 6 993 | 7 504 | 8 033 |
| Achiever | 31–40 | 8 580 | 9 145 | 9 728 | 10 329 | 10 948 | 11 585 | 12 240 | 12 913 | 13 604 | 14 313 |
| Builder | 41–50 | 15 040 | 15 785 | 16 548 | 17 329 | 18 128 | 18 945 | 19 780 | 20 633 | 21 504 | 22 393 |
| Specialist | 51–60 | 23 300 | 24 225 | 25 168 | 26 129 | 27 108 | 28 105 | 29 120 | 30 153 | 31 204 | 32 273 |
| Expert | 61–70 | 33 360 | 34 465 | 35 588 | 36 729 | 37 888 | 39 065 | 40 260 | 41 473 | 42 704 | 43 953 |
| Master | 71–80 | 45 220 | 46 505 | 47 808 | 49 129 | 50 468 | 51 825 | 53 200 | 54 593 | 56 004 | 57 433 |
| Grandmaster | 81–90 | 58 880 | 60 345 | 61 828 | 63 329 | 64 848 | 66 385 | 67 940 | 69 513 | 71 104 | 72 713 |
| Legend | 91–100 | 74 340 | 75 985 | 77 648 | 79 329 | 81 028 | 82 745 | 84 480 | 86 233 | 88 004 | 89 793 |

## 3. Simulations

The XP amounts used are the approved ones:
- activity difficulty 1–2: 5 XP; difficulty 3: 10 XP; difficulty 4–5: 20 XP;
- eligible video: 10 XP;
- passed mini-défi: 15 XP;
- global cap: 150 XP per day.

A year has 36 school weeks and 16 holiday weeks. "1 month" means 4.35 weeks.

**Profiles (weekly XP during school weeks / holiday weeks):**
- **A. Occasional free learner, 50 / 15.** 1–2 short sessions a week, for example 2 videos plus 1 mini-défi, or a few easy exercises.
- **B. Regular free learner, 240 / 70.** About 4 sessions of 30 minutes a week, mixing videos, mini-défis and exercises.
- **C. Active premium learner, 600 / 180.** 5–6 sessions of about 45 minutes a week. It earns more only because it has more content to work through. The per-item amounts and the caps are the same as for free learners.
- **D. Adult independent learner, 140 / 140.** 2 weekend sessions, all year round.
- **E. Theoretical maximum, 1 050 / 1 050.** The 150 XP cap reached every single day. This is the upper bound.

| Profile | 1 week | 1 month | 3 months | 1 school year | 2 years |
|---|---|---|---|---|---|
| A. Occasional free | 50 · L2 Novice | 217 · L5 Novice | 650 · L8 Novice | 2 040 · L15 Learner | 4 080 · L21 Explorer |
| B. Regular free | 240 · L5 Novice | 1 044 · L10 Novice | 3 120 · L18 Learner | 9 760 · L33 Achiever | 19 520 · L46 Builder |
| C. Active premium | 600 · L8 Novice | 2 610 · L17 Learner | 7 800 · L29 Explorer | 24 480 · L52 Specialist | 48 960 · L73 Master |
| D. Adult weekend | 140 · L4 Novice | 609 · L8 Novice | 1 820 · L14 Learner | 7 280 · L28 Explorer | 14 560 · L40 Achiever |
| E. Daily cap reached every day | 1 050 · L10 | 4 567 · L22 Explorer | 13 650 · L39 Achiever | 54 600 · L78 Master | 109 200 · L100 Legend |

**Reading:**
- **First levels:** an occasional learner sees level 2 in their first session and level 5 within the first month. A regular learner reaches level 5 in their first week.
- **Ranks:**
  - A regular free learner changes rank about every 3 months during the school year: Learner by month 3, Achiever by the end of the year.
  - Premium learners progress faster only because they have more to learn, never through a multiplier.
- **Grandmaster and Legend** stay rare and long-term: about two years of reaching the daily cap every day. They are never needed to enjoy the system.
- **Holidays:** nothing is lost and nothing decays. Coming back after a holiday simply continues from where the student left off.

## 4. Points for the owner to decide

1. Approve the curve, or ask for a steeper or gentler one. Changing the two coefficients (25 and 9) moves every row; the admin can also edit individual rows.
2. The French labels for the 10 ranks. Proposal: Novice, Apprenti, Explorateur, Conquérant, Bâtisseur, Spécialiste, Expert, Maître, Grand Maître, Légende. The Arabic labels are to be supplied by the owner; until then the French label is shown.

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
