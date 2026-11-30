## Context

The completion middleware in `packages/server/src/app/create-app.ts` owns the server-generated request ID and emits the structured HTTP record in a `finally` block. MCP already supplies a request-local tool completion callback. In `tests/operations.acceptance.mjs` the request-ID assertion currently uses a Settings read, while a separate build failure assertion accepts any string as its build ID. Those checks can pass when the two events are unrelated.

## Goals / Non-Goals

Give an operator this lookup on both deployments:

```text
x-request-id -> request log (entryId, modelKey, eventId) -> Builds detail (buildId = eventId)
x-request-id -> request log (modelKey, groupId) -> group closure (eventId) -> Builds detail
```

This uses the existing log sinks, queue and authenticated history. A complete durable mutation audit, per-member log stream, provider tracing, new API fields and instrumentation for unrelated operations are outside scope.

## Decisions

1. **Read the surviving ID in the atomic command.** The enqueue compiler in `packages/db/src/write-plan/enqueue-events.ts` already selects the proposed ID, surviving pending ID and current version for manual builds. Standalone publication, unpublication and deletion currently discard that queue slot. Reuse its projection in the shared guarded plan, folding it into the existing version read where applicable. Both executors must consume it only on a fresh commit that actually enqueued work. A proposed ID may have lost to coalescing, and an independent read after commit may observe a later request. Keep group member plans within their existing D1 budgets and preserve post-commit wake-up behavior.
2. **Capture command facts in request scope.** Thread an internal, optional per-invocation metadata sink through the existing content command path where public return types omit facts, particularly deletion. Fill it from the successfully resolved command before transport DTO projection. Draft results already carry entry and model identity. Capture the actual stored entry on duplicate, the deleted entry's authorized identity after the delete commits, and the replay outcome from the existing result discriminator. REST and MCP hand the bounded metadata to the same completion logger. Keep the authenticated actor and MCP tool outcome rules. Shared use-case instances must not retain per-request state. Explicitly project fields at both the logging and DTO boundaries to avoid exposing an internal receipt through an object spread.
3. **Use existing delivery identities.** The claim plan in `packages/db/src/builds/claim-write-plan.ts` uses the outbox row ID as the Lace build ID. One publication's logged target version describes its own commit. Coalescing can advance the eventual build's version. Build detail appears after claim and gives the durable status. Failure logs carry `buildId` and a sanitized reason. For groups, capture the ID returned by admission or its replay, then use the existing aggregate closure summary and nullable receipt. No group member requests an individual build. This avoids changing outbox payloads, storing HTTP IDs in SQL or inferring success from log timing.
4. **Limit verification evidence to operator-visible data.** Extend the existing operations fixture with controlled build results and capture the actual request and dispatcher records. Use the authenticated build detail as the outcome oracle, including when the dispatcher runs after the original request has ended. Use repository contract tests for queue races and injected rollback, and transport tests for MCP, authorization failures and redaction. No live provider credentials are needed.
5. **Complete the MCP record at the end of the SDK exchange.** The stateless SDK can return SSE headers before the tool callback finishes. Keep the response request ID and stream as delivered by the SDK. Forward bytes without inspecting or buffering results for logging, then emit one completion record when the stream ends, fails or is cancelled. Settle any started tool work before recording a closed stream. Associate each tool's mutation fields with that same tool's completion callback. Non-streaming responses keep the existing HTTP completion boundary.

## Risks / Trade-offs

- A pending event can already have a build row after a retry. Follow its stable ID and current status throughout its lifecycle. A new unclaimed event may have no row yet.
- A replay can return HTTP success and an old entry. The replay discriminator suppresses fresh enqueue metadata even if unrelated work is pending.
- A failure after commit can affect the HTTP response. Derive mutation metadata from the committed command and retain HTTP status independently. Logging must not dispatch work, roll back state, or turn an acknowledged mutation into an application retry.
- Logs from an older process lack the new fields. Document the coverage boundary during upgrades. Existing rows, idempotency records and build histories remain usable without data migration.
