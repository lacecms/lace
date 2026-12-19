# Deployment and operations

Part of the [Lace architecture](README.md).

## 5. System context

```text
Content editor
    |
    v
Admin SPA ---- REST ----> Lace API ----> SQLite/D1
                             |  |
                             |  +------> S3/R2
                             |
                             +---------> Build trigger/outbox
                                             |
                                             v
                                      Astro static build
                                             |
                                             v
                                      Static site hosting
```

The admin application and the authenticated API share one origin, which avoids
cross-origin cookie and CORS complexity. The optional MCP surface lives in the
same CMS deployment on both runtimes and needs no extra process, Durable Object
or KV binding; only `LACE_MCP_ENABLED=true` exposes `/mcp` and its OAuth routes
([mcp-content-server](../../openspec/specs/mcp-content-server/spec.md)).
Publication through MCP requires the separate `content:publish` scope, consent
by a user whose current role holds that permission (administrators only) and
the shared publication guards; unpublication and deletion stay forbidden
([ADR 0015](../adr/0015-mcp-publication-scope.md)).

### Cloudflare deployment

```text
Cloudflare Worker: /api/v1/*, /api/auth/*, /admin/* -> built admin assets
Bindings: D1 (authoritative SQL data), R2 (media objects), KV (optional cache)
Separate static deployment: Astro output, rebuilt by deploy hook or CI
```

A generated Cloudflare consumer (`--cloudflare`) owns its Worker in `worker/`:
a managed entry that imports the project's `lace.config.ts` and a user-owned
`wrangler.jsonc`. `@lacecms/platform-cloudflare` ships the compiled admin of the
same release, so the Worker is bundled and deployed without an engine checkout.
Secrets are uploaded with Wrangler and kept locally in the ignored
`worker/.dev.vars`, never in the Worker configuration
([cloudflare-consumer-worker](../../openspec/specs/cloudflare-consumer-worker/spec.md)).

