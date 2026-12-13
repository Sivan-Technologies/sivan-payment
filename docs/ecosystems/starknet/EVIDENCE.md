# Starknet evidence index

Publication baseline: `2e54fbc`, 13 December 2026.

- [Fixed-version public example](https://github.com/Sivan-Technologies/sivan-payment/tree/2e54fbc7468d3ff2f215d83df8ed1d7d5c901e84/examples/starknet-cctp-safety)
- [Passing isolated CI](https://github.com/Sivan-Technologies/sivan-payment/actions/runs/49129036300)
- [Detailed evidence and limitations](../../../examples/starknet-cctp-safety/EVIDENCE.md)
- [Provenance](../../../examples/starknet-cctp-safety/PROVENANCE.md)

## What passed

Installation, TypeScript checks, 43 signing/receipt safety assertions, in-memory
PGlite journal scenarios and fake-callback submission-ordering tests. Tests
blocked networking; no signatures or funds movement occurred.

## What remains unproven by this evidence

Full production backend CI, customer E2E, independent-process PostgreSQL safety,
complete customer gasless signing/deployment, bank payout and utility delivery.
No security audit, grant approval or ecosystem endorsement is claimed.

The broader backend gas-review suite previously stopped at an external request
blocked by its offline guard. Passing standalone fixtures do not establish that
unfinished suite's success. Recorded testnet demonstrations require independent
receipt verification before presentation as verified evidence.

The pinned SDK has an end-of-life warning, disclosed in the example.
No new provider request, transaction or CI rerun was performed for this index.

[Back to Starknet](README.md)
