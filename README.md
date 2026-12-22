# Sivan . Multichain Payment Infrastructure

Sivan Technologies (Sivan Payment Ai) is USDC and stablecoin-to-local-banking settlement infrastructure with Arc Mainnet as its primary USDC clearing hub, connecting Circle CCTP V2, Circle Paymaster v0.8 (EIP-7702), Circle Forwarding, developer APIs, and instant emerging-market payout rails.

This public repository is the public showcase, documentation, and verification hub. Active production backend infrastructure and banking integrations are maintained in a private repository for security and compliance; live mainnet transactions, public API docs, and the published TypeScript SDK are independently verifiable below.

[Website](https://www.sivantech.online) . [Product](https://app.sivantech.online) . [Developer Docs](https://docs.sivantech.online) . [API Console](https://docs.sivantech.online/console) . [TypeScript SDK (npm)](https://www.npmjs.com/package/@sivanai/sdk) . [Partner Portal](https://partners.sivantech.online)

## Live Mainnet Proof (December 2026)

1. Mainnet Base to Arc CCTP V2 + Circle Paymaster v0.8 (EIP-7702) + Circle Forwarding ($0 ETH, Dec 15, 2026)
   - Transfer ID: `cctptr_0db1d04a-8ae3-4071-9314-a2181b6c9301` (status: `completed`, forwardState: `COMPLETE`)
   - Base Mainnet Burn TX (Domain 6): https://basescan.org/tx/0x233181c0d5319279eff9177c61d151935e8494f38bc4bbcbcba6e799a875f679
   - Arc Mainnet Mint TX (Domain 26, Circle Forwarding auto-mint): https://arcscan.app/tx/0x27b503adda652ae6843721536b7a53b69f0a22130106c658b5986482ea75af68
   - Exact On-Chain Accounting: `1.000000 USDC` debited on Base (`$0 ETH`) -> `0.002500 USDC` (0.25%) protocol fee + `0.017197 USDC` Circle Forwarding fee -> `0.980303 USDC` net native USDC minted on Arc.
   - Video Walkthrough: https://youtu.be/OLQr8tJXjKg

2. Mainnet Arc USDC to Nigerian Utility Settlement (Dec 22, 2026)
   - Order ID: `cu_f87528e0` (`0.7758 USDC` on Arc settled into `NGN 1,050.00` MTN Airtime + `NGN 100.00` platform fee, delivered within 1 minute via WhatsApp Unified Everyday Bills).

3. Live Public Developer Surfaces (Updated Dec 22, 2026)
   - Live 7-Chain CCTP Routes Endpoint: https://api.sivantech.online/api/cctp/routes
   - Cross-Chain USDC (CCTP V2) Guide: https://docs.sivantech.online/cross-chain-usdc
   - Non-Custodial Partner Ramp API Guide: https://docs.sivantech.online/partner-ramp-api
   - Webhooks and Error Codes Reference: https://docs.sivantech.online/webhooks
   - Published TypeScript SDK: `npm install @sivanai/sdk` (https://www.npmjs.com/package/@sivanai/sdk, v0.1.0)
   - Registered On-Chain Agent Identity (ERC-8004): https://8004scan.io/agents/celo/9827

## Choose an ecosystem

| Ecosystem | Focus | Evidence boundary |
| --- | --- | --- |
| [Arc](docs/ecosystems/arc/README.md) | Primary USDC clearing hub (Domain 26), CCTP V2 Forwarding, Circle Paymaster v0.8, and Arc USDC utility settlement | Verified live on mainnet Dec 15, 2026 (Base -> Arc CCTP V2 burn/mint) and Dec 22, 2026 (Arc USDC -> MTN Airtime `cu_f87528e0`); Non-Custodial Partner APIs verified in full-stack PostgreSQL sandbox E2E (live partner switches OFF pending controlled pilot) |
| [Base](docs/ecosystems/base/README.md) | Native USDC source/destination, Circle Paymaster v0.8 (EIP-7702), CCTP V2, and off-ramp rails | Verified live on mainnet Dec 15, 2026 (Base -> Arc `$0 ETH` burn `0x233181...679`); Non-Custodial Partner Ramp verified in sandbox E2E |
| [Celo](docs/ecosystems/celo/README.md) | cNGN local payment routing, agent utilities, ERC-8004 identity, and x402 | Live mainnet agent identity (`8004scan.io/agents/celo/9827`) and recorded mainnet references; cNGN Utilities API verified in live config and isolated/sandbox E2E suites |
| [Starknet](docs/ecosystems/starknet/README.md) | Human-authorized USDC workflows, cross-chain integration and submission safety | Selected safety example with passing isolated CI; complete production customer/ramp journey remains unproven |
| [Solana](docs/ecosystems/solana/README.md) | Dedicated adapter, SPL USDC transfers, CCTP V2, and manual SOL -> USDC rail | Production gateway routes and sandbox E2E verified; live SOL -> USDC swap toggle gated in Admin Controls |
| [Arbitrum](docs/ecosystems/arbitrum/README.md) | Shared EVM adapter, CCTP V2 corridor, and Non-Custodial Partner Ramp | Full-stack sandbox E2E verified; mainnet CCTP corridor activation queued in next milestone |
| [Stellar](docs/ecosystems/stellar/README.md) | Dedicated adapter, USDC trustline helpers, and Non-Custodial Partner Ramp | Full-stack sandbox E2E verified; mainnet partner pilot queued in next milestone |
| [Ethereum](docs/ecosystems/ethereum/README.md) | Shared EVM adapter with Ethereum provider and RPC configuration | Source implementation inspected; live route verification outstanding |
| [BNB Smart Chain](docs/ecosystems/bnb/README.md) | BNB Smart Chain registration through the shared EVM adapter | Source implementation inspected; live route verification outstanding |

Evidence boundaries remain strict: evidence on one network does not establish production readiness on another. Sandbox E2E tests do not represent live customer volume. Historical demonstrations are not uptime or settlement-speed guarantees.

## For developers and reviewers

- Start with [docs.sivantech.online/quickstart](https://docs.sivantech.online/quickstart) for the Non-Custodial (bring-your-own-wallet) vs. Embedded Sivan Wallet comparison table and `@sivanai/sdk` quickstart.
- Browse the [documentation index](docs/README.md) for architecture notes, historical operations, and ecosystem evidence.
- [Run the standalone safety example](examples/starknet-cctp-safety/README.md) without private backend access or production credentials.

Production endpoints (`https://api.sivantech.online`) are live financial infrastructure, not a public sandbox. Do not provision accounts or initiate payments to evaluate this repository. Preparing an agent intent is distinct from authorizing its execution.

The public EC2 and Cloudflare deployment workflows were removed in `2e54fbc`. No production deployment is performed by the remaining showcase workflow.

## Historical Celo submission

The [original detailed Celo submission](https://github.com/Sivan-Technologies/sivan-payment/blob/2e54fbc7468d3ff2f215d83df8ed1d7d5c901e84/README.md) remains preserved at a fixed commit. Its historical claims about availability, custody, fees, timing and security are not blanket current guarantees.

## Licensing status

No root open-source license file is granted by this public showcase repository; owner review remains required. Private production infrastructure is not covered by public repository statements.
