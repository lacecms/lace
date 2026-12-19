## Context

[SP1](../../../../docs/archive/scheduled-publication-roadmap.md#sp1) provides the data layer for one-time scheduled publication. [Architecture §3](../../../../docs/architecture/README.md#3-explicit-mvp-scope) still excludes scheduling. During apply, adopt the scope decision and update the architecture before changing source. The decision covers the latest saved draft at execution, including later authorized edits and delayed runs. SP1 only persists metadata.

Each entry already owns a mutable draft and an optional independent published snapshot. A schedule targets the entry because later saves must remain eligible. Putting a timestamp on a snapshot would couple schedule changes to content edits. Retaining a frozen copy would introduce a third content state and release the wrong revision.

## Goals / Non-Goals

Provide a typed, indexed record that survives process restarts and can represent every pending or terminal state. Guarantee one row per entry and conditional replacement without mutating content. Verify storage independently on both supported databases.

SP1 has no user-facing commands, account checks, claims, retry loop, publication changes, hooks into Trash moves, queue delivery, HTTP handlers, DTOs or Admin screens. The API and runtime remain unwired. Later sessions extend these contracts with authorization and guarded transitions.

## Decisions

### One current record

Declare `entry_publication_schedules` in the shared Drizzle schema. Use the entry ID as primary key and a foreign key to `content_entries` with cascading physical deletion. Use active-entry predicates on reads, candidate selection and new writes. Retaining an entry in Trash is distinct from physical deletion. SP2 will cancel work during the move before any schedule is admitted in production.

| Group | Stored values and constraints |
| --- | --- |
| Identity | Unique appointment ID, entry ID, opaque non-null version and scheduling actor ID. Keep actor attribution across account removal. |
| Timing | Requested UTC epoch milliseconds, created and updated times. Separate retry eligibility and next notification time from the requested instant. |
| Processing | Non-negative attempt count and lease generation, optional lease deadline. New pending records start unclaimed with zero attempts and both eligibility times set to the requested instant. |
| Replay | Latest management operation, actor, request key and canonical input digest. Keep the scheduling actor separate from a later cancelling actor. |
| Outcome | Pending has no completion data. Published requires completion time, revision and target public version. Already current carries completion time and revision without a build target. Failed and cancelled carry completion time and a safe reason. Terminal rows have no live lease or due work. |

Validate closed states, safe integer times and consistent optional fields in the portable mapping and shared SQL constraints. Never store draft payloads, private validation values, credentials or a reference to a disposable published snapshot. The receipt must survive normal snapshot replacement. Keep the result until the next appointment or permanent removal.

### Portable storage boundary

In packages/application define discriminated values, a focused read port and a guarded pending-write contract separate from REST and runtime delivery. In packages/db compile shared SQL and map typed outcomes. Keep Cloudflare and Node APIs inside their adapters. Contract fixtures in packages/test-utils exercise the same cases against both stores.

- Lookup returns detached schedule metadata or absence. An active entry with no row is unscheduled. A missing or inactive entry cannot accept a pending record.
- Creation requires expected absence. Replacement requires the exact observed version, writes a new appointment ID and version and clears prior processing and outcome data. A stale write returns a typed conflict. Use a single conditional insert or update guarded by active membership, with an atomic SQLite transaction or D1 batch if more statements are needed. Never implement this as a read followed by an unconditional upsert.
- Use bounded, indexed reads for eligible pending rows ordered by processing time and ID and separately for notification time and ID. Filter out future, inactive, terminal and unexpired leased rows. An expired lease can become discoverable again. Candidate reads never claim work. Preserve indexed order for pending appointments by requested time ascending and results by completion time descending, with ID tie-breakers. SP3 owns joined list queries and cursors.
- Exercise terminal shapes by seeding repository fixtures. Do not expose a generic successful-completion setter. SP2 will commit the published result together with the existing standalone publication plan, including public version and build work.

### Boundaries and verification

No production route, importer, MCP tool or maintenance loop calls the new write port in SP1. Treat metadata as private and leave draft, published and preview reads, routes, public exports, version and outbox unchanged. Use two connections or independent adapters to test contended writes. Inspect query plans with a mixed dataset and repeat storage reads after reopening the database.

## Risks / Trade-offs

- A shared schema can drift between adapters. Generate one migration and run identical round-trip, constraint and index fixtures on migrated SQLite and local D1.
- A separate row introduces indexes and a join for active membership. Verify bounded selection under backlog and equal timestamps. Keep per-statement binds and batch sizes inside the [runtime budgets](../../../../docs/architecture/runtimes.md).
- Old backup data can later include pending work. SP4 owns the operator processing pause and SP6 verifies reconciliation before resuming. SP1 enables no processing.

## Migration Plan

Follow the [migration policy](../../../../docs/database-migrations.md). Generate the next forward Drizzle migration after 0008 with its journal and snapshot. Preserve all earlier migrations and release-specific upgrade instructions. Test a clean install, upgrade of populated databases and a second run with zero new steps. Existing entries require no backfill.

Document coordinated backup, draining writers and deploying matching binaries with the new ledger. Repair forward or restore a verified compatible database, objects and matching release. No live down-migration. Keep production intake disabled through this session.
