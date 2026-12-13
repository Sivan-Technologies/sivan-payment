# Public repository boundaries

This repository is an engineering showcase, not storage for customer records,
identity documents, completed compliance forms or operational secrets.

Do not commit identity scans, bank statements, signed submissions, customer-linked
payment records, production environment files or unreviewed screenshots/archives.
Use synthetic examples that cannot be mistaken for a real person's information.
Only publish approved evidence with an explicit scope and date.

Historical grants, benchmarks and operational notes are not current guarantees.
Attachment removal does not independently validate remaining claims.

## History cleanup

The prepared cleanup removes identified private documents and known sensitive
values from reachable branch history. Pattern scans are not a comprehensive
security audit. Old clones, caches, forks and CI artifacts require separate
handling; Git history cleanup does not revoke credentials.

After a coordinated remote history replacement, collaborators should use a fresh
clone of the public repository. Do not merge old public history or private
infrastructure history back into this showcase. Reapply only reviewed work.

Legacy CI runs reference the pre-cleanup commit IDs. They remain historical
evidence, not proof that a rewritten revision has passed CI. Recheck the standalone
example on the published replacement revision before claiming new CI evidence.

Public deployment workflows must remain absent. Do not invoke live APIs,
provision wallets or initiate payments while evaluating this repository.
