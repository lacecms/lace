## Why

When an editor reports that a publication did not reach the site, the response request ID locates the HTTP log. Today that record lacks the committed entry, model and outbox event identities needed to find its covering build. [Architecture §21](../../../../docs/architecture/deployment.md#21-observability-and-operations) already requires these fields, and the [verification guide](../../../../docs/verification.md#limits) records the gap.

## What Changes

- Add one operational maintenance session following [EX3, typed outbox events](../../../../docs/extensibility-roadmap.md#step-ex3--typed-outbox-events). Join a content mutation to its actual committed receipt and the existing build history on both runtimes.
- Cover single-entry REST commands, the supported MCP entry mutations and browser collection publication. Preserve distinct meanings for a committed change, an idempotent replay, group admission and a completed build.
- Verify the operator workflow on Node/SQLite and Worker/local D1 and update the operations guides with a worked lookup.

## Capabilities

### New Capabilities

### Modified Capabilities

- `hono-app-factory` defines the bounded mutation metadata emitted with the existing request completion log, including its connection to a bulk group.
- `local-operations-verification` requires evidence that a request leads to the correct committed event and build across both runtimes.

## Impact

[Publication §10](../../../../docs/architecture/publication.md) owns transaction and coalescing semantics. [Security §14](../../../../docs/architecture/security.md) governs log disclosure. The change touches the shared write plans and their adapters, application command results, request logging and verification. A persistent audit trail, tracing service, new endpoints, schema migrations and release preparation are outside this session.
