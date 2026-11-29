## Context

In `packages/sdk/src/client/client.ts`, `send()` owns the combined signal and
cleans it up when `fetch()` settles. `read()` and `readBuildExportPage()` then
parse the response outside that lifetime. `parseJson()` currently maps body
read rejections to `LaceContractError` along with JSON syntax errors.

On revision `14067529` with Node `v24.22.1`, a local probe imported the built
SDK and supplied an immediate `Response` with a valid JSON body released
after 90 ms. `getPage()` and `getBuildExport()` both succeeded after roughly
92–102 ms with a 15 ms timeout. Both also succeeded when the caller aborted
after 15 ms with a longer SDK timeout configured. The request signal stayed
unaborted in all four cases.

## Goals / Non-Goals

- Give both JSON read paths one request lifecycle inside the SDK client.
- Preserve existing body validation, HTTP error mapping, conditional `304`
  handling, and version-conflict restart behavior. Keep the thumbnail
  transport's separate byte limits and defaults outside this change.

## Decisions

1. **Own cancellation across fetch and body consumption.** Keep the timer and
   caller subscription in scope until the response handler settles. Use that
   handler for both regular reads and export pages, including error envelopes.
   Handle `304` from its headers and complete the request without reading a
   body. A timer around the entire traversal would also time callbacks and
   change the budget of later pages. Each page request keeps its own budget.
2. **Propagate abort to the body reader.** Pass the combined signal to fetch
   and bind body consumption to it. Native fetch can react to the signal
   directly. An injected fetch can return its own independent `ReadableStream`,
   so the SDK must also interrupt that read and cancel the stream. A promise
   race alone can reject while leaving the stream active. Release any reader
   lock and subscriptions on every exit. Cleanup must preserve the original
   failure even if cancelling the stream rejects.
3. **Classify cancellation at the request boundary.** Use the first abort
   source and its reason. An SDK deadline produces `LaceTimeoutError`. Caller
   abort produces `LaceTransportError` with the caller reason as `cause`.
   Genuine JSON syntax and response validation failures keep their existing
   contract errors. The export restart rule still applies only to a typed
   `BUILD_EXPORT_VERSION_CHANGED` HTTP error.
4. **Verify the streaming regression once locally.** Run a bounded probe of the
   built SDK with controlled Web streams and capture observations in the change's
   `verification.md`. Keep the existing SDK tests as the recurring check for
   established behavior. The probe uses local fixtures and stays outside the
   test suite and CI.

## Risks / Trade-offs

- Cancellation and stream closure can become ready close together. Use
  immediate headers and an explicit signal that body reading has begun before
  triggering a caller abort. Allow ample separation between the deadline and
  the fixture's fallback body release. Check types, cause identity, stream
  termination, and cleanup independently of measured latency.
- The one-off probe provides release evidence for this change. A future edit to
  the request lifecycle can rerun it using the procedure in `verification.md`.
