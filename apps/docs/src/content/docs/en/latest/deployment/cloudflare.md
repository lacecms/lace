---
title: Deploy on Cloudflare
description: Run the CMS as a Worker with D1 and R2, and deploy the static site separately on Pages.
kind: guide
verifiedAgainst: 1.2.2
---

On Cloudflare, the CMS API and Admin run as a Worker with D1 for content and accounts and a private R2 bucket for media. Your Astro site is a separate static deployment, usually on Cloudflare Pages, that reads published content from the Worker at build time. This guide runs the Worker locally, prepares your account, deploys the Worker and connects the site's deployment.

## Before you start

- A project generated with `--cloudflare`. It owns `worker/index.ts`, `worker/wrangler.jsonc` and a matching packaged Admin.
- Node **>=24.12.0** and pnpm **>=12**. Use the project-pinned Wrangler through `pnpm exec wrangler`.
- For the account steps only: a Cloudflare account with Workers, D1 and R2.
- The generated `docs/lace-cloudflare.md` and `docs/lace-operations.md`, which contain the complete credential, provisioning and single-token sequences for your project.

## Run the Worker locally

From the generated CMS root:

```sh
pnpm install
pnpm env:prepare
pnpm cf:env:prepare
pnpm cf:db:migrate
pnpm cf:content:sync
pnpm cf:auth:bootstrap
pnpm cf:dev
```

`pnpm cf:env:prepare` runs `lace env prepare --target cloudflare-local`: it creates the protected, ignored `worker/.dev.vars` with a fresh `LACE_AUTH_SECRET` and the local origin `http://127.0.0.1:8787/`. Run migration, sync and bootstrap while `cf:dev` is stopped. These commands use simulated local D1 and R2 under `.lace/data/cloudflare` and never touch your account.

Open `http://127.0.0.1:8787/admin/` and create the first administrator. Publish Home, create a read-only build token in Settings and set the API and public origins (`http://127.0.0.1:8787/`) and the token in the ignored `.env`. `pnpm build` builds the site; `pnpm cf:build` bundles the Worker without deploying it. Local email is printed to the `cf:dev` output.

## Prepare account operations

Remote content, accounts and media are a separate data set: nothing uploads your local database. Every remote step is an explicit change to your account; generation, upgrades and the `cf:*` scripts never perform them.

Choose credentials deliberately:

- **Split credentials:** a D1-scoped API token for Lace migrate, sync and bootstrap, and Wrangler OAuth (`pnpm exec wrangler login`) for deploys and secrets.
- **Single token:** one token with every intended permission, loaded explicitly only into the processes that need it.

