-- Requires 202611300002 and 202612210001. No existing requests are rewritten.
ALTER TABLE academic_change_requests
  ADD COLUMN current_faculty_program_code TEXT REFERENCES faculty_programs(code),
  ADD COLUMN requested_faculty_program_code TEXT REFERENCES faculty_programs(code),
  ALTER COLUMN requested_class DROP NOT NULL,
  ADD CONSTRAINT academic_change_requests_target CHECK (
    (requested_class IS NOT NULL AND current_faculty_program_code IS NULL AND requested_faculty_program_code IS NULL)
    OR (requested_class IS NULL AND requested_branch IS NULL AND current_faculty_program_code IS NOT NULL
        AND requested_faculty_program_code IS NOT NULL AND current_faculty_program_code <> requested_faculty_program_code)
  );
