## Context

EX8A writes a private v1 directory after verifying SQLite or D1 and
originals in S3 or R2. The CLI treats `--quiesced` as the operator's
confirmation. Compose can stop its writer containers, but the current Node
server closes sockets without proving application work has settled. Worker
requests and cron can overlap across isolates, and post-commit and account
work can outlive the HTTP response. A D1 export can also block the session
database. See the [EX8A design](../2026-11-25-ex08a-backup-restore-cli/design.md),
[Worker lifecycle](https://developers.cloudflare.com/workers/runtime-apis/context/#waituntil)
and [D1 export behavior](https://developers.cloudflare.com/d1/best-practices/import-export-data/#known-limitations).

## Goals / Non-Goals

**Goals**

- Share the admin interaction, job outcomes and EX8A archive across both
  platforms. Keep the coordinator and runner usable through CMS maintenance.
- Make stop, capture and restart recoverable from an interrupted step with
  durable evidence of ownership and service state.

**Non-Goals**

- Live snapshots, archive downloads, scheduling, retention and recovery
  controls in the browser. See [proposal.md](proposal.md) for deployment scope.

## Decisions

### 1. Separate the serving application from the backup runner

Keep strict request, status and error schemas in `packages/contracts`.
Put the permission-checked backup use cases and the coordinator port in
`packages/application`. Wire the session-only routes and OpenAPI through
`packages/server` using its route policy declarations. Register the same
shapes on both platforms, including disabled status and a typed unavailable
response. The Node and Cloudflare compositions provide optional adapters.
Packages shared with the Worker do not import the CLI, Docker or filesystem.

Implement `lace backup runner --config <file>` in `packages/cli`. A
supervised instance on an operator-controlled host is bound to one
installation. Pin an installed CLI release, a verified source, an archive
root and a scratch/journal directory. A private per-installation host lock
serializes runner ownership. Use versioned, bounded messages and fixed
argument arrays. The runner never accepts a browser-provided command,
path, resource selector, executable, environment value or restore request.
Give credentials only to the component that uses them. The Compose capture
subprocess receives the existing target-scoped settings and has no runner
control credential. The remote runner calls the capture pipeline in the
matching CLI with a managed D1 transport. The owner keeps deployments,
upgrades, direct CLI writers and independent provider writers out of this window.

Running in the request handler would tie capture and recovery to the
process being paused. Reusing the CMS outbox would tie coordination to the
same data stores being captured. The independent runner reuses the existing
CLI and its full-size archive streaming on both platforms.

### 2. Keep run identity and status independent of CMS data

The authoritative state is a runner-owned durable record on Compose and
one SQLite-backed Durable Object per installation on Cloudflare. Use an
atomic, crash-safe update on the host and a short storage transaction in
the Durable Object. Keep the latest run, accepting actor and key,
timestamps, capture proof, recovery state and claim generation. Runner
claims and transitions must match the current run and generation. Persist
the phase and any next side effect's identities before the side effect.
Use bounded preflight deadlines and heartbeat freshness for availability.
Heartbeat loss never releases a capture claim or reopens admission.

Compare `expectedLatestRunId` and claim the slot in the same atomic update.
Treat a matching latest actor/key and the same input as a replay before
checking the precondition. A different payload with that key, a competing
request or an older observed run gets a conflict. Keep actor and key
internal. The previous run ID cannot become current again, so an old
retry cannot create a new run after latest state advances. Respond only
after the accepted record is durable. An early connection loss is handled
by reading current state or retrying that same key and precondition.

Expose a narrow read model with configuration/availability, the latest
phase and timestamps, and safe reason codes mapped to fixed guidance.
Record capture completion before resumption. Health verification closes
the successful run. If resumption needs intervention, report failure
and retain the verified capture time and operator action. A run with
outstanding recovery blocks new admission even if its display phase is
failed. Idle status has no polling load. Settings uses TanStack Query's
existing session recovery, confirmation and stale-state patterns and polls
only when a run or an unresolved submission needs reconciliation.

### 3. Verify and stop the managed Compose writers

Provide an opt-in host service setup and Compose overlay for both generated
and repository production templates. Bind only the dedicated runner Unix
socket into the API through a runner-owned directory. Apply explicit socket
permissions for the API identity. The narrow socket protocol allows
enqueue and latest-status read. Nginx, builder and dispatcher lack access.
Only the host service owner controls the selected Docker project. Its
archive and journal directories are absent from the serving service mounts.

Preflight resolves the fixed Compose file and project, validates its
effective mounts, storage binding and API image, and records concrete
writer container identities and prior running state. Use
installation-specific process drain hooks and require clean exit from the
verified containers. Stop admission in the dispatcher first and allow its
current cycle to settle while the builder and API can still respond. Then
drain the builder when present and finally the API. Track actual handler,
deferred, upstream-write and child-process settlement. An HTTP connection
closing, a kill, or an uncertain write outcome is insufficient. Keep SILO
and Nginx running. Fencing and verification cover config/setup commands,
alternate writers and competing maintenance under the operator's exclusive
control. Recheck writer identities and stopped state before capture and
before accepting the result.

Use the matched release's one-shot API image entry with its normal source
mount, private storage network and a private per-run archive projection.
Launch under a recorded unique identity that can be reconciled against
Docker labels after a host-runner restart. Resume only services the run
stopped and that had been running at admission, with API health before
dependent services. Retain the existing static volume and verify the
managed writer services and ingress recover. No-site uses the same flow
without a builder. A direct Docker socket bind into the CMS would give
the serving process control of unrelated workloads.

### 4. Fence Cloudflare invocations before running the same CLI remotely

Use one Durable Object for each configured installation because the
decision to stop admission must serialize across isolates. Keep only
short permit, job and transition operations in the object. Its storage
has no CMS content. Keep coordinator state durable, use the pinned
Wrangler-compatible class export and migration mechanism in the opt-in
configuration, and preserve the class identity across releases. An
in-isolate flag or eventually consistent cache cannot prove that another
isolate has stopped writing. [Durable Object storage](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/)

Acquire a permit before any enabled Worker invocation touches D1 or R2,
including authentication and reads with write side effects, service
binding entry points, scheduled dispatch and live preview or MCP work.
Pure static assets and liveness can bypass admission only where they
cannot reach source stores. Capture waits for all permits to positively
settle. Keep the parent permit through deferred `waitUntil` and streams
that may write. An operation releasing a permit must have awaited all
store effects and their bounded cleanup, including failure paths. A
discarded or ambiguous provider operation keeps an unresolved permit.
Once the coordinator closes admission, use generic `503` responses for
new in-scope HTTP work and skip new scheduled work while preserving
durable CMS queues. If an enabled coordinator cannot be reached, fail closed
for work that could reach source stores. Status polling can be temporarily
unavailable because browser authentication depends on D1.

Reserve an exact same-installation HTTPS runner control path outside the
ordinary API/auth flow. Authenticate its fixed bounded protocol with a
dedicated, operator-rotatable service secret and no browser credential
fallback. Dispatch to the coordinator without constructing a D1/R2
runtime or passing the writer fence. Control calls claim a queued job,
inspect the fence and publish owned transitions. They do not admit new
backup requests, release someone else's fence or mutate CMS data.

The external runner uses a separate read credential for deployment
inspection. Before claiming readiness and again before capture, verify
the selected account, Worker, active single-version deployment and
the `DB`, `MEDIA` and coordinator bindings against the fixed deployment
and backup CLI configuration. Refuse mismatches or ambiguous resource
identities. Keep deployments and direct D1/R2 writers under exclusive
operator control through resumption. Invoke the EX8A D1/R2 capture pipeline
with the managed export transport only after confirmed drain. Verify capture
and the remote export have ended before releasing the exact fence generation. A
lost connection or stale permit cannot reopen it. Use a separate
readiness check after reopening. Preserve queued dispatch for the next
normal invocation. [Worker deployment and binding inspection](https://developers.cloudflare.com/api/resources/workers/subresources/scripts/)

For managed capture, call the D1 export API with the selected account and
database and stream its completed SQL download into the existing archive
pipeline. Preserve the manual Wrangler commands. The owner-only run journal
records an export intent before the initial request, then the provider
bookmark before another poll and the terminal outcome before downloading
SQL. Bind every checkpoint to the run, generation and D1 identity. The
journal holds neither provider credentials nor download URLs. Use the
selected D1 credential for the API and download through the returned HTTPS
URL without that credential. Apply bounded redacted I/O.

After interruption, recover a known export by polling its saved bookmark
until D1 confirms a terminal result. A provider-confirmed result releases
only the export barrier. Archive verification and CMS readiness are separate
checkpoints. An initial request with no durable response or a bookmark with
no confirmed terminal outcome leaves the export unresolved. Keep writer
admission closed and require the operator to verify termination through
the documented recovery path. A timeout, successful unrelated request or
missing local process supplies no termination proof. Never repeat the
initial export request for the same run.
[D1 Export API](https://developers.cloudflare.com/api/resources/d1/subresources/database/methods/export/)

### 5. Reconcile failed maintenance without replacing a trusted outcome

Treat preflight, drain, capture and resumption as recoverable checkpoints.
On restart use recorded container/process identities or remote claim state
before taking any action. If an archive and a durable confirmed result
match, resume from that checkpoint. If interrupted before recording
verified completion, preserve the directory and report interruption.
Do not relaunch capture for that request. In normal failures recover the
owned running services or fence after proving the capture and child
operations have ended. An ambiguous remote export or writer permit keeps
the run blocked for operator reconciliation. If the journal proves
capture never started, drain failure can return the installation to
service while preserving the unresolved permit and blocking new captures.
Provide a local runner recovery mode bound to the recorded run ID and
generation. The operator must verify the actual side effects have stopped
before clearing an unresolved claim or permit. The recovery mode uses the
same host lock, verifies target identity and records its outcome.

Logs carry run ID, phase, duration and safe reason only. Never forward
provider payloads, paths or archive contents to the admin. Keep
operator-level maintenance diagnostics local and sanitized, even when
API authentication cannot run. In particular, test the case where the
backup is verified but a service fails to resume.

## Risks / Trade-offs

- **Maintenance interrupts CMS traffic and API-hosted media.** Explain
  the effect before confirmation. Preserve the published static assets
  and restore normal service automatically when safe.
- **Coordination adds a per-installation dependency on Cloudflare.**
  Scope admission to paths that can reach the source, keep transactions
  short and verify enabled request latency and dispatch/D1 budgets. Gate
  production use on a real-account round trip that includes concurrent
  invocations and release/permission checks.
- **A crash can leave uncertain provider work.** Prefer a visible failed
  run and documented ownership recovery to expiration-based reopening.
  Rehearse controller restart, interrupted export and unreachable
  writer cases with disposable resources.

## Migration Plan

Update the architecture and roadmap first during apply. Ship matching
runner, API/admin, builder and Worker packages with managed template
changes through the existing hash-checked upgrade. The default remains
disabled until an operator configures the matching host service or remote
binding and verifies readiness. Provision the Durable Object separately
from D1 migration on Cloudflare. The EX8A manifest and CLI restore inputs
stay compatible. To roll back or disable, resolve any accepted run,
confirm no capture is still active and resume the installation before
removing runner configuration. Keep the coordinator journal and archives
for inspection independently of the CMS deployment.
