-- Requires the existing multi-audience policy and live_session_activity.
ALTER TABLE live_sessions
  ADD COLUMN free_replay_targets text[],
  ADD COLUMN free_replay_only boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT free_replay_targets_valid CHECK (free_replay_targets IS NULL OR (
    cardinality(free_replay_targets) BETWEEN 1 AND 35
    AND array_ndims(free_replay_targets)=1 AND array_position(free_replay_targets,NULL) IS NULL
    AND free_session_id IS NULL AND status IN ('completed','cancelled')
  )),
  ADD CONSTRAINT standalone_free_replay_shape CHECK (NOT free_replay_only OR (
    status IN ('completed','cancelled') AND access_policy='any_selected'
    AND zoom_meeting_id IS NULL AND zoom_join_url IS NULL AND zoom_start_url IS NULL
    AND free_session_id IS NULL AND course_id IS NULL AND offer_id IS NULL
    AND audience_student_ids IS NULL AND granted_student_ids IS NULL AND additional_offer_ids IS NULL
  ));

-- Retain the existing deferred checks for courses, offers and ordinary meetings.
CREATE OR REPLACE FUNCTION check_live_session_audience() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target UUID; policy TEXT; has_links BOOLEAN; standalone BOOLEAN;
BEGIN
  IF TG_TABLE_NAME = 'live_sessions' THEN
    target := NEW.id;
  ELSE
    target := CASE WHEN TG_OP = 'DELETE' THEN OLD.session_id ELSE NEW.session_id END;
  END IF;
  SELECT access_policy,free_replay_only INTO policy,standalone FROM live_sessions WHERE id=target;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT EXISTS(SELECT 1 FROM live_session_courses WHERE session_id=target)
      OR EXISTS(SELECT 1 FROM live_session_offers WHERE session_id=target) INTO has_links;
  IF (policy='any_selected' AND NOT standalone) IS DISTINCT FROM has_links THEN
    RAISE EXCEPTION 'Invalid live session audience';
  END IF;
  RETURN NULL;
END;
$$;

CREATE FUNCTION clear_free_replay_targets() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.replay_url IS NOT NULL AND OLD.replay_url IS DISTINCT FROM NEW.replay_url THEN
    NEW.free_replay_targets := NULL;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER clear_free_replay_targets BEFORE UPDATE OF replay_url ON live_sessions
  FOR EACH ROW EXECUTE FUNCTION clear_free_replay_targets();
