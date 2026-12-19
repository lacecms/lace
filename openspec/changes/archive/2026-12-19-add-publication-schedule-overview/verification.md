## SP6 workspace verification

Local checks use Node 24.22.1 and pnpm 12.21.0. No deployed environment was changed.

### Runtime and migration checks

The following focused commands passed 69 tests (20 Node platform, 17 API, 7 backup runner, 19 Cloudflare platform and 6 packaged API tests).

```sh
pnpm --filter @lacecms/platform-node exec vitest run src/index.test.ts schedule
pnpm --filter @lacecms/app-api exec vitest run dispatcher-loop node-server request-drain
pnpm --filter @lacecms/cli exec vitest run runner-compose
pnpm --filter @lacecms/platform-cloudflare exec vitest run worker-schedule-queue worker-publication-schedule-rest backup-permits publication-schedule-migration
pnpm --filter @lacecms/app-api exec vitest run --config vitest.packaged.config.mjs publication-restart publication-queue
```

The migration fixture exercised fresh and populated 0008 SQLite and D1 databases, application of 0009 and a no-op repeat. The runtime suites covered closed defaults, unavailable Worker delivery with immediate publication intact, backup permits and dispatcher drain. Packaged checks included local Queue delivery through engine and generated Workers and restart on file-backed SQLite. The integrated fixture synchronized the models and served the built Admin with matching API and delivery code.

### Library and browser evidence

The [reproduction guide](../../../../docs/verification.md#scheduled-publication) lists local prerequisites and commands. The Admin suite passed 1,301 tests in 260 files. The focused mobile Playwright suite passed both themes at 375 CSS pixels. The SP6 verification file passed all 10 cases on Node/SQLite and local Worker/D1. The existing collection publication journey also passed on both backends.

| Roadmap case | Observation |
| --- | --- |
| Viewer checks the site | The route harness verified the mixed overdue collection, page, global and route-less links. Real viewers navigated both populated views and opened a read-only editor by keyboard. WCAG A/AA audits passed for both views and publisher confirmation on desktop and mobile across light and dark themes. |
| CMS completion before deployment | The public read, export and rebuilt route retained the original value one millisecond before due. With both tabs closed, delivery ten seconds after due published the second writer's revision 3. Repeated polling or Queue delivery left one version increment, the same receipt and one outbox event. A fresh tab showed Published before dispatch. The authenticated Astro build then emitted the later value. |
| Follow-up release | A controlled provider failure exhausted eight attempts. The original HTML remained intact and the editor showed the failed build beside the published result. A new appointment replaced that result without changing public state. On execution the next build emitted the follow-up value. |

Invalid later drafts, scheduler demotion and manual cancellation each retained the expected terminal reason, with no public change or build. Correction, restored authority and late delivery did not reactivate the work. Admin tests covered stale cursors, duplicate boundaries, account changes, and a denied refresh followed by a transport failure.

### Operations and guidance

All nine cases in `tests/operations.acceptance.mjs` passed. The two scheduled restore cases checked a paused copy with two overdue entries, an earlier cancellation and matching content and object hashes. Processing alone ran the retained appointment once and produced a build for version 7. A new PUT returned 503 until intake reopened. The drill detected an unsettled claim after interruption, checked receipts and public state, cancelled the observed pending work, then reopened the verified pre-activation copy with matching release, Admin, ledger and configuration and rebuilt version 6.

`pnpm docs:check` built and verified 28 pages and passed 14 tests. The five current-checkout suites passed 24 checks with `pnpm exec vitest run --dir tests docs-links docs-reference docs-publication architecture-document architecture-size --exclude 'fixtures/**'`. An earlier unscoped discovery also selected a separate local worktree whose CI workflow assertion failed. That worktree was left untouched.

### Scope of evidence

Checks used the workspace build, disposable SQLite/SILO, stopped local Miniflare persistence, controlled Queue delivery and provider outcomes. Rollback reused the matching pre-activation runtime at migration 0009. No downgrade across releases, production activation, exact-candidate acceptance, real Cloudflare deployment, remote backup or VPS serving was attempted. The [outstanding checks](../../../../docs/verification.md#outstanding-verification) remain open.

### Final checks

`pnpm typecheck` passed 38 Turbo tasks and the project configuration check.
`pnpm lint` passed 22 tasks plus source boundaries, Admin color and Drizzle
schema checks. `pnpm format:check`, `git diff --check` and
`pnpm exec openspec validate add-publication-schedule-overview --type change --strict`
passed. The production diff adds only the Admin list read and interface.
The API contract, migration inventory, executor defaults and editor-only
schedule commands are unchanged.
