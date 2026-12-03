-- Personalized course catalogue (2026-12-03): who a course is for, its academic subject and its training categories.
-- HELD for owner approval. Additive only: no existing row is changed, deleted or classified.
-- Every existing course stays unclassified (courses.audience_type IS NULL) and keeps today's visibility rules
-- until an admin sets its « Public cible ». Course, chapter, lesson, quiz, offer, enrollment and progress rows are untouched.
--
-- Rollback (only while no admin has classified a course):
--   DROP TABLE course_subject_levels; DROP TABLE course_audiences; DROP TABLE course_category_links; DROP TABLE course_categories;
--   ALTER TABLE courses DROP COLUMN audience_type;

-- Academic subjects (Algorithmique, STI…) and general-training categories (Marketing, UI/UX…), managed by admins.
CREATE TABLE IF NOT EXISTS course_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind TEXT NOT NULL CHECK (kind IN ('subject', 'training')),
  label TEXT NOT NULL CHECK (label = btrim(label) AND char_length(label) BETWEEN 1 AND 60),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Target of the composite foreign key below: a link can only point to a category of its own kind.
  CONSTRAINT course_categories_id_kind_key UNIQUE (id, kind)
);
CREATE UNIQUE INDEX IF NOT EXISTS course_categories_kind_label_key ON course_categories (kind, lower(label));

-- NULL = not classified yet (admin review). 'academic' = school course for given levels; 'general' = open training.
ALTER TABLE courses ADD COLUMN IF NOT EXISTS audience_type TEXT;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'courses_audience_type_check') THEN
    ALTER TABLE courses ADD CONSTRAINT courses_audience_type_check CHECK (audience_type IN ('academic', 'general'));
  END IF;
END $$;

-- A course's academic subject (at most one, kind 'subject') or training categories (several, kind 'training').
CREATE TABLE IF NOT EXISTS course_category_links (
  course_id UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  category_id UUID NOT NULL,
  kind TEXT NOT NULL,
  PRIMARY KEY (course_id, category_id),
  -- RESTRICT: a category still used by a course cannot be deleted.
  CONSTRAINT course_category_links_category_fkey FOREIGN KEY (category_id, kind)
    REFERENCES course_categories (id, kind) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX IF NOT EXISTS course_category_links_one_subject ON course_category_links (course_id) WHERE kind = 'subject';
CREATE INDEX IF NOT EXISTS idx_course_category_links_category ON course_category_links (category_id);

-- Academic levels an 'academic' course targets. branch NULL = every section of that year (always the case for 1ère).
CREATE TABLE IF NOT EXISTS course_audiences (
  course_id UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  class TEXT NOT NULL CHECK (class IN ('1ere', '2eme', '3eme', 'bac')),
  branch TEXT CHECK (branch IN ('lettres', 'mathematiques', 'informatique', 'sciences', 'technique', 'economie')),
  CONSTRAINT course_audiences_first_year_all_sections CHECK (class <> '1ere' OR branch IS NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS course_audiences_unique ON course_audiences (course_id, class, COALESCE(branch, ''));
CREATE INDEX IF NOT EXISTS idx_course_audiences_level ON course_audiences (class, branch);

-- School levels a subject is taught in (admin « Matières » page), e.g. STI → Bac Informatique only.
-- No row = the subject is available for every level. A school course may only use a subject linked to all its levels.
CREATE TABLE IF NOT EXISTS course_subject_levels (
  category_id UUID NOT NULL,
  kind TEXT NOT NULL DEFAULT 'subject' CHECK (kind = 'subject'),
  class TEXT NOT NULL CHECK (class IN ('1ere', '2eme', '3eme', 'bac')),
  branch TEXT CHECK (branch IN ('lettres', 'mathematiques', 'informatique', 'sciences', 'technique', 'economie')),
  CONSTRAINT course_subject_levels_first_year_all_sections CHECK (class <> '1ere' OR branch IS NULL),
  -- Only subjects (not training categories) have levels; deleting a subject removes its level links.
  CONSTRAINT course_subject_levels_category_fkey FOREIGN KEY (category_id, kind)
    REFERENCES course_categories (id, kind) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS course_subject_levels_unique ON course_subject_levels (category_id, class, COALESCE(branch, ''));
