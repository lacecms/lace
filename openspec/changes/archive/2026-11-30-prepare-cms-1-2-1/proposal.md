## Why

The branch already contains the post-1.2.0 admin improvements and request-to-build diagnostics. Package them as the 1.2.1 patch and give the owner a reproducible path from reviewed source to publication.

## What Changes

- Select 1.2.1 on npm `latest`, ownership template 0.55.0, the versioned API and builder images and the regular GitHub release.
- Make published 1.2.0 the direct upgrade origin. A fully migrated SQLite or D1 installation already contains 0007. Explicit migration should add zero ledger entries on first and repeat runs.
- Update release notes, operator and generated guides, origin fixtures and acceptance receipt rules for this patch. Hand off source changes and manual commands. The owner runs the build, qualification, deployment drills and publication separately.

## Capabilities

### New Capabilities

### Modified Capabilities

- [alpha-release-artifacts](../../../specs/alpha-release-artifacts/spec.md) defines the patch coordinates and source-only handoff.
- [project-generator](../../../specs/project-generator/spec.md) describes the direct template upgrade.
- [generated-project-acceptance](../../../specs/generated-project-acceptance/spec.md) exercises the published origin and packed template.
- [prepublication-consumer-security](../../../specs/prepublication-consumer-security/spec.md) binds both populated upgrades and restores to the patch inventory.
- [public-documentation](../../../specs/public-documentation/spec.md) updates the current upgrade procedure and preserves version-specific history.

## Impact

One owner-requested release session after [CMS 1.2.0](../../../../docs/extensibility-roadmap.md#cms-120-release-preparation), governed by [architecture §§7, 22 and 25](../../../../docs/architecture/distribution.md). It depends on the [published release record](../../../../release/published-1.2.0.json) and the completed branch changes. Work covers release inputs and qualification tooling. Product features, storage changes, builds and registry mutations are outside this preparation session.
