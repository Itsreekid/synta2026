-- Cadeau du Nouvel An (owner request 2026-12-26): yearly pop-up with XP and a permanent badge.
-- HELD for owner approval in database/pending-migrations/. Never edit this file once it is promoted.
-- Depends on 202612100001_xp_economy_launch.sql. Runs in one transaction and is safe to run twice.
--
-- 1. One settings row (off by default) and one row per student and season. No existing row is changed.
-- 2. A new ledger kind 'gift' (no learning event, no admin), at most one per student and season through the existing
--    UNIQUE (user_id, dedupe_key). It is separate from 'bonus' so it never uses up the discovery bonuses' lifetime cap.
-- The badge is an ordinary user_achievements row (key new_year_<year>), so it needs no table.
--
-- Rollback = turn the gift off in the admin. Without these tables the code shows nothing.

DO $$
BEGIN
  IF to_regclass('xp_ledger') IS NULL OR to_regclass('user_achievements') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'xp_ledger_bonus_shape') THEN
    RAISE EXCEPTION 'new_year_gift requires 202612100001_xp_economy_launch.sql';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS new_year_gift_settings (
  singleton BOOLEAN PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled BOOLEAN NOT NULL DEFAULT false,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  -- { "<class>": { "free": { "xp": 100, "message": "…" }, "paid": { … } } }, validated by services/new-year-gift.js
  contents JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(contents) = 'object'),
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT new_year_gift_dates CHECK (ends_on >= starts_on)
);
INSERT INTO new_year_gift_settings (starts_on, ends_on) VALUES ('2026-12-01', '2026-12-31') ON CONFLICT (singleton) DO NOTHING;

-- season = the new year being celebrated (2027 for December 2026). class and paying are kept as they were that day.
CREATE TABLE IF NOT EXISTS new_year_gift_openings (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  season SMALLINT NOT NULL CHECK (season BETWEEN 2027 AND 2099),
  class TEXT NOT NULL,
  paying BOOLEAN NOT NULL,
  seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  opened_at TIMESTAMPTZ,
  xp INTEGER NOT NULL DEFAULT 0 CHECK (xp BETWEEN 0 AND 1000),
  PRIMARY KEY (user_id, season)
);
CREATE INDEX IF NOT EXISTS idx_new_year_gift_season ON new_year_gift_openings (season, opened_at DESC);

ALTER TABLE xp_ledger DROP CONSTRAINT IF EXISTS xp_ledger_kind_check;
ALTER TABLE xp_ledger ADD CONSTRAINT xp_ledger_kind_check CHECK (kind IN ('award', 'adjustment', 'reversal', 'bonus', 'gift'));
ALTER TABLE xp_ledger DROP CONSTRAINT IF EXISTS xp_ledger_admin_shape;
ALTER TABLE xp_ledger ADD CONSTRAINT xp_ledger_admin_shape CHECK (kind IN ('award', 'bonus', 'gift') OR (reason IS NOT NULL AND created_by IS NOT NULL));
ALTER TABLE xp_ledger DROP CONSTRAINT IF EXISTS xp_ledger_gift_shape;
ALTER TABLE xp_ledger ADD CONSTRAINT xp_ledger_gift_shape CHECK (kind <> 'gift' OR (
  amount > 0 AND event_id IS NULL AND reversal_of IS NULL AND created_by IS NULL
  AND rule_event_type IS NOT NULL AND rule_event_type ~ '^gift\.new_year_20[0-9]{2}$' AND dedupe_key = rule_event_type));
