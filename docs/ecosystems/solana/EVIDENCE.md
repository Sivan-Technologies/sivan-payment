# Solana — source evidence

Baseline: public `sivan-payment/main`, commit `5d7e521`.
This is a source inventory, not live verification or a security audit.

## Implementation references

- [solana/SolanaAdapter.ts](../../../src/wallets/solana/SolanaAdapter.ts)
- [solana/solana-rpc.ts](../../../src/wallets/solana/solana-rpc.ts)
- [solana/spl-transfer.ts](../../../src/wallets/solana/spl-transfer.ts)

## What this establishes

Dedicated adapter, RPC access and SPL transfer construction. The registry recognizes `solana`.
Source presence does not prove that a deployment or selected provider enables
every operation.

## Verification boundaries

Verify token mints, token-account handling and confirmed settlement; submission is not completion.

No new transaction hashes, customer volume or test-pass claims are supplied.
Celo evidence and the isolated Starknet showcase are not Solana end-to-end
proof. CCTP eligibility and ramp corridors require per-route and per-asset
verification; they are not inferred from wallet adapter support.

[Back to Solana](README.md)
