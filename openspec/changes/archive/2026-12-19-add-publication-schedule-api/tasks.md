## 1. Authorized schedule reads

- [x] 1.1 Add the [schedule reader port and use cases](specs/scheduled-publication/spec.md) in `packages/application` with the shared clock and intake predicate. Test reader roles, delegated denial before lookup, inactive versus unscheduled entries and reads during a pause.
- [x] 1.2 Implement [entry and list projections](specs/content-repository-contracts/spec.md) in the shared SQL schedule adapter. Run shared SQLite and local D1 fixtures for all four entry kinds, active filtering, renamed drafts, scheduler fallback, cancellation by another actor, leased and deferred work, and unchanged state after reads.
- [x] 1.3 Implement [view-bound continuation checks](design.md#validate-the-continuation-in-the-page-read) and both keyset orders. Verify index use, bounded statement counts, equal times across page boundaries, changed limits, stale and cross-view cursors, and empty tails on each store.

## 2. Shared REST contracts

- [x] 2.1 Add strict [entry and page representations](specs/rest-contracts/spec.md) and explicit projections in `packages/contracts`. Test absence, all five states, UTC conversion, closed reasons, receipt fields, invalid combinations, private-field rejection and package exports.
- [x] 2.2 Define PUT, DELETE and list inputs and the intake-specific 503 classification. Test required keys, explicit null versus missing version, positive revision alternatives and disagreement, strict UTC, consent shape, default and extreme limits, malformed cursors and sanitized errors.

## 3. Session HTTP surface

- [x] 3.1 Wire reader and SP2 management ports through [shared service composition](design.md#register-the-same-protected-routes-in-both-compositions). Verify the same clock, IDs and disabled intake in Node and Worker, and an enabled fixture with no production switch or automatic processing.
- [x] 3.2 Register the [two GET operations](specs/hono-app-factory/spec.md) with typed Hono policies and schema-driven descriptions. Test reader visibility, 404 versus 200 with nulls, bounded query parsing, stale continuations, session challenges, Bearer refusal and no-store on success and failure.
- [x] 3.3 Register PUT and DELETE using [canonical command dispatch](design.md#normalize-http-input-once-and-reuse-the-management-decision). Test 200, 401, 403, 404, 409, 422 and 503 as applicable, denied origins, no cookie fallback, permission changes before replay, response validation, no-store and sanitized logging.
- [x] 3.4 Regenerate `apps/api/openapi/api-v1.json` with `pnpm openapi:generate`. Compare the mounted operations and live descriptions on both runtimes, including session security, headers, request alternatives, page bounds and actual response schemas. Run `pnpm openapi:check`.

## 4. Parity and handoff

- [x] 4.1 Exercise the [SP3 scenarios](../../../../docs/archive/scheduled-publication-roadmap.md#sp3) over authenticated HTTP against migrated Node SQLite and local D1 with a controlled SP2 processor. Verify reload, invalid admission, competing replacements and saves, same-key scope and conflicts, replay after execution or pause, cancellation retry, superseded PUT and cancellation losing to publication.
- [x] 4.2 Compare draft ETags, preview, public reads, export, public version and build work before and after management and after one controlled publication. Verify no schedule disclosure through entry, import or MCP DTOs, unchanged immediate publication and no duplicate build on replay.
- [x] 4.3 Measure authenticated local D1 entry reads, full pages, continuations, admission, cancellation and replay against the 50/40/100 statement, batch and bind limits. Record query plans and counts in the change verification notes.
- [x] 4.4 Update architecture [§12](../../../../docs/architecture/api.md) and [§14](../../../../docs/architecture/security.md) and the API reference for session access, preconditions, replay, list restart and paused intake. Check links and document that migration 0009 is sufficient and SP4 owns activation.
- [x] 4.5 Run focused application, repository, contracts, packaged export and HTTP suites, then `pnpm openapi:check`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check` and `pnpm exec openspec validate add-publication-schedule-api --type change --strict`. Record outcomes and separate outstanding external checks from local results.
