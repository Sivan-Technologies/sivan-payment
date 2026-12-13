# Base - source evidence

Baseline: public `sivan-payment/main`, commit `5d7e521`.
This is a source inventory, not live verification or a security audit.

## Implementation references

- [evm/EvmAdapter.ts](../../../src/wallets/evm/EvmAdapter.ts)
- [evm/evm-rpc.ts](../../../src/wallets/evm/evm-rpc.ts)
- [provider/privy-wallet.provider.ts](../../../src/wallets/provider/privy-wallet.provider.ts)

## What this establishes

Shared EVM adapter with Base provider and RPC configuration. The registry recognizes `base`.
Source presence does not prove that a deployment or selected provider enables
every operation.

## Verification boundaries

Verify Base token contracts, network mode, fees and provider corridors. Shared EVM addresses do not imply shared balances.

No new transaction hashes, customer volume or test-pass claims are supplied.
Celo evidence and the isolated Starknet showcase are not Base end-to-end
proof. CCTP eligibility and ramp corridors require per-route and per-asset
verification; they are not inferred from wallet adapter support.

[Back to Base](README.md)
