# SP4 local verification

## Complete D1 invocations

Run from the repository root with the workspace toolchain and local workerd sockets available.

```sh
pnpm --filter @lacecms/platform-cloudflare exec vitest run reference-worker-budget worker-mixed-budget worker-trash-maintenance worker-publication-schedule-rest --silent=false --reporter=verbose
```

The suite includes the separate Trash pass both with and without a producer. Each row uses a fresh invocation counter. Batch size includes guard statements. The counter charges failed batches before submission and includes authentication, diagnostics and awaited post-commit work. The enforced limits are 50 statements, 40 statements per batch and 100 parameters per statement.

| Local D1 case | Statements | Largest batch | Most binds |
| --- | ---: | ---: | ---: |
| Minute phases 0, 1, 2 with four group and four schedule sends, expiry, builds, tracking, valid media and cleanup | 50 each | 5 | 9 |
| Same phases with invalid media | 46 each | 5 | 9 |
| No producer, phase 0 valid / phase 1 invalid | 50 / 46 | 5 | 9 |
| Separate Trash move and purge | 43 | 21 | 33 |
| Separate Trash rollback, retry and purge | 50 | 21 | 33 |
| Entry GET and first 100 pending or results | 3 each | 0 | 1 |
| Second 100 pending or results | 3 each | 0 | 5 |
| Create / replace | 18 each | 11 | 21 / 24 |
| Cancel | 11 | 7 | 9 |
| PUT or DELETE replay | 4 each | 0 | 2 |
| Maximum authenticated PUT | 23 | 13 | 100 |
| Final receipt rollback, reconciliation, durable retry and diagnostic | 37 | 27 | 100 |
| Successful redelivery, diagnostic, media deletion and build | 50 | 27 | 100 |
| Duplicate | 2 | 0 | 7 |
| Next minute recovering remaining media in this run | 16 | 4 | 9 |

The maximum draft has 200 blocks, 200 media references, 100 typed references and 100 internal links. With two due media deletions and an active build, an unrestricted pass initially used 56 statements. The schedule consumer caps its ordinary pass at one media deletion and one build. The publication plan also drops an unused route diagnostic while retaining the atomic route guard and conflict precedence. The fixture advances the clock over the debounce and calls the real dispatcher with a local trigger. The other deletion stays durable for minute recovery. Recheck these limits before adding any SQL to these paths.

## Runtime and repository checks

Run the following from the root. The process tests use temporary SQLite files, loopback listeners and local workerd. Compose checks use resolved configurations only.

```sh
pnpm exec turbo run build --filter=@lacecms/app-api --filter=@lacecms/test-utils --filter=create-lace
pnpm --filter @lacecms/application --filter @lacecms/server --filter @lacecms/contracts exec vitest run schedule feature-flags
pnpm --filter @lacecms/platform-node exec vitest run src/index.test.ts repository-contract schedule trash-maintenance
pnpm --filter @lacecms/cli exec vitest run src/backup
pnpm --filter @lacecms/app-api exec vitest run dispatcher-loop node-server production
pnpm exec vitest run --dir tests compose-ingress --exclude 'fixtures/**'
pnpm --filter @lacecms/platform-cloudflare exec vitest run repository-contract -t 'SP2|SP3|schedule|publication (guard|admit|reject)'
pnpm --filter @lacecms/platform-cloudflare exec vitest run worker.test.ts worker-dispatch worker-publication-queue worker-schedule-queue worker-publication-schedule-rest worker-mixed-budget reference-worker-budget worker-trash-maintenance backup-permits post-commit-scope publication-schedule-migration
pnpm --filter @lacecms/application --filter @lacecms/contracts --filter @lacecms/server --filter @lacecms/test-utils --filter @lacecms/platform-node --filter @lacecms/platform-cloudflare exec vitest run --config vitest.packaged.config.mjs packaged-exports
pnpm --filter @lacecms/app-api exec vitest run --config vitest.packaged.config.mjs publication-restart publication-queue worker-bundle
pnpm exec vitest run --dir tests architecture-document architecture-size docs-links docs-reference docs-publication --exclude "fixtures/**"
pnpm docs:check
pnpm typecheck
pnpm lint
pnpm format:check
pnpm exec openspec validate add-scheduled-publication-runtime --type change --strict
```

The focused run passed 761 tests, including 41 selected local D1 repository contracts. The packaged tests exercised real local Queue delivery in both engine and generated Worker bundles. The repository documentation and architecture suites passed 24 checks in the current checkout. `pnpm docs:check` passed 14 tests and verified the built site. Root typecheck (38 tasks plus project configuration), lint (22 tasks plus boundary, color and schema checks), formatting and strict OpenSpec validation passed.

- SQLite and local D1 both used the notification index without a temporary sort, returned disjoint reservations under contention and left claims and replacement versions independent of notification time.
- Both session fixtures abandoned a lease at 09:00 UTC, saved revision 2 at 09:03, ran the [operator query](../../../../apps/docs/src/content/docs/en/latest/operations/index.md#review-restored-appointments) twice while paused and cancelled a second appointment. Processing resumed at 09:05 and published the new revision once with the original requested time. A later account demotion produced `authority_lost`.
- Composed development and dispatcher loops were checked with a held builder, interrupted selection and shutdown during active work. File-backed processes recovered after an expired claim and preserved the receipt on restart. The dispatcher continued independently of the production HTTP process. The backup runner refused nonzero and forced dispatcher exits.
- Worker tests covered lost sends, lease recovery, duplicate and concurrent deliveries, strict routing, missing and malformed producers, admission refusal and settlement through awaited work. A failed D1 write retained its backup permit. A failed dispatch left recoverable work.
- Documentation checks covered 28 pages, links, fragments and OpenAPI. The operator-owned Wrangler configuration and historical release instructions were preserved.

## Outside local evidence

No account deployment, production migration, live VPS or remote D1/R2 backup and restore, Pages deployment or owner check was performed. Verify the deployed release, producer, consumer, minute trigger or dispatcher, coordinated backup and isolated restore before activation. The SP6 browser, overview and served Astro journeys and the [outstanding verification](../../../../docs/verification.md#outstanding-verification) remain separate.
