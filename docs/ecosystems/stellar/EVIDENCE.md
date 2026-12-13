# Stellar - source evidence

Baseline: public `sivan-payment/main`, commit `5d7e521`.
This is a source inventory, not live verification or a security audit.

## Implementation references

- [stellar/StellarAdapter.ts](../../../src/wallets/stellar/StellarAdapter.ts)
- [stellar/stellar-rpc.ts](../../../src/wallets/stellar/stellar-rpc.ts)
- [stellar/trustline.ts](../../../src/wallets/stellar/trustline.ts)
- [stellar/fee-bump.ts](../../../src/wallets/stellar/fee-bump.ts)

## What this establishes

Dedicated adapter, balance reads, account/trustline helpers and fee-bump implementation. The registry recognizes `stellar`.
Source presence does not prove that a deployment or selected provider enables
every operation.

## Verification boundaries

Verify asset issuers, trustlines, account activation, signing/custody behavior and confirmed outcomes. The selected provider must support Stellar; registry presence alone is insufficient.

No new transaction hashes, customer volume or test-pass claims are supplied.
Celo evidence and the isolated Starknet showcase are not Stellar end-to-end
proof. CCTP eligibility and ramp corridors require per-route and per-asset
verification; they are not inferred from wallet adapter support.

[Back to Stellar](README.md)
