## 1. Record the baseline and select the candidate

- [x] 1.1 Update the roadmap and architecture §22 to record published 1.1.0 and select 1.2.0. Reconcile the published inventory and registry reports with the immutable Git revision, sixteen package integrities, generator archive SHA-256 and both dual-platform image digests. Retain the historical 1.0.0 record.
- [x] 1.2 Set release 1.2.0, channel `latest` and template 0.54.0 across the release definition, sixteen manifests, generator, runtime version modules, Docker defaults, templates, workflow and block registry. Compare `pnpm release:plan` to the intended package, image and platform list.

## 2. Prepare the upgrade and operator guidance

- [x] 2.1 Generate default and Cloudflare baseline fixtures with the verified published generator and refresh the six candidate snapshots. Match their origin, manifests and file hashes to the corresponding generator. Update the affected snapshot and guide assertions.
- [x] 2.2 Update the generated upgrade instructions, installed guides, docs catalog, public guides, compatibility, migration note and runbook. Review existing-project instructions for the queue configuration, optional backups, template ownership, migration 0007 and coordinated restore. Add a 1.2.0 changelog entry and retain a working permanent link to the earlier 1.1.0 upgrade.
- [x] 2.3 Update the populated upgrade journeys, direct version assertions and evidence validator for the new published origin. Verify with focused regression fixtures that 1.2.0 requires both runtime proofs, one migration followed by zero on repeat, and an intact restore. Keep the historical v1 and v2 rules testable with their original inputs.

## 3. Build and hand off

- [x] 3.1 From the clean shipping revision, use the pinned pnpm and run `pnpm release:prepare --output .release-artifacts/1.2.0` in a new directory. Use the preparer's completion result to record the source SHA, inventory path and digest, sixteen package archives and four saved platform images.
- [x] 3.2 Give the owner the commands below with the actual output path. Record the independent checks and real deployment approvals as pending until their results exist. Keep the source commit accessible to GitHub finalization.

### Prepared artifact set

On 2026-11-29 the preparer completed from `a55d9ebc5bed229771dc19328f5651e3db83ef5d`.
It saved sixteen npm archives and four API/builder image archives. Both images passed the built-in smoke on each of linux/amd64 and linux/arm64. The SHA-256 of `.release-artifacts/1.2.0/inventory.json` is `d49ed338446a328e477991441b599339a87a31c70e8665f705da30b2fbe48c0e`. Independent qualification, staging, approval and publication are pending.

For publication and qualification status after this handoff, see the [1.2.0 release record](../../../../release/published-1.2.0.json) and [compatibility note](../../../../docs/compatibility.md#120-publication-and-qualification).

### Owner verification after the build

Run from the clean shipping checkout. The existing source qualification gates also cover the dependency and license audit.

```sh
candidate=.release-artifacts/1.2.0
pnpm release:verify --output "$candidate"
pnpm acceptance:release --artifacts "$candidate"
pnpm test
pnpm compat:mcp
pnpm typecheck
pnpm lint
pnpm format:check
pnpm openapi:check
pnpm spec:validate
pnpm docs:check
pnpm --filter @lacecms/app-docs test:variants
node scripts/dependency-audit.mjs --output "$candidate/dependency-audit.json"
pnpm release:publish:npm --artifacts "$candidate" --dry-run
pnpm release:publish:images --artifacts "$candidate" --dry-run
```

### Owner publication

Use the same directory after acceptance, the real VPS and remote Cloudflare upgrade and restore checks, and owner approval of the inventory digest. Authenticate to npm, GHCR and GitHub. The source SHA in the inventory must be present in the GitHub repository.

```sh
candidate=.release-artifacts/1.2.0
git push origin finishing-with-fixes
pnpm release:publish:npm --artifacts "$candidate"
pnpm release:publish:images --artifacts "$candidate"
pnpm release:github --artifacts "$candidate"
pnpm release:github --artifacts "$candidate" --apply
```

The release owner requested separate test and qualification commands after preparation. Regression fixtures for task 2.3 are included for that run.
