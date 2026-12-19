## Why

[SP2](../../../../docs/archive/scheduled-publication-roadmap.md#sp2) lets an application manage and process one appointment. [SP3](../../../../docs/archive/scheduled-publication-roadmap.md#sp3) gives browser clients a way to inspect it, change it safely from competing tabs and find pending work or the latest results across the site.

## What Changes

- Add session-only GET, PUT and DELETE at `/api/v1/admin/entries/{entryId}/publication-schedule`. Readers see server time, intake availability and committed state. Publishers can schedule, replace and cancel with independent schedule and draft preconditions and safe retries.
- Add session-only GET at `/api/v1/admin/publication-schedules` with bounded pending and results views, saved titles, model labels and scheduler attribution. Reject stale and mismatched continuations.
- Describe and validate all four operations through shared Valibot contracts, Hono policies and generated OpenAPI. Update architecture §§12 and 14 during apply.
- Exercise enabled intake with the controlled SP2 processor on SQLite and local D1. Keep production intake disabled while allowing reads, cancellation and authorized replay.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- [`scheduled-publication`](../../../specs/scheduled-publication/spec.md) — authorized entry and site-wide reads, availability and attribution.
- [`content-repository-contracts`](../../../specs/content-repository-contracts/spec.md) — active-entry projections and deterministic indexed pagination on both stores.
- [`rest-contracts`](../../../specs/rest-contracts/spec.md) — strict schedule requests, results, errors and continuations.
- [`hono-app-factory`](../../../specs/hono-app-factory/spec.md) — route security, command dispatch, replay and OpenAPI parity in both runtimes.

## Impact

Follow [ADR 0037](../../../../docs/adr/0037-scheduled-publication.md), architecture [§10](../../../../docs/architecture/publication.md), [§12](../../../../docs/architecture/api.md), [§14](../../../../docs/architecture/security.md), [§§15–16](../../../../docs/architecture/runtimes.md) and the existing [actor boundary](../../../specs/authentication-and-actor-boundary/spec.md). Extend `packages/application`, `db`, `contracts`, `server`, shared fixtures and the Node and Worker API compositions. Regenerate `apps/api/openapi/api-v1.json`.

Reuse migration 0009 and SP2 command semantics. Preserve entry ETags, immediate publication, public reads, exports and delegated allowlists. No production activation, polling, Queue delivery or recovery wiring (SP4), editor (SP5), overview UI or rollout (SP6).
