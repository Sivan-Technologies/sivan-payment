# Sivan on Arbitrum

[Sivan overview](../../../README.md) · [All ecosystems](../README.md) · [Evidence](EVIDENCE.md)

## Integration

Arbitrum registration with shared EVM adapter, provider and RPC paths.

Registry identifier: `arbitrum`. See the [adapter registry](../../../src/wallets/chain-adapter-registry.ts).

## Implementation status

- ✅ Registration and source paths inspected at public commit `5d7e521`.
- 🟨 Runtime availability depends on provider, asset configuration and operational controls.
- ⬜ No new tests or live end-to-end verification performed in this documentation review.

Verify network mode, tokens, fees and provider compatibility. This inventory does not establish a hackathon deliverable or completed Arbitrum-to-bank journey.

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
