# TR18 verification, 2026-12-13

Local runs used Node 24.22.1 and pnpm 12.21.0. All checks below passed.

| Coverage | Result |
| --- | --- |
| Trash and shared repository contracts | 436 Node tests across file-backed and in-memory SQLite, 229 Worker package tests including migrated Miniflare D1 and migration comparisons |
| Worker queue, content, dispatch and mixed invocation budgets | 24 tests |
| Admin components, navigation and API clients | 170 tests |
| Configuration and application Trash behavior | 21 configuration tests and 17 application tests |
| Chromium on Node with SILO and Worker with local D1 | Four Trash journeys across 1280 and 375 pixels, plus two collection publication journeys with local Astro builds |
| Admin Playwright accessibility and entry actions | 64 tests |
| Documentation and API | `pnpm docs:check` verified 28 pages, links, fragments, resources and OpenAPI and passed 14 tests. Documentation link, reference and upgrade guidance suites and `pnpm openapi:check` passed. |
| Root checks | `pnpm typecheck`, `pnpm lint`, `pnpm format:check` and `pnpm exec openspec validate add-entry-trash --type change --strict` passed. |

The browser journey exposed a 415 on logout. The client now posts an empty JSON
object. A repeat entry DELETE expects `NOT_FOUND` in the shared repository
contract, consistent with the HTTP 404 check. The documentation examples
were checked against the runtime retention functions, restore revision,
permission and review schemas, deployment schedule and migration ledger.

[Reproduction commands and D1 measurements](../../../../docs/verification.md#entry-trash-on-sqlite-and-local-d1)
include a 100-row selection and scheduled recovery. The busiest measured
invocation used 49 of 50 queries during a failed move, retry and due purge.

These tests control queue delivery and polling locally. Hosted Worker CPU,
remote D1 quotas, real queue latency, production deployment and a live
upgrade or rollback on an owner installation remain outside this run.
