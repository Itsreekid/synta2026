-- Learning engine — Phase 2 (2026-12-07): universal XP, levels and ranks, server-graded lesson mini-défis and
-- lesson video evidence. Design: docs/LEARNING_ENGINE_PHASE2_PLAN.md, docs/LEARNING_XP_THRESHOLDS_PROPOSAL.md.
-- HELD for owner approval in database/pending-migrations/. Never edit this file once it is promoted.
--
-- Additive only: new tables, indexes, triggers on those new tables and seed rows. No existing table, column,
-- constraint or row is changed. Depends on the learning core (202612060003); fails closed without it.
-- The code detects these tables at runtime (services/learning/flags.js) and stays off until they exist AND the
-- LEARNING_XP_ENABLED / LEARNING_QUIZ_SERVER_GRADING / LEARNING_LESSON_EVIDENCE flags are set.
--
-- Production rollback = turn the flags off (XP, attempts and coverage are kept). Seeds use ON CONFLICT DO NOTHING,
-- so a re-run never overrides values edited by an admin in « XP et niveaux ».

DO $$
BEGIN
  IF to_regclass('learning_events') IS NULL OR to_regclass('lessons') IS NULL THEN
    RAISE EXCEPTION 'learning_xp requires the learning core (migration 202612060003_learning_core.sql)';
  END IF;
END $$;

