# Sivan on Base

[Sivan overview](../../../README.md) · [All ecosystems](../README.md) · [Evidence](EVIDENCE.md)

## Integration

Shared EVM adapter with Base provider and RPC configuration.

Registry identifier: `base`. See the [adapter registry](../../../src/wallets/chain-adapter-registry.ts).

## Implementation status

- ✅ Registration and source paths inspected at public commit `5d7e521`.
- 🟨 Runtime availability depends on provider, asset configuration and operational controls.
- ⬜ No new tests or live end-to-end verification performed in this documentation review.

Verify Base token contracts, network mode, fees and provider corridors. Shared EVM addresses do not imply shared balances.

## Developers and agents

Start with the [API documentation](../../api.md), then confirm current capabilities
for the exact network and asset. Wallet transfers, cross-chain transfers, buying,
selling and utilities are separate capabilities. Support for one does not establish
the others. Agent intent is not proof of customer authorization or settlement.

## Next verification milestone

Document one exact asset/network journey, authorization, fees, confirmed outcome
and duplicate/recovery tests. Attach dated sanitized evidence before claiming
complete customer availability. Do not provision accounts or initiate payments
against production to evaluate this repository.
