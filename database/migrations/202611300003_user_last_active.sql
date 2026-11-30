-- Admin « Dernière activité »: when each student last used the platform (owner request 2026-11-30).
-- Additive only: one nullable column, no backfill (NULL = no activity recorded since this release).
-- Written by the auth middleware at most once per 5 minutes per student; read only by admin endpoints.
-- Rollback: ALTER TABLE users DROP COLUMN last_active_at; (no other object depends on it).
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_users_last_active ON users (last_active_at DESC NULLS LAST) WHERE role = 'user';
