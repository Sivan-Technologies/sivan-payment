# Sivan on Stellar

[Sivan overview](../../../README.md) · [All ecosystems](../README.md) · [Evidence](EVIDENCE.md)

## Integration

Dedicated adapter, balance reads, account/trustline helpers and fee-bump implementation.

Registry identifier: `stellar`. See the [adapter registry](../../../src/wallets/chain-adapter-registry.ts).

## Implementation status

- ✅ Registration and source paths inspected at public commit `5d7e521`.
- 🟨 Runtime availability depends on provider, asset configuration and operational controls.
- ⬜ No new tests or live end-to-end verification performed in this documentation review.

Verify asset issuers, trustlines, account activation, signing/custody behavior and confirmed outcomes. The selected provider must support Stellar; registry presence alone is insufficient.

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
  A["StellarAdapter"] --> B["Resolve stored wallet"]
  B --> C["Missing wallet: address and account or trustline helper"]
  B --> D["Selected provider createTransfer"]
  C --> D
  D --> E["Provider-specific signing and submission"]
  E --> F["Hash or provider identifier returned"]
  F -.-> G["Confirm outcome before ledger and receipt"]
```

Account/trustline setup can run asynchronously. Do not assume success from an address or stored flag. Inspect the selected provider and confirmed chain outcome.

[Shared payment lifecycle](../../architecture/PAYMENT-LIFECYCLE.md) ·
[Cross-chain boundaries](../../architecture/CROSS-CHAIN-FLOW.md)
