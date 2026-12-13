# Sivan on Solana

[Sivan overview](../../../README.md) · [All ecosystems](../README.md) · [Evidence](EVIDENCE.md)

## Integration

Dedicated adapter, RPC access and SPL transfer construction.

Registry identifier: `solana`. See the [adapter registry](../../../src/wallets/chain-adapter-registry.ts).

## Implementation status

- ✅ Registration and source paths inspected at public commit `5d7e521`.
- 🟨 Runtime availability depends on provider, asset configuration and operational controls.
- ⬜ No new tests or live end-to-end verification performed in this documentation review.

Verify token mints, token-account handling and confirmed settlement; submission is not completion.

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

## Architectural flow

Solid arrows show inspected source routing, not verified live success. Dotted
arrows mark surrounding confirmation or integration boundaries requiring evidence.

```mermaid
flowchart TD
  A["SolanaAdapter"] --> B["Resolve provider and stored wallet"]
  B --> C["Missing wallet may be provisioned"]
  B --> D["provider.createTransfer"]
  C --> D
  D --> E["Provider signing and Solana submission"]
  E --> F["Hash or provider identifier returned"]
  F -.-> G["Confirm settlement before final receipt"]
```

The adapter delegates execution to the selected provider. SPL helpers are available in the source; their presence does not prove every provider uses the same execution path.

[Shared payment lifecycle](../../architecture/PAYMENT-LIFECYCLE.md) ·
[Cross-chain boundaries](../../architecture/CROSS-CHAIN-FLOW.md)
