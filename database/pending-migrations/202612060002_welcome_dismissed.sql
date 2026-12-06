-- HELD — proposal only, needs the owner's approval before it moves to database/migrations/. Not used by any code yet.
-- « Bienvenue » welcome sheet (services/student-welcome.js): remember per ACCOUNT that a student closed it, so it
-- does not come back on another phone or browser before they open a first lesson. Today: lesson_progress ends it on
-- every device; closing it is remembered only per browser (localStorage).
-- Additive and nullable: no existing row changes, no default rewrite, safe to deploy before the code that uses it.
ALTER TABLE users ADD COLUMN IF NOT EXISTS welcome_dismissed_at TIMESTAMPTZ;
