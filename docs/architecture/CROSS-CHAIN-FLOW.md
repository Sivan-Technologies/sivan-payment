# Cross-chain transfer and CCTP boundaries

This is a proposed integration and recovery model. The public safety example is
not a complete CCTP service. No production route matrix is established here.

```mermaid
flowchart TD
  A["Requested source, destination and asset"] -.-> B{"Route and native asset supported?"}
  B -.->|No| X["Reject route; do not fund"]
  B -.->|Yes| C["Review fees and authorize"]
  C -.-> D["Persist intent and submission evidence"]
  D -.-> E["Source burn and source confirmation"]
  E -.-> F["Fetch attestation and match message to intent"]
  F -.-> G["Claim mint attempt durably"]
  G -.-> H["Submit destination mint"]
  H -.-> I{"Destination settlement confirmed?"}
  I -.->|Yes| J["Complete transfer and issue receipt"]
  I -.->|Unknown| K["Reconcile saved hash or tracking evidence"]
  K -.-> I
```

Dotted arrows denote the integration model, not verified public execution.
Match source, destination, recipient and amount before advancing. An uncertain
submission is not permission to burn or mint again.

## Route status

The nine [wallet ecosystems](../ecosystems/README.md) are not a CCTP route list.
For every proposed pair, record protocol support, token identity, deployed adapter,
authorization, fees, confirmation evidence and recovery results before enabling it.
No pair is certified for production by this document.

## Public evidence

The [standalone example](../../examples/starknet-cctp-safety/README.md) includes
typed-data/receipt safety checks, a submission journal and a record-before-submit
helper. These components do not demonstrate a completed cross-chain customer flow.

If both transaction hash and tracking evidence are missing, automatic recovery
must not be assumed. Hold the outcome for investigation rather than resubmitting.
A subsequent bank payout is a separate capability requiring its own quote,
authorization and settlement evidence.

[Payment lifecycle](PAYMENT-LIFECYCLE.md)