Keep remote management credentials in the protected `.lace/cloudflare-operator.env`, created from the generated `docs/cloudflare-operator.env.example`. Do not put them in `.env` or `.env.local`, which Wrangler loads implicitly. The private file holds `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `LACE_D1_DATABASE_ID` and `LACE_WRANGLER_CONFIG=worker/wrangler.jsonc`. Process values override it, including empty values.

## Deploy the Worker

With split credentials, clear stale inherited and dotenv API tokens, authenticate Wrangler, then provision and configure:

1. Create the resources: `pnpm exec wrangler d1 create <name>-cms --config worker/wrangler.jsonc` and `pnpm exec wrangler r2 bucket create <name>-media --config worker/wrangler.jsonc`. Create the [publication Queue](#enable-bulk-publication) declared by the generated Worker.
2. Record the D1 ID in `worker/wrangler.jsonc` and the private operator file, and set the Worker var `LACE_PUBLIC_BASE_URL` to its public HTTPS origin with a trailing slash.
3. Set the authentication secret with at least 32 random bytes: `pnpm exec wrangler secret put LACE_AUTH_SECRET --config worker/wrangler.jsonc`.

Then check, migrate, deploy and bootstrap:

```sh
pnpm exec lace cloudflare preflight --target cloudflare-remote --wrangler-auth oauth --operator-env .lace/cloudflare-operator.env
pnpm exec wrangler whoami --account <account-id> --config worker/wrangler.jsonc
pnpm exec lace db migrate --target cloudflare-remote --operator-env .lace/cloudflare-operator.env
pnpm exec lace content sync --target cloudflare-remote --operator-env .lace/cloudflare-operator.env
pnpm exec wrangler deploy --config worker/wrangler.jsonc
pnpm exec lace auth bootstrap --target cloudflare-remote --operator-env .lace/cloudflare-operator.env
```

Preflight is read-only: it validates the selected credentials and runs one `SELECT 1` against the selected D1 database. It does not prove deployment permissions or OAuth membership; `whoami` and your permission review do. Finally create the first administrator at `<LACE_PUBLIC_BASE_URL>admin/` on the remote Worker.

For transactional email, prefer the `resend` provider (it works on Workers Free): set `LACE_EMAIL_PROVIDER` and `LACE_EMAIL_FROM` in the Worker vars and store the key with `wrangler secret put LACE_RESEND_API_KEY`. The `cloudflare` provider needs Workers Paid, an onboarded sending domain and the `send_email` binding. Redeploy, then send a test from **Settings → Email delivery**.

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

## Run scheduled publication

Use the [existing Queue configuration](#enable-bulk-publication) and keep
`* * * * *` active. Check the producer, matching single-message consumer and
deployed release before [enabling processing](../../operations/#enable-scheduled-publication).
Merge `LACE_SCHEDULE_PROCESSING_ENABLED` and `LACE_SCHEDULE_INTAKE_ENABLED`
as string values in your Wrangler vars and redeploy after each change.
Use `worker/.dev.vars` locally. Keep existing bindings, names and triggers.
`LACE_PUBLICATION_ADMISSION` controls groups independently.

The minute trigger sends up to four due IDs. A lost message becomes eligible
again after 60 seconds. Check Worker logs for `notification_failed` or `retry`
and compare the overdue age with the Queue backlog. A missing or malformed
producer pauses intake and execution. Immediate publication stays available.
A configured producer cannot confirm that a consumer is running.

On the target account, check that the deployed Worker serving Admin and
the consumer use the same release and the same Queue. Preserve your Queue
name, bindings, routes and other Wrangler settings. On staging, trace one
due entry from the minute trigger through delivery, **Library → Schedule →
Results**, Builds and the served Pages output. A local Queue test cannot
verify these account settings. After restore, [review appointments](../../operations/#review-restored-appointments)
before turning processing back on.

## Schedule Trash maintenance

New projects include a dedicated three-minute trigger. For existing Workers
add `*/3 * * * *` to `triggers.crons` in `worker/wrangler.jsonc`. Keep the
minute trigger and any preview trigger. For example, without preview use
`"triggers": { "crons": ["* * * * *", "*/3 * * * *"] }`.

Follow the [coordinated migration](../../operations/#enable-entry-trash) and
deploy the matching Worker and Admin. The existing `PUBLICATION_QUEUE`
can accelerate Trash groups. The separate schedule advances groups even
without queue delivery and sweeps due entries. Pausing publication admission
alone leaves Trash active. Verify both triggers after deployment and inspect
[cleanup diagnostics](../../operations/#monitor-trash-cleanup). In local
development, run one pass against disposable data by opening
`http://127.0.0.1:8787/__scheduled?cron=*/3+*+*+*+*`.

## Enable media thumbnails

For a new or existing project, add this top-level entry to your
`worker/wrangler.jsonc` and redeploy the Worker.

```jsonc
"images": { "binding": "IMAGES" },
```

You own the Wrangler configuration. A Lace package or template upgrade leaves
that file under your control. The binding reads from the existing private
`MEDIA` bucket. An upload can generate its thumbnail in the background, and the
first admin request generates a missing thumbnail for existing media. Each
stored thumbnail is a small static WebP reused by the library, picker and editor.
The minute cron also reconciles orphaned thumbnails left by interrupted writes.

