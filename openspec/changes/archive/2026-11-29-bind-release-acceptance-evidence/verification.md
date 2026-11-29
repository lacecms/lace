# Acceptance evidence verification

## Local saved-artifact run on 2026-11-29

Prepared a local 1.1.0 rehearsal inventory from `87642ecb0130db4c448f43da06bed9d9ee15a29e`
with the unchanged 1.0.0 migration chain. The disposable verification checkout
contained the acceptance changes at harness revision
`f9ea8cd204b646ab0e482343eb53a97f70ed4d0e`. The harness ran on Node 24.22.1
and pnpm 12.21.0 with a frozen install and fresh builds.

| Evidence | Observed result |
| --- | --- |
| Local directory | `.release-artifacts/acceptance-evidence-1.1.0-compatible` |
| Inventory SHA-256 | `219051214752fdabf5bf73450876cbfdee68ca8ad8ab7ce4ea703ae03a36c219` |
| Version 2 receipt SHA-256 | `e0f4ddda51fbb1c3dde406b64a8095cc0067a79f34be191382eff1618c8808c9` |
| Archive and image verification | 16 package archives and four image archives. Image smoke passed on `linux/amd64` and `linux/arm64`. |
| Exact-artifact acceptance | All 34 required journeys passed on `linux/arm64`, including the five packed preview cases and both upgrades and restores from published 1.0.0. Both migration runs per runtime applied zero steps. |
| Failure and cleanup | Injected `generate-preview` failure exited nonzero and left the saved set without a receipt. The following full run wrote its receipt after cleanup. The inventory digest and archive checksums were reverified and the artifact lock was released. |

The separate diagnostic set prepared from `bca3c4a0396d21d78a2378830bb5a64a09e019fe`
passed the five preview cases. Its 1.1.0 cutover stopped when migration
`0007_publication_groups.sql` changed the ledger and schema, leaving that set
without a success receipt. The release-specific preservation assertions remain
in force. The preview fixture now waits for the Node builder to remove its
temporary work before requesting another run.

## Regression checks

- 141 focused tests passed across receipt validation, release lifecycle,
  artifact identity, cleanup and acceptance tooling.
- All six standalone preview tests passed, including repository Node development.
- Root typecheck, Oxlint, Oxfmt and strict OpenSpec validation passed. The strict
  repository-wide OpenSpec check also passed all 97 items.
- Published RC5 and 1.1.0 version 1 receipts passed the shared validator against
  their original inventories. The 1.1.0 receipt retains its 25 recorded journeys
  and SHA-256 `36412530b4d75cdbafa927fc318e7ec6dbc8e5b7e4864505efabcd4c18d1f8b1`.
  [Published 1.1.0 release](https://github.com/lacecms/lace/releases/tag/v1.1.0)

The rehearsal used local Docker and local D1/R2 with the GitHub provider stub.
The 1.1.0 release is already public. For each future candidate, the owner
operates the separate real VPS, Cloudflare and coordinated restore checks on
the selected artifact bytes. [Owner deployment checks](../../../../docs/verification.md#owner-checks-on-real-infrastructure)
