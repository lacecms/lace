## Context

The [proposal](proposal.md) covers the seven maintenance findings. The release tag points to `9fe487f3`. The later merge `bf9652d8` supplies release notes. The saved 1.2.2 receipt passed validation. In an in-memory regression probe the same validator rejected missing `stableUpgrades` for 1.2.2 but accepted the omission when the target version changed to 1.2.3. The runner also gates execution on a literal 1.2.2 comparison.

Architecture §7 still defaults a missing manifest field to starter. The accepted upgrade requirement calls the field optional and then refuses its absence. RF8X decision D6, the RC2 changelog, both CLI paths and the packaged refusal test already require it.

## Goals / Non-Goals

**Goals**

Keep a stable release verifiable after a version change. Make the same published origin, upgrade procedure and limits visible to operators and maintainers. Test the latest PR changes with existing fixtures.

**Non-Goals**

No new stable version, history rewrite, receipt schema, product feature, provider credential, external write, data migration or expansion of the manual test plan. Existing Ambient playback, controls and tests remain unchanged.

## Decisions

### D1. Preserve the supported manifest contract

At apply time record this maintenance session on the roadmap and correct architecture §7 first. Cite RF8X D6 and the already shipped removal of pre-RC1 compatibility. Keep `validateUpgradeManifest` in the CLI as the common validator for project, target and doctor. A missing manifest allows doctor's existing skip. A present manifest missing `site` is malformed. A CMS-only project explicitly uses mode `none` and null path. Inferring starter risks selecting the wrong managed files. No compatibility fallback or file rewrite is needed.

### D2. Share a trusted upgrade policy between execution and verification

Keep release policy under `scripts/`, independent of application code. Resolve applicability from validated release version and channel. For every current stable target, bind a reviewed target-to-origin declaration to `release/upgrade-origin.json`, the matching immutable `release/published-<origin>.json` and the selected fixture pair. Use the existing provenance fields unchanged. Keep expected migrations in the reviewed policy, outside the receipt. Reject stale target mappings, unsupported migrations, missing origin records and inconsistent digests before running the journey. A new target with no policy must fail even when the previous origin still exists.

Replace the version switch in `scripts/generated-project-acceptance.mjs` with that decision. Exercise `scripts/journeys/stable-upgrade.mjs` for both runtimes during full stable acceptance. Keep the existing first and repeat ledger checks, source and packed migration-chain comparison, content, thumbnail, old SDK, original media and isolated restore checks. A zero-step policy requires the same chain, schema and ledger. Remove the dependency on a fixed last migration name for that policy. Reject unsupported future chain changes until a reviewed migration policy can verify them. Focused diagnostics and prereleases keep their existing scope.

Have `scripts/release-evidence.mjs` independently require both results using the same policy and trusted origin identities. Preserve the v2 journey catalog and exclusive receipt write after successful cleanup. Never infer applicability from presence of a proof. Freeze historical mappings when the selected release advances, including the 1.2.0 migration 0007 exception. Historical v1 rules apply only to eligible historical releases. Preserve cleanup and import for old inventories without consulting today's fixture directory. Adding another version to two allowlists would repeat the failure.

### D3. Separate publication facts from qualification

Reconstruct `release/published-1.2.2.json` in the existing publication record format from [v1.2.2](https://github.com/lacecms/lace/releases/tag/v1.2.2). Verify the tag, inventory and receipt identities, four public asset hashes, npm integrity, generator hash and image digests. GitHub finalization derives complete registry reports separately from local submission receipts. Use the public bytes for asset hashes. Keep raw artifacts and private data outside Git. Tests must work in a clean checkout.

Keep `release/alpha.json` and the selected 1.2.1 upgrade origin stable during reconciliation. The model rejects its selected version in `publishedVersions`. Follow the existing transition convention of adding 1.2.2 there when the next version is selected. Prevent a fresh preparation from reusing a version with an immutable publication record, preserving read-only validation of saved sets. Do not select a successor to resolve the conflict.

Link the record from compatibility, release guide and roadmap. Preserve dated handoffs. Keep local acceptance, the reported Worker deployment, owner-tested bulk publication and imported galleries distinct from pending backup/restore, real-project preview, email and entry references. Excluding the manual VPS patch upgrade does not establish a pass or change automated coverage.

### D4. Check guidance against the selected origin

Read the origin from release metadata in tests. Correct English/latest Getting Started and the repository's delivered Cloudflare guide alongside Operations, permanent compatibility and changelog references. Refresh affected generated snapshots and managed hashes through normal generation. Preserve immutable published fixtures and explain any correction to already distributed instructions in maintained docs. Keep earlier instructions reachable, including recovery with the installed version. Align the internal Cloudflare handoff with the generated Worker and public deployment guide across provisioning, permissions, producer/consumer verification and cleanup. Existing installations retain their own queue.

### D5. Separate mandatory editor coverage from opt-in Docker runs

Use the existing Admin Playwright setup, Chromium and mocked API in `apps/admin/e2e/editor.e2e.ts`. Select the block save/reorder and role-dependent publication/draft isolation cases with a stable selector and assert both execute without skips. Use pinned setup, same-run build restoration and a bounded job timeout in `ci.yml`. Include the job in `quality.needs` with the existing all-success check. Keep other partitions independent. A full Admin suite or production credentials would add avoidable cost.

In `generated-project-acceptance.yml` accept manual dispatch, the exact label addition and `synchronize` while the label is present. Use PR events with read-only permissions. Group eligible runs by PR, separate manual runs and ensure unrelated skipped label events cannot cancel an eligible run. Test event selection, cancellation and aggregate dependencies from parsed workflow definitions. Preserve the existing generated-project command.

### D6. Close the roadmap without losing open work

Move the completed roadmap to `docs/archive/` with its progress log and corrected relative links. Update the documentation index, architecture, AGENTS, ADR index, roadmap references, root script checks and backlog. State where planning resumes when no roadmap is active. Retain the outstanding verification commands and owner checks in maintained documentation. Distinguish shipped sibling visibility from genuinely deferred conditional logic. Keep real deferrals, including uploaded video, separate from superseded planning.

RC5 task 2.4 already closed by owner decision on 2026-12-12. Preserve the unknown cache state and the tooling requirement. Link to the actual task location at apply time, whether active or archived. A separate explicit OpenSpec archival request owns delta sync and archival. Avoid editing archived changes or fabricating a successor roadmap.

## Risks / Trade-offs

- A stale release mapping could authorize incomplete evidence. Exercise a synthetic future stable target with valid and missing policy and both missing-proof permutations.
- Public evidence might be unavailable. Report the exact missing asset and leave unsupported claims unresolved. Never substitute a different build.
- Moving the roadmap can break historical references. Check incoming links and links inside the moved document, including the release handoff anchor.
- A browser job can silently exercise zero tests. Verify the selected case identities and terminal outcomes as well as the process exit code.

## Migration Plan

Apply the architecture correction before aligning contracts. Verify the published baseline, enforce the release checks, update CI and operator guidance, then archive the roadmap. All changes are repository-local. Revert the affected changes together if validation fails. Keep immutable public records, user data and deployment state intact.
