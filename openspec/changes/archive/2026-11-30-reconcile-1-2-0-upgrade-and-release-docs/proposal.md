## Why

An operator following the 1.2.0 Operations page encounters RC5 in the prerequisites and a pre-upgrade backup step pointing to commands first shipped in 1.2.0. Meanwhile the compatibility table still calls 1.2.0 a candidate, and the accepted documentation spec still describes the previous upgrade.

## What Changes

- Add one post-publication documentation session to the [CMS 1.2.0 roadmap step](../../../../docs/extensibility-roadmap.md#cms-120-release-preparation). The public procedure and the accepted specs must describe the same released upgrade path for their review to be complete.
- Correct the prerequisites and link the pre-upgrade backup and isolated recovery steps to the published 1.1.0 guide for each deployment. Cover these instructions with a focused documentation regression test.
- Record the verified 1.2.0 publication and exact-artifact acceptance in maintained release references. Keep owner-operated VPS and Cloudflare qualification separately attributable.
- Reconcile the five verified deltas from `prepare-cms-1-2-0` before syncing this follow-up. Preserve the RC5 cold-cache evidence limitation. Archive decisions remain with the owner.

## Capabilities

### New Capabilities

### Modified Capabilities

- `public-documentation` requires the upgrade entry point to identify backup and recovery procedures executable with the installed release.
- `alpha-release-artifacts` requires the maintained 1.2.0 release status to distinguish publication, local acceptance and real-deployment evidence.

## Impact

[Architecture §§7, 22 and 25](../../../../docs/architecture/distribution.md) govern this session. Its deliverables are public and internal documentation, a publication record, synchronized release specs and focused documentation tests. Runtime behavior, release qualification tooling, remote infrastructure exercises and selecting or publishing another release are outside its scope.
