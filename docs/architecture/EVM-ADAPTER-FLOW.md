# Shared EVM adapter flow

Source inspected: public baseline `7b03168f`. Base, Ethereum, BNB Smart Chain,
Arbitrum and Arc use the shared adapter. Celo has a separate adapter.

```mermaid
flowchart TD
  A["Caller supplies transfer parameters"] --> B["Registry selects EvmAdapter for chain"]
  B --> C["Resolve active wallet provider"]
  C --> D{"Stored provider wallet?"}
  D -->|Yes| F["provider.createTransfer"]
  D -->|No| E["getDepositAddress may provision and save wallet"]
  E --> F
  F --> G["Return txHash or providerTransferId"]
  G -.-> H["Confirm chain settlement in surrounding workflow"]
  H -.-> I["Ledger and receipt: verify per route"]
```

Solid arrows represent inspected adapter behavior, not successful live execution.
Dotted arrows show required surrounding workflow that this adapter alone does
not establish. Signing and broadcasting are delegated to the selected provider.

Sources: [adapter](../../src/wallets/evm/EvmAdapter.ts),
[provider](../../src/wallets/provider/privy-wallet.provider.ts),
[RPC](../../src/wallets/evm/evm-rpc.ts).

Do not call this adapter for documentation review: missing-wallet paths can
provision wallets. Confirm chain, asset contract, network mode and fee handling
independently. Shared EVM keys do not imply shared balances or universal CCTP support.

[Payment lifecycle](PAYMENT-LIFECYCLE.md)
