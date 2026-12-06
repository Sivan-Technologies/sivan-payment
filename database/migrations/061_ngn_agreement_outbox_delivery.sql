ALTER TABLE ngn_agreement_outbox ADD COLUMN IF NOT EXISTS sequence bigserial;
ALTER TABLE ngn_agreement_outbox ADD COLUMN IF NOT EXISTS lease_token text;
ALTER TABLE ngn_agreement_outbox ADD COLUMN IF NOT EXISTS lease_until timestamptz;
ALTER TABLE ngn_agreement_outbox ADD COLUMN IF NOT EXISTS next_attempt_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE ngn_agreement_outbox ADD COLUMN IF NOT EXISTS last_error_code text;
CREATE UNIQUE INDEX IF NOT EXISTS ngn_agreement_outbox_sequence ON ngn_agreement_outbox(sequence);
CREATE INDEX IF NOT EXISTS ngn_agreement_outbox_due ON ngn_agreement_outbox(next_attempt_at)
  WHERE delivered_at IS NULL;
