## Context

On 2026-11-29 npm returned 1.1.0 for `create-lace@latest`. GitHub reports the [published v1.1.0 release](https://github.com/lacecms/lace/releases/tag/v1.1.0) at `c09ada632dd3db5002f0287b58c53a0bae46b108`, with inventory, acceptance and both publication reports attached. The inventory asset digest is `sha256:4e4708662e87c4b421235e321d30b654a67a722f5246135415ede29f6c708df4`. GHCR returned the 1.1.0 indexes `sha256:63be5a5e507ac85285a28c4266cb467ea0121717b2f26c5608169c79ca1702a1` (API) and `sha256:a07da3ecdd64af13baaa1afc478f6dc0f751264b14276ff3f1cfd2de4f2c0306` (builder). All 16 exact npm 1.2.0 lookups and both GHCR 1.2.0 manifest lookups returned 404 that day.

## Goals / Non-Goals

The requested handoff ends with a local build and operator commands. The owner runs the independent checks and authorizes publication of those bytes. Release metadata must distinguish prepared, accepted and published states.

## Decisions

1. Record the verified 1.1.0 publication identities alongside 1.0.0 and retain prior receipt semantics. Advance the current generator origin and generate both upgrade fixtures from the integrity-checked published archive. Compare its source identity and file digests with the published reports.
2. Reuse the 1.1.0 upgrade harness for Node/SQLite/SILO and Worker/local D1/R2. Derive the target version from the selected release, including browser version assertions and the backup journey. Use release-specific origin and migration expectations in evidence validation. On 1.2.0 compare the previous ledger prefix and preserved application state independently from the intentional schema additions in 0007. A generic 1.2.0 receipt currently skips both populated upgrades.
3. Keep release ownership in the current packages. Update the public manifests, Docker defaults, both runtime identities, generator templates and hashes, block registry, six generated snapshots, docs catalog and installed guide coordinates. Preserve API/SDK deployment order, managed-file conflict handling, and historical changelog links.
4. Use the ordinary full `release:prepare` once from the clean shipping commit. The command builds, packs and runs its mandatory internal smoke checks. Subsequent independent qualification and real deployment checks belong to the operator. A preview cannot be promoted to the publication inventory.

## Risks / Trade-offs

- An existing Worker keeps its operator-owned Wrangler configuration. Document queue provisioning and manual producer/consumer configuration, retaining the existing D1, R2, Images and account-specific settings. Keep the optional backup coordinator and secrets opt-in.
- Old instructions apply zero migrations. A backup of the 1.1.0 deployment must be recoverable with tools available before the upgrade. Include project configuration, matching binaries/images, database, private objects and last healthy site output.
- Registry availability is a dated observation. A publication collision is handled by the existing immutable-identity checks. A failed local build has its own status and a retry uses a fresh output directory.

## Migration Plan

Quiesce writers and dispatch, take the coordinated 1.1.0 backup and resolve the managed template plan. Adopt matching artifacts. Configure the Worker queue for the target deployment. Run explicit migration on SQLite or D1 and verify that 0007 is the sole addition. Repeat migration, run configuration sync, restart and confirm sign-in, media and published content. Update SDK and Astro, rebuild and check served output before reopening writes. On failed cutover restore the matched 1.1.0 deployment and backup in isolation and verify it before switching traffic.
