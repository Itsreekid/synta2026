-- HELD — Phase 1A student social infrastructure. Written 2026-11-28.
-- NOT promoted to database/migrations/ and NOT applied to production. Owner approval required.
-- Design: STUDENT_SOCIAL_ARCHITECTURE_PLAN.md §A and §9.
--
-- Additive only. New tables + one nullable column on notifications. No row of any existing table
-- is written, so existing accounts, payments, enrollments and notifications are unchanged.
-- Profiles are created only when a student opts in (no backfill).
-- Depends on: users.deactivated_at (202611260003), notifications (202611050001),
-- admin_audit_log is independent (202611280001). Fails closed if a dependency is missing.
-- Safe to repeat (IF NOT EXISTS everywhere).
-- Revised 2026-11-28 (before any application): content-addressed avatar keys + image_sha256,
-- immutable size checks (octet_length of the JSON text instead of pg_column_size).

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema()
                 AND table_name = 'users' AND column_name = 'deactivated_at') THEN
    RAISE EXCEPTION 'student_social_core requires users.deactivated_at (migration 202611260003)';
  END IF;
  IF to_regclass('notifications') IS NULL THEN
    RAISE EXCEPTION 'student_social_core requires the notifications table (migration 202611050001)';
  END IF;
END $$;

-- ── Avatar catalog (admin-managed, owner-created assets, private R2 objects) ──────────────
CREATE TABLE IF NOT EXISTS avatar_catalog (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug          TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$'),
  name          TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  category      TEXT NOT NULL DEFAULT 'general' CHECK (category ~ '^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$'),
  -- Content-addressed private R2 key: social-avatars/<slug>/<sha256 of stored bytes>.<ext> (stable, idempotent retries).
  storage_key   TEXT UNIQUE CHECK (storage_key IS NULL OR (storage_key ~ '^social-avatars/[a-z0-9-]+/[0-9a-f]{64}\.(png|webp|jpg)$')),
  image_sha256  TEXT CHECK (image_sha256 IS NULL OR image_sha256 ~ '^[0-9a-f]{64}$'),
  content_type  TEXT CHECK (content_type IS NULL OR content_type IN ('image/png', 'image/webp', 'image/jpeg')),
  file_size     INTEGER CHECK (file_size IS NULL OR file_size BETWEEN 1 AND 1048576),
  width         INTEGER CHECK (width IS NULL OR width BETWEEN 16 AND 4096),
  height        INTEGER CHECK (height IS NULL OR height BETWEEN 16 AND 4096),
  display_order INTEGER NOT NULL DEFAULT 0 CHECK (display_order BETWEEN -100000 AND 100000),
  is_active     BOOLEAN NOT NULL DEFAULT false,
  availability  TEXT NOT NULL DEFAULT 'free' CHECK (availability IN ('free', 'unlockable')),
  unlock_rule   JSONB CHECK (unlock_rule IS NULL OR jsonb_typeof(unlock_rule) = 'object'),   -- future, unused
  rarity        TEXT CHECK (rarity IS NULL OR rarity IN ('common', 'rare', 'epic', 'legendary')), -- future, unused
  created_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT avatar_catalog_image_complete CHECK (
    (storage_key IS NULL AND image_sha256 IS NULL AND content_type IS NULL AND file_size IS NULL AND width IS NULL AND height IS NULL)
    OR (storage_key IS NOT NULL AND image_sha256 IS NOT NULL AND content_type IS NOT NULL AND file_size IS NOT NULL
        AND width IS NOT NULL AND height IS NOT NULL AND position(image_sha256 IN storage_key) > 0)),
  CONSTRAINT avatar_catalog_active_needs_image CHECK (NOT is_active OR storage_key IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_avatar_catalog_selectable ON avatar_catalog (display_order, name, id)
  WHERE is_active AND availability = 'free';

-- ── Student-facing profiles (opt-in, one per student) ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS student_profiles (
  user_id                 UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  username                TEXT NOT NULL CHECK (username ~ '^[a-z0-9][a-z0-9._]{1,18}[a-z0-9]$'
                                               AND username !~ '[._]{2}' AND username !~ '^[0-9]+$'),
  display_name            TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 2 AND 30 AND display_name !~ '[[:cntrl:]]'),
  display_name_search     TEXT NOT NULL CHECK (char_length(display_name_search) BETWEEN 1 AND 60),
  avatar_id               UUID REFERENCES avatar_catalog(id) ON DELETE SET NULL,
  discoverability         TEXT NOT NULL DEFAULT 'classmates' CHECK (discoverability IN ('classmates', 'nobody')),
  request_permission      TEXT NOT NULL DEFAULT 'classmates' CHECK (request_permission IN ('classmates', 'nobody')),
  invitation_permission   TEXT NOT NULL DEFAULT 'connections' CHECK (invitation_permission IN ('connections', 'nobody')),
  presence_visibility     TEXT NOT NULL DEFAULT 'connections' CHECK (presence_visibility IN ('connections', 'nobody')),
  show_academic_info      BOOLEAN NOT NULL DEFAULT true,
  social_status           TEXT NOT NULL DEFAULT 'active' CHECK (social_status IN ('active', 'restricted', 'hidden')),
  social_restricted_until TIMESTAMPTZ,
  rules_version           TEXT NOT NULL CHECK (rules_version ~ '^[a-z0-9.-]{1,20}$'),
  rules_accepted_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  username_changed_at     TIMESTAMPTZ,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (social_restricted_until IS NULL OR social_status = 'restricted')
);
CREATE UNIQUE INDEX IF NOT EXISTS student_profiles_username_key ON student_profiles (username);
CREATE INDEX IF NOT EXISTS idx_student_profiles_username_prefix ON student_profiles (username text_pattern_ops);
CREATE INDEX IF NOT EXISTS idx_student_profiles_search_prefix ON student_profiles (display_name_search text_pattern_ops, user_id);
CREATE INDEX IF NOT EXISTS idx_student_profiles_sort ON student_profiles (display_name_search, user_id);
CREATE INDEX IF NOT EXISTS idx_student_profiles_avatar ON student_profiles (avatar_id) WHERE avatar_id IS NOT NULL;

-- ── Connections: one row per unordered pair ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS student_connections (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_low      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_high     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  requester_id  UUID NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'declined')),
  requested_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  responded_at  TIMESTAMPTZ,
  -- Requester withdrew a request that had been silently declined: hidden from them, cooldown kept.
  withdrawn_at  TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT student_connections_withdrawn_declined CHECK (withdrawn_at IS NULL OR status = 'declined'),
  CONSTRAINT student_connections_ordered_pair CHECK (user_low < user_high),
  CONSTRAINT student_connections_requester_in_pair CHECK (requester_id = user_low OR requester_id = user_high),
  CONSTRAINT student_connections_response_state CHECK ((status = 'pending') = (responded_at IS NULL)),
  CONSTRAINT student_connections_pair_key UNIQUE (user_low, user_high)
);
CREATE INDEX IF NOT EXISTS idx_student_connections_low ON student_connections (user_low, status);
CREATE INDEX IF NOT EXISTS idx_student_connections_high ON student_connections (user_high, status);
CREATE INDEX IF NOT EXISTS idx_student_connections_requester ON student_connections (requester_id, status, requested_at DESC);
CREATE INDEX IF NOT EXISTS idx_student_connections_sweep ON student_connections (status, requested_at) WHERE status <> 'accepted';

