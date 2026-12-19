# Verification (internal)

This maintained guide describes verification commands and coverage. Each execution
writes its own results; release readiness belongs to the archived release change.
See the [internal index](README.md) for document status and the
[architecture](architecture/README.md) for controlling invariants.

## Outstanding verification

The [archived roadmap](archive/extensibility-roadmap.md#5-owner-decisions-2026-11-14)
carries forward one complete run of `pnpm verify:security`,
`pnpm verify:cross-runtime --artifacts <prepared-directory> --baseline <reviewed-inventory.json>`
and `pnpm verify:operations`. See [commands](#commands) for prerequisites.
Track the [owner's outstanding checks](#owner-confirmed-status--2026-12-12)
separately. The two local upgrade diagnostics do not close these items.

Scheduled publication still needs [deployment and restore checks](#scheduled-publication)
on the target VPS and Cloudflare account. Local Queue delivery, static builds
and restore drills leave those owner checks open.

## Commands

Use the pinned verification toolchain, Node 24.12.0 and pnpm 12.21.0, with dependencies installed using
`pnpm install --frozen-lockfile`. Run commands from the engine checkout.
The [script catalog](../DEVELOPMENT.md#script-catalog) lists all root commands.
Verification runners build their required packages. Docker/Compose, a local
SILO image and Playwright Chromium are required for runtime/browser drills;
ordinary pure unit checks and the public docs checks need no running CMS.

| Command | Proves / prerequisites | Evidence |
| --- | --- | --- |
| `pnpm test` | Source and packaged-output tasks through Turbo, then root governance/integration tests; SQLite/local D1 repository contracts and server integration are included; native SQLite and local Worker execution must work. It does not run the separate verification projects or full browser/release journeys. | Console and Turbo task results; request a Vitest JSON reporter for retained focused results. |
| `pnpm --filter @lacecms/content test`, `pnpm --filter @lacecms/content test:watch` | Build-free source tests or watch mode; all packages and apps use the same separation. The site has no source test files. | Vitest output; tests must pass without package `dist/` directories. |
| `pnpm exec turbo run test:packaged --filter @lacecms/content` | Builds prerequisites and checks the exact public export list of the built package. Published packages have the same task; Astro also checks component subpaths. CLI/generator process consumers, API Worker bundles, platform admin assets and the site fixture build run only here. | Packaged-test results; these tests have no source aliases. |
| `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm spec:validate` | Types, package/admin boundaries, token styles, Drizzle schema and migration consistency, formatting and strict accepted/active specifications. | Command output; these do not prove runtime or artifact acceptance. |
| `pnpm openapi:check` | Committed OpenAPI matches generated REST contracts; requires the relevant package builds. | Command output and snapshot comparison. |
| `pnpm verify:cross-runtime --artifacts <prepared-directory> --baseline <reviewed-inventory.json>` | Repository parity; shared Node/Worker API, import, conditional-field and video scenarios; SDK/render/Astro; exact candidate release acceptance. Requires Docker, Chromium and a prepared candidate with matching reviewed checksums/images. `--baseline` is required; the runner refuses to start without it. | `.lace-acceptance/verify-cross-runtime-*/result.json` and per-run Vitest JSON (`<phase>-<n>.json`), plus the candidate acceptance receipt. |
| `pnpm verify:security` | Local cookie/origin/role/token/upload attacks, repository/restart faults, provider faults, Compose host safety, storage/admin recovery, static secret exclusion, authenticated D1 budgets and dependency audit. Requires explicit local API/builder images, Docker and Chromium; npm advisory/license metadata needs network access, not infrastructure credentials. | `.lace-acceptance/verify-security-*/result.json`, per-run Vitest JSON (`<phase>-<n>.json`) and `dependency-audit.json`. |
| `pnpm verify:operations` | Build, guide extraction, generated Node/Cloudflare-local setup, health and publication-to-build log checks, coordinated restore/rotation and forward migration/managed-file upgrade/rollback. Requires Docker and Chromium for setup and refuses remote credentials/settings. | `.lace-acceptance/verify-operations-*/provenance.json`, `results.json`, per-run Vitest JSON (`<phase>-<n>.json`), publication correlation and restore evidence. |
| `pnpm acceptance:generated` | Generated Node, starter, Cloudflare-local, existing-site and builder diagnostic journeys; packages current workspace assets when no prepared inventory is selected. Requires Docker, Chromium and package installation access. | Owned OS temporary `lace-generated-acceptance-*` directory and console; workspace packaging is not final candidate acceptance. |
| `pnpm acceptance:starter`, `pnpm acceptance:existing-site` | Packed starter or independent Astro source installation, source ownership, static builds, media and rendering. | Console and isolated generated-consumer work directories (cleaned unless `LACE_ACCEPTANCE_KEEP_TEMP=1`). |
| `pnpm acceptance:cloudflare`, `pnpm acceptance:builder-diagnostics` | Packaged local Worker/admin/D1/R2 or fixed builder diagnostics/recovery respectively. Requires local Worker execution or Docker; browser paths require Chromium. | Console and isolated generated-consumer work directories (cleaned unless `LACE_ACCEPTANCE_KEEP_TEMP=1`). |
| `pnpm acceptance:release --artifacts <prepared-directory>` | Full exact-artifact consumer journeys after inventory/checksum/image verification: generated Node, starter, independent Astro, local Worker, security probes, guide contracts and `template-upgrade`. Requires Docker, Chromium and the saved inventory's local image platform. | Candidate `acceptance.json` with completed journey labels and artifact identities. |
| `pnpm release:check`, `pnpm release:plan` | Source/release identity and planned package/image inventory, without publication. | Console and planned inventory. |
| `pnpm release:packages`, `pnpm release:images`, `pnpm release:prepare` | Package archives and both-platform API/builder images, individual platform smokes and preparation validation. Images need Docker/buildx. These prepare artifacts rather than authorize release. | Selected `.release-artifacts/` directory, inventory, checksums, logs and image manifests. |
| `pnpm release:verify --output <prepared-directory>` | Independent saved-artifact integrity, package contents and image/runtime identities; does not rerun every product journey. | Artifact verification reports in the selected output directory. |
| `pnpm proxy:probe` | Actual nginx upload request-size boundary, including an upload above 1 MiB. Requires Docker. | Probe output; real ingress remains an owner check. |
| `pnpm docs:check` | Public docs types, static build, links/resources, locale/version identity and focused docs tests, without CMS services. Root tests separately guard changed-input publication and internal links/indexes. | Console and built static docs output. |

A verification phase that exercises a workspace package runs that member's own
source or packaged Vitest configuration (`pnpm --filter ./<member> exec vitest run …`),
so it executes the same cases with the same module resolution as `test` or
`test:packaged`; root acceptance files run through the root Vitest invocation.
Each run writes its own JSON report and must execute, without skips, at least
one passing test. A root test rejects any runner, verification project or
documented command that names a missing workspace test path.

Security fixture environment:

```sh
LACE_VERIFY_API_IMAGE=<local-api-image-id> \
LACE_VERIFY_BUILDER_IMAGE=<local-builder-image-id> \
LACE_VERIFY_MINIO_IMAGE=<optional-local-storage-image-id-or-reference> \
pnpm verify:security
```

`LACE_VERIFY_MINIO_IMAGE` optionally selects a compatible local storage image ID
or reference. Otherwise the fixture uses the bundled SILO image.
`LACE_VERIFY_EVIDENCE` is set by the operations runner to its output directory;
`LACE_VERIFY_PACKED_ROOT` is set by
exact-consumer acceptance so restore/rotation uses installed tarball exports.
Neither turns source verification into candidate acceptance. Normal development
`.env` files and remote secrets are not verification inputs. Operations rejects
`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `LACE_D1_DATABASE_ID`,
`LACE_CLOUDFLARE_OPERATOR_ENV`, `LACE_PAGES_API_TOKEN` and `LACE_DEPLOY_HOOK_URL`.

Required phases execute sequentially. Missing prerequisites or failed, skipped,
empty or unavailable tests fail the run; later phases stay `not-run`.
Interruption fails the run and forwards termination to owned child processes.
Fixtures clean only their owned containers, volumes, listeners and temporary
persistence; they retain sanitized evidence and leave ordinary development state
alone. Keep plaintext credentials and backups private and out of Git.

The dependency audit records lock hash, timestamp/data source, all locked
licenses, affected versions, advisory reachability, mitigation and review trigger.
Only explicitly reviewed restricted tooling dispositions are allowed; new
advisories or unknown/missing licenses fail acceptance. Retain required native
and font distribution notices. A passing historical audit does not cover a new
lockfile or newly disclosed advisory.

Operations restore compares roles, draft/public snapshots, ordered blocks, routes,
references and all referenced object checksums, then signs in, downloads media
and builds Astro twice. Missing/corrupt objects fail. SQLite uses its WAL-safe
backup API plus paginated S3 copies; local Worker backup stops Miniflare and
captures its complete version-labelled D1/R2 persistence. Auth and build tokens
rotate on both paths; Node also rotates real SILO credentials. Builder shared
secrets and hook/Pages replacements use controlled local adapters. The reference
Astro restore drill is distinct from the generated starter/independent-site build
journeys. Filesystem upgrade rollback does not roll back SQL or object data.

### Publication and build correlation

The local operations drill saves `node-publication-correlation.json` and
`worker-publication-correlation.json` in its per-run output directory. Each
contains a request record found by its response `x-request-id`, fields from the
matching administrator-authenticated build detail, and the sanitized dispatcher
error for the failed build. It checks both successful and failed builds and
excludes sentinels for draft content, idempotency keys and credentials.

For example, a redacted request `req-example` identifies `entry-example` in
`posts` and event `build-example` at commit version 17. Read
`/api/v1/admin/site-builds/build-example` after claim. Coalescing can advance the
build's version while retaining the ID. The build detail distinguishes a
provider accepting the hook from a reported successful or failed build.
For grouped publication, request `req-group-example` identifies `posts` and
`group-example`. Find that group's closure or read its result as the submitting
administrator, then use `receipt.eventId` to find the covering build. A null
receipt means the group closed without any newly published member. Node and
local Worker queue tests compare each closure summary to its stored receipt.
[Operator lookup](../apps/docs/src/content/docs/en/latest/operations/index.md#follow-a-publication-to-its-build)

### Backup CLI

`node scripts/generated-project-acceptance.mjs backup-restore` uses the built
API image and isolated generated Compose projects with real SQLite, private
SILO and nginx. It covers capture, read-only plan and confirmed apply, then
compares populated state and original media, signs in freshly and builds the
starter site with Astro. It also restores a CMS-only project without a builder.

The CLI capture and restore package tests use real local SQLite and a
controlled S3 HTTP service for pagination, metadata, integrity, contention and
partial-failure cases. The Cloudflare package test runs the pinned Wrangler
against controlled D1 and R2 responses, including full export and import of
populated Lace schema and provider-error redaction. Real-account qualification
of this CLI remains pending until the owner completes the disposable-resource
drill with the candidate. [Cloudflare owner drill](cloudflare-deployment-handoff.md#rehearse-the-backup-cli-on-disposable-d1-and-r2)

### Admin-initiated backup

The Admin browser check covers confirmation, a lost response, maintenance,
polling after reload, keyboard operation on a narrow screen, and axe.
Application, server and packaged runner checks cover authorization,
idempotency, generation ownership and durable recovery independently of the
archive result.

`node scripts/generated-project-acceptance.mjs backup-restore --managed`
passed with generated starter and CMS-only Compose projects. It submits
backup through a real Admin session, checks the result after runner restart,
and verifies that an archive path collision leaves the published site intact.
The starter dispatcher and builder resume, and the CLI restores the successful
archives to separate SQLite and SILO stores. The restored starter serves an
Astro rebuild and the restored CMS-only instance accepts a fresh sign-in.

The packaged Worker acceptance runs with Miniflare and workerd. It submits
authenticated requests to the Worker and captures its local D1 data and
original R2 bytes through the real runner using controlled provider responses.
It checks that a terminal export error reports failure, preserves the published
content and allows access again. The result survives a Worker restart with
persisted SQLite Durable Object storage. The packaged CLI tests exercise
private export checkpoints and restore a managed Cloudflare archive against
separate controlled D1/R2 resources with the existing CLI.

The Worker fence adds one Durable Object admission before execution and one
deferred release after settlement on the normal enabled path. Disabled
installations use no coordinator calls, and the scheduled D1 dispatch-budget
checks still pass. Type checking, lint, format, OpenAPI and strict OpenSpec
validation cover the change alongside these acceptance runs.

Production Cloudflare qualification remains pending until the exact candidate
passes the disposable D1 and R2 drill with a real account.
[Managed Cloudflare owner drill](cloudflare-deployment-handoff.md#rehearse-admin-initiated-capture-on-disposable-resources)

### Storage image switch

For the physical MinIO volume drill, build the generator and provide locally
built API and builder images. The prior storage image must be MinIO
`RELEASE.2025-02-07T23-21-09Z` from commit
`703f51164d3d0c44af41b0d86075a1f61e4779e7`. Use a known cached image or
build the unchanged `deploy/minio.Dockerfile` from
[the published RC5 generator source](https://github.com/lacecms/lace/blob/v0.1.0-rc5/packages/create-lace/templates/deploy/minio.Dockerfile)
in a separate build directory.

```sh
LACE_VERIFY_API_IMAGE=<local-api-image> \
LACE_VERIFY_BUILDER_IMAGE=<local-builder-image> \
LACE_VERIFY_LEGACY_MINIO_IMAGE=<exact-local-minio-image> \
node tests/storage-switch.integration.mjs
```

The drill uses the generated Compose definition in a temporary project. It
reports media IDs, object keys and SHA-256 hashes and checks readback after
replacement, restart, an unavailable image and recovery from a stopped volume
copy. It removes its own test containers, volumes and temporary database.
This verifies local migration only; see the [operator procedure](../deploy/README.md#switch-the-object-storage-image)
before switching an existing installation.

## Limits

Local Docker, Miniflare, controlled proxy and hook/Pages responses prove finite
local behavior. They do not prove remote permissions, D1 query/runtime capacity,
production memory/timing, real TLS/proxy/client identity, remote D1 export/restore,
R2 consistency or actual provider deployment and served output. Export fixtures
of 100/201/501 entries and near-1MB JSON are finite measurements, with no global
export cap or verified unbounded maximum.

Liveness only proves the listener responds. Readiness checks migration-ledger
availability, not configuration synchronization, object access, build-token
validity or successful site deployment; invalid configuration may prevent
startup before health endpoints exist. Doctor is read-only: Node migration
checks require a stopped SQLite consumer; local Worker readiness comes from the
running API. Configuration check, object access and latest build need separate
observations. Administrator Settings shows the platform's generated engine
release, not the root/template version. Request logs include request ID,
method/path, status, duration and resolved actor ID. The §21 correlation fields
identify committed entry mutations and their publication events, or admitted
publication groups. Older runtimes can omit these fields, and access depends on
log retention. A complete durable mutation audit trail remains a gap.

Source tests identify source/tree state and tool versions. Exact-candidate claims
also require saved verified checksums and image identities, a coherent clean
source and newly reviewed artifacts after shipped behavior changes. Older
artifacts cannot be relabelled as containing a correction. Publication,
independent registry installation, real deployment and beta/stable approval are
separate explicit gates. Archived release changes retain release-specific
readiness; no local command above publishes a release.

## Coverage

Named automated evidence covers local behavior only. Each row points to an owner
scenario below for external verification. The dated owner attestation keeps its
original scope and does not establish later candidates' readiness.

### Included product scope (§3)

| Architecture §3 item | Named local evidence | Documentation | Coverage / owner check |
| --- | --- | --- | --- |
| One installation per website | `tests/cross-runtime-product.acceptance.mjs`; `scripts/build-site-acceptance.mjs` selected-site isolation | Architecture §4.1; generated operations | Covered / owner scenarios 1–3 |
| Pages and collections | `scripts/cross-runtime-api.mjs` home/article creation and route/export comparisons | Architecture §8; configuration-synchronization.md | Covered / owner scenario 4 |
| Code-first definitions | `packages/config/src/configuration/define-config.test.ts`; CLI sync tests; `scripts/cross-runtime-api.mjs` | configuration-synchronization.md | Covered / owner scenarios 2–3 |
| Draft and published snapshots | `scripts/cross-runtime-api.mjs`; `scripts/publication-visibility-acceptance.mjs` | Architecture §4.4; generated publication guidance | Covered / owner scenario 4 |
| One-time scheduled publication | [Scheduled publication](#scheduled-publication) browser and recovery journeys | [Schedule](../apps/docs/src/content/docs/en/latest/editing-content/index.md#schedule-a-publication), [Operations](../apps/docs/src/content/docs/en/latest/operations/index.md#enable-scheduled-publication) | Covered locally / owner scenarios 4, 6–7 |
| Ordered block content | `scripts/block-order-acceptance.mjs`; cross-runtime API/Astro ordered-block comparison | Architecture §9.5; [Astro integration](../apps/docs/src/content/docs/en/latest/astro-integration/index.md) | Covered / owner scenario 4 |
| Tiptap rich text | Admin editor tests; `packages/content/src/fields/rich-text.test.ts`; render tests | Architecture §11; [Style your site](../apps/docs/src/content/docs/en/latest/astro-integration/styling.md) | Covered / owner scenario 4 |
| R2 or S3 media | `tests/operations.acceptance.mjs` object API backup, hashes, negatives and download; platform storage tests | [Operations and restore](#commands) | Covered locally / owner scenario 7 |
| Better Auth email/password | `tests/security-boundary.test.mjs` sign-in cases; both generated browser onboarding journeys; operations fresh sign-in | auth-operations.md | Covered / owner scenarios 2–5 |
| Admin/editor/viewer roles | `scripts/cross-runtime-api.mjs` role denials; `packages/server/src/routes/content.test.ts` role-denial boundary | Architecture §14; auth-operations.md | Covered / owner scenarios 4–5 |
| Optional OAuth MCP content assistance | `packages/mcp/src/index.test.ts`; auth security and repository contracts; `scripts/journeys/list-settings-mcp-proxy.mjs` | [Connect an AI assistant](../apps/docs/src/content/docs/en/latest/operations/mcp.md); ADR 0015 | Local contracts; owner scenarios 4–5 cover consent, scope, publication and revocation |
| Optional transactional email | `packages/platform-node/src/smtp-email.test.ts`; `packages/platform-cloudflare/src/email.test.ts`; auth/account tests | [Authentication operations](auth-operations.md) | Local provider behavior; real configured delivery requires owner scenarios 2–5 |
| Versioned validated REST API | Contracts/server tests; `pnpm openapi:check`; exact-consumer API probes | Architecture §12; node-api.md | Covered / owner scenario 5 |
| Astro build-time SDK | `scripts/cross-runtime-astro.mjs`; exact starter/independent-site journeys; weak ETag journey | [Astro integration](../apps/docs/src/content/docs/en/latest/astro-integration/index.md); generated Astro guide | Covered / owner scenarios 2–4 |
| Outbox build dispatch | Builder runner tests; `scripts/generated-project-acceptance.mjs` failure/recovery; Worker controlled hook/Pages journey | Architecture §9.8; generated operations | Covered with controlled provider / owner scenario 6 |
| Node/Docker and Cloudflare adapters | Exact Node consumer and local Worker journeys; operation restore/rotation on both | node-api.md; cloudflare-worker.md | Covered locally / owner scenarios 2–3, 7 |
| CLI init and upgrade-safe layout | Six byte-stable generator snapshots; `scripts/template-upgrade-acceptance.mjs`; CLI upgrade-command/rollback tests; block conflict journey | Architecture §7; generated operations | Covered / owner scenarios 1, 7–8 |

### Security requirements (§14)

| Architecture §14 requirement | Named local evidence | Documentation | Coverage / owner check |
| --- | --- | --- | --- |
| Session-only schedule access | Admin Schedule route, private list and editor tests, Node and Worker publication schedule REST suites | Architecture §§12, 14 and 17 | Covered locally / owner scenarios 4–5 |
| Secure HTTP-only production cookies | `tests/security-boundary.test.mjs` cookie attribute checks; Node production smoke | auth-operations.md; generated production guide | Covered locally / owner scenario 5 |
| CSRF and origin protection | `tests/security-boundary.test.mjs`; `scripts/journeys/consumer-security-probes.mjs` foreign/null/cross-site denials | [Security and resilience](#commands) | Covered / owner scenario 5 |
| Explicit trusted origins | Auth/server security tests; generated origin settings | auth-operations.md | Covered / owner scenario 5 |
| Auth/upload rate limiting | Node/Worker security-contract tests; security acceptance actor/proxy identity probes | [Security and resilience](#commands) | Covered / owner scenario 5 |
| Upload MIME/size/filename validation | Platform security-contract tests; exact-consumer polyglot rejection | [Security and resilience](#commands) | Covered / owner scenarios 3–5 |
| No secrets in client bundles | `scripts/consumer-security.mjs` static/image scans; `scripts/cross-runtime-astro.mjs` sentinel scan; complete release acceptance | [Security and resilience](#commands) | Covered / owner scenario 5 |
| Same-origin admin/API default | Node/Worker browser journeys; generated proxy/Worker assets | node-api.md; cloudflare-worker.md | Covered / owner scenarios 2–3, 5 |
| Actor IDs on content mutations | `tests/operations.acceptance.mjs` verifies the request, actor, entry, model and exact build on both runtimes. Server and MCP tests cover refusal and disclosure. | [Publication and build correlation](#publication-and-build-correlation) | Local correlation covered. Complete durable audit history remains a gap / owner scenario 5 |
| Worker Better Auth AsyncLocalStorage compatibility | Worker bundle/smoke tests and generated `cf:build`/local onboarding | cloudflare-worker.md | Covered locally / owner scenario 3 |

### Entry Trash on SQLite and local D1

Run `pnpm --filter @lacecms/platform-node --filter @lacecms/platform-cloudflare test trash`.
The shared session tests publish a routed entry, change its saved title, move
it, restore it as another writer and explicitly republish. Public lookup
returns 404 throughout recovery and then serves the saved title. Both adapters
also exercise manual purge, paused and resumed due cleanup, and a lost lease
after two moves but before the covering build. Node reopens the SQLite file.
The Worker resumes through its dedicated schedule against migrated Miniflare D1.

Local maxima per column for TR18 follow. Queries count individual statements,
including every batch member, session checks and HTTP `waitUntil` work. Batch
and binds are the largest batch and the most parameters in a single statement.
Byte columns measure UTF-8 SQL and the JSON encoding of one statement's bind
array. The latter is a payload estimate, independent of transport framing.

| Invocation | Queries | Batch | Binds | SQL bytes | Bind bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| List Trash | 4 | 2 | 4 | 531 | 57 |
| Move, including published | 29 | 22 | 16 | 1511 | 398 |
| Restore | 17 | 13 | 11 | 2289 | 327 |
| Publish including republication | 35 | 22 | 12 | 1426 | 456 |
| Manual purge | 10 | 8 | 7 | 707 | 169 |
| Review 100 drafts | 13 | 11 | 8 | 1292 | 6967 |
| Admit those 100 | 16 | 9 | 15 | 954 | 3208 |
| Group status | 5 | 3 | 15 | 980 | 352 |
| Scheduled progress across all four actions | 34 | 20 | 33 | 4993 | 769 |
| Scheduled closure after lease expiry | 20 | 7 | 10 | 837 | 375 |
| Queue closure with build | 11 | 7 | 10 | 837 | 324 |
| Scheduled published move and due purge | 42 | 20 | 33 | 4993 | 474 |
| Scheduled failed move, retry record and due purge | 49 | 20 | 33 | 4993 | 474 |

For 100 short titles the review request/response were 6,250/52,762 bytes
and admission 58/40 bytes. Rerun with `--reporter=verbose --silent=false`
to inspect individual measurements. The tests enforce 50 queries per invocation,
40 statements per batch, 100 binds and 100,000 SQL bytes per statement. The
retry case has one query of headroom. Local timings cannot establish hosted
Worker CPU use, daily D1 quotas or production queue latency.

After building Admin, the API and both platforms, run
`pnpm exec vitest run --config vitest.verification.config.mjs tests/entry-trash.acceptance.mjs tests/collection-publication.acceptance.mjs`.
The Trash fixture uses Chromium on each backend at 1280 and 375 pixels.
It reloads during a group, checks two moves and a concurrent edit conflict,
and switches from administrator to editor to viewer in the same tab. It
checks keyboard focus, typed challenges, Undo, the absence of viewer Trash
requests and WCAG A/AA on the route, results and dialogs. The fixture
controls polling. Publication regression coverage is described below.

### Scheduled publication

Use the [local prerequisites](#commands), including Docker, the configured SILO
image, local Miniflare and Playwright Chromium. From the checkout with frozen
dependencies installed, run the focused workspace checks in order.

```sh
pnpm exec turbo run build --filter @lacecms/app-api --filter @lacecms/app-admin --filter @lacecms/platform-cloudflare --filter @lacecms/astro --filter @lacecms/app-builder --filter @lacecms/test-utils --output-logs=errors-only
pnpm --filter @lacecms/app-admin test:e2e schedule.e2e.ts
pnpm exec vitest run --config vitest.verification.config.mjs tests/publication-schedule.acceptance.mjs
pnpm exec vitest run --config vitest.verification.config.mjs tests/operations.acceptance.mjs -t 'scheduled restore'
```

The browser journey uses real sessions, file-backed SQLite and local D1. A
controlled server clock drives Node polling and Worker minute discovery.
The test delivers captured messages to the Queue consumer, repeats delivery,
compares the receipt and build target and reads generated Astro HTML.
The local build trigger can also simulate failure. The restore drill uses
the SQLite backup API and original object bytes or stopped Miniflare D1/R2
persistence. It checks paused startup, cancellation, processing before
admission, an interrupted claim and a rebuild from the pre-activation copy.

For a real rollout, verify matching API, Admin and dispatcher or Worker
versions, migration 0009, configuration sync, a coordinated backup and a
separate restore with both switches off. Check the installed minute trigger,
producer and consumer on the target account or the VPS poller. Reconcile
overdue work before resuming. Follow a known staging appointment through
Results, Builds and the served site. Record actual deployment, restore,
latency and rollback evidence separately from workspace and release checks.

### BP1D collection publication in Chromium

Build the local API, Admin and Worker packages, then run
`pnpm exec vitest run --config vitest.verification.config.mjs tests/collection-publication.acceptance.mjs`.
The journey uses a signed-in Chromium session on file-backed Node SQLite and
on the local Worker with Miniflare D1. It closes the tab with two members pending and no build receipt,
advances Node polling or delivers queued messages to the Worker consumer,
then opens the collection in a fresh tab. Both the revision confirmation
and the recovered results pass the browser WCAG A/AA audit in light and
dark mode.

On both runtimes the three reviewed drafts produced one publication, one
already-current result and one revision conflict. The first local Astro build
contained the new post and omitted the conflicted draft. After editing the
failed entry, the administrator reviewed revision 3 and submitted it alone.
The second receipt covered the next public version and its static HTML
contained the corrected title. Both attempts had distinct outbox receipts
and succeeded in build history. The fixture controls delivery timing and runs
the reference Astro build against each runtime's authenticated export.
Production queue latency, Pages deployment and VPS serving are outside this
local measurement.

## Recorded D1 budget measurements

### Media draft detachment

The shared HTTP fixture runs the protocol against migrated Node/SQLite and
Worker/local D1 with real editor sessions and 0, 1, 2, 50 and 51 owners.
Counters reset after setup and the preceding request settle. Every batch
statement and all work registered with `waitUntil` count toward the invocation.

| Phase | Status | Statements | Largest batch | Most binds |
| --- | --- | ---: | ---: | ---: |
| Admission with owners | 200 | 3 | 0 | 2 |
| Simple draft save | 200 | 17 | 12 | 10 |
| Save with 200 blocks, 200 media references and mixed entry/link projections | 200 | 43 | 35 | 100 |
| Replay with absent usage | 200 | 3 | 0 | 2 |
| Admission or direct step with 51 owners, stale revision | 409 | 3 | 0 | 2 |
| Finish with remaining usage | 409 | 10 | 8 | 6 |
| Zero-use admission with due media and build work | 202 | 33 | 8 | 9 |
| Finish with due media and build work | 202 | 32 | 8 | 9 |
| Repeated finish after deletion | 422 | 10 | 8 | 6 |

The busy cases seed five older deletion events and a due build. The post-commit
pass claims two media events and one build. The ceilings per request are 50
statements, 40 per mutation batch and 100 binds per statement. The maximum
draft and mixed scheduled-dispatch tests also run against local D1.

### Internal links

Recorded local measurements from 2026-10-23 justify the internal-link query
limits in architecture §8/§9.6/§16; these are fixture context, not a new run or
production capacity evidence. Design rationale remains in the
[archived internal-link change](../openspec/changes/archive/2026-10-24-ce10-internal-url-links/).

### Indexed reads

Fixture: 1,000 published incoming sources; one source has 200 locations.
Local D1 metadata reports the following actual work (all are read-only):

| Read | SQL statements | Rows read | Rows written |
| --- | ---: | ---: | ---: |
| impact-50-sources | 3 | 1024 | 0 |
| impact-50-locations | 4 | 62 | 0 |
| picker-50-prefix | 1 | 254 | 0 |
| resolve-200 | 1 | 1399 | 0 |

These are local D1 counters. Source groups and locations have independent
keyset pages, with at most 50 groups/locations and ten initial locations per
source. There is no incoming total/count query. Query-plan review found two
joins that could scan entries; both now join through the snapshot's entry ID
and check the current draft/publication pointer after the primary-key lookup.

Observed indexed plan steps:

```text
SEARCH e USING INDEX sqlite_autoindex_content_entries_1 (id=?)
SEARCH e USING INDEX sqlite_autoindex_content_entries_1 (id=?) LEFT-JOIN
SEARCH r USING COVERING INDEX content_entry_link_references_target_idx (target_entry_id=? AND snapshot_id>?)
SEARCH r USING INDEX content_entry_link_references_target_idx (target_entry_id=? AND snapshot_id=? AND (source_key,area,field_path)>(?,?,?))
SEARCH r USING INDEX content_entry_link_references_target_idx (target_entry_id=? AND snapshot_id=?)
SEARCH r USING INDEX content_entry_link_references_target_idx (target_entry_id=?)
SEARCH s USING INDEX content_snapshots_title_prefix_idx (title>? AND title<?)
SEARCH t USING INDEX sqlite_autoindex_content_entries_1 (id=?) LEFT-JOIN
```

The picker uses a literal escaped title prefix with the title/ID index; `%`
and `_` are tested as literal input. The 200-ID resolver uses one JSON rowset.
Foreign/malformed cursors fail before reads; graph drift fails the page rather
than mixing dependency revisions.

### Complete authenticated Worker invocations

Fixture: maximum 200 blocks, 200 media references and 200 internal-reference
occurrences. Counts include Better Auth and post-response dispatch/context work.

| Invocation | Total statements | Largest atomic batch |
| --- | ---: | ---: |
| create | 36 | 26 |
| save | 42 | 29 |
| stale-save | 38 | 29 |
| publish | 28 | 13 |
| duplicate | 41 | 28 |
| revert | 22 | 12 |
| unpublish | 22 | 10 |
| delete | 13 | 4 |

Every invocation asserts at most 50 statements, every mutation batch at most 40,
and every statement at most 100 bound parameters. Title-only saves are checked
with SQL write probes: zero reference writes and zero graph revision updates.

A 100-entry export page, including entries with maximum media/internal links,
remains two batches and at most ten reads (below CE10's twelve-read ceiling).
Delivered manifests are correlated only to the selected local snapshots, are
included in page byte accounting and do not fetch destination aggregates.
Published version guards/ETags cover both export batches and continuation pages.

### BP1C publication groups on local D1

The Worker admits up to 100 reviewed revisions per request. Each Queue delivery
processes one item or closes one group. The local fixture submitted 78,200 UTF-8
bytes across 100 existing entries. Its publishable draft contained 200 blocks,
200 media references and 200 combined internal links and entry references.
The remaining 99 entries had 255-character IDs and current publications.

| Invocation | SQL statements | Largest batch | Most binds in a statement | Local host thread CPU (ms) |
| --- | ---: | ---: | ---: | ---: |
| Reject 101 selections | 2 | 0 | 1 | 4.0 |
| Admit 100 selections | 11 | 9 | 9 | 3.9 |
| Publish the maximum-shaped draft | 36 | 25 | 100 | 12.9 |
| Roll back at the last item write and persist a retry | 43 | 25 | 100 | 11.9 |
| Settle an already-current item | 10 | 5 | 15 | 3.3 |
| Close the group, log its receipt and run post-commit dispatch | 11 | 6 | 8 | 2.5 |
| Mixed minute cron with Queue recovery | 45–49 | 5 | 9 | 16.7–27.3 |

The cron fixture covers all three OAuth phases, idempotency cleanup, a due
build, five tracked deployments, four media deletions, thumbnail cleanup,
four overdue notifications and expiry of 20 groups of 100 items. A fifth
overdue group and a twenty-first expired group remain for another pass.
The query plan uses `publication_groups_due_idx`. The tests enforce 50
statements per invocation, 40 per batch and 100 bound parameters per statement.
The oversized request returned 422 with zero groups and zero sends.

Reproduce the samples with `pnpm --filter @lacecms/platform-cloudflare exec vitest run src/reference-worker-budget.test.ts src/worker-mixed-budget.test.ts --disableConsoleIntercept`.
CPU samples measure the local handler thread via `process.threadCpuUsage()`
and include local binding proxy overhead. Workerd runs the simulated D1 service
in a separate process. Cloudflare isolate CPU and billing require a deployed trace.

## Owner checks on real infrastructure

Use the selected version's generated scenario guides and
[operations reference](../packages/create-lace/templates/docs/lace-operations.md)
for commands and the [Cloudflare handoff](cloudflare-deployment-handoff.md) for
permissions, provisioning and cleanup. The following eight scenarios condense
the real-application plan; run shared scenarios in both environments. Private
credentials, resource IDs, backup files and full provider responses stay private.

| Scenario | Required check and retained evidence |
| --- | --- |
| 1. Baseline and independent application | Select a coherent candidate: source, package/generator/template versions, checksums, image digests, Worker revision, site revision, config hash, migration/block versions, toolchain, architecture and browser/device. Use an independent Astro site with user-owned styling/block source, pages, collections, required fields, rich text and shared media. Record URLs, publication mode and initial dataset; installations have independent storage. Reuse prior evidence only when version/configuration/scenario match, and rerun affected cases. |
| 2. VPS deployment | Fresh generated CMS; select and verify the Astro source mount, persistent SQLite/S3, runtime data separation, secrets, canonical origin, HTTPS/proxy and fixed builder/static release settings. Migrate/sync/bootstrap, verify setup closure across restart, health, doctor with its stopped/running requirements, engine/migrations/config/object/build observations. Build and inspect public assets/media through HTTPS; restart API/builder/host and prove persistence and last-release continuity. |
| 3. Cloudflare deployment | Record intended account/Worker/D1/R2 targets and remote migrate/sync/deploy/bootstrap order. Exercise Wrangler OAuth and separately loaded D1-only operator credentials without shell/.env shadowing; record a broader-token path if used. Verify health, same-origin admin, sessions, persistence/media, optional KV and redeploy recovery. Deploy Astro separately on Git-connected Pages with read-only build token, Worker hook and separate Pages-Read tracking token. Correlate exact deployment IDs, deploy-stage success and served output; test compressed strong/weak ETags. Measure real maximum-block/export workload and provider limits. |
| 4. Shared editorial journey | Admin/editor/viewer UI and direct API permissions; create/edit/validate required fields and slug conflicts, render rich text, add/insert/duplicate/reorder/remove/restore blocks through save/reload/publish/export/served output. Two-session stale-save conflict preserves edits. Upload/reuse media, referenced deletion protection and asynchronous unreferenced deletion. Publish/draft isolation, coalesced builds, sign-out/session expiry and safe reauthentication; compare environments allowing origins/IDs. Exercise current optional MCP consent, delegated scopes, publication and revocation, and configured email delivery. |
| 5. Security and diagnostics | Real HTTPS/cookies/origins, cross-origin denials, anonymous/role/setup/build-token permissions, trusted proxy/client-IP separation and forged-forwarding rejection. Representative invalid uploads, unsafe URLs/rich text, path/command attempts leave safe errors and protected state. Inspect browser, static output, logs and diagnostics for secret leakage; retain safe request/build IDs and sanitized reasons. |
| 6. Failure and build recovery | In a maintenance window or disposable installation, interrupt API/builder and deny DB/storage; prove truthful health, bounded retries and lease/restart recovery with host DB concurrency guards. Fail/correct Astro while the last complete release stays served. On Cloudflare break/restore hooks, fail/correct real Pages builds, test cancellation/tracking authorization loss/deadlines, disable/restore tracking (`accepted` alone is not deployment proof). Rapid retries/late results must correlate to exact Lace/provider IDs without losing committed publication. Restore each fault before the next. |
| 7. Backup, restore, upgrade and rotation | Quiesce writes/builds/background deletion and settle in-flight work; record time and copy matching SQL, objects and project/config/ownership metadata. Use WAL-safe SQLite and supported remote D1/R2 procedures. Restore to isolated matching-version targets with private settings and isolated hooks; compare roles/counts/draft/public values/order/references/object hashes, sign in and rebuild the independent site. Record durations/data-loss window/caveats and original resumption. Forward migration/upgrade dry-run/apply preserves user-owned hashes; edited blocks conflict while unedited blocks update. Rotate auth/build/storage/builder/hook/provider credentials, proving old denial, replacement recovery, session consequences and retained data; no automatic DB downgrade. |
| 8. Results and owner decision | One row per scenario/environment with artifact/site revision, date, status and private evidence/next action. Use `passed`, `failed`, `pending`, or explained `not applicable`. Record owner/impact/mitigation for accepted risks without relabelling failures as passed. Require both environments, shared independent-site journey, credential separation, real Pages ETag/outcomes and usable SQLite/S3 plus remote D1/R2 restore evidence. Identify pending/failed checks, tested version set and explicit release decision. Shipped fixes require a coherent new candidate and affected local/remote reruns. Check targets before cleanup and retain needed evidence/backups. |

Suggested private result row:

| Scenario | Environment | Artifact/site revision | Date | Status | Evidence / next action |
| --- | --- | --- | --- | --- | --- |
| Published snapshot isolation | VPS | To record | To record | pending | Private evidence reference |

### Owner-confirmed status — 2026-12-12

The owner reported the following real-project checks during the 1.2.2 review.
The date records the report. Provider tests, local acceptance and manual
copies of database and media files have separate coverage.

| Scenario | Status | Scope or next check |
| --- | --- | --- |
| Collection bulk publication | Passed | Owner tested bulk publication on a real project. |
| Imported galleries | Passed | Owner tested imported galleries after the block-key fix. |
| Backup and isolated restore | Pending | The owner has not tested the backup feature on either platform. Exercise CLI and Admin capture and restore each archive with the CLI. See the [Cloudflare drills](cloudflare-deployment-handoff.md#rehearse-the-backup-cli-on-disposable-d1-and-r2). |
| Protected draft preview | Pending | Create and open a saved draft on a real project and check private access and invalidation. |
| Email delivery | Pending | Verify invitation and password recovery through a configured provider and a real inbox. |
| Entry references | Pending | Exercise selection, publication order and withdrawal of a referenced entry on a real project. |

The owner excluded the VPS 1.2.1 to 1.2.2 upgrade rehearsal from this
manual test plan. VPS backup and restore remain in scope.

### Owner-confirmed status — 2026-10-10

The owner confirmed in the project chat that `0.1.0-alpha.4` packages are
published and that pre-beta real VPS/Cloudflare application testing,
backup/isolated restore, upgrade, credential rotation and failed-build recovery
are complete, including real D1 limits and Pages deployment status behavior.
This is an owner attestation, not a rerun, a new security/registry audit, attached
per-scenario measurements, GHCR manifest verification or beta/stable approval.
Exact deployment IDs, image digests, logs and backup checksums were not supplied;
retain them privately. Scenario reference rows do not override this dated
completion or claim that individual evidence files were attached. Later
candidates need affected scenarios checked against their own artifact identities.

| Gate | Required owner evidence | Status |
| --- | --- | --- |
| Real VPS | Exact artifact identity; TLS/secure cookies; trusted ingress/proxy rate limits; origin denials; editor/admin journey; MinIO media and failed/corrected build with previous release preserved | Complete — owner-confirmed 2026-10-10 |
| Real Cloudflare | Selected account/Worker/D1/R2 IDs; credential preflight; deployment and sign-in; real query/row/payload/capacity observations; object access; provider tracking with served output | Complete — owner-confirmed 2026-10-10 |
| Coordinated remote restore | Quiescence time; private D1 SQL/SQLite and object backup identities; separate restore targets; metadata/object checksums; fresh sign-in and static rebuild; original resumption | Complete — owner-confirmed 2026-10-10 |
| Production rotations | Old credential denial and replacement recovery for auth/build token, storage, builder or hook/provider; retained data and last served release | Complete — owner-confirmed 2026-10-10 |
| Publication/install | Reviewed source/inventory/checksums; explicit npm/image publication; independent clean install from published coordinates | Packages and real installation confirmed; GHCR manifests not separately verified |
| Stable approval | Reviewed local and owner evidence, residual security/dependency risks, observability gaps and explicit release decision | Pending |
