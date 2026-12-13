# Starknet safety showcase — evidence and limitations

Evidence date: 13 December 2026.
Implementation source baseline: `aa9a5c0`. This package is a selected, adapted
subset; it is not the full source implementation or a production deployment.

## Independently exercised local package

The following commands passed in a standalone directory with its own dependencies:

```text
npm ci --ignore-scripts --no-audit --no-fund --offline
npm run build
npm test
```

The offline install used previously downloaded registry packages. First-time
installation requires registry access. The build is a TypeScript no-emit check.

| Evidence | Result | Scope |
| --- | --- | --- |
| Typed-data and receipt checks | 43 assertions passed | Schema, calls, network, time window, approved gas fees, unknown/failed/confirmed receipts |
| Submission journal | Passed | In-memory PGlite concurrency/replay, intent/nonce conflicts, ambiguous response, missing hash, restart and persistence failure scenarios |
| Record-before-submit helper | Passed | Fake-callback ordering, persistence failure, mismatched response and uncertain submission |
| Network guard | Passed | Fetch attempt rejected; tests preload guards for HTTP(S) and socket connections |

No live accounts, signatures, transfers, payouts or production migrations were
created by these checks. PGlite is not evidence of multi-process PostgreSQL
behavior. A component test is not a full customer end-to-end test.

## Broader implementation context — not package verification

The source repository records Sepolia bridge, account-deployment and signing
demonstrations. Those receipts were not independently reverified for this
publication packet, so this document does not present them as verified live proof.
No wallet identifiers or operational account details are exported here.

The broader implementation's most recent isolated gas-review suite stopped at
an external provider request blocked by the network guard. This example's
standalone gas-validation fixtures pass; that does not establish success of the
full backend suite or customer journey.

## Still required before production claims

- Complete authorization, submission, recovery, settlement and receipt composition.
- Independently verify any testnet receipts selected for publication.
- Verify uncertain-outcome handling and independent-process database safety.
- Review dependencies, deployment safety and security findings.
- Separately demonstrate any Starknet-to-bank or utility-payment journey.

No security audit, grant approval, mainnet activation or customer-volume claim is
made. The pinned SDK's end-of-life warning is documented in README.md.
