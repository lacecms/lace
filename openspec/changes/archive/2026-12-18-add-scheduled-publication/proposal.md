## Why

Scheduled publication needs one durable record per entry that both deployment types can recover without a running browser. The [first scheduled publication session](../../../../docs/archive/scheduled-publication-roadmap.md#sp1) establishes that storage contract while preserving Lace's two content snapshots.

## What Changes

- Scope the existing `add-scheduled-publication` change to SP1. Before code, adopt an ADR for one-time publication of the latest saved draft and amend the explicit [§3 exclusion](../../../../docs/architecture/README.md#3-explicit-mvp-scope). Preserve §4.4 and [ADR 0026](../../../../docs/adr/0026-code-defined-models-two-snapshots.md).
- Add portable schedule types and repository operations for conditional storage, active-entry lookup and bounded discovery. Persist one pending appointment or its latest outcome, independent of entry revisions.
- Add a shared forward migration for SQLite and D1, with parity tests for upgrades, concurrent replacement, data integrity and indexed retrieval.
- Existing installations start with no schedules. Admin, public content, build export and immediate publication behave as before. SP1 exposes no way for a user to schedule a release.

## Capabilities

### New Capabilities

- `scheduled-publication` — Durable appointment identity, time, actor, processing metadata and latest outcome for one active entry.

### Modified Capabilities

- `content-repository-contracts` — Shared SQLite and D1 cases for storage, concurrency, migration and side-effect isolation.

## Impact

SP1 affects architecture §§3, 9–10 and 15–16, the ADR index, migration guidance under §22, packages/application, packages/db and shared test fixtures. Follow [portable ports](../../../specs/application-ports-and-commands/spec.md), [SQLite migrations](../../../specs/sqlite-schema-and-migrations/spec.md), [repository contracts](../../../specs/content-repository-contracts/spec.md) and [entry membership](../../../specs/entry-trash/spec.md). Keep the existing forward migration chain and public interfaces.

The [roadmap](../../../../docs/archive/scheduled-publication-roadmap.md) owns the remaining work. SP2 adds authorization, management commands, lifecycle integration and atomic publication. SP3 adds REST, SP4 execution and recovery, SP5 the editor and SP6 Library and acceptance. Those sessions each need a separate proposal.
