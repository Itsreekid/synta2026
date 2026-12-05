-- Admin « Activité de l'étudiant »: which live sessions a student joined and which replays they watched
-- (owner request 2026-12-06). Additive only: one new table, nothing existing is changed.
-- kind 'join'   = the student opened /api/live/:id/join and was redirected to Zoom (the Synta join button).
-- kind 'replay' = the student started the replay of that session on Synta.
-- One row per (student, session, kind); first_at/last_at/open_count summarise repeated opens.
-- Read only by admin endpoints. Rollback: DROP TABLE live_session_activity; (no other object depends on it).
CREATE TABLE IF NOT EXISTS live_session_activity (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  live_session_id UUID NOT NULL REFERENCES live_sessions(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('join', 'replay')),
  first_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  open_count INTEGER NOT NULL DEFAULT 1 CHECK (open_count >= 1),
  PRIMARY KEY (user_id, live_session_id, kind)
);
CREATE INDEX IF NOT EXISTS idx_live_session_activity_session ON live_session_activity (live_session_id, kind);
