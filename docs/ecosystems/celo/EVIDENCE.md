# Celo evidence index

Reviewed: 13 December 2026. Source: public README at `2e54fbc`.
These are already-published, repository-recorded mainnet references - not receipts
newly verified in this documentation review.

| Recorded purpose | Link | Boundary |
| --- | --- | --- |
| Native x402 settlement | [Transaction](https://celoscan.io/tx/0xa9466002443009c80534a9d34be8a9571e9e6042a72056bedfd8c346886f536f) | Verify receipt, token and events before asserting exact payment properties |
| Textile FX swap | [Transaction](https://celoscan.io/tx/0xc0b1287bda7631725c31c8cbd2181f4f6dc01bb4623f4f00cdb2fe6ac5813bd7) | Swap success alone does not establish bank settlement |
| cNGN withdrawal funding | [Transaction](https://celoscan.io/tx/0x9bec40e5ab675b913779675b82ea723af65ed3a1ac1534231eb96c65d73720f0) | Bank credit needs separate authoritative provider/ledger evidence |
| Utility-payment funding | [Transaction](https://celoscan.io/tx/0xd12f0b08bdc8e7f1737f2f61701017748b1151ec66c2318fb128e0b4b8667799) | On-chain funding does not itself prove airtime delivery |
| Agent registration | [Registry](https://8004scan.io/agents/celo/10089) | Registration is not an audit or endorsement |

[Previously published demo](https://youtu.be/Xl5WXtjMbKo): historical Celo
demonstration, not newly reviewed here.

## Before using these in a new application

Verify existing receipts read-only; retain network, asset, amount and event
evidence. Do not replay payments merely to verify them. Bank/utility outcomes
require sanitized delivery evidence tied to the same order. Avoid publishing
customer information. Scope timing claims to observations, not blanket promises.

Separate team/test activity from external users and revenue. Cite each test run
with its commit and scope; passing Starknet example CI does not establish Celo
backend regression coverage. No live operations occurred for this page.

[Back to Celo](README.md)
