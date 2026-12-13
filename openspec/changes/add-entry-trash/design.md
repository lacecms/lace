## Context

See [proposal.md](proposal.md). Today `packages/db/src/publication/removal-write-plan.ts` admits a delete against the saved revision, publication pointer and link evidence, physically deletes the entry and invalidates previews. Foreign keys remove both snapshots. The same dialog serves collection rows and the editor. Publication groups already illustrate durable admission, fenced members and closure, but assume a publisher, one collection and publication-specific outcomes.

## Goals / Non-Goals

Preserve one saved draft through the reversible interval, including during configuration sync. Make a reviewed operation safe across retries, stale tabs, actor changes and concurrent scheduled work. Keep one public history boundary and one implementation of the guards for both databases.

There is no archive snapshot, deleted-content editor, restore-to-copy, restore-to-published, binary cleanup on entry purge, automatic dependency selection or general-purpose job framework.

## Decisions

### 1. Keep the draft in place

Extend `content_entries` with nullable integer UTC millisecond `deleted_at`, text `deleted_by` (stable actor ID with existing profile fallback), and integer `purge_at`. An active row has all three null. A retained row has an actor and deletion time, no singleton or publication pointer, and either a later deadline or null. Use the existing draft revision together with entry ID as the optimistic precondition for one retained entry. Increment it once on move and once on restore, keeping the draft ID, authorship, saved values, SEO, block keys and order. Sync retains its existing revision rules. Guard restore and purge against the reviewed revision and inactive state. A migration that advances revision invalidates stale confirmations. Timestamps alone cannot distinguish repeated moves in one clock tick.

Keep a singleton trash membership counter and a monotonically increasing move sequence per retained row for whole-site reviews (an internal persistence detail). Increment the counter on each membership transition, assign its new value on move and clear the sequence on restore. Index the active model list, global and per-model trash order, live sequence and due non-null deadlines with stable ID tie-breakers. Verify plans against populated stores. Keeping the original rows preserves model key cascades, media usage and migration support. A detached JSON archive would duplicate projection and evolution logic and risk D1 row limits.

### 2. Make visibility explicit

Use shared SQL eligibility predicates across `db` and both repository adapters. Normal reads, totals, anchor checks, slug/import lookups, MCP, selection, preview creation and every ordinary write including publication-group execution require active rows. Apply predicates before pagination and in the committing guard. Treat an inactive ID as absent on those paths, never reuse or upsert over it. Authorized Trash reads select inactive rows alone. Sync, integrity checks, backup and media protection include both. A configuration rename follows the stored model identity. A blocked model removal reports the retained count and explains how to purge even if the model is missing from the incoming configuration. Trash listing and purge can use persisted labels in that case. Restore requires a compatible configured model.

A move uses the existing guarded removal plan with the physical deletion replaced by clearing the route and published pointer, removing only the publication, marking the entry, advancing revision and invalidating preview packages. Advance public version once for a removed publication, including a route-less record. A standalone removal queues the existing publication event with the removed snapshot identity. Returning a draft neither requests a build nor checks route availability. A subsequent publish applies normal route, reference and validation rules. Physical deletion uses the existing cascade only after checking the exact retained draft. Preserve media objects and incoming IDs. No automatic restore on a repeated DELETE or a stale publish retry.

### 3. Separate editorial availability from preservation

Keep draft media projections, including hidden locations. The media usage reader labels retained owners for writers. Readers without Trash access receive protected counts without private row details. Reject detach admission, each step and finish when any retained owner uses the item. This closes the separate draft-detach route even if admission preceded a move.

Keep incoming target IDs. Suppress inactive sources from active link impact, navigation and where-used results. Keep their draft edges for sync and the invariant that all saved typed selections are acyclic. Use the full saved draft graph for cycle proofs, including retained drafts, while availability for new selections requires active rows. A resolver can distinguish a retained ID for a writer inspecting a saved selection without returning a selectable target. Restore rechecks model compatibility and graph validity under the commit guard. Missing selections already stored are recoverable with warnings. Clear affected caches and advance dependency evidence on availability changes. Preserve separate published URL and draft reference acknowledgments. Never mutate surviving sources to repair a link.

### 4. Authorize commands at each boundary

`packages/domain` owns the role matrix. `packages/application` owns operation-specific policies, clock, evidence checks, group ordering and ports. `packages/contracts` owns strict DTOs, `packages/server` mounts typed session-only Hono routes and emits OpenAPI. Enforce origin, actor, permission and input checks server-side. Keep delegated MCP and import allowlists closed. Read and restore require write authority regardless of the previous author or deletion actor. Moving a publication also needs publish authority. Purging manually requires the new purge permission. Only internal maintenance may expire due rows without a browser actor.

Keep DELETE success at 204. Return the committed trash revision in a response header so Undo can target precisely that transition without reading a later incarnation. Bind manual irreversible submissions to the reviewed row/title or reviewed group and validate the typed value. Use no-store for private results. Persist only the account-scoped operation key and review or group ID in client recovery storage. Allow a submitter to recover the accepted group by its key without storing titles, draft content or challenges. Include only request, actor, operation, entry/model or group IDs, counts, outcome codes and build correlation in diagnostics.

