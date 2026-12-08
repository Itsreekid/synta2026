-- Learning engine — Phase 3C v1 (2026-12-08): « Défis de code » in Code Pratique.
-- Design: docs/LEARNING_ENGINE_PHASE3C_FEASIBILITY.md, report docs/LEARNING_ENGINE_PHASE3C_REPORT.md.
-- HELD for owner approval in database/pending-migrations/. Never edit this file once it is promoted.
--
-- One change only: learning_activities.type accepts 'code_challenge'. No table, column, row or other constraint is
-- touched. Challenge attempts reuse learning_attempts (verification = 'browser', already allowed) and never create a
-- learning event or XP (services/learning/practice.js). Until this runs, the Studio and the importer refuse the type
-- with a clear message and nothing else changes.
-- Rollback: delete or archive every code_challenge activity, then restore the previous list (same statement without
-- 'code_challenge').

DO $$
DECLARE
  constraint_name TEXT;
BEGIN
  IF to_regclass('learning_activities') IS NULL THEN
    RAISE EXCEPTION 'learning_code_challenge requires the learning core (migration 202612060003_learning_core.sql)';
  END IF;
  -- The type CHECK was declared inline in 202612060003 (unnamed): find it by its definition, not by a guessed name.
  FOR constraint_name IN
    SELECT c.conname FROM pg_constraint c
    WHERE c.conrelid = 'learning_activities'::regclass AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) LIKE '%type%single_choice%'
  LOOP
    EXECUTE format('ALTER TABLE learning_activities DROP CONSTRAINT %I', constraint_name);
  END LOOP;
END $$;

ALTER TABLE learning_activities ADD CONSTRAINT learning_activities_type_check CHECK (type IN (
  'single_choice', 'multi_choice', 'true_false', 'ordering', 'reorder_instructions',
  'matching', 'fill_code', 'predict_output', 'find_error', 'code_challenge'));