-- ── Blocks (directional; override everything) ────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS student_blocks (
  blocker_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
CREATE INDEX IF NOT EXISTS idx_student_blocks_blocked ON student_blocks (blocked_id, blocker_id);

-- ── Approximate presence (single row per student, coalesced writes) ──────────────────────
CREATE TABLE IF NOT EXISTS student_presence (
  user_id      UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
) WITH (fillfactor = 70);

-- ── Reports (kept for safeguarding traceability; snapshot survives account deletion) ─────
CREATE TABLE IF NOT EXISTS student_reports (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id     UUID REFERENCES users(id) ON DELETE SET NULL,
  target_user_id  UUID REFERENCES users(id) ON DELETE SET NULL,
  target_snapshot JSONB NOT NULL CHECK (jsonb_typeof(target_snapshot) = 'object' AND octet_length(target_snapshot::text) <= 1024),
  reason          TEXT NOT NULL CHECK (reason IN ('harassment', 'inappropriate_name', 'inappropriate_avatar', 'spam', 'impersonation', 'other')),
  details         TEXT CHECK (details IS NULL OR char_length(details) <= 500),
  context_type    TEXT CHECK (context_type IS NULL OR context_type ~ '^[a-z][a-z0-9_]{2,40}$'),
  context_id      UUID,
  status          TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewing', 'actioned', 'dismissed')),
  resolution_note TEXT CHECK (resolution_note IS NULL OR char_length(resolution_note) <= 1000),
  reviewed_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (reporter_id IS NULL OR target_user_id IS NULL OR reporter_id <> target_user_id)
);
CREATE INDEX IF NOT EXISTS idx_student_reports_queue ON student_reports (status, created_at, id);
CREATE INDEX IF NOT EXISTS idx_student_reports_target ON student_reports (target_user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS student_reports_one_open ON student_reports (reporter_id, target_user_id)
  WHERE status IN ('open', 'reviewing');

-- ── Durable rate-limit counters (generic, fixed windows, atomic upsert) ──────────────────
CREATE TABLE IF NOT EXISTS rate_limit_counters (
  bucket       TEXT NOT NULL CHECK (char_length(bucket) BETWEEN 3 AND 120),
  window_start TIMESTAMPTZ NOT NULL,
  hits         INTEGER NOT NULL CHECK (hits >= 0),
  PRIMARY KEY (bucket, window_start)
);
CREATE INDEX IF NOT EXISTS idx_rate_limit_counters_window ON rate_limit_counters (window_start);

-- ── Notification integration: who caused a social notification (removed on block/opt-out) ─
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS social_actor_id UUID REFERENCES users(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_notifications_social_actor ON notifications (social_actor_id, user_id) WHERE social_actor_id IS NOT NULL;
