-- The migration runner wraps both statements in one transaction.
CREATE TABLE course_faculty_programs (
  course_id uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  program_code text NOT NULL REFERENCES faculty_programs(code),
  PRIMARY KEY (course_id, program_code)
);

ALTER TABLE courses
  DROP CONSTRAINT courses_audience_type_check,
  ADD CONSTRAINT courses_audience_type_check CHECK (audience_type IN ('academic', 'general', 'faculty'));
