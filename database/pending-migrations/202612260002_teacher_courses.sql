-- HELD — needs the owner's approval before it moves to database/migrations/.
-- « Espace enseignant »: which courses each teacher account may manage (services/teachers.js).
-- A teacher is a users row with role = 'teacher' (users.role is free TEXT: no change to the users table).
-- Additive and repeatable: no existing row changes. Until it is applied the feature answers 503 and stays hidden.
CREATE TABLE IF NOT EXISTS teacher_courses (
  teacher_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id   UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  assigned_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (teacher_id, course_id)
);
CREATE INDEX IF NOT EXISTS idx_teacher_courses_course ON teacher_courses(course_id);
