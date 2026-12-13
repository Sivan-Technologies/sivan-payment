# Sivan on Celo

[Sivan overview](../../../README.md) · [Celo evidence](EVIDENCE.md) ·
[Starknet](../starknet/README.md)

Reviewed: 13 December 2026. Documentation review, not new live verification.

## Focus and implementation

Celo work connects stablecoin/cNGN workflows, local settlement adapters and
developer/agent interfaces. The earlier submission describes Textile FX,
gas sponsorship, Self Agent ID gating and native x402 settlement.

| Area | Public source |
| --- | --- |
| Cashout interfaces | [Routes](../../../src/offramp/api/celo-cashout.routes.ts) |
| cNGN orchestration | [Service](../../../src/offramp/service/cngn-treasury-bridge.service.ts) |
| Agent verification | [Verifier](../../../src/security/self-agent-verifier.service.ts) |
| x402 integration | [Facilitator](../../../src/security/x402-facilitator.service.ts) |
| Transaction attribution | [Builder](../../../src/wallets/celo/celo-tx-builder.ts) |

Source presence does not prove a route is enabled, audited or universally
successful. Evaluate fees, custody and execution permissions for the actual path.
Do not execute live scripts or supply production credentials as a review step.

## Celo grant focus

Use Celo-specific evidence and milestones. Potential work includes corridor
reliability, developer integration, sponsorship operations and measurable adoption.
This is not an approved budget or funded commitment. Verify and date metrics.
Shared infrastructure costs must not also be billed to a Starknet grant.

The [historical submission](https://github.com/Sivan-Technologies/sivan-payment/blob/2e54fbc7468d3ff2f215d83df8ed1d7d5c901e84/README.md)
preserves the full hackathon narrative. The evidence index avoids repeating
participant contact details and internal payment references.

## Architectural flow

Solid arrows show inspected source routing, not verified live success. Dotted
arrows mark surrounding confirmation or integration boundaries requiring evidence.

```mermaid
flowchart TD
  A["Celo wallet transfer"] --> B["CeloAdapter: resolve fee currency"]
  B --> C["Selected provider signing and submission"]
  C --> D["Hash or provider identifier"]
  Q["Separate cashout request with provider quote and funding hash"] --> R["Agent gate and Celo receipt checks"]
  R --> P["Provider redemption request"]
  P -.-> S["Confirm bank outcome separately"]
  D -.-> T["Confirm wallet transfer outcome"]
```

Wallet transfers and bank cashout are separate entry points. See the [cashout routes](../../../src/offramp/api/celo-cashout.routes.ts) and [Celo adapter](../../../src/wallets/celo/CeloAdapter.ts). A successful chain receipt or accepted redemption request alone is not bank settlement.

[Shared payment lifecycle](../../architecture/PAYMENT-LIFECYCLE.md) ·
[Cross-chain boundaries](../../architecture/CROSS-CHAIN-FLOW.md)
