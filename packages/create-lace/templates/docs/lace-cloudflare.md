# Cloudflare

Run the CMS as your own Cloudflare Worker (D1, R2 and the packaged admin): first locally without an account, then in your Cloudflare account through explicit commands.

Cloudflare operator commands require the project's direct Miniflare dependency, pinned to the version used by Wrangler.

Upgrade to 1.2.2 (template 0.56.0) from fully migrated and synchronized 1.2.1 (template 0.55.0). From 1.2.0, [install 1.2.1 first](https://github.com/lacecms/lace/blob/v1.2.1/docs/compatibility.md#upgrading-from-120). Keep the existing D1 and R2 bindings. Pause writers and schedules and verify a coordinated restore on isolated targets with the installed 1.2.1 tools. Follow the [upgrade procedure](lace-operations.md#upgrade-the-cms). Both D1 migration runs add zero entries.

**Working directory:** the CMS installation root that contains `package.json`, `lace.config.ts` and `worker/` (for example `cms/`). Run every command from there.

**Two deployments.** The CMS Worker and the static site are separate deployments. Deploying the Worker never publishes the site, and deploying the site never deploys, migrates or configures the Worker.

**Two data sets.** Local data lives in `.lace/data/cloudflare` and is used only by the `cf:*` scripts. Remote data lives in your D1 database and R2 bucket. Nothing copies local content, accounts or media to your account.

<!-- lace-site: starter -->

Site mode: **starter**. The static site is the generated `site/`.

<!-- lace-site: end -->
<!-- lace-site: existing -->

Site mode: **existing site** at `{{SITE_PATH}}`. The generator did not modify it.

<!-- lace-site: end -->
<!-- lace-site: none -->

Site mode: **none**. This project has no site, so it has no static-site workflow and the Worker declares no build-site identity; build requests report that no trigger is configured.

<!-- lace-site: end -->

## Prerequisites

- Node `>=24.12.0` and pnpm `>=12` (see [tested versions](https://github.com/lacecms/lace/blob/main/docs/compatibility.md#minimum-requirements-and-tested-versions)). The project pins Wrangler in `package.json`; always use it through `pnpm exec wrangler`.
- Lace `1.2.2` or a later compatible release. The private operator file, `--operator-env`, `lace cloudflare preflight` and Pages deployment tracking are included in this release.
- For the account part only: a Cloudflare account with Workers, D1 and R2.

## Run the Worker locally

Nothing in this section needs an account or touches remote resources. One-time, in this order:

```bash
pnpm install
pnpm env:prepare
pnpm cf:env:prepare
pnpm cf:db:migrate
pnpm cf:content:sync
pnpm cf:auth:bootstrap
pnpm cf:dev
```

- `pnpm env:prepare` creates `.env`, which selects `worker/wrangler.jsonc`, the local state directory and the configuration's D1 ID for the explicit `cloudflare-local` target.
- `pnpm cf:env:prepare` creates the protected, ignored `worker/.dev.vars` with a fresh `LACE_AUTH_SECRET` and the local origin `http://127.0.0.1:8787/`. Never commit it.
- Run migration, sync and bootstrap only while `cf:dev` is stopped; they share the simulated D1 and R2 state with it.
- Bootstrap prints one setup token that expires after one hour.

Open `http://127.0.0.1:8787/admin/`, create the first administrator on the setup screen with the token and sign in. If the token expired, stop `cf:dev`, run `pnpm cf:auth:bootstrap` again and restart.

<!-- lace-site: starter existing -->

## Build the site against the local Worker

1. In Admin publish Home (and any posts), then issue a read-only build token in Settings.
2. In `.env` set `LACE_API_BASE_URL` and `LACE_PUBLIC_BASE_URL` to `http://127.0.0.1:8787/` and put the token into `LACE_BUILD_TOKEN`. Change both origins back to use the Node runtime.
3. Build:

```bash
pnpm build
pnpm exec lace doctor --target cloudflare-local --stage ready
pnpm cf:build
```

The build reads one authenticated published export from the Worker; drafts never reach it. With current compatible packages the loader accepts both strong and weak export `ETag` values, so compressing proxies do not break conditional reads. Doctor `ready` passes once the Worker runs and a build token is set. `pnpm cf:build` bundles the Worker without credentials to check `lace.config.ts` and the configuration before any deployment.

<!-- lace-site: end -->
<!-- lace-site: none -->

## Check the local Worker

```bash
pnpm exec lace doctor --target cloudflare-local --stage setup
pnpm cf:build
```

Doctor never starts the Worker or creates local state. `pnpm cf:build` bundles the Worker without credentials.

<!-- lace-site: end -->

## Repeat local operation

Restart with `pnpm cf:dev`; content, accounts and media survive restarts. After editing `lace.config.ts`, stop `cf:dev`, run `pnpm cf:content:sync` and start it again. To reset local data, stop `cf:dev` and delete `.lace/data/cloudflare` deliberately. Changing the D1 ID in `worker/wrangler.jsonc` and `.env` selects a different, empty local database. Diagnosis and the local recovery steps: [local journey and diagnosis](lace-operations.md#local-journey-and-diagnosis).

## Move to your Cloudflare account

Every command from here on, except preflight and `whoami`, is an explicit mutation of your account. Generation, installation, upgrades and the `cf:*` scripts never perform them. Remote targets always need `--target cloudflare-remote` and an explicitly selected account and database.

### 1. Choose management credentials

Pick one workflow; the permission and credential-purpose tables are in [choose Cloudflare management credentials](lace-operations.md#choose-cloudflare-management-credentials):

- **Split credentials:** a D1-scoped API token for Lace remote migrate/sync/bootstrap, and Wrangler OAuth (`pnpm exec wrangler login`) for deploy and secrets.
- **Single token:** one sufficiently scoped token, loaded explicitly only into the intended processes.

Remote credentials belong in the protected `.lace/cloudflare-operator.env`, never in `.env` or `.env.local`, which Wrangler loads implicitly. Create it once from the managed example without overwriting an existing copy:

```bash
node --input-type=module -e 'import { copyFile, chmod, constants } from "node:fs/promises"; process.umask(0o077); await copyFile("docs/cloudflare-operator.env.example", ".lace/cloudflare-operator.env", constants.COPYFILE_EXCL); await chmod(".lace/cloudflare-operator.env", 0o600);'
```

Edit it privately: `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `LACE_D1_DATABASE_ID` and `LACE_WRANGLER_CONFIG=worker/wrangler.jsonc`. Process values override it, including empty values.

### 2. Check credentials before remote work

For split credentials, remove token assignments from both `.env` and `.env.local` and clear the inherited token, then:

```bash
unset CLOUDFLARE_API_TOKEN
pnpm exec wrangler login
pnpm exec lace cloudflare preflight --target cloudflare-remote --wrangler-auth oauth --operator-env .lace/cloudflare-operator.env
pnpm exec wrangler whoami --account <account-id> --config worker/wrangler.jsonc
```

Preflight is read-only: it reports credential sources and the validated account ID and runs only `SELECT 1` against the selected D1 database. It does not prove OAuth login, account membership or Workers/Pages write permissions; `whoami` and the operation permission review do that before deploy or secret commands. A stale token in `.env` or `.env.local` makes OAuth preflight fail until you remove it. For the single-token workflow, use the explicit `node --env-file=.lace/cloudflare-operator.env ...` invocations in the [operations guide](lace-operations.md#choose-cloudflare-management-credentials) for preflight, `whoami`, provisioning, secrets and deploy.

### 3. Provision, configure, migrate and deploy

Shown for split credentials:

1. Provision: `pnpm exec wrangler d1 create <name>-cms --config worker/wrangler.jsonc` and `pnpm exec wrangler r2 bucket create <name>-media --config worker/wrangler.jsonc`. Create the [publication Queue](#enable-bulk-publication) declared by the generated Worker.
2. Configure: put the D1 ID into `worker/wrangler.jsonc` and into `LACE_D1_DATABASE_ID` of the private operator file (and `.env` for local work), and set the Worker's public HTTPS `LACE_PUBLIC_BASE_URL` with a trailing slash in its `vars`. Repeat preflight.
3. Secrets: `pnpm exec wrangler secret put LACE_AUTH_SECRET --config worker/wrangler.jsonc` with at least 32 random bytes; this is the CMS authentication secret, not a Cloudflare credential.
4. Migrate and sync: `pnpm exec lace db migrate --target cloudflare-remote --operator-env .lace/cloudflare-operator.env`, then `pnpm exec lace content sync --target cloudflare-remote --operator-env .lace/cloudflare-operator.env`.
5. Deploy: `pnpm exec wrangler deploy --config worker/wrangler.jsonc`.
6. Bootstrap: `pnpm exec lace auth bootstrap --target cloudflare-remote --operator-env .lace/cloudflare-operator.env`, then create the first administrator at `<LACE_PUBLIC_BASE_URL>admin/` on the remote Worker.

Expected result: the remote admin at your Worker origin with its own administrator and empty remote content. Full details and options: [deploy the Worker to your account](lace-operations.md#deploy-the-worker-to-your-account).

## Enable bulk publication

The CMS Worker sends and consumes messages on one Queue per installation.
For a new project, use the queue name in the generated `worker/wrangler.jsonc`.
With the intended account and Queue write permission, create it before deploying:

```sh
pnpm exec wrangler queues create <name>-publication --config worker/wrangler.jsonc
```

Keep the existing queue on upgrades, including its operator-selected name.
Verify the `PUBLICATION_QUEUE` producer and matching consumer use the same
queue in the operator-owned Wrangler file. Apply the D1 migrations. Add
missing settings using the chosen name in both places and keep the minute
cron active. After deployment, check the Worker binding and the Queue's
consumer list in the account. Resolve any mismatch before enabling bulk publication.

```jsonc
"queues": {
  "producers": [{ "binding": "PUBLICATION_QUEUE", "queue": "<name>-publication" }],
  "consumers": [{
    "queue": "<name>-publication",
    "max_batch_size": 1,
    "max_batch_timeout": 0,
    "max_concurrency": 1,
    "max_retries": 3,
    "retry_delay": 5
  }]
}
```

Locally, `pnpm cf:db:migrate` followed by `pnpm cf:dev` runs the queue
through Wrangler's emulator. A signed-in administrator can check
`GET /api/v1/admin/publication-groups/config` for availability and the
100-entry limit. An installation without the producer binding can still
publish individual entries and read retained group results.

If an accepted group stalls, check that the same Queue lists the CMS Worker
as its consumer, that the minute cron runs and that backup has resumed.
Look for `publication-group` events by group ID in Worker logs. A
`notification_failed` or `retry` event leaves the operation recoverable from
D1. The group status gives per-entry outcomes and the covering build receipt.
Follow that receipt in Builds for deployment status.

Before rolling back, set `LACE_PUBLICATION_ADMISSION` to `"paused"` in
Worker vars and deploy with the compatible consumer and cron still active.
Wait for `SELECT count(*) FROM publication_groups WHERE closed_at IS NULL`
to return zero on the installation's D1 database. Verify the covering builds
have finished and resolve any failed build before removing the binding or
reverting the Worker. Use the coordinated backup and restore procedure for a
database rollback. Remove the pause var to accept new groups after resuming.

## Enable media thumbnails

Add `"images": { "binding": "IMAGES" },` at the top level of
`worker/wrangler.jsonc` and deploy with the project's pinned Wrangler.
This also applies to existing Cloudflare projects after they install the
matching CMS release. Upgrades preserve your Wrangler configuration.

The Worker creates static WebP thumbnails in the existing private `MEDIA`
bucket after upload and when Admin first requests absent derivatives. Media
deletion and the minute cron clean up derivatives. Existing media adopt
thumbnails when browsed. An absent binding or an unsupported source leaves
a fallback for items without a stored thumbnail. Open the item in Media to
see its original, including GIF animation.

Review your account's transformation allowance and source constraints.
Cloudflare counts unique transformations and documents separate limits for
dimensions, animations and AVIF availability.
[Images pricing](https://developers.cloudflare.com/images/pricing/) ·
[Image limits and formats](https://developers.cloudflare.com/images/get-started/limits/)

<!-- lace-site: starter existing -->

## Configure email (optional)

Local `pnpm cf:dev` prints email to its output (`LACE_EMAIL_PROVIDER=log` in `worker/.dev.vars`). For your account, prefer `resend`: set the `LACE_EMAIL_PROVIDER` and `LACE_EMAIL_FROM` vars in `worker/wrangler.jsonc` and store the key with `pnpm exec wrangler secret put LACE_RESEND_API_KEY --config worker/wrangler.jsonc`. The `cloudflare` provider needs Workers Paid, an onboarded sending domain and the commented `send_email` binding. Redeploy, then send a test from Settings → Email delivery. See [Email delivery](lace-operations.md#email-delivery).

## Deploy the static site separately

The site is built from the published export of the remote Worker with a read-only build token issued in the remote Admin. Choose one:

- **Manual workflow:** the generated `.github/workflows/cloudflare.yml` builds `{{SITE_PATH}}` and uploads `{{SITE_PATH}}/dist` to Pages when you run it. It has no deploy hook, so you rerun it after publishing. It keeps Astro's image cache (`{{SITE_PATH}}/node_modules/.astro`) between runs with `actions/cache`.
- **Git-connected Pages project:** Pages builds the site itself, and its deploy hook, stored only as the Worker secret `LACE_DEPLOY_HOOK_URL`, rebuilds after each publication.

Either way, give the site build `LACE_BUILD_SITE_URL` (the Pages site URL, also set in the Worker `vars` for "Open on site") so pages get canonical URLs and `sitemap.xml` is written, and `LACE_SITE_INDEXING=off` for a staging or preview build: as repository variables for the workflow, or as Pages environment variables for a Git-connected project.

Pages sends `max-age=0` for every file unless the site's `public/_headers` says otherwise. The starter site ships one that caches the content-hashed `/_astro/` files (scripts, styles and image variants) for 30 days with `Cache-Control: public, max-age=2592000, immutable`; an existing site adds the same file (see [the site guide](lace-astro-site.md), section 12).

Without tracking, a hook the provider accepts is recorded as **Accepted**, which never proves the site changed: confirm the deployment in Pages. With Pages deployment tracking (`LACE_PAGES_ACCOUNT_ID`, `LACE_PAGES_PROJECT_NAME` and the separate Pages-Read-only Worker secret `LACE_PAGES_API_TOKEN`), Builds follows that exact deployment to **Succeeded**, **Failed**, **Cancelled** or **Unknown** within the tracking deadline. Setup: [deploy the static site separately](lace-operations.md#deploy-the-static-site-separately) and the tracking entry in [recovery](lace-operations.md#recovery).

<!-- lace-site: end -->

<!-- lace-site: starter existing -->

## Prepare protected draft preview

Preview is off by default. Configure the prerequisites before opting in
on the deployed Worker. Apply the remote D1 migrations first.

<!-- lace-site: starter -->

The starter includes the preview integration. When the generated project is
the Git root, keep the two preview files at their generated paths and set
`LACE_PREVIEW_SITE_PATH={{SITE_PATH}}`. If the generated project is under
`cms/`, place both preview files at the same paths from the Git root and
set `LACE_PREVIEW_SITE_PATH=cms/{{SITE_PATH}}`.

<!-- lace-site: end -->
<!-- lace-site: existing -->

The existing Astro site is recorded as `{{SITE_PATH}}` relative to this CMS.
Follow [Adopt protected draft preview](lace-astro-site.md#adopt-protected-draft-preview).
Move or copy the generated `.github/workflows/lace-preview.yml` and
`.github/scripts/lace-preview.mjs` to those paths at the site repository's
Git root. Set `LACE_PREVIEW_SITE_PATH` relative to that root, for example
`.` if Astro lives at the Git root or `web` for a workspace member.

<!-- lace-site: end -->

Commit the workflow to the default branch and the branch or tag configured
for preview. Commit the lockfile and use the workflow's matching Lace builder
image. Use regular source files without symlinks, submodules or LFS pointers.

1. Create a private preview bucket with
   `pnpm exec wrangler r2 bucket create <name>-preview --config worker/wrangler.jsonc`.
   Append `{ "binding": "PREVIEW", "bucket_name": "<name>-preview" }` to
   `r2_buckets`. Keep public bucket access off. Add `*/2 * * * *` to
   `triggers.crons` alongside the existing schedules.
2. Route a separate HTTPS custom hostname, such as `preview.example.com`,
   to the same Worker. Bypass caching there. Add the commented preview vars
   from `worker/wrangler.jsonc`, including bare HTTPS
   `LACE_PREVIEW_ORIGIN=https://preview.example.com/` and a public
   `LACE_BUILD_SITE_URL=https://site.example.com/journal/` using the actual
   base path. Set the GitHub repository, ref, workflow filename and site path.
3. Set the Worker secrets using
   `pnpm exec wrangler secret put <NAME> --config worker/wrangler.jsonc`.
   Store a repository-scoped token with Contents read and Actions read/write
   as `LACE_PREVIEW_GITHUB_TOKEN`. Set a separate random
   `LACE_PREVIEW_RUNNER_SECRET` in the Worker and GitHub Actions secrets.
   Set the GitHub Actions variable `LACE_PREVIEW_API_ORIGIN` to the bare
   HTTPS CMS origin. Keep secrets out of source, Wrangler vars, dispatch
   inputs and the site subprocess environment.
4. Set `"LACE_PREVIEW_ENABLED": "true"` in `worker/wrangler.jsonc` under
   `vars`. Run remote `lace doctor --target cloudflare-remote --stage setup` with
   the explicit operator environment and review the `preview` row. It checks
   the local Wrangler file and installed site packages. Deploy the Worker
   and confirm routing, private R2, secrets and the GitHub ref with an
   authorized saved-draft build. Resource creation, registration, secret changes,
   Git pushes and deployment are explicit operator actions.

Preview consumes Actions capacity and Workers, D1 and R2 usage without
creating a Pages deployment. Use the generation and recorded run ID to
investigate quota, dispatch or storage failures. The overall deadline is
15 minutes, including any provider wait, with up to 10 minutes for execution
and upload. Ready output expires after 24 hours. After provider recovery,
use **Retry preview** in Lace to build the current saved revision.

To withdraw, close preview ingress, set `"LACE_PREVIEW_ENABLED": "false"`
in Worker vars and redeploy. Confirm old viewer and runner requests are denied.
Cancel any outstanding Actions run and confirm termination before re-enabling.
Revoke dedicated credentials if old access must remain revoked. Use **Sign out everywhere** for affected
accounts to revoke linked preview sessions. Remove private preview objects
after delivery and execution stop. Preserve the media bucket and D1 backups.

<!-- lace-site: end -->

## Repeat account operations

After editing `lace.config.ts`: run preflight, `pnpm exec lace content sync --target cloudflare-remote --operator-env .lace/cloudflare-operator.env`, then `pnpm exec wrangler deploy --config worker/wrangler.jsonc`, because the Worker bundles the configuration. After upgrading Lace packages: preflight, remote migrate, deploy. Local `cf:*` scripts never change remote data.

When upgrading an existing Worker to the release that adds Trash, add `*/3 * * * *`
to `triggers.crons` in your `worker/wrangler.jsonc`. Keep the minute trigger for
outbox dispatch. The Trash trigger advances groups and sweeps due entries even
when the Queue binding is absent. In local development, open
`http://127.0.0.1:8787/__scheduled?cron=*/3+*+*+*+*` to run a Trash pass.

## Recovery

- **Preflight fails.** Follow its next action: a missing or invalid private file, conflicting account settings, a stale dotenv token or insufficient D1 permission. Selected-file failures never fall back to other sources.
- **Deploy hook unavailable or rejected.** Publication stays committed; the build stays pending with a sanitized reason and is retried, then fails. Fix the hook and use Retry in Admin.
- **Token still in `.env`.** Move it to the private file manually, remove it from both `.env` and `.env.local`, clear the shell token and repeat preflight. Upgrades never move credentials.
- More cases: [Cloudflare recovery](lace-operations.md#recovery).

Real-account deployment is verified by the release gate; local and stub tests do not prove it.

## Next steps

- Extend models, routes and blocks: [configuration, routes, renderers and styling](lace-operations.md#configuration-routes-renderers-and-styling).
- Run the CMS with Docker Compose instead: [Docker Compose development](lace-compose-dev.md).

## Backup, rotation and observation

Follow [Operator observation and recovery](lace-operations.md#operator-observation-and-recovery) for the CMS release card, health/log meanings, coordinated database/object backup, isolated restore, credential rotation and migration/upgrade recovery. Verify the whole restored site before trusting a backup. Remote account operations remain owner-operated.

## Optional API documentation UI

Add `"LACE_API_DOCS_ENABLED": "true"` to Worker `vars` and redeploy to serve a
public Scalar reference at `/api/docs`. Use a Lace release containing this feature. In local development, put
`LACE_API_DOCS_ENABLED=true` in the ignored `worker/.dev.vars` and restart `pnpm cf:dev`.
Omit the setting or use the exact string `false` to disable it and restore API
`404` responses. Empty strings and all other supplied values are invalid and
use the Worker's sanitized invalid-environment `503` boundary.

The UI reads the live `/api/v1/openapi.json`, which remains available even when
the UI is disabled. The browser must reach `cdn.jsdelivr.net` for the pinned
Scalar script; offline viewing is not supported. The page is anonymous when
enabled, while interactive API requests use the current Lace origin and retain
normal authorization, validation and concurrency checks. No external request
proxy or prefilled/persisted credentials are configured. Existing same-origin
sessions apply; telemetry, remote fonts and optional hosted integrations are
disabled. Disable or remove the variable and redeploy to turn the UI off.
