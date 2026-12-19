## 1. Architecture decision

- [x] 1.1 Before source changes, adopt and index an ADR for one-time publication of the latest saved draft, including subsequent authorized edits, overdue execution and the permission boundary. Amend the §3 exclusion and document the §4.4 two-snapshot invariant, separate metadata and planned activation in §§9–10 and 15–16. Verify against the SP1 roadmap scope and run the documentation link test.

## 2. Portable state and migration

- [x] 2.1 Define portable pending and terminal values, replay identity, version preconditions, detached reads and bounded discovery ports in packages/application. Verify type checks and focused tests for every outcome, invalid combinations, clocks and counter bounds.
- [x] 2.2 Declare the schedule table, uniqueness, cascade, state checks and processing, notification and list indexes in packages/db. Generate the next forward migration with `pnpm db:generate` and verify the journal, snapshot and unchanged earlier migrations with `pnpm db:check` and a migration diff review.
- [x] 2.3 Exercise fresh installation, upgrade from populated 0008 stores and repeat migration on SQLite and local D1. Assert existing content and work are unchanged, no schedule is backfilled and seeded pending and terminal records survive a second run.

## 3. Storage adapters and shared verification

- [x] 3.1 Implement shared row mapping, active lookup and guarded pending creation and replacement in both repositories. Run shared fixtures covering every model kind, same-version races, stale writes, inactive entries, detached reads, restart and replacement of a seeded outcome.
- [x] 3.2 Implement bounded processing and notification candidate reads. Check inclusive deadlines, separate eligibility times, equal-time ordering, expired and live leases, exclusion of inactive and terminal rows and read-only behavior. Inspect query plans on both stores for discovery and scheduled and completed ordering.
- [x] 3.3 Extend shared repository tests for malformed records, rollback, physical deletion cascade, later draft saves and result retention after snapshot replacement. Compare draft, publication, previews, routes, public version, export and outbox before and after metadata writes. Verify no scheduler, HTTP or Admin entry point is enabled.

## 4. Documentation and handoff

- [x] 4.1 Document the new migration and compatible recovery procedure in the internal migration guide, keep historical upgrade instructions intact and note SP1 verification in the roadmap. Verify documentation links and record the next SP2 boundary without creating another change.
- [x] 4.2 Run focused application, migration and repository suites on SQLite and local D1, then `pnpm typecheck`, `pnpm lint`, `pnpm format:check` and `pnpm exec openspec validate add-scheduled-publication --type change --strict`. Record the results and any outstanding environment-specific checks.
