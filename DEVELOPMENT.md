# Developing Lace

Lace is a self-hosted headless CMS with a static Astro site. This repository's
supported local workflow starts the complete Node, SQLite, SILO, Admin, and
Astro development stack through one same-origin gateway.

## Local development

### Prerequisites

- Docker Desktop with Docker Compose v2;
- Node 24.12–24.x and pnpm 12;
- workspace dependencies installed with `pnpm install` (the containers install
  Linux-native dependencies separately).

Create the ignored local environment once. It generates unique local-only
credentials; do not commit `.env` or paste its contents into issues or logs.

```sh
pnpm dev:env
```

Start the stack:

```sh
pnpm dev:node
```

The command builds the development container, applies committed forward SQLite
migrations, pulls or reuses the pinned SILO image, initializes its private bucket, and waits for the API, Admin, and
Astro development servers to become healthy. It preserves the named
`lace-dev-sqlite-data` and `lace-dev-minio-data` volumes across ordinary stops.

Open these URLs in the browser:

| Surface             | URL                                                                |
| ------------------- | ------------------------------------------------------------------ |
| Node API and health | `http://127.0.0.1:3000/api/`, `http://127.0.0.1:3000/health/ready` |
| Admin               | `http://127.0.0.1:3000/admin/`                                     |
| Astro site          | `http://127.0.0.1:3000/`                                           |

The local admin also accepts `http://localhost:3000/admin/` on the same port.
Browser sessions are scoped to the hostname, so switching between `localhost`
and `127.0.0.1` may require signing in again. Restart the local API after
changing authentication code.

The `minio` storage service has no host port in this topology. The browser never receives its Docker
hostname or object-store credentials. API and health paths stay in the Node
application; `/admin/*` and site routes are proxied through the same origin,
including supported Vite/Astro upgrade connections.

### Preview a saved draft locally

The preview stack uses the same local SQLite and SILO data and starts an
HTTPS gateway and a private preview-only builder. Commit changes to the site,
workspace packages and lockfile before requesting a preview. The builder pins
the commit from the clean checkout. Astro and Admin dev servers still load
the working tree for ordinary development and reloads.

