## Why

[SP6](../../../../docs/archive/scheduled-publication-roadmap.md#sp6) completes scheduled publication. Readers need one place to find upcoming work and see what actually ran. Operators need evidence that a release survives a closed browser and can be reconciled safely after a restore.

## What Changes

- Add **Schedule** after Builds in Library on desktop and mobile. Every session with `content:read` can follow a row to the existing editor, including during an intake pause.
- Show overdue and upcoming work in **Scheduled** and the latest outcome per active entry in **Results**. Keep the selected view shareable, handle changing pages safely and distinguish CMS completion from site deployment.
- Prove the complete journey with Chromium, a controlled clock, real Node/SQLite and local Worker/D1 delivery, authenticated exports and generated Astro HTML. Cover later saves, failed attempts, cancellation, build failure and a subsequent release.
- Verify staged activation and recovery on isolated stores. Complete public editing, automation, API and operator guidance and identify external checks separately.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- [`admin-application-shell`](../../../specs/admin-application-shell/spec.md) — protected Schedule navigation, route and current location.
- [`admin-remote-state-and-lists`](../../../specs/admin-remote-state-and-lists/spec.md) — read-only schedule views, paging, refresh and session isolation.
- [`cross-runtime-product-verification`](../../../specs/cross-runtime-product-verification/spec.md) — accessible browser journeys through execution, receipts and static output.
- [`local-operations-verification`](../../../specs/local-operations-verification/spec.md) — rollout, paused restore and recovery evidence for both runtimes.
- [`public-documentation`](../../../specs/public-documentation/spec.md) — guidance from authoring and automation through deployment and rollback.

## Impact

Depends on [SP4](../../../../docs/archive/scheduled-publication-roadmap.md#sp4) execution and [SP5](../../../../docs/archive/scheduled-publication-roadmap.md#sp5) editor management. Extend Admin, verification fixtures and guides under architecture [§10](../../../../docs/architecture/publication.md), [§12](../../../../docs/architecture/api.md), [§14](../../../../docs/architecture/security.md), [§§15–16](../../../../docs/architecture/runtimes.md), [§17](../../../../docs/architecture/admin.md), [§20](../../../../docs/architecture/workspace.md), [§21](../../../../docs/architecture/deployment.md) and [§22](../../../../docs/architecture/distribution.md).

Reuse the [list contract](../../../specs/rest-contracts/spec.md), [appointment semantics](../../../specs/scheduled-publication/spec.md) and [editor controls](../../../specs/admin-draft-editor-publication/spec.md) unchanged. No new permission, endpoint, migration, execution path or production activation. Exclude calendar and bulk controls, notifications, history, recurrence, automatic unpublication, delegated schedule operations and release or remote deployment work.
