-- Depends on 202612180001. Keep deleted session slugs reserved.
CREATE TABLE replay_links (
  slug text PRIMARY KEY CHECK (length(slug) BETWEEN 2 AND 60 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  session_id uuid REFERENCES live_sessions(id) ON DELETE SET NULL,
  revision bigint GENERATED ALWAYS AS IDENTITY UNIQUE
);
CREATE INDEX replay_links_latest ON replay_links(session_id, revision DESC);

CREATE FUNCTION ensure_replay_link(target uuid, label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE base text;
BEGIN
  IF EXISTS (SELECT 1 FROM replay_links WHERE session_id=target) THEN RETURN; END IF;
  base := trim(both '-' from left(regexp_replace(translate(lower(label),
    'àâäéèêëîïôöùûüç','aaaeeeeiioouuuc'), '[^a-z0-9]+','-','g'), 50));
  IF length(base)<2 OR base IS NULL THEN base := 'replay'; END IF;
  INSERT INTO replay_links(slug,session_id) VALUES(base,target) ON CONFLICT DO NOTHING;
  WHILE NOT FOUND LOOP
    INSERT INTO replay_links(slug,session_id) VALUES(base||'-'||left(md5(random()::text),8),target)
      ON CONFLICT DO NOTHING;
  END LOOP;
END $$;

CREATE FUNCTION assign_replay_link() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM ensure_replay_link(NEW.id,NEW.title);
  RETURN NEW;
END $$;
CREATE TRIGGER free_replay_link AFTER INSERT OR UPDATE OF free_replay_targets,replay_url ON live_sessions
  FOR EACH ROW WHEN (NEW.free_replay_targets IS NOT NULL AND NEW.replay_url IS NOT NULL)
  EXECUTE FUNCTION assign_replay_link();
DO $$
DECLARE item record;
BEGIN
  FOR item IN SELECT id,title FROM live_sessions WHERE free_replay_targets IS NOT NULL
    AND replay_url IS NOT NULL ORDER BY scheduled_at,id LOOP
    PERFORM ensure_replay_link(item.id,item.title);
  END LOOP;
END $$;
