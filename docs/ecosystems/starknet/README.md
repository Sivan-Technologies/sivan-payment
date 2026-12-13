# Sivan on Starknet

[Sivan overview](../../../README.md) · [Starknet evidence](EVIDENCE.md) ·
[Celo](../celo/README.md)

Reviewed: 13 December 2026.

## Focus

Sivan is extending its payment infrastructure with human-authorized Starknet USDC
workflows for developers and agents. Cross-chain routing, bounded gas approval
and submission recovery are engineering priorities. Celo payment/utility evidence
does not establish a completed Starknet-to-bank or utility journey.

## What reviewers can inspect

| Scope | Current evidence |
| --- | --- |
| [Public safety example](../../../examples/starknet-cctp-safety/README.md) | Typed-data validation, submission journal and record-before-submit helper; standalone build/tests passed |
| Broader implementation | Source review at `aa9a5c0` identified Starknet source/destination support and Privy/AVNU execution; the public example is not that full service |
| Sepolia demonstrations | Recorded in implementation documents, not independently reverified for this packet |
| Complete customer API/channel journey and bank payouts | Not established end to end by this evidence |

The example's caller must provide authenticated customer-bound approval. Its
validator is not an authentication, KYC or complete authorization system.
Private implementation review requires owner approval.

## Proposed funding scope

Current proposal: **$10,000 equivalent over three months**, not an awarded grant.

1. Reliable enabled-path execution and recovery, including duplicate/restart and
   independent-process database tests.
2. One developer journey with total-debit review, explicit authorization,
   status, receipt and a runnable integration example.
3. Targeted security review, remediation and a readiness-gated controlled pilot.

Funding supports engineering, infrastructure, targeted review, documentation and
pilot operations. This is not a promise of every chain/channel, a comprehensive
audit or unrestricted autonomous payments. Combined bank/utility settlement is
not an unconditional deliverable. Do not double-charge shared costs across grants.

## Review safely

Follow the standalone example instructions. No private backend or production
credentials are required. Do not run deployment, funding or live signing scripts.

## Architectural flow

Solid arrows show inspected source routing, not verified live success. Dotted
arrows mark surrounding confirmation or integration boundaries requiring evidence.

```mermaid
flowchart TD
  A["Public StarknetAdapter"] --> B["Resolve existing wallet and selected provider"]
  B --> C["provider.createTransfer"]
  C --> D["Hash or provider identifier returned"]
  D -.-> E["Confirm Starknet receipt and reconcile"]
  E -.-> F["Customer status and receipt"]
  S["Separate isolated safety showcase"] -.-> E
```

The executable transfer method delegates to the provider despite older comments describing a refusal. Do not treat those comments as the current method behavior. Signing helpers and paymaster code exist, but this adapter diagram does not certify their complete wiring. The isolated showcase is not automatically wired into this public execution path.

[Shared payment lifecycle](../../architecture/PAYMENT-LIFECYCLE.md) ·
[Cross-chain boundaries](../../architecture/CROSS-CHAIN-FLOW.md)
