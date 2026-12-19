-- Requires 202612180003_winter_theme.sql. Keep the original column for rollback.
ALTER TABLE platform_settings ADD COLUMN active_theme text NOT NULL DEFAULT 'default'
  CHECK (active_theme IN ('default','winter','ramadan'));
UPDATE platform_settings SET active_theme='winter' WHERE winter_theme_enabled;