-- ── Settings, rules, levels and ranks: data, edited by admins (audited), never hard-coded ─────────────────────
CREATE TABLE IF NOT EXISTS xp_settings (
  key TEXT PRIMARY KEY CHECK (key ~ '^[a-z][a-z_]{1,40}$'),
  value JSONB NOT NULL CHECK (octet_length(value::text) <= 1024),
  updated_by UUID REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS xp_rules (
  event_type TEXT PRIMARY KEY CHECK (event_type ~ '^[a-z]+\.[a-z_]+$'),
  label_fr TEXT NOT NULL CHECK (char_length(label_fr) BETWEEN 2 AND 60),
  amount INTEGER NOT NULL CHECK (amount BETWEEN 0 AND 1000),
  -- Optional amount per activity difficulty: {"1":5,…,"5":20}. Missing difficulty → amount.
  amount_by_difficulty JSONB CHECK (amount_by_difficulty IS NULL OR jsonb_typeof(amount_by_difficulty) = 'object'),
  daily_cap INTEGER CHECK (daily_cap IS NULL OR daily_cap BETWEEN 0 AND 10000),
  active BOOLEAN NOT NULL DEFAULT false,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  updated_by UUID REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS xp_levels (
  level INTEGER PRIMARY KEY CHECK (level >= 1),
  threshold INTEGER NOT NULL UNIQUE CHECK (threshold >= 0),
  CONSTRAINT xp_levels_first_is_zero CHECK (level <> 1 OR threshold = 0)
);

CREATE TABLE IF NOT EXISTS xp_ranks (
  position SMALLINT PRIMARY KEY CHECK (position >= 1),
  key TEXT NOT NULL UNIQUE CHECK (key ~ '^[a-z]{2,20}$'),
  first_level INTEGER NOT NULL UNIQUE CHECK (first_level >= 1),
  -- Localized names, e.g. {"fr":"Novice","en":"Novice","ar":"…"}. The app draws the text; badges are files named after key.
  labels JSONB NOT NULL CHECK (jsonb_typeof(labels) = 'object' AND labels ? 'fr' AND octet_length(labels::text) <= 512),
  CONSTRAINT xp_ranks_first_starts_at_one CHECK (position <> 1 OR first_level = 1)
);

-- ── Ledger: append-only. Totals and counters below are caches rebuildable from it ─────────────────────────────
CREATE TABLE IF NOT EXISTS xp_ledger (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('award', 'adjustment', 'reversal')),
  amount INTEGER NOT NULL CHECK (amount <> 0 AND amount BETWEEN -100000 AND 100000),
  event_id BIGINT REFERENCES learning_events(id),
  reversal_of BIGINT UNIQUE REFERENCES xp_ledger(id),
  rule_event_type TEXT,
  rule_revision INTEGER,
  computation JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(computation) = 'object' AND octet_length(computation::text) <= 1024),
  reason TEXT CHECK (reason IS NULL OR char_length(reason) BETWEEN 10 AND 300),
  -- Admin who made an adjustment or reversal. No ON DELETE action: an admin with ledger entries cannot be hard-deleted
  -- (fails closed, like Phase 1 versions); the application never deletes admins.
  created_by UUID REFERENCES users(id),
  dedupe_key TEXT NOT NULL CHECK (char_length(dedupe_key) BETWEEN 3 AND 200),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT xp_ledger_dedupe_key UNIQUE (user_id, dedupe_key),
  CONSTRAINT xp_ledger_award_shape CHECK ((kind = 'award') = (event_id IS NOT NULL) AND (kind <> 'award' OR amount > 0)),
  CONSTRAINT xp_ledger_reversal_shape CHECK ((kind = 'reversal') = (reversal_of IS NOT NULL) AND (kind <> 'reversal' OR amount < 0)),
  CONSTRAINT xp_ledger_admin_shape CHECK (kind = 'award' OR (reason IS NOT NULL AND created_by IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS xp_ledger_one_award_per_event ON xp_ledger (event_id) WHERE event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_xp_ledger_user ON xp_ledger (user_id, id DESC);

-- No UPDATE ever. DELETE only when the account itself is gone (ON DELETE CASCADE from users), never for a living account.
CREATE OR REPLACE FUNCTION xp_ledger_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'xp_ledger is append-only' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM users WHERE id = OLD.user_id) THEN
    RAISE EXCEPTION 'xp_ledger rows of an existing account cannot be removed' USING ERRCODE = 'check_violation';
  END IF;
  RETURN OLD;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'xp_ledger_guard') THEN
    CREATE TRIGGER xp_ledger_guard BEFORE UPDATE OR DELETE ON xp_ledger FOR EACH ROW EXECUTE FUNCTION xp_ledger_guard();
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS user_xp_totals (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  total BIGINT NOT NULL DEFAULT 0 CHECK (total >= 0),
  -- Highest level whose celebration the student has already seen (level-ups are shown once, never as a dialog).
  celebrated_level INTEGER NOT NULL DEFAULT 1 CHECK (celebrated_level >= 1),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Per-day counters (Africa/Tunis day by default): 'global' and 'rule:<event_type>'.
CREATE TABLE IF NOT EXISTS xp_period_counters (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scope TEXT NOT NULL CHECK (scope ~ '^(global|rule:[a-z]+\.[a-z_]+)$'),
  period_key DATE NOT NULL,
  amount INTEGER NOT NULL DEFAULT 0 CHECK (amount >= 0),
  PRIMARY KEY (user_id, scope, period_key)
);

-- ── Server-graded lesson mini-défis ───────────────────────────────────────────────────────────────────────────
-- Each attempt keeps the snapshot of the questions it grades, so editing a quiz never changes an attempt in progress.
CREATE TABLE IF NOT EXISTS lesson_quiz_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_id UUID NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  questions JSONB NOT NULL CHECK (jsonb_typeof(questions) = 'array' AND jsonb_array_length(questions) BETWEEN 1 AND 10
    AND octet_length(questions::text) <= 16384),
  quiz_hash TEXT NOT NULL CHECK (quiz_hash ~ '^[0-9a-f]{64}$'),
  answers JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(answers) = 'object' AND octet_length(answers::text) <= 16384),
  total SMALLINT NOT NULL CHECK (total BETWEEN 1 AND 10),
  correct_count SMALLINT CHECK (correct_count IS NULL OR correct_count BETWEEN 0 AND total),
  passed BOOLEAN,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deadline_at TIMESTAMPTZ NOT NULL,
  finished_at TIMESTAMPTZ,
  CONSTRAINT lesson_quiz_attempts_finished_state CHECK ((finished_at IS NULL) = (passed IS NULL) AND (finished_at IS NULL) = (correct_count IS NULL)),
  CONSTRAINT lesson_quiz_attempts_deadline_after_start CHECK (deadline_at > started_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS lesson_quiz_attempts_one_open ON lesson_quiz_attempts (user_id, lesson_id) WHERE finished_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_lesson_quiz_attempts_lesson ON lesson_quiz_attempts (lesson_id, started_at);

-- A finished attempt never changes; identity never changes; a recorded answer is never overwritten or removed.
CREATE OR REPLACE FUNCTION lesson_quiz_attempts_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.finished_at IS NOT NULL THEN
    RAISE EXCEPTION 'finished lesson quiz attempts are immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.user_id <> OLD.user_id OR NEW.lesson_id <> OLD.lesson_id OR NEW.questions <> OLD.questions OR NEW.quiz_hash <> OLD.quiz_hash
     OR NEW.total <> OLD.total OR NEW.started_at <> OLD.started_at OR NEW.deadline_at <> OLD.deadline_at THEN
    RAISE EXCEPTION 'lesson quiz attempt identity is immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_each(OLD.answers) AS previous(key, value)
             WHERE NEW.answers -> previous.key IS DISTINCT FROM previous.value) THEN
    RAISE EXCEPTION 'recorded lesson quiz answers are immutable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'lesson_quiz_attempts_guard') THEN
    CREATE TRIGGER lesson_quiz_attempts_guard BEFORE UPDATE ON lesson_quiz_attempts
      FOR EACH ROW EXECUTE FUNCTION lesson_quiz_attempts_guard();
  END IF;
END $$;

-- ── Lesson video evidence: plausibility-checked played segments, 100 coverage buckets ─────────────────────────
CREATE TABLE IF NOT EXISTS lesson_watch_coverage (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_id UUID NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  duration_seconds INTEGER NOT NULL CHECK (duration_seconds BETWEEN 1 AND 43200),
  buckets BIT(100) NOT NULL DEFAULT (repeat('0', 100)::bit(100)),
  accepted_seconds INTEGER NOT NULL DEFAULT 0 CHECK (accepted_seconds >= 0),
  last_save_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_event_id BIGINT REFERENCES learning_events(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, lesson_id)
);

-- ── Seeds (owner decisions of 2026-12-07; thresholds pending final owner approval, editable in the Studio) ────
INSERT INTO xp_settings (key, value) VALUES
  ('global_daily_cap', '150'::jsonb),
  ('timezone', '"Africa/Tunis"'::jsonb),
  ('lesson_quiz_pass', '{"numerator": 2, "denominator": 3}'::jsonb)
ON CONFLICT (key) DO NOTHING;

INSERT INTO xp_rules (event_type, label_fr, amount, amount_by_difficulty, daily_cap, active) VALUES
  ('activity.solved', 'Exercice réussi', 10, '{"1": 5, "2": 5, "3": 10, "4": 20, "5": 20}'::jsonb, 100, true),
  ('lesson.completed', 'Leçon vidéo suivie', 10, NULL, 60, true),
  ('quiz.passed', 'Mini-défi réussi', 15, NULL, 60, true),
  ('activity.practiced', 'Exercice de code', 5, NULL, 20, false),
  ('challenge.completed', 'Défi du jour', 25, NULL, NULL, false),
  ('weekly.completed', 'Défi de la semaine', 60, NULL, NULL, false)
ON CONFLICT (event_type) DO NOTHING;

-- threshold(L) = 25·n + 2·n·(n − 1), n = L − 1 (each level needs 4 XP more than the previous one).
-- Owner-chosen accessible curve (2026-12-07): L11 = 430, L91 = 18 270, L100 = 21 879.
INSERT INTO xp_levels (level, threshold)
SELECT level, 25 * (level - 1) + 2 * (level - 1) * (level - 2) FROM generate_series(1, 100) AS level
ON CONFLICT (level) DO NOTHING;

INSERT INTO xp_ranks (position, key, first_level, labels) VALUES
  (1, 'novice', 1, '{"fr": "Novice", "en": "Novice", "ar": "مبتدئ"}'::jsonb),
  (2, 'learner', 11, '{"fr": "Apprenti", "en": "Learner", "ar": "متعلّم"}'::jsonb),
  (3, 'explorer', 21, '{"fr": "Explorateur", "en": "Explorer", "ar": "مستكشف"}'::jsonb),
  (4, 'achiever', 31, '{"fr": "Conquérant", "en": "Achiever", "ar": "منجز"}'::jsonb),
  (5, 'builder', 41, '{"fr": "Bâtisseur", "en": "Builder", "ar": "بنّاء"}'::jsonb),
  (6, 'specialist', 51, '{"fr": "Spécialiste", "en": "Specialist", "ar": "متخصّص"}'::jsonb),
  (7, 'expert', 61, '{"fr": "Expert", "en": "Expert", "ar": "خبير"}'::jsonb),
  (8, 'master', 71, '{"fr": "Maître", "en": "Master", "ar": "متمكّن"}'::jsonb),
  (9, 'grandmaster', 81, '{"fr": "Grand Maître", "en": "Grandmaster", "ar": "محترف"}'::jsonb),
  (10, 'legend', 91, '{"fr": "Légende", "en": "Legend", "ar": "أسطورة"}'::jsonb)
ON CONFLICT (position) DO NOTHING;
