# Arc — source evidence

Baseline: public `sivan-payment/main`, commit `5d7e521`.
This is a source inventory, not live verification or a security audit.

## Implementation references

- [chain-adapter-registry.ts](../../../src/wallets/chain-adapter-registry.ts)
- [evm/evm-rpc.ts](../../../src/wallets/evm/evm-rpc.ts)
- [provider/privy-wallet.provider.ts](../../../src/wallets/provider/privy-wallet.provider.ts)

## What this establishes

Arc registration with shared EVM adapter, provider and RPC paths. The registry recognizes `arc`.
Source presence does not prove that a deployment or selected provider enables
every operation.

## Verification boundaries

Historical source network IDs, endpoints and mainnet/testnet labels are not independently verified here. Configuration and comments are not evidence of current network launch status or live availability.

No new transaction hashes, customer volume or test-pass claims are supplied.
Celo evidence and the isolated Starknet showcase are not Arc end-to-end
proof. CCTP eligibility and ramp corridors require per-route and per-asset
verification; they are not inferred from wallet adapter support.

[Back to Arc](README.md)
