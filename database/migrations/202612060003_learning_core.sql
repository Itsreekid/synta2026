-- Learning engine — Phase 1 core (2026-12-06): programmes, competencies, activity bank with immutable versions,
-- attempts and verified learning events. Design: docs/LEARNING_ENGINE_PHASE0.md, Part II (§II.6).
-- HELD for owner approval in database/pending-migrations/. Never edit this file once it is promoted.
--
-- Additive only: new tables, indexes and triggers on those new tables. No existing table, column or row is changed.
-- Depends on course_categories (202612030001); fails closed without it.
-- The code detects these tables at runtime (services/learning/flags.js) and stays off until they exist AND the
-- LEARNING_STUDIO_ENABLED / LEARNING_PRACTICE_ENABLED flags are set.
--
-- Production rollback = turn the flags off (data is kept). Removing the tables is only for disposable databases,
-- or after explicit owner approval, a pg_dump backup and a dependency check (see Part II §II.13).

DO $$
BEGIN
  IF to_regclass('course_categories') IS NULL THEN
    RAISE EXCEPTION 'learning_core requires course_categories (migration 202612030001_course_catalog_audiences.sql)';
  END IF;
END $$;

-- ── Programmes ────────────────────────────────────────────────────────────────────────────────────────────────
-- academic: followed automatically by students whose class/branch match learning_programme_audiences.
-- independent: open to every learner, followed only after an explicit « Rejoindre » (learning_programme_memberships).
CREATE TABLE IF NOT EXISTS learning_programmes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) BETWEEN 2 AND 60),
  title TEXT NOT NULL CHECK (title = btrim(title) AND char_length(title) BETWEEN 1 AND 120),
  description TEXT CHECK (description IS NULL OR char_length(description) <= 2000),
  kind TEXT NOT NULL CHECK (kind IN ('academic', 'independent')),
  subject_category_id UUID REFERENCES course_categories(id) ON DELETE RESTRICT,
  content_locale TEXT NOT NULL DEFAULT 'fr' CHECK (content_locale ~ '^[a-z]{2}(-[A-Z]{2})?$'),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  published_at TIMESTAMPTZ,
  archived_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_learning_programmes_status ON learning_programmes (status, kind, sort_order);

-- Programme-specific levels: « Bac », « B1 », « Débutant »…
CREATE TABLE IF NOT EXISTS learning_programme_levels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  programme_id UUID NOT NULL REFERENCES learning_programmes(id) ON DELETE CASCADE,
  code TEXT NOT NULL CHECK (code ~ '^[a-z0-9][a-z0-9-]{0,29}$'),
  label TEXT NOT NULL CHECK (label = btrim(label) AND char_length(label) BETWEEN 1 AND 60),
  sort_order INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT learning_programme_levels_code_key UNIQUE (programme_id, code),
  -- Target of composite foreign keys: a level can only be used with its own programme.
  CONSTRAINT learning_programme_levels_id_programme_key UNIQUE (id, programme_id)
);

