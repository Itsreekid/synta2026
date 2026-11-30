-- Student requests to change school year / branch, reviewed by an admin (owner approval 2026-11-30).
-- Additive only: one new table, no existing table or row touched. The student's users.class / users.branch
-- change only when an admin approves a request (application code, one transaction with the decision).
-- Rollback: DROP TABLE academic_change_requests; (no other object depends on it).

CREATE TABLE IF NOT EXISTS academic_change_requests (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- Snapshot of the account when the request was sent (what the admin compares against).
  current_class    TEXT,
  current_branch   TEXT,
  requested_class  TEXT NOT NULL CHECK (requested_class IN ('1ere', '2eme', '3eme', 'bac')),
  -- 1ère année has no branch; every later year needs one.
  requested_branch TEXT CHECK (requested_branch IS NULL OR requested_branch IN
                     ('lettres', 'mathematiques', 'informatique', 'sciences', 'technique', 'economie')),
  message          TEXT CHECK (message IS NULL OR char_length(message) <= 500),
  status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  admin_note       TEXT CHECK (admin_note IS NULL OR char_length(admin_note) <= 500),
  reviewed_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at      TIMESTAMPTZ,
  CONSTRAINT academic_change_requests_branch_shape CHECK (
    (requested_class = '1ere' AND requested_branch IS NULL) OR (requested_class <> '1ere' AND requested_branch IS NOT NULL)
  ),
  CONSTRAINT academic_change_requests_resolution CHECK (
    (status = 'pending' AND resolved_at IS NULL AND reviewed_by IS NULL)
    OR (status = 'cancelled' AND resolved_at IS NOT NULL AND reviewed_by IS NULL)
    OR (status IN ('approved', 'rejected') AND resolved_at IS NOT NULL)
  )
);

-- One open request per student at a time (race-safe).
CREATE UNIQUE INDEX IF NOT EXISTS academic_change_requests_one_pending
  ON academic_change_requests (user_id) WHERE status = 'pending';
-- Admin queue (oldest first) and the student's latest request.
CREATE INDEX IF NOT EXISTS idx_academic_change_requests_queue
  ON academic_change_requests (status, created_at, id);
CREATE INDEX IF NOT EXISTS idx_academic_change_requests_user
  ON academic_change_requests (user_id, created_at DESC);