The Images plan limits unique transformations. Source format, image dimensions
and animated-image limits can affect generation, including AVIF input
availability. Check the limits for your account. When generation is
unavailable, including with the binding omitted, Admin shows a fallback for a
missing thumbnail. Opening a media item still loads its original, including
animated GIFs. [Images pricing](https://developers.cloudflare.com/images/pricing/)
· [Image limits and formats](https://developers.cloudflare.com/images/get-started/limits/)

## Deploy the site separately

The Worker and the static site have separate deployments; deploying one never deploys the other. Give the remote site build the Worker origin as `LACE_API_BASE_URL` and `LACE_PUBLIC_BASE_URL`, and a read-only build token created in the remote Admin. Choose one:

- **Manual workflow:** the generated `.github/workflows/cloudflare.yml` builds the site and uploads it to the Pages project named by the `CLOUDFLARE_PAGES_PROJECT` repository variable. Configure the origins and optional site settings as repository variables, and `LACE_BUILD_TOKEN`, `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` as secrets. Run it again after each publication; a direct upload has no deploy hook.
- **Git-connected Pages project:** Pages builds the site itself. Set the project's root directory to the CMS project, the build command to `pnpm build` and the output directory to the site's `dist` (for the starter, `site/dist`), with build variables for the two origins and an encrypted `LACE_BUILD_TOKEN`. Make sure the build environment uses the project's Node and pnpm versions. Create a deploy hook for the production branch and store its URL only as the Worker secret `LACE_DEPLOY_HOOK_URL`; the Worker then triggers a rebuild after each publication. Pages offers deploy hooks only for Git-connected projects. Another provider works if its hook accepts a bodiless `POST` without credentials.

Either way, set `LACE_BUILD_SITE_URL` to the served site URL (also in the Worker vars, for "Open on site") and `LACE_SITE_INDEXING=off` for staging or preview builds.

A hook result of **Accepted** means only that the provider accepted the request, not that readers see new content. Optional Pages deployment tracking uses `LACE_PAGES_ACCOUNT_ID`, `LACE_PAGES_PROJECT_NAME` and a separate Pages-read-only `LACE_PAGES_API_TOKEN` secret; set all three or none. Builds then follows the exact deployment to **Succeeded**, **Failed**, **Cancelled** or **Unknown** at its deadline (`LACE_PAGES_TRACKING_TIMEOUT_MINUTES`, default 60).

A scheduled Worker invocation runs every minute and recovers build and media work left unfinished; you do not need to configure it beyond the generated cron trigger.

## Prepare protected draft preview

Apply the remote D1 migrations. Use the starter or
[adopt the Astro integration](../../astro-integration/#adopt-protected-draft-preview).
Preview is off by default. Configure the following settings for the deployed
Worker.

1. Place the generated `.github/workflows/lace-preview.yml` and
   `.github/scripts/lace-preview.mjs` at the trusted site repository root.
   Commit the workflow to the default branch and the configured ref. Use
   matching release packages and the workflow's compatible builder image.
   The Worker resolves that ref to a commit before dispatch.
2. Create a dedicated private R2 bucket and bind it as `PREVIEW` alongside
   `MEDIA`. Leave public bucket access off. Add `*/2 * * * *` to
   `triggers.crons` alongside the publication and Trash triggers. Point the preview custom
   hostname to the same Worker and bypass edge caching for it. [Cloudflare
   Worker Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)
3. In Worker vars set `LACE_PUBLIC_BASE_URL=https://cms.example.com/`,
   `LACE_PREVIEW_ORIGIN=https://preview.example.com/` and
   `LACE_BUILD_SITE_URL=https://site.example.com/journal/`. Use distinct
   preview, CMS and public site hostnames. Include the actual public site
   base path. Set `LACE_PREVIEW_GITHUB_REPOSITORY` to `owner/repository`,
   `LACE_PREVIEW_GITHUB_REF` to the branch or tag, and
   `LACE_PREVIEW_GITHUB_WORKFLOW=lace-preview.yml`. Set
   `LACE_PREVIEW_SITE_PATH=site` for a starter at the Git root, `.` for
   a site at the Git root, or a Git-root-relative path such as `web` for
   a workspace member. If the starter is under `cms/`, use `cms/site`.
   Commit the frozen lockfile needed by that layout.
4. Put a repository-scoped GitHub token with **Contents: Read** and
   **Actions: Read and write** into the Worker secret
   `LACE_PREVIEW_GITHUB_TOKEN`. It resolves commits, dispatches, checks
   and cancels workflow runs. Set an independent random
   `LACE_PREVIEW_RUNNER_SECRET` as both a Worker secret and a GitHub
   Actions secret. Set the GitHub Actions variable `LACE_PREVIEW_API_ORIGIN`
   to the bare CMS HTTPS origin. Keep secret values out of Wrangler `vars`,
   git, the workflow's dispatch inputs and the site's environment. [GitHub
   commit permissions](https://docs.github.com/en/rest/commits/commits#get-a-commit),
   [workflow dispatch permissions](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event),
   [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/)
5. Set `"LACE_PREVIEW_ENABLED": "true"` in `worker/wrangler.jsonc` under
   `vars`. Review the generated `docs/lace-cloudflare.md` for commands. Run
   `lace doctor --target cloudflare-remote --stage setup` with the remote
   operator settings. The `preview` row checks the selected Wrangler file
   and local site packages. Deploy the Worker and verify deployed secrets,
   the route, bucket privacy and the workflow/ref with a saved-draft build. Bucket creation,
   hostname registration, secret updates, pushes, deployment and preview
   requests are explicit operator actions.

The workflow writes private output through the Worker and consumes GitHub
Actions runner time plus Workers, D1 and R2 resources. Check account quotas,
billing and Actions policy if dispatch or execution fails. A preview creates
no Pages deployment. To recover, fix the settings or available quota, let
Lace reconcile the run, then use **Retry preview** in Lace. Use the generation
ID and recorded GitHub run ID to identify the job. See the
[preview lifetime and retry rules](../../editing-content/#preview-a-saved-draft).

To withdraw, close preview ingress, set `"LACE_PREVIEW_ENABLED": "false"`
and redeploy. Confirm old viewer and runner requests are denied. Cancel
outstanding Actions work and confirm termination before re-enabling. Revoke
dedicated credentials if old access must remain revoked. Use
**Sign out everywhere** for affected accounts to revoke the Lace sessions
that authorize preview. Remove private output once delivery is closed and
runners have stopped. Preserve the `MEDIA` bucket and follow the D1/R2 backup
procedure.

## Apply configuration changes and upgrades

After editing `lace.config.ts`, run preflight, sync the remote target explicitly and redeploy the Worker, which bundles the configuration. After upgrading Lace packages, run preflight, migrate the remote database explicitly and then deploy. Local `cf:*` commands never change remote data. Follow [upgrade and roll back](../../operations/#upgrade-and-roll-back) for backups and the complete sequence. Back up D1 and R2 together and test restoration; local tests cannot establish account backups or production deployment correctness.

## Image assets and build caches

The site's user-owned `public/_headers` gives successful content-hashed `/_astro/` files thirty-day immutable caching and keeps HTML revalidating; without it, Pages sends `max-age=0` for every file. Adopt the file from a matching starter when upgrading an existing site, and inspect the actual hosted responses after deployment.

The generated Pages workflow restores and saves the site's `node_modules/.astro` directory with `actions/cache`, reusing image variants and placeholders. That cache is disposable and does not back up D1, R2 or content. Other build providers need their own equivalent configuration.

## Optional assistant connections

After applying D1 migrations, set the string var `LACE_MCP_ENABLED` to `true` and redeploy; local Worker development uses `worker/.dev.vars`. No extra binding is needed. Use the canonical HTTPS public origin in production. Follow [Connect an AI assistant](../../operations/mcp/) for client setup, permissions, revocation and the checks to repeat on your deployed Worker.

## Reference

- [CLI and environment](../../reference/cli-environment/): Worker vars, secrets and bindings, the operator file settings and the `lace cloudflare preflight` options.
- [API documentation](../../reference/api/): the build export read by the site.
