# SP3 local verification

## Authenticated Worker budgets

The local Miniflare D1 fixture uses a real signed-in session, 201 active routed records and test-only intake. The list reads two consecutive 100-row pages with equal times in each view. Management uses a saved draft with one required text field. Counts include request authentication and deferred work.

| Request | Statements | Largest batch | Most binds in one statement |
| --- | ---: | ---: | ---: |
| Entry GET | 3 | 0 | 1 |
| First page, pending or results | 3 | 0 | 1 |
| Continuation, pending or results | 3 | 0 | 5 |
| New PUT | 19 | 12 | 21 |
| Replacement PUT | 19 | 12 | 24 |
| DELETE | 11 | 7 | 9 |
| Identical PUT or DELETE replay | 4 | 0 | 2 |
| Limit | 50 | 40 | 100 |

The [shared repository tests](../../../../packages/test-utils/src/repository-contract/entries/schedule-reads.ts) check `EXPLAIN QUERY PLAN` on SQLite and local D1. First pages use `schedule_requested_idx` forward or `schedule_completed_idx` backward without a temporary sort. Continuations use the corresponding index and check the boundary in the same statement. Each repository page uses one SQL statement.

Reproduce the measurements with `pnpm --filter @lacecms/platform-cloudflare exec vitest run publication-schedule-rest -t budgets --disableConsoleIntercept`. These local figures cover the fixture above. Combined cron, maximum candidates, consumer work and deployment recovery belong to SP4.

## Local acceptance

- [Shared session journey](../../../../packages/test-utils/src/delivery/schedule-rest.ts) passed on file-backed Node SQLite and Worker with local D1. A real login exercised paused and enabled admission, denied origin and credentials, rejected candidate and revision inputs, concurrent replacement, a stale draft, cancellation and both kinds of replay. A controlled SP2 invocation published revision 2 once. A late cancellation returned 409.
- The same journey verified unchanged entry ETag and representation, pending preview, public collection item, authenticated build export, public version and outbox during management. The scheduled publication invalidated the preview and advanced the version once. Repeating the PUT preserved that result and build work. Import entry reads and the MCP client test used strict entry DTOs with a stored appointment.
- Filtered SP2 and SP3 repository and HTTP runs passed 68 Node and 36 Worker tests. The application, contracts, test-utils, server and MCP package suites passed 897 tests, including takeover by a second publisher using the same key text. Packaged export checks passed for those packages and the shared database package.
- Both runtime descriptions matched the schedule operations. `pnpm openapi:check` passed using a temporary Git index containing the regenerated artifact, preserving the checkout's staging area. The script regenerates the JSON and checks for an unstaged difference from the index.
- Documentation and architecture checks passed. `pnpm docs:check` validated 28 pages, links, resources and OpenAPI and passed 14 tests. Root `pnpm typecheck`, `pnpm lint`, `pnpm format:check` and strict OpenSpec change validation passed.

No external deployment, automatic execution or browser UI journey was exercised. The [outstanding checks](../../../../docs/verification.md#outstanding-verification) remain separate. Both production compositions keep intake disabled.
