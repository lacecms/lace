# Runtimes, ports and database portability

Part of the [Lace architecture](README.md).

## 15. Infrastructure ports

Application contracts live in `packages/application/src/ports/`; email
delivery (`EmailSender`) stays beside the account use cases. Each port is
narrow, and use cases depend only on the capabilities they call.

| Port file | Main contracts |
| --- | --- |
| `infrastructure` | `ObjectStorage` (put, get as `AsyncIterable<Uint8Array>`, delete, read URL), `Cache`, `Clock`, `IdGenerator`, `OperationalLogger` |
| `content` | `ContentEntryReadPort`, `ContentEntryCommandPort`, `PublicContentReadPort` (public reads and paged build export) |
| `publication-schedules`, `schedule-commands` | Private metadata, bounded discovery, session management and leased processing of one appointment. Runtime adapters deliver one ID to the shared processor when enabled. |
| Trash ports | Retained reads and guarded moves, restores, purges, reviews, group admission and leased progress |
| `links` | `ContentLinkReadPort` (URL link targets, usage and impact) |
| `references` | `ContentReferenceReadPort` (route-independent target discovery and direct impact) |
| `media` | `MediaReadPort`, `MediaListPort`, `MediaCatalogPort`, `MediaCommandPort`, `MediaDeletionDispatchPort`, `ImageInspector` |
| Thumbnail ports | Bounded static WebP transformation and private derivative read, conditional create, prefix listing and delete |
| `builds` | `SiteBuildTrigger`, `SiteBuildCommandPort`, `SiteBuildReadPort`, `SiteBuildDispatchPort`, `ProviderDeploymentReader` |
| `outbox` | `DispatcherLeasePort` (claim, complete, retry leased events) |
| `security` | `AccountSecurityPort`, `SessionSecurityPort`, `TokenSecurityPort`, `UserProfileReader`, `SensitiveRateLimiter` |

`SecurityService` combines the account, session and token ports with
`UserProfileReader`; runtime adapters implement the combined contract.

The `ConfigurationSyncStateReadPort` and `ConfigurationSyncApplyPort` contracts
live in `packages/application/src/configuration`. The application prepares
the report for operator review, coordinates resumable block migrations and
prepares a fresh report for final apply. The `db` package compiles the
revalidated report into the ordered final write plan.

Both runtimes compose the portable services in one place:
`composeLaceServices` in `packages/server` receives the runtime adapters
(repository, security, object storage, image inspector, clock, ids, list-query
limits, logger, email sender, rate-limit persistence, client-address lookup,
authentication boundaries, optional MCP and OAuth adapters, HTTP settings) and
returns the content, media, link, build, account, token administration,
settings, and optional OAuth-connection use cases plus the complete
`createLaceApp` input. Account and token administration use the composed clock.
`createNodeRuntime` and `createCloudflareRuntime` build adapters, resolve dispatchers by registered
event type through the application table, and wire process scheduling. Build
and media dispatch retain their own lease and completion ports.
Every content application composition supplies trusted list-query limits
explicitly: Node uses 200 characters with no LIKE byte cap, and Cloudflare uses
48 characters and a 50-byte escaped-pattern cap. Request and model configuration
cannot override this policy; a missing policy fails construction.
`LACE_API_DOCS_ENABLED` and `LACE_MCP_ENABLED` are parsed by one shared rule.
Route modules receive actor resolution, application operations and transport
capabilities. The application operations call the narrow security ports.
Build export receives a dedicated credential verifier whose availability
controls route registration.

Node composition imports and exposes the repository from `@lacecms/db/node`
and owns the connection lifecycle. D1 composition imports the portable
`@lacecms/db` entry for shared SQL and uses its own guarded batch executor.
These are the two production content repository implementations.

