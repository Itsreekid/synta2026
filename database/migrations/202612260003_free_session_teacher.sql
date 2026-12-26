-- Approved by the owner on 2026-12-26.
-- Optional teacher of a free session (campaign): that teacher sees and hosts every date of it (services/teachers.js).
-- Additive and repeatable: existing free sessions keep no teacher until the admin picks one.
ALTER TABLE free_sessions ADD COLUMN IF NOT EXISTS teacher_id UUID REFERENCES users(id) ON DELETE SET NULL;
