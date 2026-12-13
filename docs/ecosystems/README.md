# Sivan ecosystems

Shared payment infrastructure with network-specific adapters. Source registration
is distinct from verified end-to-end availability.

| Ecosystem | Registry key | Evidence |
| --- | --- | --- |
| [Celo](celo/README.md) | `celo` | [Recorded evidence](celo/EVIDENCE.md) |
| [Starknet](starknet/README.md) | `starknet` | [Isolated safety showcase](starknet/EVIDENCE.md) |
| [Solana](solana/README.md) | `solana` | [Source inventory](solana/EVIDENCE.md) |
| [Base](base/README.md) | `base` | [Source inventory](base/EVIDENCE.md) |
| [Ethereum](ethereum/README.md) | `ethereum` | [Source inventory](ethereum/EVIDENCE.md) |
| [BNB Smart Chain](bnb/README.md) | `bsc (alias: bnb)` | [Source inventory](bnb/EVIDENCE.md) |
| [Arbitrum](arbitrum/README.md) | `arbitrum` | [Source inventory](arbitrum/EVIDENCE.md) |
| [Arc](arc/README.md) | `arc` | [Source inventory](arc/EVIDENCE.md) |
| [Stellar](stellar/README.md) | `stellar` | [Source inventory](stellar/EVIDENCE.md) |

The public [registry](../../src/wallets/chain-adapter-registry.ts) contains these
nine ecosystems. BNB is a BSC alias. Provider, asset, network mode and corridor
availability require separate verification; this is not universal ramp or CCTP support.

[Documentation index](../README.md)
