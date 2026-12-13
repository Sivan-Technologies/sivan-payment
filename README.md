# Sivan - multichain payment infrastructure

Sivan connects stablecoin payment workflows, developer and agent interfaces,
and local payment services. This public repository contains earlier platform
implementation and selected engineering examples - not a complete mirror of the
private production infrastructure. Capabilities differ by ecosystem.

[Website](https://sivantech.online) · [Product](https://app.sivantech.online) ·
[Developer docs](https://docs.sivantech.online) ·
[Partner portal](https://partners.sivantech.online)

## Choose an ecosystem

| Ecosystem | Focus | Evidence boundary |
| --- | --- | --- |
| [Celo](docs/ecosystems/celo/README.md) | cNGN/local payment routing, Textile FX, agent verification and x402 | Public implementation and recorded mainnet references; not newly verified in this documentation review |
| [Starknet](docs/ecosystems/starknet/README.md) | Human-authorized USDC workflows, cross-chain integration and submission safety | Selected safety example with passing isolated CI; complete production customer/ramp journey remains unproven |
| [Solana](docs/ecosystems/solana/README.md) | Dedicated adapter, RPC access and SPL transfer construction. | Source implementation inspected; live route verification outstanding |
| [Base](docs/ecosystems/base/README.md) | Shared EVM adapter with Base provider and RPC configuration. | Source implementation inspected; live route verification outstanding |
| [Ethereum](docs/ecosystems/ethereum/README.md) | Shared EVM adapter with Ethereum provider and RPC configuration. | Source implementation inspected; live route verification outstanding |
| [BNB Smart Chain](docs/ecosystems/bnb/README.md) | BNB Smart Chain registration through the shared EVM adapter. | Source implementation inspected; live route verification outstanding |
| [Arbitrum](docs/ecosystems/arbitrum/README.md) | Arbitrum registration with shared EVM adapter, provider and RPC paths. | Source implementation inspected; live route verification outstanding |
| [Arc](docs/ecosystems/arc/README.md) | Arc registration with shared EVM adapter, provider and RPC paths. | Source implementation inspected; live route verification outstanding |
| [Stellar](docs/ecosystems/stellar/README.md) | Dedicated adapter, balance reads, account/trustline helpers and fee-bump implementation. | Source implementation inspected; live route verification outstanding |

Celo evidence does not establish Starknet readiness. Testnet and simulated
activity are not customer volume. Historical demonstrations are not uptime,
settlement-speed or current-availability guarantees.

## For developers and reviewers

Browse the [documentation index](docs/README.md) for architecture, API references,
historical operations, roadmap documents and ecosystem evidence.

Start with the relevant ecosystem overview and evidence page.
[Run the standalone safety example](examples/starknet-cctp-safety/README.md)
without private backend access or production credentials.

Production endpoints and operational scripts are not a sandbox. Do not provision
accounts or initiate payments to evaluate this repository. Preparing an agent
intent is distinct from authorizing its execution. The proposed Starknet journey
requires customer-bound approval; this does not assert that every legacy agent
interface implements that same model.

The public EC2 and Cloudflare deployment workflows were removed in `2e54fbc`.
No production deployment is performed by the remaining showcase workflow.

## Ecosystem development

Sivan is a multichain payment infrastructure project built on shared core services.
Each ecosystem has dedicated documentation covering its integration,
implementation status, supporting evidence and next verification milestones.

Explore the [ecosystem directory](docs/ecosystems/README.md).
Network registration does not mean every asset, ramp corridor or cross-chain
route is available. BNB and BSC refer to the same registry integration.

## Historical Celo submission

The [original detailed Celo submission](https://github.com/Sivan-Technologies/sivan-payment/blob/2e54fbc7468d3ff2f215d83df8ed1d7d5c901e84/README.md)
remains preserved at a fixed commit. Its historical claims about availability,
custody, fees, timing and security are not blanket current guarantees.
Personal and operational details were not recopied into the ecosystem summaries.
Linking the history does not remove or remediate existing public exposure.

## Licensing status

The prior README stated “MIT License. Copyright (c) 2026 Sivan Technologies.”
No corresponding root license file was found in the inspected publication.
Owner review remains required. This reorganization grants no new license and
does not claim to revoke prior rights. Do not infer that private infrastructure
is covered by public repository statements.

## Architecture at a glance

Conceptual product layout. Individual channel and network journeys have different
implementation status; this is not a claim of end-to-end parity.

```mermaid
flowchart LR
  A["Frontend, WhatsApp, Telegram and developer or agent API"] --> B["Authentication and authorization boundary"]
  B --> C["Payment orchestration"]
  C --> D["Network adapters and selected providers"]
  D -.-> E["Confirmation and reconciliation"]
  E -.-> F["Ledger, status and receipts"]
```

Dotted arrows require route-specific settlement and recovery verification.
See the [payment lifecycle](docs/architecture/PAYMENT-LIFECYCLE.md),
[shared EVM adapter](docs/architecture/EVM-ADAPTER-FLOW.md) and
[cross-chain model](docs/architecture/CROSS-CHAIN-FLOW.md).
