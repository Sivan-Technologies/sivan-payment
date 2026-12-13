# Sivan on BNB Smart Chain

[Sivan overview](../../../README.md) · [All ecosystems](../README.md) · [Evidence](EVIDENCE.md)

## Integration

BNB Smart Chain registration through the shared EVM adapter.

Registry identifier: `bsc (alias: bnb)`. See the [adapter registry](../../../src/wallets/chain-adapter-registry.ts).

## Implementation status

- ✅ Registration and source paths inspected at public commit `5d7e521`.
- 🟨 Runtime availability depends on provider, asset configuration and operational controls.
- ⬜ No new tests or live end-to-end verification performed in this documentation review.

Verify exact token contracts and provider corridors. A USDC label does not establish native Circle USDC or CCTP eligibility. bnb is an alias, not another chain.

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
  A["bnb: registry selection"] --> B["Shared EvmAdapter"]
  B --> C["Selected provider: signing and submission"]
  C --> D["Hash or provider identifier returned"]
  D -.-> E["Settlement, ledger and receipt: verify surrounding route"]
```

See the [shared EVM flow](../../architecture/EVM-ADAPTER-FLOW.md) for wallet lookup and provisioning behavior. Network-specific configuration and limitations are described above.

[Shared payment lifecycle](../../architecture/PAYMENT-LIFECYCLE.md) ·
[Cross-chain boundaries](../../architecture/CROSS-CHAIN-FLOW.md)
