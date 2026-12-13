# Payment lifecycle

This is the review model for a complete payment journey, not a claim that every
public route implements every stage. Solid arrows describe the intended sequence;
dotted arrows mark recovery or integration work requiring route-specific evidence.

```mermaid
flowchart TD
  A["Request: channel or developer API"] --> B["Authenticate caller and check ownership"]
  B --> C["Check asset, network and provider capability"]
  C --> D["Quote: recipient, fees, total debit and expiry"]
  D --> E["Customer or permitted policy authorization"]
  E --> F["Persist intent and idempotency key"]
  F --> G["Select adapter and submit"]
  G --> H{"Authoritative outcome?"}
  H -->|Confirmed| I["Apply ledger outcome once"]
  I --> J["Status and final receipt"]
  H -->|Pending or unknown| K["Reconciliation required"]
  K -.-> H
  H -->|Definitive failure| L["Failure handling and applicable refund policy"]
  J -.-> M["Retry notification without repeating payment"]
```

## Source and verification boundaries

The [adapter registry](../../src/wallets/chain-adapter-registry.ts) selects network
adapters. The [wallet provider interface](../../src/wallets/provider/wallet-provider.ts)
defines provider operations. The [isolated safety example](../../examples/starknet-cctp-safety/README.md)
demonstrates selected submission safeguards, not this complete lifecycle.

A provider ID or transaction hash does not prove settlement. Bank payout needs
separate bank/provider confirmation. Receipt delivery failure must not trigger a
second payment. Refunds require an authoritative outcome and the applicable policy.

This diagram is a target integration contract. Customer-channel parity, authorization,
durable execution and reconciliation must be verified for each deployed route.

[Documentation index](../README.md)