The static Astro deployment is configured separately; deploying it never
deploys the CMS. The reference hook-driven host is a Git-connected Cloudflare
Pages project whose deploy hook, the Worker secret `LACE_DEPLOY_HOOK_URL`, is
the build trigger; Pages builds the site from the Worker origin with a read-only
build token. The generated direct-upload workflow is the alternative without
hook-driven rebuilds. A hook accepted by the provider is an `accepted` build, never a
confirmed deployment (§9.8); optional Pages tracking with a separate read-only
token follows the exact deployment to a proven outcome or a deadline
([cloudflare-deploy-hook-trigger](../../openspec/specs/cloudflare-deploy-hook-trigger/spec.md),
[cloudflare-pages-deployment-tracking](../../openspec/specs/cloudflare-pages-deployment-tracking/spec.md)).
Real-account steps are in `docs/cloudflare-deployment-handoff.md`, used in the
[owner checks on real infrastructure](../verification.md#owner-checks-on-real-infrastructure).

### VPS deployment

```text
Docker Compose
├── lace-api: Node.js + Hono, built admin assets, mounted SQLite volume
├── minio: bundled SILO server, mounted object-storage volume
├── builder: private HTTP coordinator, read-only checkout, release writer
│   ├── publication-executor: publication job volume, builder-cache, export API
│   └── preview-executor: separate preview job volume, registry egress
└── Nginx: Astro releases on read-only static-output volume
```

Node Compose ships one digest-pinned classic SILO image across local development,
the repository VPS stack and generated projects. The optional `LACE_MINIO_IMAGE`
Compose setting selects a compatible full image reference. The private `minio`
service, `/data` mount and idempotent private bucket initializer keep their
identity. Switching an existing deployment is an operator procedure with paused
writes, a consistent backup, media validation and recovery from the saved state.

Production publishes only Nginx, on IPv4 loopback port 8080 by default,
for a host TLS proxy; `LACE_HTTP_BIND_ADDRESS` and `LACE_HTTP_PORT` select
an explicitly controlled alternative. The API has no host port: Nginx and
the builder reach it over Compose networks at `http://api:3000/`. The public
HTTPS ingress serves the admin, API and site. Bootstrap starts `web` and its
dependencies before a build token is available.

Production builds go through `SiteBuildTrigger`; the VPS implementation calls
the first-party builder's private authenticated endpoint, and a later adapter
may call an external CI webhook. The API never accepts an arbitrary shell
command from an HTTP request. The builder ignores command, path and environment
overrides. The coordinator stages regular inputs from a read-only checkout.
The publication executor runs the fixed install and Astro build in a separate
container with the published export credential. The coordinator imports an
immutable, validated result from a private Unix socket and role-specific job
volume and atomically switches the release after checking the published
version. Site processes run under an unprivileged identity without checkout,
release or job-control access. The executor has a read-only system, dedicated
work volume and temporary filesystem. It reaps every job descendant before
returning a result and clears job files before accepting the next build. Its deployment settings supply
`LACE_BUILD_SITE_URL` and `LACE_SITE_INDEXING` (§9.8;
[ADR 0004](../adr/0004-fixed-command-vps-builder.md),
[fixed-command-vps-builder](../../openspec/specs/fixed-command-vps-builder/spec.md)).

The publication executor owns the *builder-cache* volume for the pnpm store
and Astro image cache. It is a bounded optimization.
It stays outside the release, is independent of request data, and an unusable cache
means an uncached build. Static responses revalidate so a switched release is
visible on reload, except content-hashed `/_astro/` files, which are immutable
for 30 days; Cloudflare Pages receives the same rule through the site's
`public/_headers`, which the VPS proxy refuses to serve
([vps-composition](../../openspec/specs/vps-composition/spec.md)).

### Private preview builds (selected PV1 scope)

Preview uses a separate generation lifecycle and private storage namespace.
Cloudflare dispatches a dedicated GitHub Actions workflow and serves private
R2 artifacts through authenticated Worker requests, without Pages preview
deployments. Node uses the fixed-command local builder and private object
storage. The coordinator claims a generation, stages the pinned commit and
detached input, then validates and uploads the rendered package. The preview
executor uses its own job volume and registry network. One preview build may
be active per installation, with no preview queue. On a shared VPS
builder, publication gets the next slot; an already running preview is bounded
and is not preempted. The build pins the configured site's source commit, not
necessarily the last deployed commit.

A distinct HTTPS preview hostname can route to the same Worker or Node
process. Its ingress serves only protected preview routes and stays closed
when setup is incomplete or disabled. The VPS API and builder and the deployed
Worker require the exact setting `LACE_PREVIEW_ENABLED=true` and valid local
prerequisites before accepting preview work. Withdrawal denies existing viewer
and runner requests when the updated runtime is serving. Rollout checks for
executor access and private storage remain separate from runtime readiness.
See [ADR 0033](../adr/0033-protected-static-draft-preview.md).

## 18. Development modes

Two root development commands are required:

- `pnpm dev:node`, the fast vendor-independent workflow: Hono on Node, a local
  SQLite file, SILO, the admin and Astro development servers behind a
  same-origin proxy, and a local mail capture so outgoing email never leaves
  the machine ([local-node-development](../../openspec/specs/local-node-development/spec.md));
- `pnpm dev:cloudflare`, the integration workflow that validates Cloudflare
  bindings and runtime compatibility: the Worker with locally simulated,
  persisted D1, R2 and optional KV, the `log` email provider, and the admin and
  Astro development servers against the Worker
  ([cloudflare-local-development](../../openspec/specs/cloudflare-local-development/spec.md)).

Generated Cloudflare consumers use their own commands: `cf:dev` runs
`wrangler dev` for `worker/wrangler.jsonc` with state in `.lace/data/cloudflare`,
and `cf:db:migrate`, `cf:content:sync` and `cf:auth:bootstrap` use the explicit
`cloudflare-local` target. Remote provisioning, migration and deployment remain
explicit operator commands.

The optional `pnpm dev:node -- --preview` and generated
`pnpm dev:api:preview` workflows add loopback HTTPS and a private
preview-only runner to the existing Node development project. The CMS and
preview use distinct hostnames and locally trusted certificates. The gateway
reserves the preview host before HTTP and WebSocket frontend routing. The
runner pins committed Astro source and uses private SILO with the same local
SQLite database. Normal development uses the existing startup and reload
paths. The local Cloudflare development commands have no preview variant.

The workspace also provides `pnpm build`, `typecheck`, `lint`, `test`,
`db:generate`, `db:migrate:node`, `db:migrate:cloudflare` and `content:sync`.

## 21. Observability and operations

Schedule flags declare configured execution, without probing liveness. Drain
old instances on changes. Backup covers the poller, Worker sends, consumption
and post-commit writes. Require confirmed settlement before capture. Correlate
by schedule ID, overdue age, attempts, retries, safe result and target version.
Exclude draft data, credentials, command keys, payloads and raw errors.

Structured logs carry the request ID, the authenticated actor ID where
available, route and status, duration, content entry and model identifiers for
mutations, publication/build event IDs, and sanitized errors
([hono-app-factory](../../openspec/specs/hono-app-factory/spec.md)).

`GET /health/live` and `GET /health/ready` are separate; readiness verifies
configuration and database availability without expensive external calls on
every probe.

Operationally important admin information: active engine version, database
migration version, content-configuration hash/sync state, object-storage
connectivity and latest site build status.

Node polls durable Trash work. The Worker can accelerate progress through the
existing queue and runs dedicated bounded scheduled passes even without queue
delivery. Entry deadlines freeze at move time as UTC milliseconds, using
24-hour days. A null policy pauses all automatic entry purges and assigns no
deadline to moves made during the pause. Resuming uses the original dated
deadlines, including overdue ones. Review and group result expiry progresses
independently. Diagnostics expose sweep failures, oldest due deadline and
correlation IDs and counts. Saved titles, draft values and confirmations stay
out of logs.

Coordinated data recovery pairs the database with its original media. The
operator holds a maintenance window across both captures. The backup CLI
restores into isolated empty stores on the same release and checks both before
the operator starts the recovered installation. Retain matching project
source, configuration and credentials separately. Database capture includes
retained drafts and their media references.
[Backup and restore](../../apps/docs/src/content/docs/en/latest/operations/index.md#back-up-and-restore)

An operator can configure an independent runner for Admin-initiated backup
creation. It verifies and holds the maintenance window across capture, then
verifies service resumption. On Compose the host runner drains and stops the
selected writers, including the builder coordinator and executors, using private
coordination with the API. On Cloudflare a
Durable Object coordinates admission across writer invocations, independently
of D1 and R2. Both use the existing backup format and keep job state outside the
captured stores. The operator selects the private archive destination and keeps
other maintenance and independent writers out of the window.
[ADR 0036](../adr/0036-managed-backup-coordination.md)

`pnpm verify:operations` verifies local health, coordinated restore, credential
rotation and forward migration
([local-operations-verification](../../openspec/specs/local-operations-verification/spec.md));
results go under `.lace-acceptance/verify-{cross-runtime,security,operations}-*`.
Real deployment checks remain
[owner operations](../verification.md#owner-checks-on-real-infrastructure).
