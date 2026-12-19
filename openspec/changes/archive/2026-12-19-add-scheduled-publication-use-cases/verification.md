# SP2 verification

The shared [schedule cases](../../../../packages/test-utils/src/repository-contract/entries/scheduled-publication.ts) and [recovery cases](../../../../packages/test-utils/src/repository-contract/entries/schedule-recovery.ts) use controlled time and independent repository instances against migrated file-backed SQLite, in-memory SQLite and local Miniflare D1. All 31 new cases passed on each store. The tests invoke the application directly. Production intake, HTTP routes, timers, Queue consumers and Admin remain unwired.

## Roadmap evidence

| [SP2 scenario](../../../../docs/archive/scheduled-publication-roadmap.md#sp2) | Observed result |
| --- | --- |
| Different writers finish a draft | Revision 4 was scheduled, a replacement transferred authority, an editor saved 5 and a delegated writer saved 6 after the deadline. The receipt and public snapshot identify 6, with separate draft and publisher IDs. Only persisted input reached the processor. |
| An administrator loses permission | Removal, disable and demotion during preparation each produced `authority_lost`. Account recovery did not retry. |
| The latest draft cannot be published | Missing required data, lost route, unavailable URL and typed reference targets failed safely. A later correction alone did not publish. |
| An unchanged global is already current | Only the result changed. It has a revision and no build target. |
| Publishing ahead of time | A group cancelled only the published member's schedule. Current and failed rows kept theirs. Closure covered the new version and subsequent edits stayed private. |
| Unpublishing or restoring | Unpublication and standalone or grouped Trash moves cancelled work. Restore and duplicate created no appointment. Replay preserved a later appointment. |
| Reverting a scheduled draft | Revert and the next save retained the original appointment. |
| Failure at completion | Failing the receipt after coalescing restored the original route, snapshot, ready preview, version and event. A later claim committed once. |
| Draft changes during validation | Saves overtaking both valid and invalid candidates deferred publication. A later claim published the winning revision. Changed projection metadata also prevented stale publication. |
| A stale processor resumes | Expiry between rejection and settlement, reclaim, cancellation and replacement prevented the former holder from settling or delaying work. Five attempts included an abandoned last lease. |
| Duplicate delivery after success | Losing acknowledgement on routed and route-less publication retained one result, version increment and logical build. |
| Trash rollback | Failure at preview invalidation or group result rolled back membership, content, preview, appointment and work for both draft-only and published moves. |
| Build fails after publication | A terminal trigger failure preserved the published receipt across another delivery. |

## Local D1 budgets

The [maximum fixture](../../../../packages/platform-cloudflare/src/reference-worker-budget.test.ts) combines 200 blocks, 200 media references and 200 mixed links and typed references. The [schedule measurements](../../../../packages/platform-cloudflare/src/test-support/schedule-budget.ts) cover one portable command or processor call including guards, failed batches and retry recording. A trigger aborted the final outcome write. The post-commit callback fired once on success and never on rollback or duplicate delivery.

| Operation | Statements | Largest batch | Most binds |
| --- | ---: | ---: | ---: |
| Schedule admission | 21 | 14 | 100 |
| Roll back scheduled publication and defer | 37 | 28 | 100 |
| Publish due appointment | 35 | 28 | 100 |
| Repeat delivery | 2 | 0 | 7 |
| Publish maximum group member | 37 | 26 | 100 |
| Roll back group member and defer | 44 | 26 | 100 |
| Standalone published Trash move | 30 | 23 | 16 |
| Group Trash move and due purge | 43 | 21 | 33 |
| Failed group Trash move, retry and due purge | 50 | 21 | 33 |

All measured paths met the limits of 50 statements per invocation, 40 per mutation batch and 100 binds per statement. The last Trash path has **zero spare statements**. SP4 must budget discovery with existing maintenance and measure complete delivery including post-commit work. SP2 adds no cron queries.

Reproduce with `pnpm --filter @lacecms/platform-cloudflare exec vitest run src/reference-worker-budget.test.ts src/worker-trash-rest.test.ts src/worker-trash-groups-rest.test.ts src/worker-trash-maintenance.test.ts src/worker-mixed-budget.test.ts --disableConsoleIntercept`. All 16 tests passed. Local Miniflare needed permission to listen on loopback. No remote D1, deployment or browser acceptance was run. Existing [outstanding checks](../../../../docs/verification.md#outstanding-verification) remain separate.

## Final checks

- Application 243 tests, DB 71, test utilities 175, Node repository and group runtime 508, packaged exports 4. All passed. The DB package keeps the internal scheduled plan private.
- The full local D1 contract run passed 252 tests. After adding the lease-expiry case and refreshing the clock before follow-up writes, the focused run passed 32 tests covering all 31 SP2 cases and the updated SP1 lifecycle fixture. The 16 Worker budget and Trash tests passed again.
- Documentation links, root typecheck, Oxlint and boundary checks, migration drift check, Oxfmt and strict change validation passed. Migration 0009 and earlier migrations are unchanged.
