## 1. Portable commands and admission

- [x] 1.1 Define the [management and processing contracts](specs/scheduled-publication/spec.md) in `packages/application` with typed observations, claim identity and closed outcomes. Verify type tests and public package exports without SQL or runtime dependencies.
- [x] 1.2 Share standalone candidate preparation, capturing draft identity, revision and model hashes before validation. Test matching and stale revisions with and without conditional projections, invalid saved data and unchanged immediate and group behavior.
- [x] 1.3 Add session-only management and canonical latest-command replay. Test permission denial before lookup, delegation denial, consent, future time, paused intake, cancellation, identical retries past the deadline and conflicting key reuse.
- [x] 1.4 Implement guarded admission, replacement and cancellation in the shared SQL repository and wire the two executors. Verify all four entry kinds, missing and inactive targets, provisional routes, competing saves and publishers, replay races, replacement of results and unchanged public and preview state on SQLite and local D1.

## 2. Bounded execution

- [x] 2.1 Implement the conditional claim by schedule ID. With independent writers and a controlled clock verify inclusive due and retry cutoffs, exclusive 60-second leases, generation changes, interrupted attempts and independence from notification time.
- [x] 2.2 Implement fenced current, failure, deferral and exhaustion transitions. Test 1, 2, 4 and 8 minute delays, expiry of the fifth claim during an outage, eventual settlement without a sixth claim and stale holders after cancellation, replacement or reclaim.
- [x] 2.3 Implement guarded scheduled publication using the [shared plan](design.md#reuse-the-public-mutation-and-distinguish-its-origin). Verify current scheduler authority, draft and configuration guards, delivery projections, preview invalidation, route handling, version, build enqueue or coalescing and the final receipt in one transaction or batch.
- [x] 2.4 Connect the single-appointment processor with fresh preparation, safe diagnostic mapping and durable reconciliation. Test delayed execution after editor, import and MCP saves, separate attribution, expired sessions, takeover, deleted, disabled or demoted accounts, already-current globals and permanent failures without automatic revival.

## 3. Existing lifecycle operations

- [x] 3.1 Apply [pending-only cancellation](specs/content-use-cases/spec.md) inside immediate, grouped and unpublish plans. Verify manual, import and MCP publication, preserved group build obligations, skipped rows, replays, failed writes and unchanged earlier terminal results.
- [x] 3.2 Cancel within standalone and grouped Trash moves for draft-only and published entries. Verify move permissions, restore and duplicate isolation, retained appointments after save and revert and unchanged build rules for each path.

## 4. Cross-store verification and handoff

- [x] 4.1 Run the [shared contracts](specs/content-repository-contracts/spec.md) on migrated Node SQLite and local D1. Interleave saves with both validation outcomes, change synchronized configuration, race cancellation against completion and confirm the winning state through fresh reads.
- [x] 4.2 Inject final-statement failures in scheduled publication and Trash moves. Verify full rollback including previews and coalesced work, one later success, lost acknowledgement and duplicate delivery on routed and route-less entries, and a stable receipt after build failure.
- [x] 4.3 Exercise maximum-shaped publication, retry and affected group and Trash paths on local D1. Record statement, batch and bind counts and verify the 50/40/100 limits without adding cron or consumer work.
- [x] 4.4 Update architecture §10 and §§15–16 as applicable and record evidence for all [SP2 roadmap cases](../../../../docs/archive/scheduled-publication-roadmap.md#sp2) in this change. Check documentation links, unchanged migration 0009 and absence of production intake, HTTP routes or background registration. Distinguish pending external checks from local results.
- [x] 4.5 Run focused application, repository, packaged export and affected lifecycle suites, then `pnpm typecheck`, `pnpm lint`, `pnpm format:check` and `pnpm exec openspec validate add-scheduled-publication-use-cases --type change --strict`. Record outcomes and any limitations.