### 5. Confirm once and execute bounded units

Use separate operation and item tables modeled on `publication_groups` and `publication_group_items`. Their states, permission requirements and whole-site scope differ. Reuse lease, retry and enqueue primitives. Keep the existing publication contract unchanged. Persist short-lived actor-bound review records containing action, scope, ordered identities, revisions, publication pointers, relevant impact evidence and counts. Reviewing performs no content mutation. Support at most 100 unique explicit rows, matching publication. Page large impact details and results. Confirmation binds the review, acknowledgments and an actor-scoped idempotency key. A live replay returns the original job before testing review expiry. Retain completed results and keys for seven days, then prune in bounded portions.

For moves, use the delivered typed reference graph to order selected referring sources before targets. External published blockers remain failures. Show and acknowledge draft and URL risks even for selected sources that may fail. Track the reviewed graph revision in the group. Serialize its member transitions and advance the expected evidence only by this group's verified removals in the same commit. Check live blockers and compare the current relevant incoming evidence with the reviewed set less those committed removals. An unrelated graph bump requires fresh proof of equality for affected receipts or fails those rows for re-review. Never silently acknowledge a new use. Preserve existing single-action receipts. Restore and purge process only selected IDs without traversing dependencies.

For Empty trash, atomically review the unfiltered count and membership counter. At admission reject changed membership, including a same-count replacement. Capture the confirmed sequence ceiling and count. Enumerate in bounded increasing sequence windows, persisting progress with outcomes. Rows that leave before enumeration count as skipped by reconciliation against the fixed total. A new move gets a higher sequence even for the same ID. Recheck each captured sequence before purge. This avoids an unbounded IN list, a long transaction or deleting later arrivals. Manual empty ignores retention deadlines.

Node polls due work. Workers use a discriminated queue message on the existing queue when configured, plus a dedicated scheduled trash pass for bounded recovery and progress even without queue delivery. Wire the schedule through generated and development deployments. Keep the existing publication envelope and dispatch intact. Each member commits its guarded mutation and outcome together under a live lease, matching actor authority, selection and pending state. Retry transient failures with bounded backoff. Record terminal failures and continue. Persist the obligation for every removed publication. Fenced closure alone creates or coalesces one logical publication build at the then-current public version if any obligation exists, even after permission loss. This avoids a rebuild per row and losing public work on process failure. Commit closure and receipt together.

### 6. Freeze retention on move

Normalize `trash.retentionDays` in `packages/config` as runtime policy outside public model projections and hashes. Validate positive safe whole days representable as a supported UTC deadline, default 30. Compute from the committed move time using 86,400,000 milliseconds per day, with overflow rejected before mutation. Null writes no deadline and pauses automatic entry purges across all collections. Resuming honors stored deadlines including overdue ones. A later move after restore computes a new deadline. A scheduled sweep selects a bounded indexed page and rechecks enabled policy, inactive identity, deadline and current time at deletion. Keep job cleanup independent of the pause.

Use shared `db` write plans executed in one SQLite transaction or one D1 guarded batch per transition. Count authentication, diagnostics and post-commit work in the Worker 50-query ceiling. Bound statement size, parameters, payloads and rows per pass. Isolate scheduled budgets from existing dispatch. No unbounded browser loops or client-dependent completion.

### 7. Reuse admin controls

Extract common selection from `CollectionPublication` with action-specific eligibility. Use the existing row and editor dialog and impact components, typed routes, TanStack Query keys, accessible dialogs, toasts and paginated lists. Keep Trash independent of publication queue availability. Invalidate list, count, entry, model, media, reference, preview and build queries on relevant changes, partial completion and recovery. Guard navigation and clear account-scoped state on sign-out. See [admin requirements](specs/admin-entry-trash/spec.md).

## Risks / Trade-offs

- A missing active predicate could leak a draft or let an old writer publish it. Cover every read family and delayed mutation with shared negative fixtures and fresh guard checks.
- Retained media and models consume space and may block cleanup indefinitely. Show owners, deadlines and paused status. Surface failed sweeps and the oldest due deadline without exposing content.
- Public APIs can observe intermediate group commits. Keep status distinct from build delivery and recover unfinished closure through indexed durable work.
- Reference or sync races can invalidate a review. Preserve successful members and require a fresh selection and confirmation for failures.

## Migration Plan

1. Before implementation update architecture §§8–10, 12, 14–17 and operational notes for the new semantics. Preserve the two-snapshot invariant. Generate a forward-only Drizzle migration and update the ledger, packaged migrations and schema checks. Existing rows start active with unchanged revisions. No past deletion can be reconstructed.
2. Verify backups, drain writers and jobs, migrate, deploy matching APIs, consumers, maintenance schedules and admin assets together. Verify session decoding and inventory, including old content, before accepting writes. Document the changed DELETE semantics for API consumers.
3. Disable admission and drain or reconcile open work before rollback. An old binary would expose retained rows. Prefer a forward fix. If reverting, restore a verified compatible database and matching deployment from before activation, reconcile subsequent writes and rebuild public output. Never down-migrate a live trash store.
