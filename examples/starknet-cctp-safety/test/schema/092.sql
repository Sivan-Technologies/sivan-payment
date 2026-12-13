-- No automatic retry of dispatching attempts: a crash may occur after acceptance.
CREATE TABLE IF NOT EXISTS payments_starknet_submissions (
  id TEXT PRIMARY KEY,
  intent_digest TEXT NOT NULL,
  chain_id TEXT NOT NULL CHECK (chain_id IN ('SN_MAIN','SN_SEPOLIA')),
  sender TEXT NOT NULL,
  message_hash TEXT NOT NULL,
  execution_nonce TEXT NOT NULL,
  execute_before BIGINT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('dispatching','submitted','unknown')),
  transaction_hash TEXT,
  tracking_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(chain_id, sender, execution_nonce)
);
