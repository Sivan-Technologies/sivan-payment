# Sivan on Arc

[Sivan overview](../../../README.md) . [All ecosystems](../README.md) . [Evidence](EVIDENCE.md) . [Live Cross-Chain Docs](https://docs.sivantech.online/cross-chain-usdc)

## Integration

Arc Mainnet (Domain 26) is Sivan's primary USDC clearing hub, integrated with native USDC, Circle CCTP V2 (`TokenMessengerV2.depositForBurnWithHook`), Circle Forwarding (`cctp-forward` automatic destination minting), and Circle Paymaster v0.8 (`0x0578cFB241215b77442a541325d6A4E6dFE700Ec` via EIP-7702 atomic UserOperations paid strictly in USDC with `$0 ETH`).

Registry identifier: `arc`.

## Live Mainnet Verification (December 2026)

1. Mainnet Base to Arc CCTP V2 + Paymaster v0.8 + Circle Forwarding (December 15, 2026):
   - Transfer ID: `cctptr_0db1d04a-8ae3-4071-9314-a2181b6c9301` (`completed`, `forwardState: COMPLETE`)
   - Base Mainnet Burn TX (Domain 6): https://basescan.org/tx/0x233181c0d5319279eff9177c61d151935e8494f38bc4bbcbcba6e799a875f679
   - Arc Mainnet Mint TX (Domain 26): https://arcscan.app/tx/0x27b503adda652ae6843721536b7a53b69f0a22130106c658b5986482ea75af68
   - Circle Iris Event Nonce: `0x17c7dac598b33a8786d033db8a242e28f2e427f7971dca5df23207d95b1f645e`
   - Accounting: `1.000000 USDC` debited on Base (`$0 ETH`) -> `0.002500 USDC` (0.25%) protocol fee + `0.017197 USDC` Circle Forwarding fee -> `0.980303 USDC` net native USDC minted on Arc.

2. Mainnet Arc USDC to Nigerian Utility Settlement (December 22, 2026):
   - Order ID: `cu_f87528e0`
   - `0.7758 USDC` on Arc settled into `NGN 1,050.00` MTN Airtime plus `NGN 100.00` mandatory platform fee, delivered within 1 minute via WhatsApp Unified Everyday Bills.

## Implementation status

- Verified live on mainnet: Base to Arc CCTP V2 + Circle Paymaster v0.8 + Circle Forwarding (`0x233181...679` -> `0x27b503...f68`) and Arc USDC to Nigerian utility settlement (`cu_f87528e0`).
- Live public endpoints and SDK: `https://api.sivantech.online/api/cctp/routes` (7-chain mainnet registry), `https://docs.sivantech.online/cross-chain-usdc`, and `@sivanai/sdk@0.1.0` (`https://www.npmjs.com/package/@sivanai/sdk`).
- Sandbox E2E verified (live partner switches OFF pending controlled pilot): Non-Custodial Partner CCTP V2 API (`/api/v1/partner/cctp/quotes` and `/transfers`), Non-Custodial Partner Ramp API (`fundingMode: external_wallet` including Arc USDC), and Non-Custodial Partner Utilities API (`/api/v1/partner/utilities/intents`).

## Developers and agents

Start with the live [Cross-Chain USDC (CCTP V2) documentation](https://docs.sivantech.online/cross-chain-usdc) and the published [@sivanai/sdk](https://www.npmjs.com/package/@sivanai/sdk) TypeScript package (`npm install @sivanai/sdk`).

Wallet transfers, cross-chain CCTP transfers, bank off-ramps, and utility payments are separate capabilities governed by explicit server-side authorization and Admin Controls. Do not provision accounts or initiate payments against live production endpoints to evaluate this repository.

## Next verification milestones

1. Activate and verify live mainnet CCTP V2 + Forwarding corridors into Arc from Arbitrum, Polygon, Solana, and Stellar across `$10`, `$50`, and `$200+` tiers.
2. Execute a controlled live-money pilot of Non-Custodial Partner Ramp and Non-Custodial Partner CCTP V2 with production treasury reconciliation.
3. Expand Arc clearing to Circle Gateway liquidity rebalancing and EURC settlement corridors.
