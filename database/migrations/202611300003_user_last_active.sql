-- Admin « Dernière activité »: when each student last used the platform (owner request 2026-11-30).
-- Adds one nullable column. From this release the auth middleware refreshes it (at most every 5 minutes per
-- student). One-time backfill from activity the platform already stores, so the admin sees a real date for
-- students who were active before this release: logins / session renewals (refresh_tokens), lesson progress,
-- course visits (enrollments.last_accessed), Bugi messages, Camarades presence and deposit requests.
-- Sources that do not exist in a given database are skipped. Only existing timestamps are copied; no other row changes.
-- Rollback: ALTER TABLE users DROP COLUMN last_active_at; (no other object depends on it).
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_users_last_active ON users (last_active_at DESC NULLS LAST) WHERE role = 'user';

DO $$
DECLARE
  sources TEXT[] := ARRAY[
    'SELECT user_id, updated_at AS seen FROM lesson_progress',
    'SELECT user_id, last_accessed AS seen FROM enrollments WHERE last_accessed IS NOT NULL'
  ];
BEGIN
  IF to_regclass('refresh_tokens') IS NOT NULL THEN
    sources := array_append(sources, 'SELECT user_id, GREATEST(created_at, used_at) AS seen FROM refresh_tokens'::text);
  END IF;
  IF to_regclass('bugi_messages') IS NOT NULL THEN
    sources := array_append(sources, $q$SELECT user_id, created_at AS seen FROM bugi_messages WHERE role = 'student'$q$::text);
  END IF;
  IF to_regclass('student_presence') IS NOT NULL THEN
    sources := array_append(sources, 'SELECT user_id, last_seen_at AS seen FROM student_presence'::text);
  END IF;
  IF to_regclass('transactions') IS NOT NULL THEN
    sources := array_append(sources, $q$SELECT user_id, created_at AS seen FROM transactions WHERE type = 'deposit'$q$::text);
  END IF;
  EXECUTE format(
    'UPDATE users u SET last_active_at = s.seen
     FROM (SELECT user_id, MAX(seen) AS seen FROM (%s) all_sources WHERE seen <= NOW() GROUP BY user_id) s
     WHERE u.id = s.user_id AND u.role = ''user'' AND (u.last_active_at IS NULL OR u.last_active_at < s.seen)',
    array_to_string(sources, ' UNION ALL '));
END $$;
