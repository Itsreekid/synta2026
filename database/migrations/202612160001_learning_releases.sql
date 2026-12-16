-- Local only. Requires learning core. Never cascade a programme removal into a public release.
CREATE TABLE IF NOT EXISTS learning_releases (
  activity_id uuid NOT NULL REFERENCES learning_activities(id) ON DELETE RESTRICT,
  programme_id uuid NOT NULL REFERENCES learning_programmes(id) ON DELETE RESTRICT,
  class text NOT NULL CHECK (class IN ('1ere','2eme','3eme','bac')),
  branch text NOT NULL DEFAULT '',
  competency_id uuid REFERENCES learning_competencies(id) ON DELETE SET NULL,
  batch_id uuid NOT NULL,
  release_at timestamptz NOT NULL,
  state text NOT NULL DEFAULT 'scheduled' CHECK (state IN ('scheduled','paused','cancelled')),
  mode text NOT NULL CHECK (mode IN ('immediate','date','progressive')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  PRIMARY KEY(activity_id,programme_id,class,branch)
);
CREATE INDEX IF NOT EXISTS learning_releases_batch ON learning_releases(batch_id,release_at);