```mermaid
flowchart TB
  subgraph entries["Process entries"]
    nodeEntry["apps/api: production, dispatcher"]
    workerEntry["Worker: fetch and scheduled"]
  end
  subgraph nodePkg["@lacecms/platform-node"]
    nodeRuntime["createNodeRuntime"]
    nodeSecurity["NodeSecurityService<br/>NodeFixedWindowRateLimiter"]
    minio["NodeMinioObjectStorage"]
    builder["NodeBuilderSiteBuildTrigger"]
    nodeDispatch["site-build and media-deletion dispatchers"]
    smtp["SMTP or Resend email"]
  end
  subgraph nodeDbPkg["@lacecms/db/node"]
    nodeRepo["NodeContentRepository<br/>(better-sqlite3 transactions)"]
  end
  subgraph cfPkg["@lacecms/platform-cloudflare"]
    cfRuntime["createCloudflareRuntime"]
    d1Repo["D1ContentRepository<br/>(guarded D1 batches)"]
    d1Security["D1SecurityService<br/>D1FixedWindowRateLimiter"]
    r2["CloudflareR2ObjectStorage"]
    hook["DeployHookSiteBuildTrigger<br/>Pages deployment reader"]
    kv["KV or no-op cache"]
    cfEmail["Resend or Email Service"]
  end
  subgraph dbPkg["@lacecms/db"]
    reader["SqlContentReader"]
    rows["schema, row mappers,<br/>sync and link statements"]
  end
  subgraph serverPkg["@lacecms/server"]
    compose["composeLaceServices"]
    app["createLaceApp: routes, actor context, capabilities"]
  end
  mcp["@lacecms/mcp (optional)"]
  auth["@lacecms/auth"]
  subgraph appPkg["@lacecms/application"]
    useCases["content, media, link, build,<br/>account, token and settings use cases"]
    ports["ports: content, links, media,<br/>builds, outbox, security, infrastructure"]
  end
  nodeEntry --> nodeRuntime
  workerEntry --> cfRuntime
  nodeRuntime --> nodeRepo
  nodeRuntime --> compose
  cfRuntime --> compose
  compose --> useCases
  compose --> app
  app --> auth
  app -. MCP handler .-> mcp
  mcp --> useCases
  useCases --> ports
  nodeRepo & nodeSecurity & minio & builder & nodeDispatch & smtp -. implement .-> ports
  d1Repo & d1Security & r2 & hook & kv & cfEmail -. implement .-> ports
  nodeRepo --> reader
  d1Repo --> reader
  nodeRepo --> rows
  d1Repo --> rows
  nodeSecurity --> rows
  d1Security --> rows
```

Implementations:

| Capability | Cloudflare | Node/VPS |
| --- | --- | --- |
| SQL | Drizzle D1 | Drizzle SQLite |
| Object storage | native R2 binding | S3 client configured for a private bucket (bundled SILO) |
| Cache | Workers KV when a `CACHE` binding exists, otherwise no-op | no-op |
| API runtime | Cloudflare Worker | Hono Node server |
| Build trigger | Cloudflare deploy hook | authenticated fixed-command builder |
| Deployment tracking | optional Pages API reader (Pages Read token, Worker secret) | not needed (builder result is proof) |
| Recovery dispatch | scheduled Worker | container timer/worker |
| Email delivery | Resend over `fetch`, or the Email Service `send_email` binding (Workers Paid) | SMTP through nodemailer, or Resend over `fetch` |

Email delivery is selected by `LACE_EMAIL_PROVIDER` (`none` by default, `log`,
`smtp`, `resend`, or `cloudflare`) and requires a `LACE_EMAIL_FROM` sender for
every provider except `none`. Each send resolves to `sent` or `failed` with a
closed reason (`not_configured`, `invalid_message`, `rejected`, `rate_limited`,
`unavailable`). Recipients and subjects are validated against header injection
before any provider is contacted. `log` writes messages to standard output and
is refused in production; production SMTP requires STARTTLS or implicit TLS.
Startup names invalid email variables without repeating their values, and
provider secrets never appear in logs, errors, status, or doctor output. Sends
are synchronous with a bounded timeout; there is no email outbox or retry queue.

Cloudflare uses the native R2 binding. Node uses the S3 client against a
configured private bucket, typically served by the bundled SILO container.
The Compose image selection stays outside the Node adapter.

The application owns the thumbnail recipe, media eligibility, bounded admission
and recovery. Server composition receives the runtime thumbnail adapters. Node
resizes with Sharp and stores derivatives in private S3. Cloudflare uses the
optional operator-configured Images binding and native R2. A missing binding or
provider failure makes generation unavailable while the original remains
readable. Both runtimes schedule post-commit generation and bounded
reconciliation through their process or Worker lifecycle. Derivative operations
remain separate from public media delivery.

KV is a derived cache, never an authoritative source, and correctness must not
depend on immediate KV consistency. The no-op cache is the default in both
runtimes; enabling the KV adapter requires cache-key contract tests and is
never on the critical path to the first production deployment.

## 16. Database portability and D1 constraints

Both stores guard schedule writes by active membership and observed version
or absence in the admission statement. A claim increments the attempt and
lease generation together. Settlement checks the live generation and the
scheduler's current account. A SQLite transaction or D1 batch includes the
public mutation and the required receipt write. Lost acknowledgements require
a durable state check before retrying. Separate indexes order pending processing,
notification and requested times and completed results, each with appointment
ID as a tie-breaker. Discovery checks lease expiry without claiming work.
Node development and the VPS dispatcher poll independently of builds, one
candidate at a time. Worker minute recovery reserves up to four notifications
with one indexed update moving only notification eligibility by 60 seconds.
The shared Queue requires a callable producer and processes one message per
invocation. Only committed outbox work wakes post-commit dispatch. Full D1
budgets include diagnostics and deferred work.

