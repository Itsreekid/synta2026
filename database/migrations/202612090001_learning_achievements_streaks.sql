-- Learning engine — Phase 3D (2026-12-09): achievements (« Mes succès ») and the learning streak.
-- HELD for owner approval in database/pending-migrations/. Never edit this file once it is promoted.
--
-- Additive only: three new tables. No existing table, column, constraint or row is changed, and nothing is backfilled
-- here: each student's history is reconciled once by the application (services/learning/achievements.js), where the
-- qualifying rules live. The code detects these tables at runtime and stays off until they exist; the existing
-- LEARNING_XP_ENABLED flag and pilot list decide who sees them. No XP, currency or reward is attached to any row.
--
-- Production rollback = turn the XP flag off (rows are kept, nothing else reads them).

DO $$
BEGIN
  IF to_regclass('learning_events') IS NULL OR to_regclass('user_xp_totals') IS NULL THEN
    RAISE EXCEPTION 'learning_achievements_streaks requires 202612060003_learning_core.sql and 202612070001_learning_xp.sql';
  END IF;
END $$;

-- One row per Africa/Tunis calendar day on which the student did qualifying learning (graded practice, a passed
-- mini-défi, a completed verified video lesson, a completed Quiz du jour). Never login, page visits or browser-checked code.
CREATE TABLE IF NOT EXISTS learning_days (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, day)
);

-- Account-level achievements: one row per student and achievement (the primary key makes awarding idempotent and safe
-- under concurrency). 'browser' marks a personal, self-checked milestone (First Code); 'server' a verified one.
-- seen_at NULL = still to celebrate; reconciled history is stored as already seen, so it never replays a popup.
CREATE TABLE IF NOT EXISTS user_achievements (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  achievement_key TEXT NOT NULL CHECK (achievement_key ~ '^[a-z][a-z0-9_]{1,40}$'),
  verification TEXT NOT NULL CHECK (verification IN ('server', 'browser')),
  earned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  seen_at TIMESTAMPTZ,
  PRIMARY KEY (user_id, achievement_key)
);
CREATE INDEX IF NOT EXISTS idx_user_achievements_unseen ON user_achievements (user_id) WHERE seen_at IS NULL;

-- Which version of the one-time history reconciliation has run for a student (raised by the code when new
-- achievements or qualifying sources are added, so earlier history is credited quietly).
CREATE TABLE IF NOT EXISTS learning_progress_state (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  reconciled_version SMALLINT NOT NULL DEFAULT 0 CHECK (reconciled_version >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
