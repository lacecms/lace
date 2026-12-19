## Why

[SP1](../../../../docs/archive/scheduled-publication-roadmap.md#sp1) stores appointments but cannot execute them. [SP2](../../../../docs/archive/scheduled-publication-roadmap.md#sp2) must let a publisher authorize later edits while preventing a stale processor from publishing after cancellation, replacement or loss of authority.

## What Changes

- Add portable session commands to schedule, replace and cancel one appointment for an active entry. Check the observed schedule version, consent, future instant and saved draft on admission. Replay the latest identical command safely.
- Process one due appointment under a bounded lease. Recheck the last scheduler's account and the latest saved revision at commit. Record a publication, an already-current result or a safe failure, with bounded recovery from interruptions and races.
- Commit a new public snapshot, projections, preview invalidation, version increment, ordinary build request and receipt together. Leave deployment to existing dispatch.
- Cancel pending work in successful immediate and grouped publications, unpublication and moves to Trash. Preserve appointments across draft edits, reverts, replays and skipped rows.
- Prove these behaviors with a controlled clock, competing writers and rollback tests on Node SQLite and local D1. Keep production intake and background execution disabled.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `scheduled-publication` — Publisher commands, latest-command replay, claims, validation, atomic outcomes and recovery.
- `content-use-cases` — Effects of existing publication, draft and Trash operations on pending appointments.
- `content-repository-contracts` — Shared concurrency, isolation and failure guarantees for both stores.

## Impact

Use [ADR 0037](../../../../docs/adr/0037-scheduled-publication.md), architecture [§§3–4](../../../../docs/architecture/README.md), [§9](../../../../docs/architecture/data-model.md), [§10](../../../../docs/architecture/publication.md), [§14](../../../../docs/architecture/security.md) and [§§15–16](../../../../docs/architecture/runtimes.md). Extend [appointments](../../../specs/scheduled-publication/spec.md), [content commands](../../../specs/content-use-cases/spec.md) and [shared fixtures](../../../specs/content-repository-contracts/spec.md) in `packages/application`, `packages/db`, the platform adapters and `packages/test-utils`. Reuse migration 0009, [group publication](../../../specs/collection-bulk-publication/spec.md), [Trash](../../../specs/entry-trash/spec.md) and [build dispatch](../../../specs/site-build-dispatch/spec.md).

Only a committed publication changes public output. No public schedule metadata, route reservation, new credential scope, scheduled groups, recurrence or automatic unpublication. SP3 owns HTTP and lists, SP4 polling, Queue delivery and recovery wiring, SP5–SP6 Admin and end-to-end rollout.
