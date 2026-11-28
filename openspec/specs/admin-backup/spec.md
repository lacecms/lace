# admin-backup Specification

## Purpose

Lets administrators request a coordinated capture and inspect its latest
confirmed outcome across the supported production runtimes.

## Requirements

### Requirement: Backup operations require a privileged browser session

`GET /api/v1/admin/backups/status` and `POST /api/v1/admin/backups` SHALL
require a live browser session with `settings:manage`. The routes SHALL use
the existing credential, origin, validation and protected no-store
response conventions on both runtimes. Public, build-token, import-token
and delegated callers SHALL have no access to either operation.

The POST SHALL require a valid `Idempotency-Key` and a closed JSON request
containing only `expectedLatestRunId`, set to the last observed run ID or
`null`. It SHALL return `202` with the assigned run ID only after durable
acceptance. No request may choose source resources, a destination, a path,
a command, credentials, or a restore operation.

#### Scenario: Access is checked before backup coordination

- **WHEN** an editor, viewer, unauthenticated caller, delegated actor or
  automation credential reads or attempts to request a backup
- **THEN** the operation is denied under the standard authorization rules
  before any runner work or protected status read

#### Scenario: A browser submits invalid or foreign input

- **WHEN** a signed-in administrator sends a mutation from an untrusted
  origin, omits the idempotency key, or supplies a malformed or extended
  payload
- **THEN** the server rejects the request and creates no job

### Requirement: Backup admission is durable and exclusive

The coordinator SHALL atomically enforce availability, the latest-run
precondition, actor-scoped idempotency and one active run per installation.
Replaying an accepted request while it is the latest run SHALL resolve to
that run, including after coordinator restart. A different request made
while a run is active or with stale latest-run state SHALL return a
machine-readable conflict. An older replay SHALL never start another run
after the latest run advances. Disabled or unavailable installations SHALL
reject start without queuing work.

#### Scenario: Two tabs confirm and one response is lost

- **WHEN** two administrators request a backup concurrently with the same
  observed state and the accepted response is interrupted
- **THEN** exactly one job exists, the other request receives a conflict
  when reachable, and replay of the accepted request resolves to the same
  job even after restart

#### Scenario: No ready runner is configured

- **WHEN** backup is unconfigured, the runner is unavailable or the
  installation is already in an unresolved maintenance window
- **THEN** the API reports the applicable unavailable or conflict state
  and queues no additional job

### Requirement: Status reports the latest confirmed run without exposing the archive

The status response SHALL distinguish disabled, unavailable, ready with no
runs, and a known latest run. When available, the latest run SHALL carry an
opaque ID, accepted time, phase, available start and finish times, and
bounded failure and recovery information. Phases SHALL distinguish
queued, preparing, capturing, resuming, succeeded and failed. A verified
capture time SHALL be recorded separately from service recovery. A run
SHALL be succeeded only after the archive has been verified and managed
service has recovered. Status survives runtime and runner restarts and
SHALL never infer success from a request acceptance, lost connection, or
partial output.

The API SHALL exclude archive contents, paths, resource identifiers,
credentials, signed URLs and subprocess or upstream diagnostics. This
capability SHALL expose no archive access or restore mutation.

#### Scenario: Capture succeeds and service recovery fails

- **WHEN** capture has verified the archive but resumption cannot be verified
- **THEN** durable status preserves the verified capture time and identifies
  recovery as incomplete or failed, with a safe action for the operator

#### Scenario: The CMS returns after its maintenance window

- **WHEN** the application or runner restarts and an administrator loads the
  current status
- **THEN** the last confirmed phase or recorded outcome is available without
  using the application database or the archive as the backup-job journal
