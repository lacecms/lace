## Context

See the [proposal](proposal.md). Both runtimes currently inherit a disabled intake callback from `composeLaceServices`. SP3 [verified](../2026-12-19-add-publication-schedule-api/verification.md) enabled intake through test composition and called the SP2 processor directly. The [accepted repository contract](../../../specs/content-repository-contracts/spec.md) requires read-only discovery. Migration 0009 already indexes both eligibility clocks.

The [SP2 measurements](../2026-12-19-add-scheduled-publication-use-cases/verification.md) cover the processor alone. A maximum publication consumed 35 D1 statements, rollback with retry used 37 and a separate Trash invocation reached 50. The [mixed minute fixture](../../../../docs/verification.md#bp1c-publication-groups-on-local-d1) reached 49.

## Goals / Non-Goals

Keep appointment identity, timing, current authority, attempts and outcome in the shared store. Make both adapters deliver work to the same processor under their own startup, shutdown and backup boundaries. Avoid a second scheduler database, remote health probes on each request, client timers and delivery-specific publication logic. Keep the SP3 REST and OpenAPI shapes stable.

## Decisions

### 1. Activate explicitly in two stages

Use two new environment flags, `LACE_SCHEDULE_PROCESSING_ENABLED` and `LACE_SCHEDULE_INTAKE_ENABLED`. Share the existing strict flag convention in `packages/server/src/runtime` and both platform settings parsers. Absent or `"false"` means off, only `"true"` enables. Invalid values follow the existing sanitized environment error path. Keep `LACE_PUBLICATION_ADMISSION` scoped to groups.

| Processing | Intake | Executor configured | Automatic work | SP3 intake |
| --- | --- | --- | --- | --- |
| Off | Either | Either | Paused | Closed |
| On | Either | No | Paused | Closed |
| On | Off | Yes | Enabled | Closed |
| On | On | Yes | Enabled | Open |

Wire the effective intake predicate into `composeLaceServices` for both commands and reads. Leave replay, authorization and cancellation in the existing command flow. Use runtime settings for processing, independent of intake. A sender with a callable `send` is required on the Worker. Keep the Worker usable without it. Do not infer a live consumer from a producer or an active VPS dispatcher from an HTTP process. Enabling processing declares the matching executor deployed. Verify it operationally before opting into intake. The flags describe configuration, not continuous liveness. A transient delivery outage uses catch-up.

Propagate the flags to the repository development stack and the shared API/dispatcher environment in repository and generated Compose. Use the existing Worker vars and local development configuration. Require a restart or redeploy to change settings. A pause prevents new work on the updated instances. Drain previous instances before relying on quiescence. Update the activation notes in architecture §§10, 12 and 15 alongside §§16 and 21–22 during apply.

### 2. Keep the processor authoritative

Both adapters pass a single ID, the composed content service, repository and injected clock to [processPublicationSchedule](../../../../packages/application/src/content/schedule-processor.ts). Never carry an actor, draft, revision, permission or processing time in a delivery. Keep all SP2 predicates including lease generation, the five-claim limit, current authority, latest saved revision, synchronized configuration and reconciliation after uncertain commits. Never fall back to immediate publish. Preserve the single atomic publication and receipt with ordinary outbox insertion or coalescing.

For [diagnostics](specs/scheduled-publication/spec.md), retain the processor's existing progress result. Obtain a narrow committed summary keyed by schedule ID for non-skipped progress, using the shared SQL repository in `packages/db`. Include only trusted ID, requested time, attempts, next processing time, state, safe reason, completion and target version as applicable. Compute nonnegative lateness against the requested instant and distinguish attempt number, retries taken and next retry deadline from Queue delivery attempts. Never attribute a successor to its predecessor. If a replacement wins or the read fails, emit a closed diagnostic without inventing an outcome. Keep logging best-effort outside the mutation and count this read against the consumer budget. Use structured allowlisted fields and omit untrusted identifiers on invalid envelopes.

### 3. Poll SQLite independently of long dispatcher duties

Expose one bounded operation from `packages/platform-node/src/runtime` using `publicationSchedules.candidates("processing", now, 1)`. Process at most its first ID and return even on a lost race. Include expired fifth attempts for settlement. Use a separate instance of the existing [sequential loop](../../../../apps/api/src/dispatch/dispatcher-loop.ts) after startup checks in development and [the VPS dispatcher](../../../../apps/api/src/dispatcher.ts). The production HTTP service starts no loop. Sharing a serial loop with an awaited site build could delay an otherwise idle poller.

Start immediately. Use a short bounded interval (proposed one second, matching other duties), schedule only after settlement, and log isolated failures. Stop both loops together on shutdown, prevent new claims after a stop during selection and await active work before closing SQLite. Preserve uncertain-write signalling to managed backup. No additional Compose service or backup writer is required. Test [Node lifecycle](specs/node-api-composition/spec.md) and [VPS ownership](specs/vps-composition/spec.md) through the packaged entry points.

### 4. Reserve notifications separately from claims

Add a distinct method beside [read-only candidates](../../../../packages/db/src/publication/schedules.ts). Use one `UPDATE … WHERE schedule_id IN (SELECT … ORDER BY notify_at, schedule_id LIMIT 4) RETURNING schedule_id` on both stores. Filter pending rows by active membership, requested, processing and notification cutoffs and absent or expired lease, using one sampled UTC time. Set only `notify_at = now + 60000`. Check the selection uses `schedule_notification_idx` without a temporary sort. Ordering selects the set. Send order need not depend on SQL returning order.

A split read/write permits duplicate reservations and exceeds cron headroom. Reusing the group generation update would fence a valid holder. The [rotation contract](specs/content-repository-contracts/spec.md) preserves versions, leases, attempts and immediate claim eligibility. An abandoned fifth lease can still be notified. A failed send needs no compensating write.

### 5. Route Worker work inside the existing permit

In [the Worker](../../../../packages/platform-cloudflare/src/runtime/worker.ts) add an isolated dispatcher to the ordinary minute branch after the dedicated preview and Trash returns. Reserve only while processing is effective. Await each send with isolated error handling and continue after failures. Preserve group recovery and maintenance phases. Cron performs no candidate validation, claim, outbox wake-up for rotation or publication.

Define the [strict envelope](specs/cloudflare-worker-composition/spec.md) in `packages/contracts` with Valibot, re-export its parser and type through `packages/server` like the current group protocols, and extend the producer union. At the shared Queue boundary choose the first message once and retry extras with the existing short delay. Parse disjoint schedule, Trash and legacy group shapes before routing. Keep handlers focused in `packages/platform-cloudflare/src/runtime`. Acknowledge invalid envelopes, paused or unavailable schedule deliveries, no-ops, durable deferrals and terminal results. Cron can rediscover unfinished work. On unconfirmed storage failure request bounded Queue retry using the existing capped delay. Transport retries grant no extra claims.

Retain `withBackupSchedule` around cron and consumption, including sends, diagnostics and the awaited post-commit promise. Denied admission performs no work and fails Queue delivery for retry. Unknown write settlement keeps the fence closed. Keep one invocation-local `postCommitScope`. Only committed outbox work starts the normal best-effort pass. Let minute outbox dispatch recover an interrupted pass. Preserve HTTP permit and deferred-work tracking.

## Risks / Trade-offs

- **One spare cron statement.** Extend [mixed cron coverage](../../../../packages/platform-cloudflare/src/worker-mixed-budget.test.ts) across every OAuth phase, successful and invalid media, four group sends, four schedule sends, expiry, tracking and cleanup. Keep dedicated maintenance separate. Count failures as well as successes.
- **Processor-only counts omit real work.** Use [invocation counters](../../../../packages/platform-cloudflare/src/test-support/invocation-budget.ts) around real authenticated management, first and continuation pages, and Queue delivery through completion. Include a 200-block, 200-media, 200-combined-reference candidate, due media and build work, a final receipt rollback with retry and duplicate delivery. Enforce [all three budgets](specs/cloudflare-scheduled-dispatch/spec.md). If necessary reduce redundant reads or bound opportunistic work within the ordinary pass while retaining dispatch and durable recovery. Never hide deferred queries outside the measurement.
- **A backlog can delay publication.** The requested instant is a lower bound. Rotation moves notified rows behind still-due work. Operators can distinguish late delivery from repeated processing failures by age, attempts and receipts. Build completion remains independent.

## Migration Plan

1. Follow [the 0009 procedure](../../../../docs/database-migrations.md#scheduled-publication-metadata). Drain writers and take a verified coordinated backup. Check migration 0009 and synchronized configuration. No new migration or backfill is planned.
2. Deploy matching API and executor with both controls off. Verify shared SQLite and dispatcher ownership or the Worker minute trigger, producer and matching single-message consumer. Preserve operator-owned Wrangler configuration. Start restores with both flags off **before** any writer or old delivery can run.
3. Review all pending work privately using the following read-only query on the intended SQLite or D1 store. Times are UTC milliseconds. Check overdue rows, saved content, authority and prior public/build outcomes against intervening writes. Use the authorized session GET and DELETE with the observed version to cancel unwanted work. Never edit leases or receipts by hand.

```sql
SELECT s.entry_id, s.schedule_id, s.scheduler_id, s.requested_at,
       s.process_at, s.notify_at, s.attempts, s.lease_until
FROM entry_publication_schedules AS s
JOIN content_entries AS e ON e.id = s.entry_id
WHERE s.state = 'pending' AND e.deleted_at IS NULL
ORDER BY s.requested_at, s.schedule_id;
```

4. Enable processing first, confirm recovery and ordinary dispatch, then opt into intake. Check the authenticated availability response. Keep real deployment checks separate from local evidence.
5. For rollback close intake, pause processing, drain consumers, claims and other writers and reconcile committed work. Prefer forward repair. If required restore matching stores, media, binaries and configuration together while paused, review again and rebuild. Keep the migration ledger intact.
