## Why

[SP2](../../../../docs/archive/scheduled-publication-roadmap.md#sp2) can safely execute one appointment, and [SP3](../../../../docs/archive/scheduled-publication-roadmap.md#sp3) exposes it to session clients. [SP4](../../../../docs/archive/scheduled-publication-roadmap.md#sp4) lets an installation run overdue work without a browser and recover after downtime, lost delivery or an interrupted claim.

## What Changes

- Run one bounded, drainable poller in Node development and in the VPS dispatcher. Resume from SQLite after restart.
- Use the existing Worker minute trigger to rotate up to four notifications with one indexed D1 write. Deliver one appointment per invocation through `PUBLICATION_QUEUE`, preserving publication groups, Trash and ordinary post-commit dispatch.
- Let operators enable processing before opening intake, pause intake alone to drain, and start a restored installation with both paused. A missing Queue keeps Worker scheduling unavailable while immediate publication remains usable.
- Document activation, inspection and recovery. Verify backup fencing, sanitized diagnostics and complete invocation budgets on local D1. Exercise both deployments with the same publication semantics.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- [`scheduled-publication`](../../../specs/scheduled-publication/spec.md) — activation, delayed execution, recovery and operational evidence.
- [`content-repository-contracts`](../../../specs/content-repository-contracts/spec.md) — atomic notification rotation separate from read-only discovery.
- [`node-api-composition`](../../../specs/node-api-composition/spec.md) — bounded polling, restart and shutdown.
- [`vps-composition`](../../../specs/vps-composition/spec.md) — dispatcher ownership, coordinated settings and backup drain.
- [`cloudflare-scheduled-dispatch`](../../../specs/cloudflare-scheduled-dispatch/spec.md) — minute recovery, failure isolation and complete D1 budgets.
- [`cloudflare-worker-composition`](../../../specs/cloudflare-worker-composition/spec.md) — strict Queue routing, unavailable delivery, backup permits and post-commit work.

## Impact

Follow [ADR 0037](../../../../docs/adr/0037-scheduled-publication.md) and architecture [§10](../../../../docs/architecture/publication.md), [§12](../../../../docs/architecture/api.md), [§14](../../../../docs/architecture/security.md), [§§15–16](../../../../docs/architecture/runtimes.md), [§§18 and 21](../../../../docs/architecture/deployment.md) and [§22](../../../../docs/architecture/distribution.md). Update the staged activation language during apply. Reuse migration 0009, the existing SP2 lease, authority and atomic publication rules, and the [SP3 session contract](../../../specs/hono-app-factory/spec.md).

Changes touch the shared SQL repository, application diagnostics, delivery contracts, server composition, both platform packages, API entry points, Compose settings, tests and runtime guidance. No new queue, cron trigger, external dependency, migration, HTTP operation or delegated permission. Scheduled groups, recurrence, automatic unpublication, the editor (SP5), overview, browser acceptance and full rollout verification (SP6) remain out of scope.
