-- Old rows remain NULL and cannot use automatic tracking-ID lookup until reviewed.
ALTER TABLE payments_starknet_submissions
  ADD COLUMN IF NOT EXISTS paymaster_endpoint_digest TEXT;
