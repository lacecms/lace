# Database migrations

Internal note on the shared migration chain, its baseline, the D1 mutation
strategy and the repository contract suite. Operators apply migrations as
described in
[Operate and recover Lace](../apps/docs/src/content/docs/en/latest/operations/index.md#upgrade-and-roll-back)
and the deployment guides.

Lace database changes are explicit, ordered, forward-only migrations shared by
Node SQLite and Cloudflare D1. Backward/down migrations are not supported. If
an applied migration needs correction, restore a verified backup or ship a
reviewed later forward migration; never edit an already-applied migration
file.

In the engine repository, generate a migration after changing the shared
Drizzle schema, and apply the checked-in chain to a Node SQLite file (printing
its installed migration records):

```bash
pnpm db:generate
LACE_DATABASE_PATH=./lace.sqlite pnpm db:migrate:node
```

For local development, do not run a separate migration process. `pnpm dev:node`
starts the Compose migration role against its named SQLite volume before the
API is allowed to become ready. Ordinary `pnpm dev:stop` and subsequent starts
preserve that volume; only `pnpm dev:reset -- --confirm` deletes the named
local development database and SILO media data.

Node content repositories require the migrated schema before they are
constructed. They provide bounded reads, draft lifecycle writes, guarded
publication and entry deletion. Public-projection mutations atomically enqueue
durable build work; build dispatch occurs later. Media deletion only marks
unreferenced media for asynchronous cleanup, never deleting an object in the
database transaction.

## Baseline and older databases

The checked-in chain starts with one baseline migration, `0000_baseline.sql`,
generated from the declared Drizzle schema (owner decision 11,
[ADR 0029](adr/0029-rc1-baseline.md)). It replaced the 16 migrations that
existed up to rc1 and creates the same tables, columns, checks, indexes and
seed row; three hand-written security indexes and the `content_link_state`
seed row are appended to the generated SQL. Later schema changes are ordinary
forward migrations after the baseline.

`0001_persistence_hygiene.sql` is the first forward migration. It only creates
indexes: one for each column that references `content_snapshots` and one for
`idempotency_records.expires_at`. It also declares the three security indexes
in the schema, so the drizzle-kit snapshot knows them; their statements use
`CREATE INDEX IF NOT EXISTS` because the baseline already created them. Every
index a migration creates is now declared in the schema, and `pnpm db:check`
fails on any drift.

A database migrated by an engine before the baseline records migrations that
are no longer checked in. It is refused, not upgraded:

- `lace db migrate` stops before any write with `SCHEMA_UNSUPPORTED` (exit 5)
  on Node, local D1 and remote D1;
- `lace doctor` reports the migration check as `SCHEMA_UNSUPPORTED` in setup
  and ready;
- the Node API and the Worker report not ready, because the baseline is not
  in their ledger.

Such installations are unsupported. The current public upgrade guidance starts
with fully migrated 1.2.1 for the published 1.2.2 patch. Both stop at
`0007_publication_groups.sql`, which adds bulk publication tables and indexes.
A contributor's engine-repository state from before the baseline is
discarded and recreated: `pnpm dev:reset -- --confirm` for the Node stack, or
delete `packages/platform-node/lace.sqlite` and the `dev-data/cloudflare/`
state, then migrate, synchronize and bootstrap again.

## Entry Trash

`0008_entry_trash.sql` advances the SQLite and D1 ledgers once from 0007.
Existing rows start active with unchanged revisions, snapshots, routes and
public version. The migration adds deletion metadata to `content_entries`,
initializes the membership counter and creates the review, group, outcome
and recovery indexes. Previously erased entries cannot be reconstructed.
Shared migration fixtures cover fresh and populated stores in
`packages/platform-cloudflare/src/d1/entry-trash-migration.test.ts`.

Follow [Enable entry Trash](../apps/docs/src/content/docs/en/latest/operations/index.md#enable-entry-trash)
for coordinated deployment and recovery. Old readers can expose retained
entries. Keep matching consumers and maintenance during drain, prefer a
forward fix and never run an old binary against a live Trash store.

## Scheduled publication metadata

For builds that include `0009_publication_schedules.sql`, the shared chain
adds one step after 0008. It creates `entry_publication_schedules`, a unique
appointment ID and four indexes for processing, notification and list order.
The table starts empty. No draft, publication, preview, route or work item
needs backfill. This storage phase enables neither intake nor execution
([ADR 0037](adr/0037-scheduled-publication.md)).

1. Pause writes, drain the API, consumers, maintenance and dispatchers, then
   take a coordinated, verified backup of the database and original objects.
   Retain the matching release and configuration.
2. Apply the forward chain with the matching migration tool. On a populated
   0008 database expect one new Node ledger timestamp (`1797612650421`) or
   D1 migration name (`0009_publication_schedules.sql`). A repeat adds zero.
   Verify foreign keys, existing content, public version and outstanding work.
3. Deploy matching API, Admin and consumers before resuming writers. Keep
   scheduling disabled. Existing immediate publication and build dispatch
   continue unchanged.
4. On failure keep writers drained. Prefer a reviewed forward repair. If
   restoration is required, restore the compatible database, original objects,
   binaries and configuration together, reconcile intervening writes and
   rebuild the site. Never delete ledger rows or run old binaries against
   the advanced ledger. Keep any restored appointments paused for review
   before [enabling the executor](../apps/docs/src/content/docs/en/latest/operations/index.md#enable-scheduled-publication).

## Cloudflare D1

The D1 content repository (`@lacecms/platform-cloudflare`) uses the same
checked-in migrations. D1 has no interactive transactions, so every multi-row
mutation is one atomic `batch()`:

- Publication starts with a guarded `INSERT ... SELECT` of the new snapshot;
  every later statement requires that snapshot, and a zero-row insert is a
  revision conflict (or an idempotent replay).
- Other conditional mutations first insert a batch-unique row into
  `mutation_guards` only when their
  precondition holds, require that row in every later statement, and delete it
  as the batch's final statement. The table is therefore always empty outside a
  running batch; Node SQLite transactions never use it.
- Draft block and media-reference inserts are chunked to D1's 100 bound
  parameters per statement inside the same batch. Drafts are capped at 200
  blocks and 200 media references, keeping a maximal save within the
  50-query-per-invocation free-plan budget.

Apply D1 migrations with `pnpm db:migrate:cloudflare -- --local` (the persisted
`dev-data/cloudflare` state that `pnpm dev:cloudflare` uses) or
`pnpm db:migrate:cloudflare -- --remote`; see
[Cloudflare Worker runtime](cloudflare-worker.md#d1-migrations). Adapter tests
apply the SQL files to Miniflare directly.

## Repository contract suite

`@lacecms/test-utils` exports `contentRepositoryContractCases`, one shared set of
lifecycle cases. The same cases run against file-backed SQLite, in-memory
SQLite, and local D1 through Miniflare; each runtime only supplies a factory for
a freshly migrated database, and every run also asserts that no
`mutation_guards` row remains.

## Local operations evidence

See [owner checks on real infrastructure](verification.md#owner-checks-on-real-infrastructure) for deployment, restore, rotation and provider evidence beyond local verification.

## Internal URL links

See [internal URL links](./internal-url-links.md) for canonical ID targets, the
200-occurrence snapshot bound, publication/removal guards, format-2 transport,
installed source adoption and matching-backup rollback. URL
fields remain content fields; block settings, provider URLs, SEO and rich-text
hrefs retain their existing grammars.
