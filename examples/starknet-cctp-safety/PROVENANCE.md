# Provenance and adaptation

Prepared 13 December 2026. Source baseline: Sivan CCTP commit `aa9a5c0`.
Only selected file contents are proposed; no private Git history is included.

| Example | Source path | Adaptation |
| --- | --- | --- |
| src/transfer-safety.ts | src/wallets/starknet/transfer-safety.ts | Local minimal StarknetCall type replaces production paymaster type import |
| src/submission-journal.ts | src/wallets/starknet/submission-journal.ts | Unchanged implementation; local validator dependency |
| src/recorded-submission.ts | src/cctp/recorded-submission.ts | Unchanged implementation |
| test/safety.ts | scripts/test-starknet-transfer-safety.ts | Removed private-source wiring assertions and fs import; rewired imports |
| test/journal.ts | scripts/test-starknet-submission-journal.ts | Rewired local imports/schema paths |
| test/schema/092.sql, 093.sql | database/migrations/092_starknet_submission_journal.sql, 093_starknet_recovery_binding.sql | Test fixtures only, not production migration instructions |
| test/offline-guard.cjs | scripts/lib/cctp-offline-guard.cjs | Unchanged network guard |
| test/recorded.ts | New | Fake-callback ordering/failure checks |

Additional gas-fee assertions may be included in test/safety.ts as standalone
fixtures; they do not import the private application's gas-review suite.

Excluded: real wallets/accounts, credentials, production environment/deployment,
relayer signers, complete service/API, live execution scripts and internal runbooks.
Calldata and message-binding modules are deferred to keep this first package small
and independent. Do not describe the example as a complete routing implementation.
