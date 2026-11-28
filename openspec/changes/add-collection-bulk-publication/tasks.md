## 1. BP1A — Durable group and publication contracts

- [x] 1.1 Record BP1 and session gates in the roadmap and link the backlog candidate. Amend architecture §§9–10 and ADR 0027 for the grouped build obligation. Cross-check the standalone and grouped guarantees against the delta specs.
- [x] 1.2 Define group, item and receipt types and an additive migration with due-work indexes. Run schema and migration checks against empty and existing Node SQLite and D1 databases, including deletion of an entry with an outstanding group item.
- [x] 1.3 Implement atomic admission, canonical key replay, fenced claims, bounded result reads and expiry of completed results. Verify duplicate submissions, conflicting inputs, rollback during admission and lease takeover in the shared adapter contract suite.
- [x] 1.4 Extend the guarded publication plan with atomic member outcomes and current-actor checks. Verify mixed success, current and stale revisions, route conflicts, preview invalidation, duplicate deliveries and concurrent standalone publication on both adapters.
- [x] 1.5 Implement bounded dependency deferral, terminal row diagnostics and recoverable retries. Test reverse-order selected dependencies, failed or unselected prerequisites, removal of an older published edge and no-progress termination.
- [x] 1.6 Implement fenced finalization and build receipt persistence. Inject faults before and after commit, race two finalizers and assert exactly one group request for successes, zero for all-failed/current groups and no intermediate group build.

## 2. BP1B — Admin REST and Node execution

- [x] 2.1 Add validated session-only submission and paged status routes, client contracts, runtime capability/selection limits and OpenAPI coverage. Exercise missing auth, insufficient role, delegated tokens, wrong collection, oversize input, changed key fingerprint and lost submission response.
- [x] 2.2 Wire the bounded processor into the dedicated VPS dispatcher and the Node dev maintenance loop with backup/drain handling. Restart each normal entry point mid-group and verify it finishes without a browser, a second publication or starvation of other work.
- [x] 2.3 Exercise two overlapping groups and account removal with persisted SQLite. Check exact counts, no publication after permission loss and one finalization per eligible group.

## 3. BP1C — Cloudflare Queues and recovery

- [ ] 3.1 Add the producer binding, typed delivery handler, generated consumer configuration and local Worker wiring. Verify a generated project and the engine Worker accept, process and close a group locally, and that missing configuration disables only bulk admission.
- [ ] 3.2 Implement continuation messages, acknowledgement, fencing, retry backoff and bounded cron recovery of due groups. Inject a missed send, a duplicate, a crash after a row commit, exhausted queue delivery and backup drain/resume; verify completed work and the build receipt survive.
- [ ] 3.3 Measure request admission and per-invocation SQL, batch, bind and CPU costs with maximum-shaped fixtures, including existing cron duties. Record the tested selection/portion bounds and verify limit errors precede any durable admission.
- [ ] 3.4 Document Queue creation and binding for fresh and upgraded installations, local emulation, diagnostics and rollback/drain. Verify generated artifacts, deployment instructions and upgrade coverage while preserving standalone publication for older configurations.

## 4. BP1D — Collection table and end-to-end verification

- [ ] 4.1 Add accessible row and select-all controls, selection count and revision confirmation on routed and route-less collection tables. Test keyboard use, mixed selection, next-page loading, filters, cancellation, permissions and the disclosed submission limit.
- [ ] 4.2 Add progress recovery, paged results, actionable row errors and covering build state. Verify successful/current rows clear, failed rows stay selected, hidden or deleted rows retain diagnostics and retries explicitly confirm fresh revisions.
- [ ] 4.3 Run the same mixed-result journey on Node and local Worker. Refresh or close the browser mid-run, recover the result, correct the failed entry and check build receipts and deployment outcomes for both attempts. Add the editor guide and verify the public docs build.
- [ ] 4.4 Run focused tests, root typecheck, Oxlint, Oxfmt check and strict OpenSpec validation. Record session evidence and any environment-specific measurement limits.
