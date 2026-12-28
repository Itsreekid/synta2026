-- Approved by the owner on 2026-12-28.
-- « Équipe »: employee accounts with a limited job (services/staff.js). An employee is a users row with role = 'staff'
-- (users.role is free TEXT: no change to the users table). job names a fixed list of permissions kept in the code.
-- classes: the students this person may see; empty = every class.
-- Additive and repeatable: no existing row changes. Until it is applied the feature answers 503 and stays hidden.
CREATE TABLE IF NOT EXISTS staff_members (
  user_id    UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  job        TEXT NOT NULL CHECK (char_length(job) BETWEEN 1 AND 40),
  classes    TEXT[] NOT NULL DEFAULT '{}',
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- « Notes d'appel »: optional result of the call and day to call back. Existing notes keep both empty.
ALTER TABLE student_call_notes
  ADD COLUMN IF NOT EXISTS result TEXT CHECK (result IN ('interested', 'callback', 'no_answer', 'not_interested')),
  ADD COLUMN IF NOT EXISTS callback_on DATE;

CREATE INDEX IF NOT EXISTS idx_student_call_notes_author ON student_call_notes(author_id, created_at DESC);
