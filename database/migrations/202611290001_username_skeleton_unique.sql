-- HELD (not promoted). Owner review required before moving to database/migrations/.
-- Camarades username look-alike protection, defence in depth.
--
-- The application already refuses look-alike usernames (services/social/profiles.js → assertUsernameDistinct,
-- serialized by an advisory lock on the skeleton). This index makes the rule a database guarantee and lets the
-- skeleton lookup use an index instead of scanning student_profiles.
--
-- The expression MUST stay byte-identical to usernameSkeletonSql() in services/social/name-policy.js
-- (tests/student-social.test.js checks this file against it).
--
-- Implications: the index build briefly blocks writes to student_profiles (small table; runs inside the migration
-- transaction). If two existing profiles already share a skeleton the migration stops with a clear error and nothing
-- changes; rename one of them first (none can exist while the application check is active).

DO $$
DECLARE
  duplicates integer;
BEGIN
  IF to_regclass('student_profiles') IS NULL THEN
    RAISE EXCEPTION 'username_skeleton_unique requires student_profiles (migration 202611280002)';
  END IF;
  SELECT COUNT(*) INTO duplicates FROM (
    SELECT 1 FROM student_profiles
    GROUP BY replace(replace(translate(lower(username), '01i34578._', 'olleastb'), 'rn', 'm'), 'vv', 'w')
    HAVING COUNT(*) > 1
  ) AS clashes;
  IF duplicates > 0 THEN
    RAISE EXCEPTION 'username_skeleton_unique: % look-alike username group(s) must be renamed first', duplicates;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS student_profiles_username_skeleton_key
  ON student_profiles ((replace(replace(translate(lower(username), '01i34578._', 'olleastb'), 'rn', 'm'), 'vv', 'w')));
