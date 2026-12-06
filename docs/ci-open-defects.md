# CI triage register — resolved

This file existed while 11 test suites sat red and unwired, so that nothing
was made green by deleting what it had caught. Every entry is now resolved
and wired into `scripts/test-full-platform-e2e.ts`; `npm run test:ci-coverage`
enforces that no suite goes orphan again. What remains below is the record of
WHICH way each red resolved, because the split is the useful part.

## Resolved as stale tests (the product changed deliberately, the suite didn't)

- **test:ngn-offramp-margin** — expected the pre-`47906dc` default margin.
  Expectation now derived from the same admin-config source the code reads.
- **test:ngn-fee-honesty** — three source-regex assertions rotted across a
  refactor; one scenario now pins its fee config instead of assuming defaults.
- **test:ngn-limit-enforcement** — written against the NGN 100,000 Level 1
  ceiling of `926ee68`; `3b91eea` raised it to 500,000, turning every
  "over the ceiling" literal into an under-ceiling one. Ceilings are now read
  from `FLOW_LIMITS`, so pricing calls move the suite, not break it.
- **test:telegram-pairing** — expected a Telegram-only user to be read-only;
  `e8fdd21` deliberately made Telegram a standalone transacting channel.
- **test:breet-markup-honesty** (2 of 4 FAILs) — `f80fa15` made the admin fee
  tab a legitimate priced fallback for a failed markup read (refusal now only
  fires when the tab is empty too), and `eef7a83` replaced the wallet-fee-mode
  refusal with seamless adaptation. The suite now asserts the invariant that
  survived both changes: the user is never double-charged.
- **test:ghs-e2e** — seeded a user named "JOHN DOE" against a mock resolver
  that has returned "KWAME MENSAH" since the same commit. Never consistent.

## Resolved as real source bugs (the suite was right)

- **test:usdt-surcharge** — `fees.service.ts` dropped `destinationCurrency`
  on the way into the fee policy, so the USDT surcharge never applied on one
  caller's path.
- **test:four-chains / test:textile-ngn-provider** — both, in one suite:
  stale pre-clamp cNGN literals AND a genuine quote/settlement divergence.
  `textile.provider.ts` computed a bare percent fee (quote said ₦5) while
  settlement clamped to the ₦200 floor. The provider now prices through
  `getEffectiveOfframpFeeConfig` — the same engine that settles.
- **test:breet-markup-honesty** (the 0%-markup FAIL) — the fallback in
  `ngn-quotes.service.ts` triggered on `percent > 0`, which cannot tell "the
  read failed" from "Breet confirmed zero". A deliberate 0% markup was quoted
  the admin tab's rate instead. Fixed: the fallback requires the read to have
  actually failed.

## Resolved as harness defects (neither test nor product)

- **test:ngn-agreement-ledger** — OOM-killed (exit 137) only when probed in
  parallel with 51 other suites on a 2GB runner; 16/16 standalone. Wired
  sequentially with a note about its PGlite memory footprint.
- **test:ngn-sweep-autosettlement-guard** (and three sibling PIN suites) — a
  static import of the withdrawal-PIN fixture hoisted above the suites' env
  setup, capturing the default DATABASE_FILE before the suite set its own.
  The suites read and wrote the shared `.data/sivan-offramp.json`,
  accumulating duplicate seed rows across runs until the "more than one
  payout account" control tripped on the leftovers. Imports are now dynamic,
  after env assignment.

## Standing exemptions

- **test:ghana-live**, **test:starknet-e2e** — live-network suites, gated
  behind `RUN_LIVE_TESTNET_SUITES=true` and EXEMPT in `test:ci-coverage`.

## Open — workflow configuration (not fixable from this repo's test code)

- **`.github/workflows/ci.yml` does not export `ADMIN_API_KEY`.** Admin auth
  fails closed (324dc71): with the variable unset, every admin-authenticated
  request is refused, so the admin-surface suites cannot pass on GitHub CI.
  The platform-e2e runner sets its own value for the suites it drives
  (`ci-platform-e2e-admin-key` in `baseEnv`), which masks the gap locally —
  any workflow step that runs an admin suite directly still needs the
  variable. Fix belongs in the workflow: export a throwaway value for test
  jobs (none of the mock providers validate it beyond equality).
- **`.agents/AGENTS.md` is referenced by convention but does not exist** in
  this repository. Either add the file or drop the expectation; today an
  agent following the convention finds nothing.

## Sibling-repo work done during this green-up (committed separately there)

- **sivan-admin-hub** — `package-lock.json` was out of sync with
  `package.json` (npm ci refused to install), and `npm audit --omit=dev`
  reported 5 vulnerabilities (1 critical: next; high: sharp,
  source-map-js, nanoid). Lock regenerated; next 16.2.12 -> 16.5.0; sharp
  override 0.35.3 -> 0.35.6. Audit now clean; typecheck and production
  build verified on the new versions.