Resolve `cms.lace.test` and `preview.lace.test` to `127.0.0.1` in your local
hosts file or resolver. With [mkcert](https://github.com/FiloSottile/mkcert),
create a certificate trusted by your browser for both names:

```sh
mkdir -p .lace/tls
mkcert -install
mkcert -cert-file .lace/tls/cert.pem -key-file .lace/tls/key.pem cms.lace.test preview.lace.test
```

In the ignored `.env`, set `LACE_PREVIEW_ENABLED=true` and independent random
`LACE_DEV_PREVIEW_BUILDER_SECRET` and `LACE_DEV_PREVIEW_RUNNER_SECRET` values
(at least 32 printable characters each). The default TLS port is `3443`; see
`.env.example` for hostname, port and certificate overrides. The public links
in preview use the normal site on the HTTPS CMS origin unless you set
`LACE_DEV_PREVIEW_SITE_URL`.

```sh
pnpm dev:node -- --preview
pnpm content:sync
```

Sign in at `https://cms.lace.test:3443/admin/` (use `pnpm dev:bootstrap` for a
new installation). Open a routed draft, save it and choose **Create preview**.
The runner and SILO have no host ports. If preview is unavailable, check the
flag, credentials and distinct origins. For a source error, commit the site
changes and retry. If TLS fails, check local DNS, file mounts and browser trust.

Run `pnpm dev:stop` to stop both the gateway and runner. Set
`LACE_PREVIEW_ENABLED=false` and run `pnpm dev:node` for ordinary HTTP
development. Existing preview sessions and runner requests are denied after
withdrawal. Before re-enabling, resolve outstanding work and revoke linked
sessions or rotate the dedicated credentials if previously issued access
must remain revoked.

### Switch an existing development store

The ignored `.env` can select a compatible full image reference with
`LACE_MINIO_IMAGE`; unset or empty selects the pinned classic SILO image.
If this checkout has existing MinIO media, record its running image, actual
volume and media checksums before the first SILO start. Follow the
[storage switch and recovery procedure](deploy/README.md#switch-the-object-storage-image)
with `pnpm dev:stop` to quiesce the checkout and `pnpm dev:node` to restart it
for verification. Use `docker compose --project-name lace-dev --env-file .env
--file docker-compose.dev.yml` for storage inspection and restart commands.
Keep the normal `lace-dev` project and its media and SQLite volumes (or your
existing `LACE_DATA_VOLUME_PREFIX`). Back up both stopped volumes before
starting SILO. If the change fails, restore the backup and select the previous
image in `.env`; do not run `dev:reset`.

### First administrator

With the stack running, mint one expiring setup credential:

```sh
pnpm dev:bootstrap
```

The command prints the plaintext token once and stores only its hash. Open
`http://127.0.0.1:3000/admin/` (or your configured API origin). While setup is
incomplete, the browser asks for your email, a password of 12–1024 characters,
and that bootstrap token. Create the administrator, then sign in normally.

Alternatively, use the existing setup API with placeholders replaced privately:

```sh
curl --fail-with-body http://127.0.0.1:3000/api/v1/setup/admin \
  -H 'content-type: application/json' \
  --data '{"email":"admin@example.test","password":"choose-a-long-password","token":"PASTE_THE_ONCE_SHOWN_TOKEN"}'
```

The token expires after one hour; ask the operator to mint a new one if it
expired before completion. After an interrupted request, retry with the same
token and email. The browser rechecks state after an ambiguous response and
shows sign-in when setup is already complete. The setup endpoint closes
permanently after completion. The local stack applies migrations only;
configuration synchronization remains a deliberate operator operation.

### Connect a local content assistant

MCP defaults to disabled. Set `LACE_MCP_ENABLED=true` in the ignored `.env`, then
recreate the API container so its environment changes:

```sh
docker compose --project-name lace-dev --env-file .env --file docker-compose.dev.yml up -d --no-deps --force-recreate api
```

Compose forwards this flag explicitly; `--env-file` alone does not pass arbitrary
keys into containers. No new migration or dependency is needed for the Settings
update beyond the migrations already applied by `dev:node`. Do not reset data.

In Admin, **Settings → MCP** shows Enabled/Disabled and the canonical endpoint.
Choose Codex, Claude Code or Gemini CLI, select read only or draft editing,
and copy its setup instructions. Complete browser sign-in and consent from the
client: Claude Code uses `/mcp`, and Gemini CLI uses `/mcp auth lace` inside its
interactive session. Codex TOML and generic HTTP/OAuth instructions are also
available. Existing `lace` client configuration should be updated instead of
added again; restart/reload the client after configuration changes. Use
**Account → Assistant connections** to revoke your connection before reconnecting.

For the default local origin, resource discovery at
`http://127.0.0.1:3000/.well-known/oauth-protected-resource/mcp` returns `200`
when enabled, and unauthenticated `http://127.0.0.1:3000/mcp` returns `401` with
an OAuth challenge. Both return `404` when disabled. If registration returns
`404` while Admin works, check flag forwarding and recreate the API container.
Enabled in Settings describes configuration, not verified client connectivity.
See [MCP setup and client-specific commands](apps/docs/src/content/docs/en/latest/operations/mcp.md) in the public guide.

### Show published content on the local site

The initial Astro site uses its committed fixture so the stack can start before
an administrator or build credential exists. After first-admin setup, run
`pnpm content:sync`, open `/admin/content`, and publish the `home` page. The
local site needs a published home entry to enter live mode.

Sign in as an administrator at `/admin/`, open **Settings**, choose
**Create build token**, and enter a name such as `local-astro-site`. Copy the
once-shown value and choose **Done** after placing it in the server-side
environment file. The token list cannot reveal it later.

In the ignored `.env` created by `pnpm dev:env`, set
`LACE_SITE_DATA_MODE=live` and paste that value as `LACE_BUILD_TOKEN`. Restart
the stack to pass the new environment to Astro:

```sh
pnpm dev:stop
pnpm dev:node
```

The site at `http://127.0.0.1:3000/` now reads the published export through
the SDK. Astro dev revalidates the export on every request, so after a
publication reload the browser; repeat the two restart commands only after a
new or renamed slug, because Astro caches its routes. Saving a draft alone does
not change the public site, even after a restart. Automated build dispatch is
not part of this local workflow yet. Keep `.env` private and revoke a lost
token in **Settings**.

### Local product acceptance

The isolated acceptance run uses its own Compose project, random host port,
credentials, SQLite and media volumes. It does not reset `lace-dev`. Docker,
Node/pnpm, installed dependencies, and a Playwright Chromium browser are
required. Start from a clean acceptance project:

```sh
pnpm acceptance:start
pnpm --filter @lacecms/app-admin test:acceptance
pnpm acceptance:stop
```

`acceptance:start` applies committed migrations, explicitly synchronizes the
root `lace.config.ts`, and prints the assigned origin. It creates page drafts
for `home` and `about`; `posts` and `notes` begin as empty collections. The
browser check creates a random first-admin password through the local setup
flow, signs in, uploads and reuses a private image, publishes `home` and a
`notes` entry, issues a read-only token in Settings, switches the site to live
mode, and restarts only Astro. It verifies `/` and `/notes/acceptance-note`,
then saves a new note title and slug without publishing and confirms that the
build export and public route still show the previous publication. It also
invites editor and viewer accounts from Users, opens each invitation link from
the email captured by the acceptance stack's own Mailpit (its port is recorded
in `.lace-acceptance/state.json`), sets their passwords, and checks their
browser permissions. Along
the way it runs WCAG 2.x A/AA accessibility audits (axe) on the content home,
a collection list, the entry editor, Media, Users, and Settings with the stack's
real data; any violation fails the run. Focused browser and API checks cover
conflicts, error and empty states, keyboard and narrow-screen navigation, and
server-side authorization.

For a manual walkthrough, run `pnpm acceptance:start`, then
`pnpm acceptance:bootstrap` and complete first-admin setup as described above
using the printed acceptance origin. Open its `/admin/` URL, edit and publish
`home`, create and publish a `notes` entry, and upload an image on **Media** to
reuse in an image block. In **Settings**, create a build token, copy it into
the ignored `.lace-acceptance/.env` as `LACE_BUILD_TOKEN`, and set
`LACE_SITE_DATA_MODE=live`. Run `pnpm acceptance:restart-site`, then check `/`
and `/notes/<published-slug>` at the acceptance origin. Save a changed title
and slug without publishing, restart the site again, and confirm the old public
route and content remain. Content, Media, Users, and Settings have actionable
empty and error states. **Builds** shows build history for the configured site
and lets administrators retry a failed build. Finish with
`pnpm acceptance:stop`, which removes only the named acceptance project and its
volumes. Do not use `pnpm dev:reset` for acceptance cleanup.

### Project content configuration

Edit [`lace.config.ts`](./lace.config.ts) to define pages and collections in
version-controlled code. The file contains `home` (`/`), `about` (`/about`),
`posts` (`/blog/:slug`), and `notes` (`/notes/:slug`) examples with fields and
allowed blocks. The Node API loads and
validates this file when it starts. After editing it, restart the local stack:

```sh
pnpm dev:stop
pnpm dev:node
```

Loading a definition does not add or change a SQLite model or content entry.
With the stack running and migrated, inspect the pending plan, then synchronize:

```sh
pnpm content:sync --check # read-only; exits 1 when work is pending or invalid
pnpm content:sync         # prints the plan, then applies valid changes
```

The first sync creates one editable draft for each page. Collections appear in
Admin with an empty entry list and a permitted create action. Repeating sync on
unchanged configuration is a no-op. Invalid changes print model-specific
diagnostics and leave SQLite content unchanged; fix the configuration and run
the command again. A stale-plan message means another sync changed SQLite
between planning and apply; rerun to review the current plan. Sync never runs
as part of startup or migrations. Route validation also does not create Astro pages: add or update
the matching route in `apps/site/src/pages/` and, for a new block type, its
component in `apps/site/src/components/lace/` and entry in `apps/site/src/lace/blocks.ts`. See
[the Node configuration guide](./docs/node-api.md#editing-content-models) for
key, version, field, block, and route examples, plus a repeatable
sync–Admin–publication–public-site check.

### Normal operations

```sh
pnpm dev:logs               # follow the same lace-dev topology
pnpm dev:stop               # stop containers, preserving local data
pnpm dev:smoke              # isolated stack; does not touch lace-dev data
pnpm dev:reset -- --confirm # permanently remove only Lace dev SQLite/media data
```

`dev:reset` is intentionally the only destructive lifecycle command. Its data
cannot be recovered. To recover from a stale container dependency cache after a
lockfile change, run the explicit reset and start the stack again.

## Verification

See [verification commands, coverage and limits](docs/verification.md) and the
[internal documentation index](docs/README.md).

Package and app `test` commands run TypeScript source without requiring any
package `dist/` or copied platform `admin/` bundle:

```sh
pnpm --filter @lacecms/content test
pnpm --filter @lacecms/content test:watch
pnpm exec turbo run test:packaged --filter @lacecms/content
```

`test:packaged` checks built public exports; invoke it through Turbo to build
prerequisites, or run the package script directly after building. Package
manifests declare a first `@lacecms/source` export condition; the shared Vitest
plugin (`vitest.shared.mjs`) and the admin test mode resolve workspace imports
through it, and builds ignore it. `tsconfig.test.json` and
`tsconfig.type-test.json` set `customConditions: ["@lacecms/source"]`, so test
typecheck reads sibling sources without a build, and they participate in package
typechecking. Legacy test files
that still carry `@ts-nocheck` are listed in `scripts/test-typecheck-baseline.json`;
the boundary checker rejects new exceptions and stale entries. When the legacy
inventory reaches zero, the baseline file is absent and the checker treats it as
an empty list. Test-support modules are always type-checked. Shared fixtures come from
`@lacecms/test-utils` (`admin`, `editor`, `viewer`, `testActor`,
`delegatedActor`, `fakePort`) for packages above it in the graph; Node product
tests open runtimes with `openNodeTestRuntime` from
`@lacecms/platform-node/test`. A new `.mjs` module or non-packaged JavaScript
test under `src/` fails `pnpm lint` unless
`scripts/javascript-source-allowlist.json` names it with a reason.
The shared `scripts/oversized-source-baseline.json` enforces a 1,000-physical-line
ceiling on workspace `src/` production sources and tests, including type tests
and JavaScript tests. Non-test `src/test-support/` helpers and tests outside these
roots are excluded; the standalone OAuth/MCP fixture retains its compatibility
commands. Baseline entries may not grow and must be removed when stale.
Source `test` results are cached per dependency closure; declare any other
repository file a test reads as a package-scoped input in `turbo.json`.

Process/executable checks, packed CLI/generator consumers, API Worker bundles,
platform admin assets and the site fixture build run only in `test:packaged`.
`apps/site test` has no source cases; use its `test:packaged` task for the
fixture build. Root `pnpm test` selects both task kinds.

Focused application checks are useful while developing a surface:

```sh
pnpm --filter @lacecms/app-api test
pnpm --filter @lacecms/app-admin test
pnpm --filter @lacecms/app-site test
```

Admin browser suites run against the Vite dev server with a mocked API and need
a Playwright Chromium browser:

```sh
pnpm --filter @lacecms/app-admin test:e2e
```

They include the redesign acceptance checks: an axe audit (WCAG 2.x A/AA) of
every admin route and the main dialogs, a keyboard-only editorial walkthrough
with visible-focus checks, and 375px layouts without horizontal scrolling,
including the entry column stacking below the blocks. `pnpm lint` also rejects
raw color literals and arbitrary font-size, radius, shadow, focus-width, and
motion values in admin source, so styles go through the theme tokens.

Before completing a change, run the root quality gates:

```sh
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm build
pnpm spec:validate
```

`pnpm test` runs source and packaged Turbo tasks, then the root suite. It runs
at most two Turborepo tasks at once and passes
`--maxWorkers=2` to each package's Vitest runner. This bounds nested parallelism
when Node subprocess, browser DOM and local Worker tests share a CI host.
The Worker suites retain their serial file policy. Tests that invoke several
CLI processes have explicit integration deadlines; ordinary unit tests keep
Vitest's default timeout. The human and JSON sync/bootstrap cases run separately
with fresh databases so neither mode consumes the other's deadline.

On GitHub, [CI](.github/workflows/ci.yml) runs formatting, lint, OpenSpec
validation, the workspace build, and source tests in parallel. The source gate
includes two Admin shards, two local D1 repository-contract jobs, the other
Cloudflare tests, and the remaining workspace suites. The build job publishes
an artifact for the checked-out revision. Typecheck, packaged and root tests,
MCP compatibility, OpenAPI, documentation variants, and generated-project
acceptance restore that artifact. The required Chromium job also restores
that build and exercises editor block ordering, saving, role restrictions
and draft isolation with mocked API responses. Reproduce it locally with

```sh
pnpm --filter @lacecms/app-admin exec playwright test editor.e2e.ts --browser=chromium --workers=1 --grep @editor-smoke --reporter=line,../../scripts/admin-editor-smoke.mjs
```

`CI / quality` requires both browser cases and every other required job to pass.

Use **Re-run failed jobs** on the existing Actions run to retry failures.
Successful independent jobs keep their results. A retried job still installs
dependencies using the pnpm store cache and can restore a successful build from
that run. To reproduce an individual test job locally, use its filter or shard
with the same worker limit:

```sh
pnpm --filter @lacecms/app-admin test --shard=1/2 --maxWorkers=2
pnpm --filter @lacecms/platform-cloudflare test src/repository/repository-contract-1.test.ts --maxWorkers=2
```

For the full Docker suite add the exact `run-generated-acceptance` label
to the PR. [Generated project acceptance](.github/workflows/generated-project-acceptance.yml)
runs on that addition and each new push while the label remains. New runs
supersede older work for the same PR. Remove the label to skip future pushes.
Unrelated labels leave current runs alone. Manual dispatch runs the selected
revision independently. The workflow has read-only repository access.

Generated-consumer acceptance runs outside this checkout. `pnpm
acceptance:generated` runs generated-consumer regression journeys, including
upgrades from the retained template fixtures, against a workspace-packed
package graph and locally built images. For a release candidate,
`pnpm release:prepare --output <new-dir>` prepares the exact package and image
set from a clean commit and `pnpm acceptance:release --artifacts <new-dir>` runs
the same journeys against only those artifacts. Run `pnpm acceptance:starter`
for the packed starter and `pnpm exec node scripts/generated-project-acceptance.mjs upgrade`
for retained default/Cloudflare template upgrades; these focused source runs do
not create a release receipt. Check [the release definition](release/alpha.json)
for the selected package and template versions. The [release guide](docs/alpha-release.md)
records publication status and explains how to select a new version before
preparing another release. Preparation and acceptance do not publish artifacts.

## Troubleshooting

- `Missing .env`: run `pnpm dev:env`; it refuses to overwrite existing local
  credentials.
- A service does not become healthy: run `pnpm dev:logs`. Check that Docker has
  enough memory and that port 3000 is available; change `LACE_API_PORT` and the
  matching `LACE_PUBLIC_BASE_URL` in `.env` together if needed.
- Invalid settings are reported only by variable name, never by secret value.
  Correct the named `.env` entry and start again.
- A stale database or object-store state is never cleared automatically. Use
  the explicit reset only when discarding local development data is intended.
- `content:sync` needs the running local API container and migrated SQLite;
  start with `pnpm dev:node` first. If a page is shown without its draft in
  Admin, run sync and reload the page.
- A live site error about `LACE_BUILD_TOKEN` means the token is missing or was
  rejected. Create a replacement through the admin API, update ignored `.env`,
  and restart. If the API is unavailable, check `pnpm dev:logs` and
  `LACE_API_BASE_URL` inside the site container. If `home` is unpublished,
  synchronize configuration and publish it in Admin before restarting.

Detailed Node, authentication, and migration behavior is documented in
[docs/node-api.md](./docs/node-api.md),
[docs/auth-operations.md](./docs/auth-operations.md), and
[docs/database-migrations.md](./docs/database-migrations.md).

### Admin introduction

After sign-in, **Start tour** offers an optional introduction to your available
workflows. **Skip**, Escape, or the close control dismisses it; work can continue
without taking the tour. Replay it any time from the account menu's
**Introduction** action, including through mobile navigation.

Steps follow configured Pages/Collections and your current role. Editors learn
drafts and media uploads, viewers get inspection guidance, and admins also learn
publication, build recovery, Users, Settings, and once-shown read-only build
tokens. Publishing a snapshot and updating the served site are separate; inspect
build status according to your site's rendering/build setup; the generated
project's `docs/lace-operations.md` describes the verified dev, manual static and
automatic Compose publication modes.

Completion and dismissal are local to this browser, installation origin/admin
base path, user ID, and tour version. They survive reload/sign-in when browser
storage works, but do not synchronize across devices. Clearing storage or a new
tour version offers the introduction again. If storage is unavailable, dismissal
lasts for the current page lifetime, including navigation; reload can offer again.
Replacing an installation at the same address with the same user ID reuses its
marker. Only a completion/dismissal marker is stored, never content or credentials.

## Public documentation development

The public user documentation lives in `apps/docs`. All repository `docs/`
materials remain maintained internal engineering documents; the public site
does not publish them automatically. See the [internal documentation index](docs/README.md),
[verification guide](docs/verification.md) and [documentation maintenance](docs/documentation-maintenance.md)
for topic ownership and Pages setup/recovery.

```sh
pnpm docs:dev   # http://localhost:4322/lace/en/latest/
pnpm docs:check # static build, link validation, types and focused tests
pnpm docs:build
```

The app builds without a running CMS, Docker, database or credentials. Production
paths include `/lace/`; verify the built site, since Pagefind indexes are generated
only at build time. `latest` follows `main`. Its [catalog target](apps/docs/src/catalog.json)
must match the version in the [release definition](release/alpha.json).

Maintainers should update both public and relevant internal guidance when behavior
changes, retaining architecture and accepted OpenSpec authority. Keep generated
consumer guides matched to their own package/template release.

## Script catalog

Root commands and when to run them. Pass command-specific arguments after the
script name. Release publication commands require an authorized prepared set.

| Script                           | Group         | Purpose / when to run                                                                       | Entry file or task configuration                                                                     |
| -------------------------------- | ------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `acceptance:release`             | acceptance    | Verify one exact prepared release inventory and record its receipt.                         | `scripts/release-acceptance.mjs`                                                                     |
| `acceptance:generated`           | acceptance    | Run the generated-consumer regression journeys from workspace-packed artifacts.             | `scripts/generated-project-acceptance.mjs`                                                           |
| `acceptance:starter`             | acceptance    | Build and inspect the packed starter, rendered blocks and image delivery.                   | `scripts/generated-project-acceptance.mjs`                                                           |
| `acceptance:cloudflare`          | acceptance    | Exercise a packed consumer with local Worker bindings and Pages stubs.                      | `scripts/generated-project-acceptance.mjs`                                                           |
| `acceptance:builder-diagnostics` | acceptance    | Verify safe builder source failures and recovery in an existing-site consumer.              | `scripts/generated-project-acceptance.mjs`                                                           |
| `acceptance:draft-preview`       | acceptance    | Verify protected preview, upgrade and rollback on packed Node and local Worker consumers.   | `scripts/generated-project-acceptance.mjs`                                                           |
| `acceptance:existing-site`       | acceptance    | Verify connection to an existing Astro site without overwriting its source.                 | `scripts/generated-project-acceptance.mjs`                                                           |
| `acceptance:start`               | acceptance    | Start an isolated local product acceptance stack.                                           | `scripts/dev-stack.mjs`                                                                              |
| `acceptance:stop`                | acceptance    | Remove the isolated acceptance stack and its disposable volumes.                            | `scripts/dev-stack.mjs`                                                                              |
| `acceptance:bootstrap`           | acceptance    | Issue a setup token for manual acceptance.                                                  | `scripts/dev-stack.mjs`                                                                              |
| `acceptance:restart-site`        | acceptance    | Restart acceptance Astro after changing its data mode.                                      | `scripts/dev-stack.mjs`                                                                              |
| `build`                          | quality       | Build workspace packages and applications in dependency order.                              | `turbo.json`                                                                                         |
| `content:sync`                   | development   | Review or apply root content configuration to the local Node stack.                         | `scripts/dev-stack.mjs`                                                                              |
| `db:check`                       | database      | Check migration snapshots and detect pending schema migrations.                             | `scripts/check-drizzle-schema.mjs`                                                                   |
| `db:generate`                    | database      | Generate a forward SQL migration after schema edits.                                        | `drizzle.config.ts`                                                                                  |
| `db:migrate:cloudflare`          | database      | Apply migrations to the reference local Cloudflare database.                                | `scripts/cloudflare.mjs`                                                                             |
| `db:migrate:node`                | database      | Build the database package and migrate the reference Node database.                         | `packages/db/package.json`, `packages/platform-node/package.json`                                    |
| `dev:cloudflare`                 | development   | Run the reference Worker development environment.                                           | `scripts/cloudflare.mjs`                                                                             |
| `dev:env`                        | development   | Create protected local environment values once.                                             | `scripts/dev-stack.mjs`                                                                              |
| `dev:logs`                       | development   | Follow logs of the local Node development stack.                                            | `scripts/dev-stack.mjs`                                                                              |
| `dev:node`                       | development   | Start the complete local Node development stack.                                            | `scripts/dev-stack.mjs`                                                                              |
| `dev:reset`                      | development   | Explicitly discard local development volumes after confirmation.                            | `scripts/dev-stack.mjs`                                                                              |
| `dev:smoke`                      | development   | Run an isolated local stack smoke check.                                                    | `scripts/dev-stack.mjs`                                                                              |
| `dev:stop`                       | development   | Stop the local development stack while preserving data.                                     | `scripts/dev-stack.mjs`                                                                              |
| `dev:bootstrap`                  | development   | Issue an expiring first-administrator setup token.                                          | `scripts/dev-stack.mjs`                                                                              |
| `format:check`                   | quality       | Check repository formatting before completing a change.                                     | `.oxfmtrc.json`                                                                                      |
| `lint`                           | quality       | Run workspace Oxlint (warnings fail), source layout, admin color and Drizzle schema guards. | `scripts/check-boundaries.mjs`, `scripts/check-admin-colors.mjs`, `scripts/check-drizzle-schema.mjs` |
| `lace`                           | development   | Invoke the built workspace CLI with supplied arguments.                                     | `packages/cli/dist/bin.js`                                                                           |
| `openapi:check`                  | quality       | Verify the committed OpenAPI document matches generated output.                             | `scripts/check-openapi.mjs`                                                                          |
| `openapi:generate`               | quality       | Regenerate the OpenAPI document after REST changes.                                         | `apps/api/scripts/generate-openapi.mjs`                                                              |
| `proxy:probe`                    | verification  | Probe the nginx media-upload request-size boundary.                                         | `scripts/nginx-upload-probe.mjs`                                                                     |
| `spec:validate`                  | quality       | Strictly validate accepted specs and active changes.                                        | `openspec/`                                                                                          |
| `test`                           | quality       | Run source and packaged tests, then root repository tests.                                  | `turbo.json`, `tests/`                                                                               |
| `test:vps`                       | quality       | Exercise VPS build integration with disposable services.                                    | `tests/vps-build.integration.mjs`                                                                    |
| `typecheck`                      | quality       | Check workspace types and the root content configuration.                                   | `turbo.json`, `tsconfig.project.json`                                                                |
| `typecheck:config`               | quality       | Check the root typed content configuration.                                                 | `tsconfig.project.json`                                                                              |
| `release:check`                  | release       | Check release model coherence without preparing artifacts.                                  | `scripts/release.mjs`                                                                                |
| `release:plan`                   | release       | Inspect the release package and image preparation plan.                                     | `scripts/release.mjs`                                                                                |
| `release:packages`               | release       | Prepare package archives in an explicit new output directory.                               | `scripts/release.mjs`                                                                                |
| `release:images`                 | release       | Prepare API and builder images in an explicit output directory.                             | `scripts/release.mjs`                                                                                |
| `release:prepare`                | release       | Prepare the complete release package and image set.                                         | `scripts/release.mjs`                                                                                |
| `release:publish:npm`            | release       | Publish an authorized prepared npm artifact set.                                            | `scripts/release-publish.mjs`                                                                        |
| `release:publish:images`         | release       | Publish an authorized prepared container image set.                                         | `scripts/release-publish.mjs`                                                                        |
| `release:verify`                 | release       | Independently verify a saved artifact inventory.                                            | `scripts/release.mjs`                                                                                |
| `verify:admin-media-thumbnails`  | verification  | Check media-library and picker thumbnails in Chromium on the local runtimes.                | `scripts/admin-media-thumbnail-acceptance.mjs`                                                       |
| `verify:cross-runtime`           | verification  | Verify product parity against an explicit prepared artifact inventory.                      | `scripts/cross-runtime-verification.mjs`                                                             |
| `verify:security`                | verification  | Run source security, resilience, D1-budget and audit phases.                                | `scripts/security-resilience-verification.mjs`                                                       |
| `verify:operations`              | verification  | Run local health, restore, rotation and migration phases.                                   | `scripts/operations-verification.mjs`                                                                |
| `release:github`                 | release       | Create the authorized GitHub release from prepared evidence.                                | `scripts/release-github.mjs`                                                                         |
| `release:clean`                  | release       | Clean explicitly selected local release artifacts.                                          | `scripts/release-clean.mjs`                                                                          |
| `release:acceptance:import`      | release       | Import and validate external exact-artifact acceptance evidence.                            | `scripts/release-evidence.mjs`                                                                       |
| `docs:dev`                       | documentation | Preview the public documentation locally.                                                   | `apps/docs/package.json`                                                                             |
| `docs:build`                     | documentation | Build the static public documentation.                                                      | `apps/docs/package.json`, `turbo.json`                                                               |
| `docs:check`                     | documentation | Check documentation types, links, build and focused tests.                                  | `apps/docs/package.json`                                                                             |
| `compat:mcp`                     | compatibility | Check pinned MCP SDK types and Node/Worker interoperability.                                | `scripts/fixtures/oauth-mcp/tsconfig.json`, `scripts/fixtures/oauth-mcp/`                            |
| `compat:mcp:baseline`            | compatibility | Run the focused MCP protocol compatibility baseline.                                        | `scripts/fixtures/oauth-mcp/compat.test.mjs`                                                         |
| `compat:mcp:types`               | compatibility | Check the pinned MCP SDK type integration.                                                  | `scripts/fixtures/oauth-mcp/tsconfig.json`                                                           |
