## Context

See [proposal](proposal.md) and [SP3](../../../../docs/archive/scheduled-publication-roadmap.md#sp3). Migration 0009 already indexes both list orders. The Node and D1 repositories expose `SqlPublicationSchedules`. Its `load` collapses inactive entries and unscheduled entries into null. Management inspection requires publisher authority and reads private command material. Neither method serves the reader contract. The SP2 processor runs under a controlled clock, with no production executor.

## Goals / Non-Goals

Keep read permissions separate from management authority. Provide a small schedule DTO that the editor and overview can share, a stable retry protocol and bounded reads independent of page size in SQL statement count. Preserve existing content and draft validators. No changes to the SP2 processor, durable state machine, credential scopes or delivery settings.

## Decisions

### Separate schedule reads from administration and discovery

Add a narrow reader port and session read use cases in `packages/application` for the [read rules](specs/scheduled-publication/spec.md). Use `requireSessionActor` with `content:read` before storage. Share the injected clock and intake predicate with `PublicationScheduleUseCases`. Availability describes installation readiness even for viewers. Keep entry detail and collection DTOs unchanged because import and MCP also consume them.

Project only the required fields in `packages/db` behind the read port, using the existing SQL adapter for both stores. Start entry lookup from the active entry and left join its optional appointment. For list pages join the appointment to active entries, the saved draft and content model. Left join `content_actor_profiles` by scheduler ID and use `actorDisplayName` even if an account disappears. Exclude private command columns from the read projection. Due discovery would hide future or leased work and must stay independent.

### Validate the continuation in the page read

Follow the [repository contract](specs/content-repository-contracts/spec.md). Use the operational cursor codec with a versioned kind scoped to schedule view and the last delivered time and schedule ID. Page size can change. Seek strictly greater tuples through `schedule_requested_idx` for pending and strictly smaller tuples through `schedule_completed_idx` for results. Use the existing partial-index predicates and a bound of `limit + 1` after filtering active rows. Verify query plans and avoid per-row profile or draft fetches.

For a continuation, check the boundary by schedule ID, timestamp, view and active membership in the same SQL statement as the page. A boundary CTE with a left join to the bounded page can distinguish no boundary from a valid boundary with no successors. Emit a value-free issue at `/after` for the former. Separate queries could observe different commits. Offset paging would shift on a completion. A single global version would invalidate unrelated traversals and require new writes. Each request sees its own committed state, so clients refresh from the first page to see insertions before the boundary.

### Normalize HTTP input once and reuse the management decision

Implement the [wire contract](specs/rest-contracts/spec.md) in `packages/contracts` with strict Valibot objects and state variants, shared UTC, key, revision and operational page primitives, and explicit output projection. Map server times with `toIsoTimestamp`. Use the existing strong revision resolver and require a positive safe result. Map `expectedRevision` or equivalent header to one revision and `requestedAt` to milliseconds. Keep `expectedVersion` explicit in both JSON bodies. A schedule transition must leave the numeric draft ETag intact.

Dispatch to SP2 `manage` with actor and operation derived on the server. Keep boolean shape validation separate from consent and clock checks. A transport check against the current draft or time would reject legitimate retries. SP2 checks session authority, shape, account and active entry, then latest actor/key and canonical digest, then observed version. Cancellation bypasses intake. New PUT admission checks intake, consent, time and the candidate under existing transaction or batch guards. No second idempotency table or cached HTTP response.

Map accepted decisions from the returned record, enriching the original scheduler via the existing profile reader and fallback. Avoid reloading by entry ID for the mutation response because an intervening replacement could change the acknowledged identity. A lost response or failed enrichment can be retried with the identical key and input. For conflict return the standard 409 and let an authorized GET retrieve the winner. Map SP2 invalid decisions to sanitized 422 issues, including candidate reasons, without changing ordinary publication error mappings. Register the intake-specific 503 in the shared classifier. Preserve the existing generic internal failure path.

### Register the same protected routes in both compositions

Extend the repository input and `composeLaceServices` in `packages/server` with the narrow schedule dependencies. Compose once, using the runtime clock, IDs and content services. Register typed Hono routes via the v1 policy table with session mode and no-store, standard origin protection, strict query and JSON handling, and shared schema validation. Document header alternatives, list defaults, statuses and session security through those declarations. Exercise [HTTP behavior](specs/hono-app-factory/spec.md) against both real stores. Use a test-only enabled predicate and invoke SP2 directly in fixtures. Production passes disabled intake even when a publication Queue exists. Hiding all routes during a pause would prevent review and cancellation.

## Risks / Trade-offs

- A list boundary can disappear during processing. A stale continuation returns 422 so clients can restart. The cursor grants no access.
- A retry may see a later terminal state. Project that receipt and preserve its original revision and target, independently of deployment status. Only the latest command identity persists.
- Extra joins and authentication consume D1 budget. Check bounded pages and authenticated management paths against §16, including 50 statements per invocation, 40 per mutation batch and 100 binds per statement.
- Request logs can disclose private inputs. Retain the existing sanitized route, status and request correlation. Exclude request keys, credentials, bodies, cursor values and draft titles.

## Migration Plan

Deploy against migration 0009 without schema or data changes. Keep intake and execution off. Verify reads, cancellation and unavailable admission in both normal compositions. Rolling back SP3 removes the HTTP surface and preserves stored rows for a compatible API. Deployment activation and recovery remain with SP4.
