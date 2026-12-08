-- Learning engine — XP economy for the public launch (owner decision 2026-12-09).
-- HELD for owner approval in database/pending-migrations/. Never edit this file once it is promoted.
-- Depends on 202612070001_learning_xp.sql and 202612090001_learning_achievements_streaks.sql; fails closed without them.
-- Runs in one transaction (backend/scripts/migrate.js) and is safe to run twice.
--
-- 1. Progression data. The level curve becomes XP(L) = (L − 1) × (L + 23): L2 = 25, L8 = 217, L92 = 10 465,
--    L100 = 12 177. The 10 ranks move to Novice 1, Apprenti 8, Explorateur 16, Conquérant 25, Bâtisseur 35,
--    Spécialiste 46, Expert 56, Maître 67, Grand Maître 79 and Légende 92. Rank keys, labels and artwork are unchanged.
--    Every new threshold is ≤ the old one, so no student goes down a level.
-- 2. One-time discovery bonuses. A new ledger kind 'bonus' (no learning event, no admin), at most one row per student
--    and bonus, guaranteed by the existing UNIQUE (user_id, dedupe_key) with dedupe_key = 'discovery:<bonus>'.
--    Amounts live in xp_settings.discovery_bonuses, which also switches the feature on in the code.
-- 3. Fair credit for existing students, from reliable evidence only, never from guesses:
--    - « premier exercice », « première leçon vidéo » and « premier mini-défi »: an XP award of that kind exists in the
--      ledger and has not been reversed;
--    - « premier Quiz du jour »: the « Sans faute » achievement, the only stored proof of a completed Quiz du jour.
--      Other students get this bonus on their next completed quiz.
--    The bonuses never touch the daily counters, learning events, mastery or streak days.
-- 4. No celebration spam. celebrated_level is raised to each student's recalculated level, so neither the new curve
--    nor the credited bonuses replay level-up or rank-up notes. Achievements newly reached through them are stored as
--    already seen by the application's history reconciliation (RECONCILE_VERSION 2).
--
-- Rollback: there is no automatic one. The previous curve and ranks are in 202612070001_learning_xp.sql. Bonus rows can
-- be cancelled one by one with the audited admin reversal. The code ignores bonuses while discovery_bonuses is absent.

DO $$
BEGIN
  IF to_regclass('xp_ledger') IS NULL OR to_regclass('xp_levels') IS NULL OR to_regclass('xp_ranks') IS NULL
     OR to_regclass('user_xp_totals') IS NULL OR to_regclass('user_achievements') IS NULL THEN
    RAISE EXCEPTION 'xp_economy_launch requires 202612070001_learning_xp.sql and 202612090001_learning_achievements_streaks.sql';
  END IF;
  IF (SELECT array_agg(key ORDER BY position) FROM xp_ranks)
     IS DISTINCT FROM ARRAY['novice', 'learner', 'explorer', 'achiever', 'builder', 'specialist', 'expert', 'master', 'grandmaster', 'legend'] THEN
    RAISE EXCEPTION 'xp_economy_launch expects the 10 seeded ranks (novice … legend) in order';
  END IF;
END $$;

-- ── 1. Ledger: the 'bonus' kind ────────────────────────────────────────────────────────────────────────────────
ALTER TABLE xp_ledger DROP CONSTRAINT IF EXISTS xp_ledger_kind_check;
ALTER TABLE xp_ledger ADD CONSTRAINT xp_ledger_kind_check CHECK (kind IN ('award', 'adjustment', 'reversal', 'bonus'));
ALTER TABLE xp_ledger DROP CONSTRAINT IF EXISTS xp_ledger_admin_shape;
ALTER TABLE xp_ledger ADD CONSTRAINT xp_ledger_admin_shape CHECK (kind IN ('award', 'bonus') OR (reason IS NOT NULL AND created_by IS NOT NULL));
ALTER TABLE xp_ledger DROP CONSTRAINT IF EXISTS xp_ledger_bonus_shape;
ALTER TABLE xp_ledger ADD CONSTRAINT xp_ledger_bonus_shape CHECK (kind <> 'bonus' OR (
  amount > 0 AND event_id IS NULL AND reversal_of IS NULL AND created_by IS NULL
  AND rule_event_type ~ '^discovery\.[a-z_]{2,30}$' AND dedupe_key = 'discovery:' || substr(rule_event_type, 11)));

