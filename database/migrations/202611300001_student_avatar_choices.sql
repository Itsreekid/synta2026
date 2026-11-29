-- =====================================================
-- 202611300001 — Personal student avatar choice (independent of Camarades)
--
-- One private row per student who picked an avatar from the admin-managed catalog. Seen only by the student
-- (header, profile) and by admins (catalog usage counts). Independent of student_profiles: choosing an avatar does
-- not create a Camarades profile, a username, or any discoverable record.
--
-- Depends on: users, avatar_catalog (202611280002_student_social_core).
-- Additive only: no existing table or column is modified. Rollback: DROP TABLE student_avatar_choices;
-- Promoted to database/migrations on 2026-11-30 (owner approval); applied by `npm run migrate` at deploy.
-- =====================================================
DO $$
BEGIN
  IF to_regclass('avatar_catalog') IS NULL THEN
    RAISE EXCEPTION 'student_avatar_choices requires avatar_catalog (migration 202611280002)';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS student_avatar_choices (
  user_id    UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  -- RESTRICT: the admin delete path refuses avatars in use; this keeps a direct DELETE from silently dropping choices.
  avatar_id  UUID NOT NULL REFERENCES avatar_catalog(id) ON DELETE RESTRICT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_student_avatar_choices_avatar ON student_avatar_choices (avatar_id);
