# ADR 0036 — Coordinate managed backups outside serving runtimes

Accepted 2026-11-26. Implements the operational boundary selected in
[EX8B](../../openspec/changes/archive/2026-11-28-ex08b-admin-backup-create/proposal.md).

## Context

Lace captures the database and original media under a single maintenance
window. A browser request can initiate capture, but its serving runtime may
stop or lose access to the database during the window. The archived EX8A
contract defines the private archive and isolated restore.
[Operational CLI](../../openspec/specs/operational-cli/spec.md)

## Decision

An operator-managed runner executes the matching backup CLI after verifying
writer quiescence. It owns the fixed target and archive root and remains
available while the CMS is paused. Admin uses the Settings permission and can
only enqueue the fixed operation and read its latest status. A durable
coordinator holds ownership and records both verified capture and service
recovery. An interruption preserves the last confirmed checkpoint.

Compose isolates host control from the API through a dedicated socket. The
host runner holds the job journal and drains the selected containers while
preserving static release serving. Cloudflare uses a Durable Object with
short atomic admission and job transitions. Its separately authenticated
runner protocol works independently of D1 and R2. The writer gate waits
for positive settlement across isolates and holds during capture until
termination is confirmed.

## Consequences

Both deployments require explicit setup. CMS traffic and API-served media
can be temporarily unavailable. Cloudflare installations depend on the
coordinator for admission once enabled. Manual capture and restore keep the
EX8A archive contract, and a capture started from the browser is restored
through the same CLI.

Request-local coordination would be lost when the serving process stops.
Storing backup jobs in the CMS database would make coordination depend on
the database being captured. An eventually consistent maintenance flag
cannot serialize closure with writer admission across Cloudflare isolates.
