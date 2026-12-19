## Context

[SP1](../../../../docs/database-migrations.md#scheduled-publication-metadata) supplies one row per entry, independent versions, command identity and due indexes. Its conditional storage operation checks membership and version. It cannot alone admit a validated command. [Architecture §10](../../../../docs/architecture/publication.md) already defines the public mutation. [SP2](../../../../docs/archive/scheduled-publication-roadmap.md#sp2) connects these two boundaries.

## Goals / Non-Goals

Expose deterministic application operations for a future session adapter and a processor accepting one schedule ID. A caller supplies the clock and ID source. Tests can enable admission and invoke the processor directly. Keep discovery read-only and leave notification rotation, scheduling loops, HTTP, UI and production activation to later sessions.

## Decisions

### Separate management from execution

In `packages/application` add focused ports beside `ports/publication-schedules.ts` and orchestration under `content/`. Keep SQL and runtime types out of both. In `packages/db` extend the shared schedule repository with guarded operations using the existing plan executors from `node-repository` and `packages/platform-cloudflare/src/repository`. Use a SQLite transaction or one prepared D1 batch per multi-statement mutation, including admission evidence. Preserve the low-level SP1 storage contract without exposing it as an unchecked management command.

Use the session permission helper before any entry or replay lookup. Bind the latest request key to actor and entry. Digest a fixed canonical tuple of operation, entry, actor, observed version and, for scheduling, observed revision, UTC milliseconds and acknowledgement. Exclude generated IDs, clock readings and credentials. Check shape and active membership, then resolve identical replay or key conflict before mutable checks such as the deadline and intake availability. Classify a racing identical winner from durable evidence. Retaining one command is sufficient because older writes still require their original observations.

For a new appointment share standalone draft preparation and admission predicates. Check the observed draft even without conditional fields. Bind active membership, schedule absence or exact version, draft ID and revision, model identity and synchronized structure/projection hashes, current authority and applicable route and dependency checks to the conditional write. Sample the clock again after validation. A check followed by the unmodified SP1 store call would admit a raced save. Generate no durable publication or route at this stage.

Treat the opaque version as the publisher's observation of an appointment or result. Rotate it on replacement and settlement. Keep it stable through claims and retry delays so a publisher can cancel leased work. Manual cancellation swaps in the cancelling command identity while retaining the scheduler. Automatic cancellation keeps the scheduling command. A replacement gets a new schedule ID, scheduler and zeroed work counters. No lease can transfer between IDs.

### Claim one due identity and fence every subsequent write

Use a conditional update by schedule ID with active membership, pending state, requested and processing times at or before now, fewer than five attempts and absent or expired lease. Increment generation and attempts and return the claim with deadline now plus 60 seconds. Leave notification timing independent. Do not select and then claim unconditionally.

Use a fresh application clock sample for each settlement. Require the same entry, schedule ID, version, pending state, generation and unexpired deadline. Check live authority against the security account using the publication group policy, never the display profile or a saved session. Only an enabled account with current publication permission may authorize success. Read the actual scheduler from the row. Preserve saved author attribution and use the scheduler for the publication and build request.

Capture the draft ID, revision and model hashes before validation can throw. Share the preparation behind `ContentUseCases.preparePublication` with the processor so both successful and rejected candidates carry those observations. Recheck them atomically before accepting either decision. A guard miss cannot be turned into an unconditional failure update. Re-evaluate the relevant guards in any separate settlement operation.

| Durable observation | Action |
| --- | --- |
| Missing, inactive, terminal, superseded or lost lease | Stop without affecting the winner. |
| Candidate changed during validation | Discard the candidate and defer for a fresh read within the claim budget. |
| Scheduler absent, disabled or demoted for the current candidate | Fail with `authority_lost`, including for an otherwise current revision. |
| Published revision equals the saved revision under the guards | Record `current` without executing the publication plan. |
| Invalid content, route collision or unavailable delivered target | Map the standalone diagnostic to the corresponding closed SP1 reason. |
| Fresh valid revision | Execute the guarded standalone plan with the scheduled outcome below. |

### Reuse the public mutation and distinguish its origin

Compose the shared `publishWritePlan` with the schedule guards, following `publishMemberPlan` for admission but retaining standalone build events. Keep the existing conditional projection, hidden block, media, typed graph, internal link, path and snapshot guards. Use the existing build compiler. Append a guarded result write requiring exactly one affected row inside the atomic unit. Read the target from the incremented public state there. Store the revision and actual completion time, rotate the version and clear both eligibility times and the lease. A generic success setter or calling immediate publish then recording a receipt would leave an interruption window.

For ordinary publication, including group members, add a pending-only cancellation under the admitted mutation guard. Separate this branch explicitly from scheduled completion to prevent self-cancellation. Reuse a guarded cancellation statement in `unpublishWritePlan` and in `moveTrashStatements` before membership is cleared, outside the published-only branch. This covers draft-only and grouped moves. A zero-row cancellation is normal for absent or terminal schedules. Group closure, skipped members, replays and failed guards never run a separate cancellation. Save, revert, duplicate and restore need no scheduling writes. See [lifecycle scenarios](specs/content-use-cases/spec.md).

### Recover from ambiguous storage outcomes

For a known transient storage error or revision race, release only the owned generation and set processing eligibility from the failure time using the [specified delays](specs/scheduled-publication/spec.md). An interruption consumes the claim and permits recovery at lease expiry. On a fifth retryable failure, settle exhaustion under the owned lease. For an abandoned fifth claim, conditionally settle only the same still-pending exhausted generation with no live lease once storage is available. This recovery path must be reachable through due discovery without claiming a sixth time.

If a write may have committed, read durable state by appointment identity before any retry. Return a committed outcome without signalling new work, stop on a successor or lost lease, and defer only a confirmed still-owned attempt. If reconciliation itself fails, leave recovery to lease expiry. Never replay a prepared snapshot. Report committed outbox work through the existing executor receipt. Keep safe reason, attempts, timestamps, identity and target version available for diagnostics. Never log draft data, credentials or command keys.

## Risks / Trade-offs

- **D1 headroom.** Existing [maximum group fixtures](../../../../docs/verification.md#bp1c-publication-groups-on-local-d1) reach 100 binds. Keep schedule guards separate from saturated statements, reuse set-based projections and count diagnostics and assertion statements. Check affected paths against 50 statements per invocation, 40 per mutation batch and 100 binds per statement. SP4 measures complete delivery invocations.
- **Late failures.** Use shared `packages/test-utils` fixtures, independent adapters and write checkpoints on both stores. Fail the outcome write after enqueue or coalescing and a later Trash statement after cancellation. Compare pre- and post-state through fresh reads as required by the [repository contracts](specs/content-repository-contracts/spec.md).
- **Editing during execution.** A busy draft can exhaust five attempts. A terminal reason lets a publisher take fresh action without silently releasing an older draft.

## Migration Plan

Reuse 0009 unchanged. No backfill, new dependency or public contract is needed. Keep production intake and execution disabled. Deploy matching writers before enabling any later intake. During recovery keep work paused, drain writers and follow the [existing migration and restore guidance](../../../../docs/database-migrations.md#scheduled-publication-metadata).
