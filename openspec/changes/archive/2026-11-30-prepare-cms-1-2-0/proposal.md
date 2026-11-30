## Why

Lace 1.2.0 ships collection bulk publication, coordinated backups, and fixes to initialization, preview navigation and SDK cancellation. The current upgrade instructions still promise zero migrations from 1.0.0, although published 1.1.0 is the immediate predecessor and the branch adds `0007_publication_groups.sql`.

## What Changes

- Add one release-preparation session after EX8A, EX8B and BP1 on the [roadmap](../../../../docs/extensibility-roadmap.md). Select 16 public npm packages on `latest`, two dual-platform images and ownership template `0.54.0`.
- Base generated upgrade instructions and acceptance fixtures on published 1.1.0. Cover the one forward migration, user-owned Worker configuration, and recovery on Node and Cloudflare.
- Prepare the release sources, then build one clean local artifact set. Hand off verification and publication commands for that exact inventory. Publication, deployment, additional features and an independent verification run are outside the requested build.

## Capabilities

### New Capabilities

### Modified Capabilities

- `alpha-release-artifacts` selects the 1.2.0 coordinates, published origin and build handoff.
- `project-generator` delivers the managed 0.53.0 to 0.54.0 upgrade instructions.
- `public-documentation` explains the coordinated 1.1.0 upgrade and recovery.
- `generated-project-acceptance` exercises populated upgrades from the published generator on both runtimes.
- `prepublication-consumer-security` binds the two migration and restore outcomes to the saved candidate.

## Impact

[Architecture §§7, 22, 25](../../../../docs/architecture/distribution.md) govern template ownership, compatibility and publication. Release metadata, manifests, generated files, upgrade fixtures, acceptance scripts, the documentation catalog and operator guides advance together. The existing database migration, queue processor and backup tooling are the shipped implementations.
