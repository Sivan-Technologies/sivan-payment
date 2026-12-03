<div align="center">

# Sivan Agent Payment Protocol (SAPP)

Autonomous Financial Settlement Layer, Service Agreement Coordination and Fiat Off-Ramp on Celo Mainnet.

[![Celo Mainnet: Agent #10089](https://img.shields.io/badge/Celo%20ERC--8004-Agent%20%2310089-35D07F.svg)](https://8004scan.io/agents/celo/10089)
[![Attribution Tag: celo_bdb587d550be](https://img.shields.io/badge/Celo-Attribution%20Tag%20Active-blue.svg)](https://celoscan.io/tx/0xc339a4514e6b1e8949579e8d6f44ceea6ccc8450a79373d42fc2f331c734357d)
[![Self Agent ID: Proof of Human](https://img.shields.io/badge/Self%20Protocol-Proof%20of%20Human-purple.svg)](https://docs.self.xyz/docs/agent-id/overview/)
[![Textile FX: Live RFQ](https://img.shields.io/badge/Textile%20FX-Live%20Corridor-green.svg)](https://app.textilecredit.com/)
[![cNGN: 1:1 Parity](https://img.shields.io/badge/cNGN-Strict%201%3A1%20Parity-brightgreen.svg)](https://celoscan.io/token/0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f)
[![Model Context Protocol: JSON-RPC 2.0](https://img.shields.io/badge/MCP-JSON--RPC%202.0-purple.svg)](https://modelcontextprotocol.io)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

[Landing Site](https://sivantech.online) . [Agent Portal](https://agent.sivantech.online) . [API Docs](https://docs.sivantech.online) . [Production App](https://app.sivantech.online) . [Telegram Payment Bot](https://t.me/SivanAi_bot) . [WhatsApp Payment Bot](https://wa.me/message/GGKZ6SJCZT67K1) . [Celo Agent Registry #10089](https://8004scan.io/agents/celo/10089)

</div>

---

## Celo Agents Open for Business Hackathon Submission

This repository contains the core financial settlement engine, Textile FX liquidity router, Self Agent ID verification gate, and Model Context Protocol (MCP) server submitted for the Celo "Agents Open for Business" Hackathon on Loops House (November 20 to December 7, 2026).

Loops House Project ID: 3e1548bb-e287-5b4a-b139-225d900bc8a0
Project Slug: sivan-ai-55419
Celo Mainnet Agent ID: #10089 (ERC-8004)
Attribution Tag: celo_bdb587d550be
Agent Payout Wallet: 0x46eFfe0409BFE99b0435e7bb7219DC6586612345
First Tagged Mainnet Transaction: 0xc339a4514e6b1e8949579e8d6f44ceea6ccc8450a79373d42fc2f331c734357d (Block 83391488)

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
• Sivan Implementation: Self Agent ID verification gate powered by `@selfxyz/agent-sdk`. Sivan requires external autonomous agents to prove human backing before initiating high-value Service Agreements or fiat off-ramp disbursements, blocking sybil attacks and bot liquidity drain.
• Key Code Files and Line Links:
  - `src/security/self-agent-verifier.service.ts`: Core verifier integrating `@selfxyz/agent-sdk` with Celo Registry `0xaC3DF9ABf80d0F5c020C06B04Cced27763355944`.
  - `src/developer-gateway/developer-gateway.routes.ts` (Lines 111-125): Agent invocation tier gate enforcing $50 limit for unverified bots.
  - `src/developer-gateway/developer-gateway.routes.ts` (Lines 267-289): Gate on programmatic transfers and Service Agreements.
  - `src/offramp/api/celo-cashout.routes.ts` (Lines 176-183): Gate on fiat bank cashout redemption.
  - `scripts/test-self-agent-verifier.ts`: 5-stage automated test suite verifying tier rejection and authorization.

3. Named User & Real Job Done Verification
• Named User: Alex Agwoko (Independent UX Designer, agwokoalex@gmail.com)
• Real Job Done: Autonomous payment for completed mobile app wireframe & UX audit milestone ($20 USDT). Client locks $20 USDT on Celo Mainnet. Upon deliverable approval, Sivan releases funds, converts USDT via Textile FX RFQ to cNGN (1 USDT = 1495.50 cNGN), and dispatches 29,910 NGN directly to Alex's bank account in under 2 minutes.
• Proof-of-Human Gate ($70 vs $50 Limit): Demonstrates Self Protocol gating where an unverified bot attempting a $70 agreement is strictly blocked (`SELF_AGENT_ID_REQUIRED`), while a verified human-backed agent is authorized up to $5,000.
• Efficiency Savings: Saves ~72 hours (under 2 minutes vs 3 to 5 business days for SWIFT) and saves $15.00 in wire fees (which would have consumed 75% of a $20 payout!).
• Reproducible Test: `npx tsx scripts/test-named-user-hackathon-flow.ts` (100% Passed)

---

## Executive Summary: What Sivan Does

Autonomous AI agents live on-chain and hold crypto (USDC, USDT, CELO), but physical contractors in emerging markets need local fiat (Nigerian Naira) in their bank accounts to pay rent, buy food, and power their hardware.

Sivan Payment Ai bridges this divide as an open-source, non-custodial financial execution rail:

1. External Agents Connect via MCP: External agents (Claude Desktop, Cursor, ElizaOS, Aigora) call Sivan MCP tools to lock funds in conditional Service Agreements.
2. Transparent Conversion via Textile FX: Converts USDT/USDC into cNGN at live market rates, or applies strict 1:1 parity for cNGN holders.
3. Source-Withholding Protocol Fee: Deducts standard 1% platform fee directly into the Sivan Celo Treasury Vault (`0x46eFfe0409BFE99b0435e7bb7219DC6586612345`).
4. Instant Bank Settlement: Instructs licensed Nigerian banking partners (Nomba and 9PSB) to disburse net Naira into the contractor bank account in under 1 to 2 minutes via NIBSS.
5. Sybil-Proof Protection: Untrusted bots without Proof of Human are capped at $50 USD. Verified human-backed agents unlock full $5,000 USD tier access.

---

## Real-World Case Study (Rubric Requirement)

• Named Client / Business: Sivan Technologies / African Web3 Dev Guild
• Named Contractor: Samson Micheal (Smart Contract Engineer, Remote / Global)
• Real Job Done: Comprehensive Celo smart contract code review and test suite execution.
• Payment Flow:
  - Agreed Milestone: $20.00 USDC on Celo Mainnet.
  - Live Textile Conversion Rate: 1 USDC = ₦1,400.
  - Gross Naira: ₦28,000.00.
  - Sivan Protocol Fee: ₦200.00 (retained in Sivan Treasury).
  - Net Bank Payout: ₦27,800.00 delivered to Nigerian bank account via NIBSS in under 2 minutes.
  - Economic Impact: Saved 12% in traditional international bank wire fees and reduced settlement time from 4 business days to under 2 minutes.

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
| First ERC-8021 Tagged Tx | [0xc339a4...357d](https://celoscan.io/tx/0xc339a4514e6b1e8949579e8d6f44ceea6ccc8450a79373d42fc2f331c734357d) | 83391488 | `0x83ecb9f40BFAC6Cca29A6a96CAB928fa32599878` | `celo_bdb587d550be` (Verified) |
| Textile FX Swap (1 USDT to cNGN) | [0x7af323...5831](https://celoscan.io/tx/0x7af3234a72ece0f0611f6dccf571c781226325eeb96ae30e4eed10fc02de5831) | 84210735 | `0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3` (Textile Reactor) | `celo_bdb587d550be` (Verified) |
| cNGN Utility (200 cNGN MTN Airtime) | [0xd12f0b...7799](https://celoscan.io/tx/0xd12f0b08bdc8e7f1737f2f61701017748b1151ec66c2318fb128e0b4b8667799) | 84297032 | `0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f` (cNGN) | `celo_bdb587d550be` (Verified) |
| External Partner (Errand: 2,000 cNGN -> NGN 1,850 OPay) | [0xe68f82...c0dd](https://celoscan.io/tx/0xe68f82a1f0e964bb8608e2610fafa315e60a4818e49d234fd59bc871c8bac0dd) | 84402617 | `0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f` (cNGN) | External partner wallet |

• ERC-8004 Registry (Celo Mainnet): https://8004scan.io/agents/celo/10089
• Agent Portal & Live Smart Receipt: https://agent.sivantech.online
• Developer API & MCP Docs: https://docs.sivantech.online
• Sivan Celo Treasury Vault: 0x46eFfe0409BFE99b0435e7bb7219DC6586612345
• Official Attribution Tag: celo_bdb587d550be
• Self Protocol Celo Registry: 0xaC3DF9ABf80d0F5c020C06B04Cced27763355944
• Nigerian Settlement Partners: Nomba and 9PSB (NIBSS / NIP)
• Public GitHub Organization: https://github.com/Sivan-Technologies
• Public Settlement Engine Repository: https://github.com/Sivan-Technologies/sivan-payment
• Support Contact: support@sivantech.online

---

## License

MIT License. Copyright (c) 2026 Sivan Technologies.
