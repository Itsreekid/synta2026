-- « Notes d'appel »: private admin notes written while phoning a student (what was discussed, follow-up).
-- Admin-only; never shown to the student. Deleting a student removes their notes; deleting an admin keeps them.
CREATE TABLE IF NOT EXISTS student_call_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  author_id UUID REFERENCES users(id) ON DELETE SET NULL,
  note TEXT NOT NULL CHECK (char_length(btrim(note)) BETWEEN 1 AND 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_student_call_notes_student ON student_call_notes(student_id, created_at DESC);
