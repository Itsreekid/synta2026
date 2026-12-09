-- Replay-only access. The existing audience still governs all live participation.
CREATE TABLE live_replay_course_shares (
  session_id UUID NOT NULL REFERENCES live_sessions(id) ON DELETE CASCADE,
  course_id UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  replay_key TEXT NOT NULL CHECK (replay_key LIKE 'live-replays/%'),
  part_keys TEXT[] NOT NULL DEFAULT '{}',
  PRIMARY KEY (session_id, course_id)
);

CREATE INDEX idx_live_replay_course_shares_course ON live_replay_course_shares(course_id, session_id);
