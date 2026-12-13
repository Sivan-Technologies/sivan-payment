# Arbitrum — source evidence

Baseline: public `sivan-payment/main`, commit `5d7e521`.
This is a source inventory, not live verification or a security audit.

## Implementation references

- [chain-adapter-registry.ts](../../../src/wallets/chain-adapter-registry.ts)
- [evm/evm-rpc.ts](../../../src/wallets/evm/evm-rpc.ts)
- [provider/privy-wallet.provider.ts](../../../src/wallets/provider/privy-wallet.provider.ts)

## What this establishes

Arbitrum registration with shared EVM adapter, provider and RPC paths. The registry recognizes `arbitrum`.
Source presence does not prove that a deployment or selected provider enables
every operation.

## Verification boundaries

Verify network mode, tokens, fees and provider compatibility. This inventory does not establish a hackathon deliverable or completed Arbitrum-to-bank journey.

No new transaction hashes, customer volume or test-pass claims are supplied.
Celo evidence and the isolated Starknet showcase are not Arbitrum end-to-end
proof. CCTP eligibility and ramp corridors require per-route and per-asset
verification; they are not inferred from wallet adapter support.

[Back to Arbitrum](README.md)
