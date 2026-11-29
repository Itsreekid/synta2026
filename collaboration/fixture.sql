-- Apply explicitly to a disposable synthetic development database only.
DO $$
BEGIN
  IF current_database() !~ '^ensemble_qa_[a-z0-9_]+$' THEN
    RAISE EXCEPTION 'Ensemble fixture requires an ensemble_qa_* database';
  END IF;
END $$;
CREATE TABLE IF NOT EXISTS ensemble_room_state (
  room text PRIMARY KEY,
  revision integer NOT NULL DEFAULT 0,
  snapshot bytea NOT NULL CHECK (octet_length(snapshot) <= 262144)
);
CREATE TABLE IF NOT EXISTS ensemble_room_updates (
  room text NOT NULL REFERENCES ensemble_room_state(room) ON DELETE CASCADE,
  revision integer NOT NULL,
  digest text NOT NULL,
  update_bytes bytea NOT NULL CHECK (octet_length(update_bytes) <= 262144),
  PRIMARY KEY (room, revision)
);
