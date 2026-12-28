-- Approved by the owner on 2026-12-28.
-- One row per monthly access and reminder step (services/offer-reminders.js), so a student never gets the same reminder twice.
-- Additive and repeatable: no existing row is read or changed.
CREATE TABLE IF NOT EXISTS offer_renewal_reminders (
  grant_id UUID NOT NULL REFERENCES offer_access_grants(id) ON DELETE CASCADE,
  stage TEXT NOT NULL CHECK (stage IN ('soon','ended','last_day')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  emailed_at TIMESTAMPTZ,
  PRIMARY KEY (grant_id, stage)
);
