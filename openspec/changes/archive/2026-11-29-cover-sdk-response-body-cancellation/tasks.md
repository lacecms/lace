## 1. SDK request lifecycle

- [x] 1.1 Extend the shared JSON request lifecycle to cover body consumption in
  ordinary reads, export pages, and non-success responses. Preserve typed
  abort causes and release request resources on every exit. Document the
  per-request scope on `LaceClientOptions.timeoutMs`. Run the existing SDK
  source suite with `pnpm --filter @lacecms/sdk test`.

## 2. Local verification and completion

- [x] 2.1 Build with `pnpm exec turbo run build --filter=@lacecms/sdk` and run
  a one-off local probe against `packages/sdk/dist/index.js`. Return headers
  immediately and withhold the body. Verify `LaceTimeoutError` and caller
  reason identity for both `getPage()` and `getBuildExport()`, including
  caller cancellation without `timeoutMs`. Exercise a stalled export
  continuation and a stalled non-success envelope. Observe body cancellation
  and check on successful reads that timers and listeners are cleared and the
  reader is released. Verify that a conditional `304` completes without a
  body read. Save the reproduction command or snippet, Node version, tested
  revision, observed results, and any unverified cases in `verification.md`.
  Keep the probe out of the recurring test suite and CI.
- [x] 2.2 Run root `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, and
  `pnpm exec openspec validate cover-sdk-response-body-cancellation --type change --strict`.
  Record the outcomes in `verification.md`.