-- School levels an academic programme is for (same vocabulary and meaning as course_audiences).
CREATE TABLE IF NOT EXISTS learning_programme_audiences (
  programme_id UUID NOT NULL REFERENCES learning_programmes(id) ON DELETE CASCADE,
  class TEXT NOT NULL CHECK (class IN ('1ere', '2eme', '3eme', 'bac')),
  branch TEXT CHECK (branch IN ('lettres', 'mathematiques', 'informatique', 'sciences', 'technique', 'economie')),
  CONSTRAINT learning_programme_audiences_first_year_all_sections CHECK (class <> '1ere' OR branch IS NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS learning_programme_audiences_unique ON learning_programme_audiences (programme_id, class, COALESCE(branch, ''));
CREATE INDEX IF NOT EXISTS idx_learning_programme_audiences_level ON learning_programme_audiences (class, branch);

-- Free, opt-in participation in a programme. Not a commercial entitlement: no course, money or expiry.
CREATE TABLE IF NOT EXISTS learning_programme_memberships (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  programme_id UUID NOT NULL REFERENCES learning_programmes(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'left')),
  level_id UUID,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  left_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, programme_id),
  CONSTRAINT learning_programme_memberships_level_fkey FOREIGN KEY (level_id, programme_id)
    REFERENCES learning_programme_levels (id, programme_id) ON DELETE RESTRICT,
  CONSTRAINT learning_programme_memberships_left_state CHECK ((status = 'left') = (left_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_learning_programme_memberships_programme ON learning_programme_memberships (programme_id, status);

-- ── Competencies (shared across programmes) ───────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS learning_competencies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) BETWEEN 2 AND 60),
  label TEXT NOT NULL CHECK (label = btrim(label) AND char_length(label) BETWEEN 1 AND 80),
  description TEXT CHECK (description IS NULL OR char_length(description) <= 500),
  subject_category_id UUID REFERENCES course_categories(id) ON DELETE RESTRICT,
  parent_id UUID REFERENCES learning_competencies(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT learning_competencies_not_own_parent CHECK (parent_id IS NULL OR parent_id <> id)
);
CREATE INDEX IF NOT EXISTS idx_learning_competencies_subject ON learning_competencies (subject_category_id, status);

CREATE TABLE IF NOT EXISTS learning_programme_competencies (
  programme_id UUID NOT NULL REFERENCES learning_programmes(id) ON DELETE CASCADE,
  competency_id UUID NOT NULL REFERENCES learning_competencies(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (programme_id, competency_id)
);
CREATE INDEX IF NOT EXISTS idx_learning_programme_competencies_competency ON learning_programme_competencies (competency_id);

-- ── Activity bank ─────────────────────────────────────────────────────────────────────────────────────────────
-- Identity, listing data and the editable draft. Published content lives in learning_activity_versions.
CREATE TABLE IF NOT EXISTS learning_activities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  external_id TEXT UNIQUE CHECK (external_id IS NULL OR external_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$'),
  type TEXT NOT NULL CHECK (type IN ('single_choice', 'multi_choice', 'true_false', 'ordering', 'reorder_instructions',
    'matching', 'fill_code', 'predict_output', 'find_error')),
  title TEXT NOT NULL CHECK (title = btrim(title) AND char_length(title) BETWEEN 1 AND 150),
  subject_category_id UUID REFERENCES course_categories(id) ON DELETE RESTRICT,
  content_locale TEXT NOT NULL DEFAULT 'fr' CHECK (content_locale ~ '^[a-z]{2}(-[A-Z]{2})?$'),
  programming_language TEXT CHECK (programming_language IS NULL OR programming_language ~ '^[a-z][a-z0-9+#-]{0,19}$'),
  difficulty SMALLINT NOT NULL DEFAULT 2 CHECK (difficulty BETWEEN 1 AND 5),
  estimated_seconds INTEGER NOT NULL DEFAULT 60 CHECK (estimated_seconds BETWEEN 10 AND 7200),
  audience_type TEXT NOT NULL DEFAULT 'general' CHECK (audience_type IN ('academic', 'general')),
  access_level TEXT NOT NULL DEFAULT 'free' CHECK (access_level IN ('free', 'premium')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  current_version_id UUID,
  draft JSONB CHECK (draft IS NULL OR (jsonb_typeof(draft) = 'object' AND octet_length(draft::text) <= 65536)),
  content_hash TEXT CHECK (content_hash IS NULL OR content_hash ~ '^[0-9a-f]{64}$'),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  published_at TIMESTAMPTZ,
  archived_at TIMESTAMPTZ,
  CONSTRAINT learning_activities_published_has_version CHECK (status <> 'published' OR current_version_id IS NOT NULL),
  CONSTRAINT learning_activities_editable_state CHECK (status = 'published' OR status = 'archived' OR draft IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_learning_activities_listing ON learning_activities (status, updated_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_learning_activities_type ON learning_activities (type, status);
CREATE INDEX IF NOT EXISTS idx_learning_activities_subject ON learning_activities (subject_category_id, status);
CREATE INDEX IF NOT EXISTS idx_learning_activities_hash ON learning_activities (content_hash) WHERE content_hash IS NOT NULL;

-- Immutable published content. A new publication = a new row; restoring an old version copies it into the draft.
CREATE TABLE IF NOT EXISTS learning_activity_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  activity_id UUID NOT NULL REFERENCES learning_activities(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version >= 1),
  type TEXT NOT NULL,
  schema_version SMALLINT NOT NULL DEFAULT 1 CHECK (schema_version >= 1),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 150),
  content JSONB NOT NULL CHECK (jsonb_typeof(content) = 'object' AND octet_length(content::text) <= 65536),
  solution JSONB NOT NULL CHECK (jsonb_typeof(solution) = 'object' AND octet_length(solution::text) <= 65536),
  evaluation JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(evaluation) = 'object' AND octet_length(evaluation::text) <= 4096),
  content_hash TEXT NOT NULL CHECK (content_hash ~ '^[0-9a-f]{64}$'),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT learning_activity_versions_number_key UNIQUE (activity_id, version),
  CONSTRAINT learning_activity_versions_id_activity_key UNIQUE (id, activity_id)
);

-- The published version always belongs to its own activity.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'learning_activities_current_version_fkey') THEN
    ALTER TABLE learning_activities ADD CONSTRAINT learning_activities_current_version_fkey
      FOREIGN KEY (current_version_id, id) REFERENCES learning_activity_versions (id, activity_id)
      DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION learning_refuse_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% rows are immutable', TG_TABLE_NAME USING ERRCODE = 'check_violation';
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'learning_activity_versions_immutable') THEN
    CREATE TRIGGER learning_activity_versions_immutable BEFORE UPDATE ON learning_activity_versions
      FOR EACH ROW EXECUTE FUNCTION learning_refuse_update();
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS learning_activity_audiences (
  activity_id UUID NOT NULL REFERENCES learning_activities(id) ON DELETE CASCADE,
  class TEXT NOT NULL CHECK (class IN ('1ere', '2eme', '3eme', 'bac')),
  branch TEXT CHECK (branch IN ('lettres', 'mathematiques', 'informatique', 'sciences', 'technique', 'economie')),
  CONSTRAINT learning_activity_audiences_first_year_all_sections CHECK (class <> '1ere' OR branch IS NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS learning_activity_audiences_unique ON learning_activity_audiences (activity_id, class, COALESCE(branch, ''));
CREATE INDEX IF NOT EXISTS idx_learning_activity_audiences_level ON learning_activity_audiences (class, branch);

CREATE TABLE IF NOT EXISTS learning_activity_competencies (
  activity_id UUID NOT NULL REFERENCES learning_activities(id) ON DELETE CASCADE,
  competency_id UUID NOT NULL REFERENCES learning_competencies(id) ON DELETE RESTRICT,
  weight SMALLINT NOT NULL DEFAULT 1 CHECK (weight BETWEEN 1 AND 3),
  PRIMARY KEY (activity_id, competency_id)
);
CREATE INDEX IF NOT EXISTS idx_learning_activity_competencies_competency ON learning_activity_competencies (competency_id);

CREATE TABLE IF NOT EXISTS learning_activity_programmes (
  activity_id UUID NOT NULL REFERENCES learning_activities(id) ON DELETE CASCADE,
  programme_id UUID NOT NULL REFERENCES learning_programmes(id) ON DELETE RESTRICT,
  level_id UUID,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (activity_id, programme_id),
  CONSTRAINT learning_activity_programmes_level_fkey FOREIGN KEY (level_id, programme_id)
    REFERENCES learning_programme_levels (id, programme_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_learning_activity_programmes_programme ON learning_activity_programmes (programme_id, sort_order);

-- Premium entitlement source: an active enrollment in ANY linked course opens a premium activity.
CREATE TABLE IF NOT EXISTS learning_activity_courses (
  activity_id UUID NOT NULL REFERENCES learning_activities(id) ON DELETE CASCADE,
  course_id UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  PRIMARY KEY (activity_id, course_id)
);
CREATE INDEX IF NOT EXISTS idx_learning_activity_courses_course ON learning_activity_courses (course_id);

-- ── Attempts: the academic history (every submission, repeats included) ───────────────────────────────────────
CREATE TABLE IF NOT EXISTS learning_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activity_id UUID NOT NULL,
  activity_version_id UUID NOT NULL,
  -- Phase 1 code only creates 'practice' (context_id = the validated programme). The other values are reserved for
  -- later phases, each validated server-side by its own service.
  context_type TEXT NOT NULL CHECK (context_type IN ('practice', 'challenge', 'roadmap', 'diagnostic', 'revision', 'lesson_quiz')),
  context_id UUID,
  attempt_kind TEXT NOT NULL CHECK (attempt_kind IN ('first', 'retry', 'revision')),
  revealed_before BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'started' CHECK (status IN ('started', 'submitted', 'abandoned')),
  response JSONB CHECK (response IS NULL OR octet_length(response::text) <= 16384),
  score NUMERIC(7,3) CHECK (score IS NULL OR score >= 0),
  max_score NUMERIC(7,3) CHECK (max_score IS NULL OR max_score > 0),
  is_correct BOOLEAN,
  verification TEXT CHECK (verification IN ('server', 'browser', 'manual')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  submitted_at TIMESTAMPTZ,
  CONSTRAINT learning_attempts_version_fkey FOREIGN KEY (activity_version_id, activity_id)
    REFERENCES learning_activity_versions (id, activity_id) ON DELETE RESTRICT,
  CONSTRAINT learning_attempts_submitted_state CHECK (
    (status = 'submitted') = (submitted_at IS NOT NULL AND verification IS NOT NULL AND is_correct IS NOT NULL
      AND score IS NOT NULL AND max_score IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS learning_attempts_one_open ON learning_attempts
  (user_id, activity_id, context_type, COALESCE(context_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE status = 'started';
CREATE INDEX IF NOT EXISTS idx_learning_attempts_user_activity ON learning_attempts (user_id, activity_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_learning_attempts_activity ON learning_attempts (activity_id, submitted_at);

-- A started attempt may be submitted or abandoned once; identity columns never change; a closed attempt never changes.
CREATE OR REPLACE FUNCTION learning_attempts_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'started' THEN
    RAISE EXCEPTION 'closed learning attempts are immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.user_id <> OLD.user_id OR NEW.activity_id <> OLD.activity_id OR NEW.activity_version_id <> OLD.activity_version_id
     OR NEW.context_type <> OLD.context_type OR NEW.context_id IS DISTINCT FROM OLD.context_id
     OR NEW.attempt_kind <> OLD.attempt_kind OR NEW.revealed_before <> OLD.revealed_before OR NEW.started_at <> OLD.started_at THEN
    RAISE EXCEPTION 'learning attempt identity is immutable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'learning_attempts_guard') THEN
    CREATE TRIGGER learning_attempts_guard BEFORE UPDATE ON learning_attempts
      FOR EACH ROW EXECUTE FUNCTION learning_attempts_guard();
  END IF;
END $$;

-- ── Verified learning events: reward eligibility, one per student per dedupe key ──────────────────────────────
CREATE TABLE IF NOT EXISTS learning_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (event_type IN ('activity.solved', 'activity.practiced', 'lesson.completed', 'quiz.passed',
    'challenge.completed', 'weekly.completed', 'chapter.completed', 'roadmap.completed', 'project.approved')),
  source_type TEXT NOT NULL CHECK (source_type ~ '^[a-z][a-z0-9_]{1,40}$'),
  source_id TEXT NOT NULL CHECK (char_length(source_id) BETWEEN 1 AND 100),
  dedupe_key TEXT NOT NULL CHECK (char_length(dedupe_key) BETWEEN 3 AND 200),
  verification TEXT NOT NULL CHECK (verification IN ('server', 'browser', 'manual')),
  attempt_id UUID REFERENCES learning_attempts(id) ON DELETE CASCADE,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object' AND octet_length(metadata::text) <= 2048),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT learning_events_dedupe_key UNIQUE (user_id, dedupe_key)
);
CREATE INDEX IF NOT EXISTS idx_learning_events_user ON learning_events (user_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_learning_events_type ON learning_events (event_type, occurred_at);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'learning_events_immutable') THEN
    CREATE TRIGGER learning_events_immutable BEFORE UPDATE ON learning_events
      FOR EACH ROW EXECUTE FUNCTION learning_refuse_update();
  END IF;
END $$;
