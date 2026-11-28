## Context

The current entry summary already carries identity, title, derived publication status and draft revision. Standalone publication couples snapshot replacement, route/graph guards, public version and outbox enqueue in one write. Build dispatch coalesces pending work for five seconds and can claim it while a long group is still running. Wrapping existing HTTP publish calls in a browser loop would allow both early dispatch and unfinished selections on disconnect.

## Goals / Non-Goals

The SQL state must answer which revisions were reviewed, what happened to each and whether the group owes a build. The guarantee covers one logical request attributable to the group. An unrelated build or public API read can observe committed rows during processing. Delivery retries and provider acceptance keep their existing meaning.

## Decisions

### Contract and state

Use validated POST and GET routes under the admin collection resource, e.g. `/api/v1/admin/collections/{modelKey}/publication-groups` and its group-ID resource. Return 202 plus the recoverable group identity on acceptance. GET returns aggregate counts, paged outcomes in selection order and the final receipt. Use existing same-origin credentials, route policy, request ID and typed error conventions. Use the admin list's saved revision even for an apparently current row. Store the active group location in admin navigation so a refresh resumes polling. Scope client recovery data to the installation, actor and collection.

In contracts define strict bounded request, paged response and queue-message schemas. In application own admission, processing, dependency retries and finalization behind narrow ports. In db own additive group and item tables, shared guarded SQL and migration. Keep platform APIs in platform-node and platform-cloudflare. Server and admin consume the shared transport contract.

Persist group ID, actor ID, collection key, submission key and canonical selection digest, state, retry/lease fields, timings and final build receipt. Item identity is (group ID, entry ID), with display label, ordinal, confirmed revision, state, retry information and a sanitized reason/field path. Historical results survive entry deletion. Index due groups and per-group item state/order. Store neither complete drafts nor browser credentials. Scope key replay to the documented result retention window; use bounded maintenance of completed groups with their rows and keys (proposed retention seven days). Active groups are always recoverable.

Validate request shape and size before allocating work. Use a shared declared selection limit derived from measured request bytes and D1 admission cost, surfaced in the UI. Select-all always selects all loaded rows; if over limit, show the count and require a smaller confirmed selection. Never silently truncate. For bounded admission use a set-based insert from validated selection JSON with guarded collection ownership and an atomic group-plus-items write, including the unique actor/key. Replays compare a digest canonicalized independently of display order. Use the existing authorization boundary for status reads. Recheck the actor's current authority during processing and apply existing managed-backup drain/write permits to background mutations.

### Processing a portion

Claim a due group with an expiring, fenced lease. Carry its generation into every item outcome and closure write. Workers may share the database with interactive mutations. Use revision, membership, graph and route guards at commit and retain the current atomic preview invalidation. A matching draft whose derived status is published yields an already-current result under the same guards. A stale revision is a conflict even if someone has since published it. Link a successful publication to its group item in the same Node transaction or guarded D1 batch. This internal path must require an admitted pending member and valid lease; clients cannot pass a general-purpose skip-build flag.

Use the existing publication-order diagnostics to defer a blocked row behind a pending selected prerequisite, including a selected source that needs to remove an older published edge. Persist deferred work across portions. Finish independent ready rows first. If no progress remains possible, settle deferred rows with the original diagnostic and blocker. Existing published targets can satisfy references directly. A transient storage or lease interruption resumes from the committed state with backoff. Bound retries for positively identified repeated transient failures, exclude backup pauses, and never report an uncertain write as a row failure before checking its durable status.

Close only when no pending rows remain. One fenced atomic write checks the open group, enqueues/coalesces the ordinary publication build at the current public version if any member succeeded, persists its receipt and closes the group. Closure does not increment the version again. Any failure rolls back closure and enqueue together. Runtime outbox wake-up follows the existing commit receipt. Builds reads follow version coverage even when the request coalesces. Row-level errors are terminal for the confirmed attempt. A user retry creates a fresh operation with reviewed revisions.

### Scheduling and deployment

On Workers add a producer binding and Queue consumer handler in the packaged runtime, actual Worker entry and generated template. Send a versioned message containing a group ID after admission and after any portion with remaining work. Acknowledge after durable progress and continuation handoff, or on a verified duplicate. On send failure use retry/backoff and the indexed D1 recovery scan. Persist the next eligible wake-up time and throttle duplicate sends; cron re-notifies due groups with absent/expired leases even after queue retention or retries expire. Observe group progress independently of queue acknowledgement. Start with one item mutation per consumer invocation and bounded consumer batch/concurrency. Measure admission, processing, retry, closure and the *whole* scheduled invocation against repository D1 budgets, including existing cron duties, on Free-compatible fixtures. Queue delivery does not raise database limits.

In Compose extend the existing dedicated dispatcher's bounded poll cycle. In Node dev wire the same processor into the API development maintenance loop, which runs without the dedicated Compose dispatcher. Keep shutdown/drain, fairness and error isolation for media and builds. Each pass advances a bounded portion against the same SQLite database. Node requires no broker configuration.

### Risks / Trade-offs

- D1 commit and Queue send have separate failure points. Durable SQL admission plus recovery scanning covers the gap. Duplicate notifications are harmless through fenced writes.
- Entries and configuration can change during processing. Validate current configuration and the confirmed revision for every commit. Keep errors actionable on a results view even if navigation, deletion or a filter hides the original row.
- A provider outage may delay deployment after a successful group. Return the logical build receipt and status through existing build history. Do not present that outage as failed content validation.
- Log group identity, aggregate outcomes, retries and final build correlation through existing structured diagnostics. Keep credentials and private field contents out of logs and messages.

### Migration plan

Record the grouped exception in architecture §10, ADR 0027 and the roadmap before implementing it. Apply additive SQLite and D1 migrations before enabling admission. Document Queue provisioning, producer/consumer configuration, local emulation and verification for existing and generated Worker installations. Without the binding, keep standalone publishing available, expose bulk unavailability and refuse new groups before writing. Roll back by stopping admission, draining pending groups and their build obligations with the compatible worker, then reverting application/configuration via the supported backup and upgrade procedure. Keep the existing SQL build outbox for both deployments.