The product supports the SQLite dialect only
([ADR 0024](../adr/0024-sqlite-dialect-capability-adapters.md)):

- Cloudflare D1 in production and Cloudflare-compatible development;
- a local SQLite file in Node and Docker.

Drizzle schemas and migrations stay within the SQL subset supported by both
environments. The `db` column-list drift test applies every checked-in
migration to an in-memory database, checks each shared SQL column against its
table and prepares each statement. `pnpm db:check`, included in `pnpm lint`,
checks the migration snapshot chain and detects schema changes that need a
migration in a disposable copy.

D1 free-plan constraints that shape the design:

- 500 MB maximum size for one free-plan database;
- 2 MB maximum string, BLOB, or row size;
- 50 database queries per free-plan Worker invocation;
- daily row-read and row-write quotas.

The architecture responds by:

- placing binary media outside SQL;
- storing one block per row rather than one potentially huge page row;
- loading a snapshot's blocks in one indexed query;
- delivering the bulk build export in bounded pages: each page request
  (including build-token verification) stays within the 50-query limit, using
  at most two D1 batches with at most ten range-bounded read statements and no
  identifier lists that grow with page size, while the 4 MB stored-JSON page
  budget bounds memory and CPU per invocation (the Free-plan 10 ms CPU limit is
  best effort, since one maximal entry can exceed it);
- avoiding N+1 queries;
- copying blocks with set-based SQL;
- retaining only draft and current published snapshots;
- using focused indexes rather than indexing every field.

Collection queries execute model-scoped, prepared JSON predicates before LIMIT
on both SQLite and D1, with fixed statement counts and no application JSON
scan. Literal search/contains use bound ordinary LIKE patterns with ESCAPE, and
text equality uses `= COLLATE NOCASE`. ASCII case is ignored; Cyrillic case is
retained and Е/е/Ё/ё are distinct. Search policy is runtime-specific as in §12;
matching results and boundaries agree across runtimes for queries accepted by
both. No GLOB case-pair compiler, segmented/recursive matcher, ICU, FTS or
persisted search projection exists. String sorting retains SQLite NOCASE
ordering. Configured queries may scan model drafts; the unconfigured indexed
default path remains intact. Collection queries rely only on the nullable
public-projection identity columns described in §9.1 and add no persisted
field index or content backfill. Node and actual local D1 performance evidence
covers 1,000 entries and near-limit fields; backend limits fail visibly.
String-sort continuations add at most one constant indexed anchor lookup,
independent of page size; anchors are never resolved by per-entry reads or
full JSON loads, and query counts distinguish first pages from anchored
continuations.

Ordinary public reads prepare a bounded candidate query and three payload
queries before opening a read transaction on Node SQLite or submitting one
atomic D1 batch. The extra list candidate supplies the continuation decision.
Only the returned published snapshots contribute fields, local link manifests,
visible blocks or active media. The boundary covers one response. Build export
applies its published-version check across its two read groups and across
continuations.

Collection summaries, media catalog reads, snapshot hydration and publication
role reads resolve attribution with indexed access to the security-owned
projection. Explicit editor descriptions use the same profile under the
existing authorized read. The number of actors on a page adds no statements
or binds to list and export queries, and publication keeps its existing
transaction and D1 batch boundaries.

