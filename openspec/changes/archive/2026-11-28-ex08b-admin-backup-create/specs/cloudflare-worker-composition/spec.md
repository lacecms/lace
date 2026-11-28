## ADDED Requirements

### Requirement: Remote backup coordinates a deployment-wide maintenance window

An opted-in Cloudflare production installation SHALL use a durable
installation-wide coordinator that remains available to the runner while
D1 or R2 is unavailable. It SHALL serialize closing writer admission
against all active work across Worker isolates. It SHALL cover requests
including authentication, MCP and media, scheduled dispatch, and deferred
or streamed work that can mutate the source. Newly blocked HTTP work
SHALL receive a temporary unavailable response. A blocked scheduled
invocation SHALL make no changes to its queued CMS work.

A separately authenticated runner-only control path SHALL report
readiness and coordinate only the fixed backup job. It SHALL remain
available during maintenance without relying on the source database or
media bucket. The runner SHALL verify the active Worker deployment and
its bindings against the fixed D1/R2 target and require exclusive control
of external writers for the window. It SHALL begin capture only after
writer admission is closed and all admitted work has positively settled.
No missing heartbeat, timeout or expired permit may be treated as proof
of quiescence. The coordinator SHALL persist the closed state across
restart until the owning run has confirmed both capture and D1 export
termination or the operator has performed the documented recovery. The
coordinator SHALL accept release for the exact current run and claim
generation. A runner crash or an unresolved export journal SHALL preserve
the fence.

#### Scenario: Concurrent ingress, cron and post-commit work cross the pause

- **WHEN** one isolate uploads media while another runs scheduled work and
  a third requests new write work after the barrier closes
- **THEN** new work is refused and capture waits for positive settlement of
  every admitted operation and its deferred writes before reading D1 or R2

#### Scenario: A permit is orphaned or a binding drifts

- **WHEN** an admitted invocation loses its completion acknowledgement, or
  the active deployment does not match the fixed D1/R2 target
- **THEN** capture is blocked and the status or operator recovery context
  identifies the issue without treating a timeout as successful drain

#### Scenario: The runner loses its connection mid-capture

- **WHEN** the runner disconnects or the coordinator is restarted during a
  remote capture
- **THEN** writer admission remains durably closed until capture
  termination is confirmed, no other capture starts, and verified
  resumption restores normal dispatch and request handling
