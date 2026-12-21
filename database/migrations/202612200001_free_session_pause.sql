ALTER TABLE live_sessions
  ADD COLUMN free_session_paused boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT free_session_pause_campaign_only CHECK (NOT free_session_paused OR free_session_id IS NOT NULL);
