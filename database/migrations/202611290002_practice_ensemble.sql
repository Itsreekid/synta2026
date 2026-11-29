-- HELD (pending owner review) — Code Pratique Ensemble: private rooms, seats, invitations, personal copies and the
-- relay's binary document state. Amended 2026-11-29 after the PostgreSQL 18.6 review (date checks, cascade indexes,
-- repository-standard dependency guard and IF NOT EXISTS). Nothing here deletes data automatically; retention is a
-- separate, approved policy (COOLIFY_DEPLOYMENT.md §Retention).

DO $$
BEGIN
  IF to_regclass('users') IS NULL OR to_regclass('notifications') IS NULL THEN
    RAISE EXCEPTION 'practice_ensemble requires users and notifications';
  END IF;
  IF to_regclass('student_profiles') IS NULL THEN
    RAISE EXCEPTION 'practice_ensemble requires the student social schema (migration 202611280002)';
  END IF;
  IF (SELECT format_type(atttypid, atttypmod) FROM pg_attribute WHERE attrelid = 'notifications'::regclass AND attname = 'id') <> 'uuid' THEN
    RAISE EXCEPTION 'practice_ensemble requires notifications.id uuid';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS practice_rooms (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 starter text NOT NULL CHECK (octet_length(starter) <= 65536),
 created_at timestamptz NOT NULL DEFAULT now(),
 closed_at timestamptz,
 CONSTRAINT practice_rooms_closed_after_created CHECK (closed_at IS NULL OR closed_at >= created_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS practice_one_open_room_per_owner ON practice_rooms(owner_id) WHERE closed_at IS NULL;
-- Cascade path for account deletion (closed rooms are not covered by the partial index above).
CREATE INDEX IF NOT EXISTS practice_rooms_owner ON practice_rooms(owner_id);

CREATE TABLE IF NOT EXISTS practice_room_members (
 room_id uuid REFERENCES practice_rooms(id) ON DELETE CASCADE,
 student_id uuid REFERENCES users(id) ON DELETE CASCADE,
 joined_at timestamptz NOT NULL DEFAULT now(),
 left_at timestamptz,
 PRIMARY KEY (room_id, student_id),
 CONSTRAINT practice_room_members_left_after_joined CHECK (left_at IS NULL OR left_at >= joined_at)
);
CREATE INDEX IF NOT EXISTS practice_room_members_student ON practice_room_members(student_id) WHERE left_at IS NULL;
-- Cascade path for account deletion including past memberships.
CREATE INDEX IF NOT EXISTS practice_room_members_student_all ON practice_room_members(student_id);

CREATE TABLE IF NOT EXISTS practice_room_invitations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 room_id uuid NOT NULL REFERENCES practice_rooms(id) ON DELETE CASCADE,
 recipient_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 notification_id uuid REFERENCES notifications(id) ON DELETE SET NULL,
 state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','accepted','declined','cancelled','expired')),
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
 CONSTRAINT practice_room_invitations_expiry_after_creation CHECK (expires_at > created_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS practice_pending_room_invitation ON practice_room_invitations(room_id, recipient_id) WHERE state='pending';
CREATE INDEX IF NOT EXISTS practice_invitations_inbox ON practice_room_invitations(recipient_id,expires_at) WHERE state='pending';
-- Cascade paths: room deletion (all states) and recipient account deletion; notification SET NULL.
CREATE INDEX IF NOT EXISTS practice_room_invitations_room ON practice_room_invitations(room_id);
CREATE INDEX IF NOT EXISTS practice_room_invitations_recipient ON practice_room_invitations(recipient_id);
CREATE INDEX IF NOT EXISTS practice_room_invitations_notification ON practice_room_invitations(notification_id) WHERE notification_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS practice_personal_copies (
 id uuid PRIMARY KEY,
 student_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 source text NOT NULL CHECK (octet_length(source) <= 65536),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS practice_personal_copies_student ON practice_personal_copies(student_id,created_at DESC);

CREATE TABLE IF NOT EXISTS ensemble_room_state (
 room text PRIMARY KEY CHECK (room ~ '^room-[a-f0-9-]{36}$'),
 room_id uuid GENERATED ALWAYS AS (substring(room from 6)::uuid) STORED REFERENCES practice_rooms(id) ON DELETE CASCADE,
 revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
 snapshot bytea NOT NULL CHECK (octet_length(snapshot) <= 262144)
);
-- Cascade path from practice_rooms through the generated column.
CREATE INDEX IF NOT EXISTS ensemble_room_state_room_id ON ensemble_room_state(room_id);

CREATE TABLE IF NOT EXISTS ensemble_room_updates (
 room text NOT NULL REFERENCES ensemble_room_state(room) ON DELETE CASCADE,
 revision integer NOT NULL CHECK (revision >= 0),
 digest text NOT NULL CHECK (octet_length(digest) <= 128),
 update_bytes bytea NOT NULL CHECK (octet_length(update_bytes) <= 262144),
 PRIMARY KEY (room,revision)
);
