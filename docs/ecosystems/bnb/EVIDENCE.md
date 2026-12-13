# BNB Smart Chain — source evidence

Baseline: public `sivan-payment/main`, commit `5d7e521`.
This is a source inventory, not live verification or a security audit.

## Implementation references

- [chain-family.ts](../../../src/wallets/chain-family.ts)
- [evm/EvmAdapter.ts](../../../src/wallets/evm/EvmAdapter.ts)
- [provider/privy-wallet.provider.ts](../../../src/wallets/provider/privy-wallet.provider.ts)

## What this establishes

BNB Smart Chain registration through the shared EVM adapter. The registry recognizes `bsc (alias: bnb)`.
Source presence does not prove that a deployment or selected provider enables
every operation.

## Verification boundaries

Verify exact token contracts and provider corridors. A USDC label does not establish native Circle USDC or CCTP eligibility. bnb is an alias, not another chain.

No new transaction hashes, customer volume or test-pass claims are supplied.
Celo evidence and the isolated Starknet showcase are not BNB Smart Chain end-to-end
proof. CCTP eligibility and ramp corridors require per-route and per-asset
verification; they are not inferred from wallet adapter support.

[Back to BNB Smart Chain](README.md)
