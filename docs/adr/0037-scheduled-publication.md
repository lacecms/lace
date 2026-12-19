# ADR 0037 — One-time publication of the latest saved draft

Accepted 2026-12-18. Amends [§3](../architecture/README.md#3-explicit-mvp-scope)
and preserves [ADR 0026](0026-code-defined-models-two-snapshots.md).

## Context

A publisher may choose a release time while others finish editing. A frozen
copy would require another content state and omit later corrections. Pinning
a revision would interrupt this workflow on every save. A browser timer
cannot recover after the publisher leaves or the deployment stops.

## Decision

Allow one appointment per active entry, including globals and route-less
records. A browser user with `content:publish` may create, replace or cancel
it. Require explicit consent to publish the latest saved draft. This includes
later authorized saves by editors, imports and MCP, even after the requested
instant during downtime. Unsaved changes remain private. Warn writers and
show the appointment to authenticated content readers. Delegated clients
gain no schedule operation.

The requested instant is a lower bound. Run at the first opportunity when
due, rechecking the last scheduler's current account and publication authority
independently of session expiry. Keep draft authorship separate. Revalidate
the saved draft, its revision, dependencies and route at execution. Commit a
successful publication and its receipt atomically under the ordinary
[publication rules](../architecture/publication.md). Deployment can finish later.

## Consequences

Private entry metadata holds at most the pending appointment or its latest
result. No route is reserved and no draft is copied. A new appointment replaces
that history. Recurrence, automatic unpublication and scheduled groups remain
outside scope. The [archived roadmap](../archive/scheduled-publication-roadmap.md)
records the rollout. Keep intake disabled until execution and recovery
are configured for the deployment.
