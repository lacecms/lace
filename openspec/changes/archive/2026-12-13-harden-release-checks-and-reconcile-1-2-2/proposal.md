## Why

Lace shipped 1.2.2 on 2026-12-04, but maintained guidance still calls it a candidate and gives conflicting upgrade instructions. A new stable version can skip populated upgrade checks in both the runner and receipt validator, and reviewed PRs can change after their last full acceptance run.

## What Changes

This is one post-EX8 maintenance session for the [1.2.2 handoff](../../../../docs/archive/extensibility-roadmap.md#cms-122-patch-preparation). It reconciles one published baseline with the checks that must protect its successor. The runner, evidence reader and guidance must agree on the same origin. CI enforces those contracts while the roadmap closes. No new roadmap feature is selected.

1. Require both populated upgrade and isolated restore proofs for every new stable release. Preserve historical receipt validation.
2. Correct Getting Started and the generated upgrade guidance to follow 1.2.0 → 1.2.1 → 1.2.2.
3. Record immutable 1.2.2 publication evidence and distinguish local acceptance from dated owner checks.
4. Include the publication Queue in the Cloudflare operator handoff before deployment.
5. Reconcile architecture §7 and the upgrade spec with the shipped requirement for an explicit `site` record.
6. Run a small mandatory Admin browser suite in CI and repeat opt-in generated acceptance on new commits to labelled PRs.
7. Archive the completed extensibility roadmap, remove obsolete backlog claims and retain the RC5 owner decision. RC5 OpenSpec archival is a separate owner action.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `alpha-release-artifacts` — published 1.2.2 identity and evidence required for stable receipts.
- `prepublication-consumer-security` — mandatory populated upgrade and restore on both local runtimes.
- `generated-project-acceptance` — packed 1.2.2 template coverage and opt-in acceptance on updated PRs.
- `public-documentation` — consistent upgrade path and Cloudflare Queue instructions.
- `upgrade-planner` — unambiguous required site record for both inputs.
- `workspace-governance` — mandatory Admin browser coverage and maintained planning references.

## Impact

[Architecture](../../../../docs/architecture/README.md) §§4.8, 7, 18, 20–22 and 25 govern this change. It depends on the published release assets, the verified 1.2.1 origin, existing CLI fixtures and Playwright harness. It touches release scripts and records, CI, tests, documentation and planning indexes. The existing [doctor contract](../../../specs/environment-doctor/spec.md) stays intact.

No release selection, publication, deployment, real VPS upgrade rehearsal, production backup test, data migration, API change or change to video playback or controls is included. No other OpenSpec change is applied, synced or archived by this work.
