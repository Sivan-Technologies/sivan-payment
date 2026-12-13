<div align="center">

# Sivan Agent Payment Protocol (SAPP)

### Starknet / CCTP engineering showcase

See the [standalone safety example](examples/starknet-cctp-safety/README.md)
and [dated evidence summary](examples/starknet-cctp-safety/EVIDENCE.md).
This selected implementation includes isolated tests, not a complete CCTP service
or a production-ready payment integration. No production deployment is performed
from this public repository; its EC2 and gateway deployment workflows have been removed.
The showcase adds no new license grant. Existing repository licensing statements
remain subject to owner review.

Autonomous Financial Settlement Layer, Service Agreement Coordination and Fiat Off-Ramp on Celo Mainnet.

[![Celo Mainnet: Agent #10089](https://img.shields.io/badge/Celo%20ERC--8004-Agent%20%2310089-35D07F.svg)](https://8004scan.io/agents/celo/10089)
[![Attribution Tag: celo_bdb587d550be](https://img.shields.io/badge/Celo-Attribution%20Tag%20Active-blue.svg)](https://celoscan.io/tx/0xc339a4514e6b1e8949579e8d6f44ceea6ccc8450a79373d42fc2f331c734357d)
[![Self Agent ID: Proof of Human](https://img.shields.io/badge/Self%20Protocol-Proof%20of%20Human-purple.svg)](https://docs.self.xyz/docs/agent-id/overview/)
[![Textile FX: Live RFQ](https://img.shields.io/badge/Textile%20FX-Live%20Corridor-green.svg)](https://app.textilecredit.com/)
[![cNGN: 1:1 Parity](https://img.shields.io/badge/cNGN-Strict%201%3A1%20Parity-brightgreen.svg)](https://celoscan.io/token/0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f)
[![Model Context Protocol: JSON-RPC 2.0](https://img.shields.io/badge/MCP-JSON--RPC%202.0-purple.svg)](https://modelcontextprotocol.io)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

[Landing Site](https://sivantech.online) . [Demo Video](https://youtu.be/Xl5WXtjMbKo) . [Agent Portal](https://agent.sivantech.online) . [Partner Portal](https://partners.sivantech.online) . [API Docs](https://docs.sivantech.online) . [Production App](https://app.sivantech.online) . [Telegram Payment Bot](https://t.me/SivanAi_bot) . [WhatsApp Payment Bot](https://wa.me/message/GGKZ6SJCZT67K1) . [Celo Agent Registry #10089](https://8004scan.io/agents/celo/10089)

</div>

---

## Celo Agents Open for Business Hackathon Submission

This repository contains the core financial settlement engine, Textile FX liquidity router, Self Agent ID verification gate, and Model Context Protocol (MCP) server submitted for the Celo "Agents Open for Business" Hackathon on Loops House (November 20 to December 7, 2026).

Loops House Project ID: 3e1548bb-e287-5b4a-b139-225d900bc8a0
Project Slug: sivan-ai-55419
Celo Mainnet Agent ID: #10089 (ERC-8004)
Self Agent ID (Proof of Human): #271 (Agent Key 0x015aa4D20356F57917727A5caf9B10274b0ec9A0, Verified on Celo Mainnet until Dec 6, 2027)
Attribution Tag: celo_bdb587d550be
Agent Payout / x402 PayTo Wallet: 0x46eFfe0409BFE99b0435e7bb7219DC6586612345
Demo Video (1080p): https://youtu.be/Xl5WXtjMbKo
First Tagged Mainnet Transaction: 0xc339a4514e6b1e8949579e8d6f44ceea6ccc8450a79373d42fc2f331c734357d (Block 83391488)
Native Celo x402 Facilitator Settlement: 0xa9466002443009c80534a9d34be8a9571e9e6042a72056bedfd8c346886f536f (Block 84662962, settled via api.x402.celo.org)

### Built During the Hackathon (November 20 to December 6, 2026)

Sivan started with core NGN/multi-chain payment rails, and during the Celo "Agents Open for Business" build window (starting November 20, 2026) we specifically built and shipped:
• Celo Mainnet Agent Registration & Attribution: Registered ERC-8004 Agent #10089 and wired `celo_bdb587d550be` (`@celo/attribution-tags`) into all Celo transactions (`src/wallets/celo/celo-tx-builder.ts`).
• Textile FX USDT <-> cNGN Corridor & Off-Ramp: Live Celo RFQ quotes, on-chain swap execution against Reactor `0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3`, and cNGN Treasury NIBSS bank settlement (`src/offramp/api/celo-cashout.routes.ts`, `src/offramp/service/cngn-treasury-bridge.service.ts`).
• Zero-Gas Celo Relayer & Fee Abstraction: CIP-64 / gasless Relayer sponsoring CELO gas for end users (`src/wallets/celo/celo-gas-sponsor.service.ts`).
• Self Agent ID Proof-of-Human Gating & x402 V2 Checkouts: `@selfxyz/agent-sdk` sybil tiering ($50 unverified cap vs $5,000 verified), live Celo Mainnet Self Agent ID #271 (`0x015aa4D20356F57917727A5caf9B10274b0ec9A0`) linked to ERC-8004 #10089, and HTTP 402 settlement (`src/security/self-agent-verifier.service.ts`, `src/security/x402-facilitator.service.ts`).
• Agent MCP Tools, WhatsApp Meta Flows & Partner Portal: JSON-RPC 2.0 MCP tools, encrypted PIN WhatsApp Service Agreements, `partners.sivantech.online` self-serve `sk_live_...` API workspace with automatic `FAILED_REFUNDED_ON_CHAIN` refunds, and Jonathan Hart's live 5.00 USDT -> ₦7,118.00 OPay proof (`8.3s`).

---

### Targeted Bounty Tracks

1. Track 1 . Stablecoin Corridors (Textile FX)
• Brief: Build an agent that moves money across currencies for a named person or business, converting on Textile FX between USDT and cNGN.
• Sivan Implementation: Sivan Freelancer Settlement Agent. Textile FX's direct Celo Mainnet corridor is USDT <-> cNGN via the Textile FX Reactor (`0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3`, confirmed in live tx `0x7af3234a...5831` and live `/api/v1/cashout/swap-quote`). For USDC holders, Sivan routes a 2-leg conversion (`USDC -> USDT -> cNGN`) before settling physical Naira into Nigerian bank accounts in under 1 to 2 minutes via Nomba and 9PSB (NIBSS / NIP).
• Attribution Tag: Every Sivan Celo Mainnet transaction appends `celo_bdb587d550be` via `@celo/attribution-tags` (ERC-8021 calldata suffix).
• Live Code Files:
  - `src/offramp/api/celo-cashout.routes.ts` (Lines 55-576): Live Textile FX RFQ endpoints (`/api/v1/swap/rfq`, `/api/v1/swap/rfq/:id/submit`, `/api/v1/cashout/swap-quote`, `/api/v1/cashout/quote`) using Reactor `0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3`.
  - `src/offramp/service/cngn-treasury-bridge.service.ts`: Live cNGN payout intents, on-chain deposit verification, and Nomba/9PSB NIBSS bank settlement.
  - `src/banking-rail/adapters/nomba.adapter.ts` (Line 98) and `src/banking-rail/adapters/ninepsb.adapter.ts` (Line 46): Live Nigerian NIBSS/NIP banking rail adapters (Nomba and 9PSB; not Busha).
  - `src/wallets/celo/celo-tx-builder.ts` (Lines 9-18): `attachCeloAttributionTag` appending `celo_bdb587d550be` via `toDataSuffix`.
  - `src/security/x402-facilitator.service.ts` (Lines 72-259): x402 V2 challenge builder (`payTo: 0x46eFfe0409BFE99b0435e7bb7219DC6586612345`), `PAYMENT-SIGNATURE` parser, and `api.x402.celo.org/settle` client.
  - `src/developer-gateway/developer-gateway.routes.ts` (Lines 74-197): Live HTTP `402` challenge & `PAYMENT-SIGNATURE` settlement route at `/api/v1/agent/x402`.

2. Track 3 . Self Agent ID: Verified Agent Payments (Self)
• Brief: Build a service that checks an agent's Self Agent ID proof before it serves, pays, or limits that agent.
• Sivan Implementation: Self Agent ID verification gate powered by `@selfxyz/agent-sdk`. Sivan requires external autonomous agents to prove human backing before initiating high-value Service Agreements or fiat off-ramp disbursements, blocking sybil attacks and bot liquidity drain. Sivan Ai itself holds verified Celo Mainnet Self Agent ID #271 (`0x015aa4D20356F57917727A5caf9B10274b0ec9A0`, valid until Dec 6, 2027), linked on-chain to ERC-8004 Agent #10089, and settles live HTTP 402 payments via Celo's native facilitator (`0xa9466002443009c80534a9d34be8a9571e9e6042a72056bedfd8c346886f536f`, `0.01 USDT` EIP-3009 settled through `api.x402.celo.org` at Block `84662962`).
• Key Code Files and Line Links:
  - `src/security/self-agent-verifier.service.ts`: Core verifier integrating `@selfxyz/agent-sdk` with Celo Registry `0xaC3DF9ABf80d0F5c020C06B04Cced27763355944`.
  - `src/developer-gateway/developer-gateway.routes.ts` (Lines 171-186): Agent invocation tier gate enforcing $50 limit for unverified bots.
  - `src/developer-gateway/developer-gateway.routes.ts` (Lines 563-584): Gate on programmatic transfers and Service Agreements.
  - `src/offramp/api/celo-cashout.routes.ts` (Lines 181-185): Gate on fiat bank cashout redemption.
  - `scripts/test-self-agent-verifier.ts`: 5-stage automated test suite verifying tier rejection and authorization.

3. Named User & Real Job Done Verification
• Named User: Jonathan Hart (Independent QA Auditor, spextaroxy@gmail.com)
• Real Job Done: Live NGN Payout & Onboarding QA Audit under Service Agreement `SIV-051643-B3AA` (`5.00 USDT` principal; `5.075 USDT` funded via x402; `4.935 USDT` net settlement). Upon deliverable review, Sivan releases the contract on Celo Mainnet, swaps `4.935 USDT -> 7,168.053544 cNGN` via Textile FX Reactor (`0xc0b128...3bd7`, rate `1 USDT = 1,452.49 cNGN`), pays out `cNGN` to Jonathan (`0xf70d43...6ee9`), sponsors his gas automatically via Sivan Relayer (`0x9b4d61...f596`, `$0.00` user gas), and settles `7,268.00 cNGN` (`₦7,118.00` net after `₦150.00` flat NIBSS transfer fee) into his OPay account via Nomba in `8.3 seconds` (`0x9bec40...20f0`).
• Proof-of-Human Gate ($50 vs $5,000 Limit): Demonstrates Self Protocol gating where an unverified bot attempting a $70+ agreement is blocked (`SELF_AGENT_ID_REQUIRED`), while a verified human-backed agent is authorized up to $5,000.
• Before vs After Wire Fees & Time:
  - Before (Traditional International Bank Wire / SWIFT): `$15.00 to $35.00+` wire fee plus FX spread and `3 to 5 business days` settlement delay — making a `$5.00` micro-contractor payout impossible (`100%+` consumed by wire fees).
  - After (Sivan Ai on Celo Mainnet + Textile FX + NIBSS): `$0.00` gas fee for Jonathan, `₦150.00` (`~$0.10`, under `2.1%`) flat NIBSS bank transfer fee, and `8.3 seconds` end-to-end cNGN-to-OPay bank settlement (`2026-12-05T16:22:09Z` to `16:22:17Z`).
• Reproducible Test: `./node_modules/.bin/tsx scripts/test-named-user-hackathon-flow.ts`

---

## Executive Summary: What Sivan Does

Autonomous AI agents live on-chain and hold crypto (USDC, USDT, CELO), but physical contractors in emerging markets need local fiat (Nigerian Naira) in their bank accounts to pay rent, buy food, and power their hardware.

Sivan Payment Ai bridges this divide as an open-source, non-custodial financial execution rail:

1. External Agents Connect via MCP: External agents (ChatGPT, Claude Desktop, Cursor, ElizaOS, Errand) call Sivan MCP tools to lock funds in conditional Service Agreements.
2. Transparent Conversion via Textile FX: Converts USDT/USDC into cNGN at live market rates, or applies strict 1:1 parity for cNGN holders.
3. Gasless Contractor Experience: Sivan's Celo Relayer (`0x83ecb9f40BFAC6Cca29A6a96CAB928fa32599878`) auto-sponsors CELO gas (`celo_bdb587d550be`), so contractors never need CELO tokens to withdraw cNGN to their local bank.
4. Instant Bank Settlement: Instructs licensed Nigerian banking partners (Nomba and 9PSB) to disburse net Naira into the contractor bank account in under 1 to 2 minutes via NIBSS.
5. Sybil-Proof Protection: Untrusted bots without Proof of Human are capped at $50 USD. Verified human-backed agents unlock full $5,000 USD tier access.
6. Self-Serve Developer & Partner Portal (`https://partners.sivantech.online`): Lets external agent builders generate live Bearer API keys (`sk_live_...`), configure signed webhooks, pay real humans via NIBSS, and settle everyday utilities (airtime, data, electricity, cable TV, merchant bills) over Celo `cNGN` with automatic `FAILED_REFUNDED_ON_CHAIN` recovery.

---

## Developer & Partner Portal (partners.sivantech.online)

External AI agents and developer teams do not have to rely solely on MCP chats to use Sivan's clearing rails. Our self-serve Partner Portal gives builders direct programmatic control on Celo Mainnet:

• Live Production Workspace: Generate and rotate Bearer API keys (`sk_live_...`), configure webhook endpoints, and monitor real-time `cNGN` order volume from one console (`https://partners.sivantech.online`).
• Payouts & Everyday Utility Settlement: Dispatch instant Nigerian bank/mobile money transfers (`MoMo PSB`, `OPay`, NIBSS) alongside real-world utility settlement (airtime, data, electricity, and TV bills) through Interactive Flow Dispatcher tools.
• Automatic On-Chain Refund Protection: If an upstream utility provider fails during settlement, Sivan automatically executes an on-chain refund back to the caller (`FAILED_REFUNDED_ON_CHAIN` with verifiable refund transaction hash) so agents never lose funds silently.

---

## Real-World Case Study (Live Celo Mainnet + OPay Proof)

• Named Client / Buyer: Sivan Marketplace Agent (`via ChatGPT + Sivan MCP`)
• Named Contractor / Beneficiary: Jonathan Hart (QA Auditor, Nigeria, spextaroxy@gmail.com)
• Real Job Done: Live NGN Payout & Onboarding QA Audit (`Service Agreement SIV-051643-B3AA`)
• Live Settlement Flow (December 5, 2026):
  - Agreed Principal: `5.00 USDT` (`5.075 USDT` funded; `4.935 USDT` settled after fee).
  - Textile FX On-Chain Swap: `4.935 USDT -> 7,168.053544 cNGN` (`0xc0b128...3bd7`, Block `84568620`).
  - On-Chain Payout to Contractor: `7,168.053544 cNGN` delivered to Jonathan's wallet `0xB23F...Ee7` (`0xf70d43...6ee9`, Block `84568622`).
  - Zero-Gas Relayer Sponsorship: `0x9b4d61...f596` (Block `84586973`, user paid `$0.00` gas).
  - Off-Ramp Withdrawal Intent (`cngn_be201f9e-4058-46b7-a142-50072c6496a9`): `7,268.00 cNGN` debited on Celo (`0x9bec40...20f0`, Block `84586976`), minus `₦150.00` flat transfer fee.
  - Net Bank Credit: `₦7,118.00` settled into Jonathan's OPay account (`NIBSS / NIP` via Nomba ref `API-TRANSFER-09002-aab6a7b8-5b6c-4908-a371-c27c2e6af2e5`) in `8.3 seconds` (`16:22:09.509Z` -> `16:22:17.939Z`).
  - Economic Impact: Saved `$15.00 to $35.00+` in international wire fees (turning an unviable `$5` wire into a `97.9%` net payout) and cut settlement time from `3 to 5 business days` down to `8.3 seconds`.

---

## Reproduce and Test in 60 Seconds (For Judges and AskBots)

This repository includes self-contained test suites that run without requiring external database dependencies.

### 1. Run the Self Agent ID Verification Test Suite

```bash
./node_modules/.bin/tsx scripts/test-self-agent-verifier.ts
```

Tests keys, unverified bot blocking ($50 threshold), sybil resistance, and verified human agent authorization up to $5,000 USD.

### 2. Run the Unverified Bot Rejection Simulation

```bash
./node_modules/.bin/tsx scripts/demo-blocked-bot.ts
```

Simulates an unverified bot attempting an action of $100 USD and demonstrates the HTTP 403 response with `SELF_AGENT_ID_REQUIRED`.

### 3. Run the cNGN Treasury Bridge & Error-Handling Suite

```bash
./node_modules/.bin/tsx scripts/test-cngn-treasury-bridge.ts
```

Verifies Celo Mainnet cNGN payout intent creation, replay protection, underpayment rejection, multi-route float fallback (Nomba / 9PSB), and 400 ACCOUNT_NOT_FOUND handling.

### 4. Reproduce On-Chain Proofs & Live Textile FX Quote in One Command

```bash
./node_modules/.bin/tsx scripts/verify-celo-proofs.ts
```

Fetches a live `1 USDT -> cNGN` Textile FX quote from `https://api.sivantech.online/api/v1/cashout/swap-quote`, queries all 4 Celo Mainnet transactions on Blockscout, and verifies the `celo_bdb587d550be` ERC-8021 calldata suffix.

### 5. Verify Live HTTP 402 x402 Challenge Endpoint

```bash
curl -i https://api.sivantech.online/api/v1/agent/x402
```

Returns `HTTP/2 402` with `x402-version: 2`, `payment-required` header, `payTo: 0x46eFfe0409BFE99b0435e7bb7219DC6586612345`, `network: eip155:42220`, `agentId: 10089`, and `attributionTag: celo_bdb587d550be`.

### 6. Verify Live Quoting via HTTP API

Query the Celo cNGN 1:1 quote:
```bash
curl -X GET "https://api.sivantech.online/api/v1/cashout/quote?token=cNGN&amount=20000"
```

Response:
```json
{
  "status": "ok",
  "quoteType": "indicative",
  "token": "cNGN",
  "inputAmount": 20000,
  "rate": 1.0,
  "grossNgn": 20000,
  "sivanFeeNgn": 200,
  "netNgn": 19800,
  "depositAddress": "0x46eFfe0409BFE99b0435e7bb7219DC6586612345",
  "eta": "typically under 1 to 2 minutes via NIBSS / NIP"
}
```

---

## Model Context Protocol (MCP) Tool Catalog

External autonomous agents can discover Sivan capabilities via `/api/v1/developer/capabilities` and call the following tools via `/mcp`:

| Tool Name | Purpose |
| :--- | :--- |
| sivan_initiate_service_agreement | Opens milestone-based conditional payment contract with natural-language deadline parsing |
| sivan_verify_milestone_and_release | Autonomous review and cryptographic fund release to contractor |
| sivan_resolve_bank_account | Instant NIP bank verification returning verified account holder name |
| sivan_fiat_bank_cashout | Programmatic fiat bank transfer to Nigerian NUBAN accounts (NIBSS rails) |
| sivan_create_payment_link | Multi-chain direct payment link across Celo, Stellar, Base, Solana |
| sivan_get_balance | Real-time multi-chain portfolio balance inquiry |

---

## Verification & On-Chain Proof

### Verified Celo Mainnet Transactions

| Purpose / Rail | Transaction Hash | Block | Target Contract / Address | ERC-8021 Tag in Calldata |
| :--- | :--- | :--- | :--- | :--- |
| Native Celo x402 Settlement (0.01 USDT via api.x402.celo.org) | [0xa94660...536f](https://celoscan.io/tx/0xa9466002443009c80534a9d34be8a9571e9e6042a72056bedfd8c346886f536f) | 84662962 | `0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e` (USDT) | `api.x402.celo.org` EIP-3009 -> `payTo` |
| Jonathan 7,268 cNGN Withdrawal -> OPay (₦7,118) | [0x9bec40...20f0](https://celoscan.io/tx/0x9bec40e5ab675b913779675b82ea723af65ed3a1ac1534231eb96c65d73720f0) | 84586976 | `0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f` (cNGN) | `celo_bdb587d550be` (Verified) |
| Zero-Gas Relayer CELO Sponsorship -> Jonathan | [0x9b4d61...f596](https://celoscan.io/tx/0x9b4d61325de928396347ea9f632018083a2a95064befc4b40cd3256780b1f596) | 84586973 | `0xB23F84e666F999722e3444A7A71d6b783D428Ee7` (Contractor) | `celo_bdb587d550be` (Verified) |
| Agreement `SIV-051643-B3AA` Payout (7,168.05 cNGN) | [0xf70d43...6ee9](https://celoscan.io/tx/0xf70d43057ad88fc9c52dacf560d8cd120713e42393b3bfbf32b800b339686ee9) | 84568622 | `0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f` (cNGN) | `celo_bdb587d550be` (Verified) |
| Textile FX Swap (4.935 USDT -> 7,168.05 cNGN) | [0xc0b128...3bd7](https://celoscan.io/tx/0xc0b1287bda7631725c31c8cbd2181f4f6dc01bb4623f4f00cdb2fe6ac5813bd7) | 84568620 | `0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3` (Textile Reactor) | `celo_bdb587d550be` (Verified) |
| Textile FX USDT Approval | [0xa313ba...258c](https://celoscan.io/tx/0xa313baab118e0c44e3c79dd7ead83ac7d119b84ee10e10c5817299eb1bac258c) | 84568619 | `0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e` (USDT) | `celo_bdb587d550be` (Verified) |
| cNGN Utility (200 cNGN MTN Airtime) | [0xd12f0b...7799](https://celoscan.io/tx/0xd12f0b08bdc8e7f1737f2f61701017748b1151ec66c2318fb128e0b4b8667799) | 84297032 | `0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f` (cNGN) | `celo_bdb587d550be` (Verified) |
| Textile FX Swap (1 USDT -> cNGN) | [0x7af323...5831](https://celoscan.io/tx/0x7af3234a72ece0f0611f6dccf571c781226325eeb96ae30e4eed10fc02de5831) | 84210735 | `0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3` (Textile Reactor) | `celo_bdb587d550be` (Verified) |
| First ERC-8021 Tagged Tx | [0xc339a4...357d](https://celoscan.io/tx/0xc339a4514e6b1e8949579e8d6f44ceea6ccc8450a79373d42fc2f331c734357d) | 83391488 | `0x83ecb9f40BFAC6Cca29A6a96CAB928fa32599878` | `celo_bdb587d550be` (Verified) |
| External Partner (Errand: 2,000 cNGN -> NGN 1,850 OPay) | [0xe68f82...c0dd](https://celoscan.io/tx/0xe68f82a1f0e964bb8608e2610fafa315e60a4818e49d234fd59bc871c8bac0dd) | 84402617 | `0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f` (cNGN) | External partner wallet |

• ERC-8004 Registry (Celo Mainnet): https://8004scan.io/agents/celo/10089
• Agent Portal & Live Smart Receipt: https://agent.sivantech.online
• Developer API & MCP Docs: https://docs.sivantech.online
• Sivan Celo Treasury Vault: 0x46eFfe0409BFE99b0435e7bb7219DC6586612345
• Official Attribution Tag: celo_bdb587d550be
• Self Protocol Celo Registry: 0xaC3DF9ABf80d0F5c020C06B04Cced27763355944 (Live Sivan Agent: Self Agent ID #271 via 0x015aa4D20356F57917727A5caf9B10274b0ec9A0)
• Nigerian Settlement Partners: Nomba and 9PSB (NIBSS / NIP)
• Public GitHub Organization: https://github.com/Sivan-Technologies
• Public Settlement Engine Repository: https://github.com/Sivan-Technologies/sivan-payment
• Support Contact: support@sivantech.online

---

## License

MIT License. Copyright (c) 2026 Sivan Technologies.
