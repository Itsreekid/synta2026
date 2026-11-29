-- HELD — Phase 1A student social infrastructure (TASK-010 foundation). Written 2026-11-28.
-- NOT promoted to database/migrations/ and NOT applied to production. Owner approval required.
--
-- Append-only record of sensitive admin actions (moderation, avatar administration; other
-- admin actions may adopt it later). Stores identifiers, action names and changed field names;
-- never passwords, tokens, contact data or report free text.
-- Additive only: one new table, no existing table touched. Safe to repeat (IF NOT EXISTS).
-- Revised 2026-11-28 (before any application): size check uses octet_length(metadata::text), an
-- immutable expression, instead of pg_column_size (storage/compression dependent).

CREATE TABLE IF NOT EXISTS admin_audit_log (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  admin_id       UUID REFERENCES users(id) ON DELETE SET NULL,
  action         TEXT NOT NULL CHECK (action ~ '^[a-z][a-z0-9_.]{2,60}$'),
  target_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  subject_type   TEXT CHECK (subject_type IS NULL OR subject_type ~ '^[a-z][a-z0-9_]{1,40}$'),
  subject_id     TEXT CHECK (subject_id IS NULL OR char_length(subject_id) <= 100),
  metadata       JSONB NOT NULL DEFAULT '{}'::jsonb
                 CHECK (jsonb_typeof(metadata) = 'object' AND octet_length(metadata::text) <= 4096),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON admin_audit_log (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_target ON admin_audit_log (target_user_id, created_at DESC) WHERE target_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_admin_audit_subject ON admin_audit_log (subject_type, subject_id, created_at DESC) WHERE subject_type IS NOT NULL;
