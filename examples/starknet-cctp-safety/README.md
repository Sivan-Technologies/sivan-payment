# Sivan Starknet / CCTP safety examples

An isolated educational subset of Sivan's payment safety work. This is NOT a
payment server, SDK for moving funds, complete CCTP implementation or production
release. It cannot create wallets, sign transactions or deliver payouts.

## Run independently

Requires Node.js 20 or later and npm. From this directory:

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build
npm test
```

Installation needs registry access; build and tests do not. No environment file,
API credentials, sibling repository, external database or funded wallet is
required. Tests preload a network guard; SQL uses an in-memory PGlite database.
Do not remove the guard to make a failing test pass.

## Included

- Strict Starknet typed-data matching, bounded approved gas-fee validation and
  receipt classification. The caller must authenticate the user and bind their
  approval to the expected calls; this validator is not an authentication layer.
- Durable submission-journal interface: a claimed attempt is never dispatched
  again automatically after an uncertain outcome.
- Record-before-submit helper for deterministic Stellar hashes, relevant to
  CCTP mint delivery. A returned hash is not settlement confirmation.
- Synthetic tests for tampering, receipt status, journal replay/concurrency,
  persistence failure and submission ordering.

## Limitations

The test suite demonstrates local components, not complete user authorization,
cross-process PostgreSQL operation, provider integration or live settlement.
Recovery, customer-channel delivery and operational rollout need separate proof.
Private source-wiring assertions were deliberately omitted because the production
backend is not included. No inherited claim that all platform tests pass applies.

The SDK is pinned to Starknet 7.6.4 to reproduce the source baseline; installation
reports that release as end-of-life. This package is not a recommendation to deploy
that version. Assess an SDK upgrade and independent security review before reuse.

No grant approval, audit, mainnet readiness or Starknet-to-bank payout is implied.
License/publication terms require owner review; this example adds no license grant.

See PROVENANCE.md for extraction details.

See [EVIDENCE.md](EVIDENCE.md) for dated test results and their limitations.
