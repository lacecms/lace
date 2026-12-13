# Cloudflare real-account deployment handoff

This is the detailed Cloudflare procedure for the owner-operated release gate
after completion of the implementation roadmap. Use it alongside
[the real-application verification plan](verification.md#owner-checks-on-real-infrastructure), which
also covers VPS, shared product scenarios and recovery. It deploys a
project generated with `create-lace --cloudflare` to a real Cloudflare account:
the CMS Worker (D1, R2, publication Queue, packaged admin, scheduled recovery) and the separate
static Astro site rebuilt through a deploy hook.

**Local acceptance does not count.** `pnpm acceptance:cloudflare` runs the
generated Worker under `wrangler dev --local` with Miniflare-simulated D1 and R2
and a local HTTPS stand-in for the deploy hook. It proves the packaged consumer
journey, not deployment. Real-account deployment stays unverified until the
evidence in [Evidence and pass criteria](#evidence-and-pass-criteria) exists.
Missing account access leaves the owner-operated deployment gate unverified; it
does not block completion of local Step 34 or count as a passed deployment check.

This document contains no credentials, account IDs or resource IDs. Record the
real values privately, never in the repository.

## Inputs

- The exact candidate artifacts from Step 33: `create-lace`, `@lacecms/*`
  packages (including `@lacecms/platform-cloudflare` with `admin/`) at one
  version and template version. Record both versions.
- Node `>=24.12.0` and pnpm `>=12` (minimums declared by the generated project; tested with Node 24.12.0 and pnpm 12.21.0).
- A Git repository (GitHub or GitLab) the release owner controls, for the
  static site's Pages project.
- A dedicated Cloudflare account, or one where creating and deleting the
  resources below is allowed.

## Account prerequisites and permissions

Products: Workers (a `workers.dev` subdomain or a zone for a custom domain),
D1, R2 (enabled on the account), Queues and Pages. KV is optional.

Create an account API token for the operator CLI and Wrangler with at least:

| Permission | Used for |
| --- | --- |
| Account · Workers Scripts · Edit | `wrangler deploy`, `wrangler secret put` |
| Account · D1 · Edit | `wrangler d1 create`, remote migration, `lace … --target cloudflare-remote` |
| Account · Queues · Edit | Queue write permission for provisioning and attaching the consumer |
| Account · Workers R2 Storage · Edit | `wrangler r2 bucket create` |
| Account · Cloudflare Pages · Edit | creating the Pages project and its deploy hook from the CLI (optional when done in the dashboard) |
| Account · Workers KV Storage · Edit | only when adding the optional `CACHE` binding |
| Account · Account Settings · Read | Wrangler account resolution |
| Zone · Workers Routes · Edit (and DNS · Edit) | only for a custom domain instead of `workers.dev` |

For Pages deployment tracking create a second, separate token with only
*Account · Cloudflare Pages · Read*. It is stored only as the Worker secret
`LACE_PAGES_API_TOKEN` and is never the operator token above.

`wrangler login` (OAuth) is acceptable for the release owner's shell. The token
is still needed for the `cloudflare-remote` CLI target, which reads
`CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` from the project's private
`.lace/cloudflare-operator.env`, loaded explicitly by Lace commands. Keep a
D1-only operator token out of the shell, `.env` and `.env.local` used by Wrangler.
The Pages Git integration needs the Cloudflare app installed on the Git
repository. Record which permissions were actually required. If any table row
was insufficient or unnecessary, correct this document.

## Values to record

| Value | Where it goes |
| --- | --- |
| Account ID | `.lace/cloudflare-operator.env` `CLOUDFLARE_ACCOUNT_ID` (private) |
| D1 database name and ID | `worker/wrangler.jsonc` `database_id`, `.lace/cloudflare-operator.env` `LACE_D1_DATABASE_ID` |
| R2 bucket name | `worker/wrangler.jsonc` `bucket_name` |
| Publication Queue name and ownership | `worker/wrangler.jsonc` producer and consumer, private record of disposable resources |
| KV namespace ID (optional) | `worker/wrangler.jsonc` `kv_namespaces` |
| Worker name and public origin (`https://<name>.<subdomain>.workers.dev/` or custom domain) | `worker/wrangler.jsonc` `name` and `vars.LACE_PUBLIC_BASE_URL` (trailing slash) |
| Pages project name and production URL | Pages settings, evidence |
| Deploy hook name | evidence. The URL itself is secret. |
| Provider deployment IDs | evidence |

Secrets are never recorded in evidence: `LACE_AUTH_SECRET`, the deploy-hook
URL, `CLOUDFLARE_API_TOKEN`, the setup token, the administrator password and the
read-only build token.

## Procedure

Every step below except generation is an explicit account mutation run by the
release owner. Generated `cf:*` scripts stay local. Run from the generated
project root unless noted.

1. **Generate and install.** `create-lace <dir> --cloudflare` (starter mode),
   `pnpm install`, `pnpm env:prepare`, `pnpm cf:env:prepare`, then
   `pnpm cf:build` to confirm the account-free bundle. Commit the project to the
   Git repository, which must not contain `.env`, `.env.local`,
   `.lace/cloudflare-operator.env` or `worker/.dev.vars`. All commands run from
   the generated CMS root. Follow `docs/lace-operations.md` to choose either
   a private D1 operator token with separate Wrangler OAuth, or a single token
   with the necessary D1/R2/Queues/Workers/Pages permissions. Copy the credential-free
   `docs/cloudflare-operator.env.example` to the private path with mode `0600`,
   then edit it privately. If a token is still stored in a root dotenv file,
   move it out of both root dotenv files, remove both assignments and
   `unset CLOUDFLARE_API_TOKEN` before OAuth.
2. **Provision.** Verify Wrangler authentication and account first. Create D1
   with `pnpm exec wrangler d1 create <name>-cms --config worker/wrangler.jsonc`
   and R2 with `pnpm exec wrangler r2 bucket create <name>-media --config worker/wrangler.jsonc`.
   For a new installation create the configured publication Queue before any
   secret upload or deployment with
   `pnpm exec wrangler queues create <name>-publication --config worker/wrangler.jsonc`.
   Keep the existing queue on upgrades, including its operator-selected name.
   Record which resources this drill created. KV remains optional.
3. **Configure.** Put the D1 ID into `worker/wrangler.jsonc` and `.env`
   (`LACE_D1_DATABASE_ID`), add the optional KV binding, set
   `vars.LACE_PUBLIC_BASE_URL` to the Worker's HTTPS origin, and set
   the account, token, database and config path in `.lace/cloudflare-operator.env`.
   Align any root dotenv account setting. For the split workflow run
   `pnpm exec wrangler login`, then
   `pnpm exec lace cloudflare preflight --target cloudflare-remote --wrangler-auth oauth --operator-env .lace/cloudflare-operator.env --json`,
   and `pnpm exec wrangler whoami --account <account-id> --config worker/wrangler.jsonc`.
   Preflight only probes D1 with SELECT 1; OAuth membership and deploy/secret
   permissions require separate review. For the single-token workflow use
   `node --env-file=.lace/cloudflare-operator.env` for both the CLI preflight
   (`--wrangler-auth token`) and `node_modules/wrangler/bin/wrangler.js`.
4. **Secrets.** `openssl rand -hex 32 | pnpm exec wrangler secret put LACE_AUTH_SECRET --config worker/wrangler.jsonc`.
   The deploy hook is added in step 9.
5. **Migrate.** `pnpm exec lace db migrate --target cloudflare-remote --operator-env .lace/cloudflare-operator.env`.
   A placeholder ID must be refused. Test this once before setting the ID.
6. **Sync.** `pnpm exec lace content sync --target cloudflare-remote --operator-env .lace/cloudflare-operator.env`.
7. **Deploy the Worker.** `pnpm exec wrangler deploy --config worker/wrangler.jsonc`.
   Verify the `PUBLICATION_QUEUE` producer and matching consumer use the same
   queue in `worker/wrangler.jsonc` and in the account. Check the deployed
   Worker binding and the Queue's consumer list. Resolve any missing or
   mismatched binding before declaring bulk publication ready.
   Confirm `GET <origin>health/ready` returns `{"status":"ready"}`.
8. **Bootstrap and set up.** `pnpm exec lace auth bootstrap --target cloudflare-remote --operator-env .lace/cloudflare-operator.env` prints
   one expiring token. Open `<origin>admin/`, create the administrator in the
   browser setup screen, sign in, upload an image, edit and publish the home
   page and one post, and issue a read-only build token in Admin Settings.
9. **Static site through Pages Git integration.** Deploy hooks exist only for
   Pages projects connected to Git. The generated manual workflow uses direct
   upload and is not started by a hook. Create a Pages project from the
   repository:
   - root directory: the generated project (the CMS directory);
   - build command: `pnpm build`; build output directory: `site/dist`;
   - build variables: `NODE_VERSION=24.12.0`, `PNPM_VERSION` set to a compatible pnpm version (12 or later) (confirm that the Pages build image honours it; record
     the image version), `LACE_API_BASE_URL` and `LACE_PUBLIC_BASE_URL` set to
     the Worker origin, and `LACE_BUILD_TOKEN` as an encrypted variable.
   Then create a deploy hook for the production branch and store its URL with
   `pnpm exec wrangler secret put LACE_DEPLOY_HOOK_URL --config worker/wrangler.jsonc`.
   Any other provider is acceptable only if its build hook accepts a bodiless
   `POST` without credentials. Enable tracking: set `LACE_PAGES_ACCOUNT_ID` and
   `LACE_PAGES_PROJECT_NAME` in `worker/wrangler.jsonc` `vars`, store the
   Pages-Read token with
   `pnpm exec wrangler secret put LACE_PAGES_API_TOKEN --config worker/wrangler.jsonc`,
   and redeploy the Worker.
10. **Publish and rebuild.** Publish a change in Admin. Within a few minutes the
    scheduled trigger (cron every minute) or the post-commit pass calls the hook.
    Admin's build history must show the build `running` with the Pages
    deployment ID and its current stage, then `succeeded` after the Pages
    deploy stage succeeds (or `failed`/`cancelled`/`unknown` with a reason).
    Without tracking the build stays `accepted`, which means only that the
    provider accepted the request.
11. **Confirm the deployment separately.** In the Pages dashboard or with
    `wrangler pages deployment list --project-name <project>`, confirm that the
    deployment with the recorded ID succeeded and matches the tracked outcome.
    Then fetch the published page from the Pages URL and confirm the new
    content and Worker-origin media URLs. Only this step verifies the served
    static site.
12. **Recovery checks.** Revoke or rename the hook temporarily, or set an
    invalid hook secret and redeploy. Confirm that publication stays committed
    and the build records a sanitized `provider_failed` or `trigger_unavailable`
    reason. Restore it and use Admin retry for a terminal failure. Confirm that
    an expired or used setup token is refused and that setup stays closed after
    a Worker redeploy.
13. **Diagnose.** `node --env-file=.env --env-file=.lace/cloudflare-operator.env node_modules/@lacecms/cli/dist/bin.js doctor --target cloudflare-remote --stage ready`
    with the build token present: migrations pass and the report contains no
    secret.

## Evidence and pass criteria

Record privately and summarize, without secrets, in the release record:

- artifact versions, template version, Wrangler version, date, account type;
- output of `health/ready` and of remote doctor `ready`;
- the browser setup, sign-in, media upload and publication outcome;
- the build history entry with status `succeeded`, stage `deploy` and the
  provider deployment ID, next to the provider's own `success` result for that
  ID (or `accepted` when tracking is deliberately not configured);
- the served Pages page containing the published change, its media loading
  from the Worker origin, and a later unpublished draft absent from it;
- the recovery-check outcomes in step 12;
- a scan of the deployed site output and Worker logs (`wrangler tail` during
  the run) showing no secret listed above.

The gate passes only when every item is present. If the provider accepted the
hook but the deployment cannot be confirmed, the gate fails with that reason.

## Cleanup

Confirm the account and ownership list first. Remove only disposable resources
created for this drill. Detach the Worker consumer before deleting the disposable
Queue and preserve any existing queue. Delete the disposable Pages project and its hook, the Pages-Read tracking token, the Worker
(`wrangler delete --config worker/wrangler.jsonc`), the D1 database, the R2
bucket (after emptying it) and the KV namespace, and revoke the API token and
build token. Deleting resources is irreversible. Confirm the account before
running any delete.

## Local operations evidence

See [owner checks on real infrastructure](verification.md#owner-checks-on-real-infrastructure) for deployment, restore, rotation and provider evidence beyond local verification.

## Rehearse the backup CLI on disposable D1 and R2

**Real-account backup CLI qualification is pending.** The earlier manual restore
and controlled-provider tests cover different paths. Run this drill with the
exact candidate `@lacecms/cli`, Worker and pinned Wrangler on real D1 and R2 before
qualifying the CLI for production Cloudflare recovery.

1. Create two disposable D1 databases and dedicated private R2 buckets. Deploy
   only the source Worker behind restricted access. Use the candidate's
   migrations and synchronize its configuration. Populate accounts, linked
   entries with different draft and published values, pending outbox work and
   originals with representative sizes and delivery metadata. Include enough
   objects to exercise pagination.
2. Keep separate standalone Wrangler configurations with explicit top-level
   `DB` and `MEDIA` bindings. Prepare separate private operator files for
   capture and recovery with the account, D1 ID, config path, D1 API token and
   bucket-scoped R2 S3 credentials. Verify the action-specific permissions with
   disposable resources. Capture needs R2 list and read. Restore also needs
   conditional object writes. [R2 credentials and jurisdictions](https://developers.cloudflare.com/r2/api/tokens/)
3. Block every source ingress that can write, including service bindings and
   alternate hostnames. Pause Cron Triggers and other independent writers.
   Allow cron changes to propagate and wait for in-flight requests, queues and
   `waitUntil` work to settle. Keep the window open through database and media
   capture. [Cron Trigger updates](https://developers.cloudflare.com/workers/configuration/cron-triggers/#update-configuration)
4. Run the [backup and restore commands](../apps/docs/src/content/docs/en/latest/operations/index.md#cloudflare-d1-and-r2)
   with the matching release and the two private files. Check that the full
   schema and data export fits the 5 GiB file import limit, plan capacity and
   statement limits. Exercise representative large records and foreign-key
   relationships through export and import. Keep the original SQL private.
   Stop and investigate failures on the disposable resources. Keep the
   installation offline and use another fresh database and bucket for a retry.
   [D1 import and export](https://developers.cloudflare.com/d1/best-practices/import-export-data/) ·
   [D1 limits](https://developers.cloudflare.com/d1/platform/limits/)
5. Keep the restore Worker disconnected until `RESTORE_VERIFIED`. After that,
   start it on a restricted separate origin with replacement secrets and
   disabled external hooks and schedules. Sign in with a restored account in a
   new session. Compare roles, draft and published entries, links, pending work
   and sampled original downloads by checksum. Rebuild the site against the
   restored Worker with a newly issued build token and verify its published
   routes and media. For CMS-only projects, verify the sign-in, content and media
   without a site build. Resume the source separately.
6. Record candidate release and Wrangler version, quiescence interval, source
   and target identities, database and object totals and digests, durations,
   tested plan and SQL limits, sign-in/build outcomes and original resumption
   in private evidence. Record `passed` only when every applicable step
   succeeds. Keep the release gate pending until that evidence is available.

### Rehearse Admin-initiated capture on disposable resources

Use the matching candidate Worker and CLI with the same isolated source and
restore targets as the manual drill. Configure the opt-in Durable Object,
version metadata and independently supervised host runner before testing.
[Runner setup](../apps/docs/src/content/docs/en/latest/operations/index.md#create-a-backup-from-admin)

1. Deploy one source Worker version with the selected D1 and R2 bindings.
   Sign in as an administrator and confirm Settings reports the runner ready.
   Check that a competing deployment or changed binding fails preflight.
2. Start an upload and a background dispatch, then confirm **Create backup**.
   Check that admitted work settles, new writes are refused during capture,
   and the exact source Worker and its queued work resume. Verify the
   completed archive and the status from a fresh session.
3. With another disposable source, interrupt the runner during D1 export.
   Verify automatic recovery follows the recorded bookmark, or leaves the
   fence in place when initial acknowledgement was lost. Confirm termination
   with Cloudflare before using explicit operator recovery. Check that the run
   reports interruption without retrying capture and the CMS resumes.
4. Plan and apply the successful archive with the existing restore CLI into
   separate empty resources. Check sign-in, draft and published content,
   original bytes and an isolated Astro build where a site is configured.
5. Record candidate revisions, timings and outcomes privately. Report
   production Cloudflare qualification only after this real-account drill
   passes.