-- ── 2. Settings: discovery bonuses (lifetime, per student) ─────────────────────────────────────────────────────
INSERT INTO xp_settings (key, value) VALUES
  ('discovery_bonuses', '{"first_practice": 20, "first_video": 15, "first_quiz": 15, "daily_quiz": 30, "lifetime_max": 80}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- ── 3. Levels and ranks ────────────────────────────────────────────────────────────────────────────────────────
-- In place, without removing any row, in two stages so the UNIQUE threshold never collides mid-statement:
-- (a) every level above 1 moves to threshold + 1 000 000 000 — a pure shift keeps them distinct, and above any new
--     value (Studio thresholds are ≤ 100 000 000, so ≤ 1 100 000 000 < INTEGER max 2 147 483 647);
-- (b) every level gets (L − 1)(L + 23): distinct, increasing, all far below the shifted values. Level 1 stays 0
--     (xp_levels_first_is_zero). Levels missing up to 100 are added. The seed and the Studio both keep levels 1…N;
--     a level above 100 added in the Studio would keep the same formula (12 177 at L100, increasing after it).
UPDATE xp_levels SET threshold = threshold + 1000000000 WHERE level > 1;
UPDATE xp_levels SET threshold = (level - 1) * (level + 23) WHERE level > 1;
INSERT INTO xp_levels (level, threshold) SELECT level, (level - 1) * (level + 23) FROM generate_series(1, 100) AS level
ON CONFLICT (level) DO NOTHING;

UPDATE xp_ranks SET first_level = target.first_level
FROM (VALUES (1, 1), (2, 8), (3, 16), (4, 25), (5, 35), (6, 46), (7, 56), (8, 67), (9, 79), (10, 92)) AS target(position, first_level)
WHERE xp_ranks.position = target.position AND xp_ranks.first_level <> target.first_level;

-- ── 4. Existing students: bonuses from reliable evidence (idempotent through the dedupe key) ────────────────────
WITH config AS (
  SELECT value AS amounts FROM xp_settings WHERE key = 'discovery_bonuses'
), evidence AS (
  SELECT DISTINCT award.user_id,
         CASE award.rule_event_type WHEN 'activity.solved' THEN 'first_practice' WHEN 'lesson.completed' THEN 'first_video' ELSE 'first_quiz' END AS bonus
  FROM xp_ledger award
  WHERE award.kind = 'award' AND award.rule_event_type IN ('activity.solved', 'lesson.completed', 'quiz.passed')
    AND NOT EXISTS (SELECT 1 FROM xp_ledger reversal WHERE reversal.reversal_of = award.id)
  UNION
  SELECT user_id, 'daily_quiz' FROM user_achievements WHERE achievement_key = 'top_performer'
), credited AS (
  INSERT INTO xp_ledger (user_id, kind, amount, rule_event_type, computation, dedupe_key)
  SELECT evidence.user_id, 'bonus', (config.amounts ->> evidence.bonus)::int, 'discovery.' || evidence.bonus,
         jsonb_build_object('bonus', evidence.bonus, 'history', true), 'discovery:' || evidence.bonus
  FROM evidence CROSS JOIN config
  WHERE (config.amounts ->> evidence.bonus)::int > 0
  ON CONFLICT (user_id, dedupe_key) DO NOTHING
  RETURNING user_id, amount
), per_student AS (
  SELECT user_id, SUM(amount)::bigint AS amount FROM credited GROUP BY user_id
)
INSERT INTO user_xp_totals (user_id, total) SELECT user_id, amount FROM per_student
ON CONFLICT (user_id) DO UPDATE SET total = user_xp_totals.total + EXCLUDED.total, updated_at = NOW();

-- ── 5. No celebration for what the rebalance or the credit alone changed ───────────────────────────────────────
UPDATE user_xp_totals AS totals SET celebrated_level = reached.level
FROM (SELECT t.user_id, (SELECT MAX(level) FROM xp_levels WHERE threshold <= t.total) AS level FROM user_xp_totals t) AS reached
WHERE reached.user_id = totals.user_id AND reached.level > totals.celebrated_level;
