-- Legacy campaigns retain their original policy. No data backfill.
ALTER TABLE free_sessions ADD COLUMN target_groups JSONB
  CONSTRAINT free_campaign_groups_valid CHECK (
    target_groups IS NULL OR (
      jsonb_typeof(target_groups) = 'array'
      AND jsonb_array_length(target_groups) BETWEEN 2 AND 5
      AND target_class IS NOT NULL
      AND (target_groups->0->>'class') IS NOT DISTINCT FROM target_class
    )
  );