Media draft detachment reads the active item and at most 51 grouped owners in
one statement. A named draft step uses the shared guarded save plan and returns
an acknowledgment. The Worker budgets session resolution, the command and all
registered work together. The post-commit pass claims up to two media deletions
and one build. Scheduled recovery can claim five media deletions. See the
[per-phase measurements](../verification.md#media-draft-detachment).

Media tag filtering adds at most five indexed EXISTS lookups per candidate in
the single list-page query. Tags are read with a bounded correlated projection,
with no per-item round trips. Catalog pages use one indexed aggregate query
over `(tag, media_id)` with a literal prefix range and keyset continuation. Tag
replacement uses the guarded batch and at most 20 inserted rows; all statements
remain within D1 parameter and invocation budgets.

JSON values are stored as SQLite `TEXT` and validated before persistence.
Fields that later require indexed filtering may be promoted to generated
columns or a dedicated index table through a migration.

Both adapters use shared active-entry predicates before pagination and in
ordinary write guards. Trash reads and sweeps use indexed retained rows.
Groups write each guarded transition and its outcome together in a SQLite
transaction or D1 batch, then close under a live lease. Whole-site cleanup
validates the reviewed membership counter at admission and enumerates bounded
move-sequence windows through the confirmed ceiling. Later moves have higher
sequences and remain outside the group. Worker budgets include authentication,
diagnostics and post-commit work within the 50-query invocation limit.

Additive columns use a plain `ALTER TABLE … ADD` on both runtimes (for example
the nullable `content_snapshots.seo_json` and the block envelope columns, whose
`NOT NULL` columns carry constant defaults); they rewrite no rows and need no
backfill.

A migration that must rebuild a table referenced by foreign keys (for example
`0007`, which widens the `content_models.kind` check) runs
`PRAGMA defer_foreign_keys = on`, creates the replacement table, copies every
row, drops the old table and renames the replacement, all in one migration
file. D1 applies the file as one batch and accepts the deferred drop and
rename; D1 cannot switch foreign keys off. Node SQLite does not clear the
deferred violation counted by the drop, so the explicit Node migrator follows
SQLite's documented rebuild procedure instead: it suspends `foreign_keys` on
its own connection while the migrations run, runs `PRAGMA foreign_key_check`,
and fails unless the check is empty before restoring enforcement. Application
connections always keep foreign keys on.

### Runtime deltas

Node SQLite and D1 share every row mapper, every identical read
(`SqlContentReader`), block-migration and link statement builders, and ordered
plans for entry, media, build, outbox and final configuration-sync mutations.
Use cases supply request-owned event data through portable commands. Persistence
binds admission guards and commits enqueue with the mutation. One shared enqueue
compiler validates request fields and derives the build
target version and inherited retry lineage inside the atomic write, after any
public-state bump. Registry decoding precedes dispatch. An invalid known
candidate uses a guarded retirement statement matching the observed raw
payload and claim eligibility. Typed admission,
ordered statements, result slots, exact counts and outbox markers belong to
the plan. Only committed inserts or coalesces trigger dispatch. Executors retain their runtime-specific transaction boundaries
([ADR 0002](../adr/0002-d1-batches-and-node-transactions.md)). The table lists
the runtime differences and how the repository contracts verify observable
results.

| Area | Node SQLite | D1 | Observable result pinned by |
| --- | --- | --- | --- |
| Build and dispatcher claims | candidate read and lease updates in one transaction | bounded candidate read, then one guarded batch with independent candidate admissions | aligned: at most 10 site-build leases (`MAX_SITE_BUILD_CLAIMS_PER_CALL`, four D1 batch statements each) and 20 dispatcher leases (`MAX_DISPATCHER_CLAIMS_PER_CALL`) per call; site-build lease update guarded by the read `payload_json` on both; contract "caps site-build and dispatcher claims per call" |
| Entry plan admission | predicate and diagnostics inside the write transaction | first guarded write and diagnostics inside one atomic batch | typed outcomes; replay → stale revision → link targets → route conflict; contract cases for concurrent saves and stale publication |
| Publication result | materialized from the state read inside the transaction | pre-batch prediction, stored in the same batch as the idempotency record | returned entry, its replay and the unpublication result equal a later `load` |
| `mutation_guards` | in-transaction dirty token for shared sync link statements | batch-unique guard tokens, removed inside the batch | no persistent plan token |
| Ordinary public content | one deferred read transaction | one atomic `batch()` | shared contract covers complete responses across republish and published-only payloads |
| Build export page | both read groups in one read transaction | two `batch()` calls with a version re-read | contract build-export cases; Node one extra in-transaction version read |
| Collection `list` and configuration-sync scans | numbered parameters, `NODE_LIST_QUERY_LIMITS` | positional parameters, `CLOUDFLARE_LIST_QUERY_LIMITS` | collection-query contract cases (§12 limits differ by design) |
| Final configuration-sync apply | revalidates the report and reads recursive rewrite inputs inside the immediate write transaction | reads before one batch that guards every mutation on the stored summary and link predicates | shared plan preserves operation order, baselines, rewrites, stale and link errors, and commit-time build version |
| Resumable block migrations | one transaction per entry unit | packs whole units into guarded batches and splits an oversized entry published snapshot first, draft second | committed units survive interruption and the final apply queues any rebuild |
| Bind chunk for identifier lists | 200 | 100 (`D1_MAX_BOUND_PARAMETERS`) | not observable |
| Superseded snapshots and idempotency expiry | one transaction | guarded batch | aligned: shared `deleteSupersededSnapshotsStatement`, live-record read and expired-record replacement, purge statement; contract retention cases |
| Entry reads for writes | synchronous loader inside publication transactions | awaited shared reader before the batch | covered by the publication result row |
| Outbox wake-up | the dispatcher loop polls the outbox | a committed plan receipt reporting inserted or coalesced work registers one post-commit `waitUntil` pass per request | Worker tests count registered passes; scheduled dispatch recovers either way |
