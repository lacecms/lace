---
title: Operate and recover Lace
description: Observe, back up, restore, upgrade and roll back an installation, and rotate its credentials.
kind: guide
verifiedAgainst: 1.2.2
---

Running Lace means keeping its database, media and configuration consistent, telling content publication apart from site deployment, and changing versions and credentials deliberately. This guide covers observation, backup and restore, upgrades from 1.2.1, rollback and credential rotation for both runtimes. The generated `docs/lace-operations.md` contains the exact commands for your project's layout.

## Before you start

- A deployed installation on [Docker/VPS](../deployment/node/) or [Cloudflare](../deployment/cloudflare/).
- Your project in version control: site source, `lace.config.ts`, `.lace/manifest.json` and package locks. Keep environment files, the authentication secret, build tokens and remote management credentials private and outside version control.
- For upgrades to 1.2.2: a fully migrated and synchronized **1.2.1** installation (template 0.55.0).

## Observe the system

Settings → Site status → **CMS version** identifies the running API package; compare it with your selected release. Read `/health/ready` and sanitized structured logs alongside Admin **Builds**. Readiness checks the migration ledger only: it does not prove configuration sync, storage, authentication or that your static site reflects the latest publication. Check the final site URL and the expected content.

Failed, Cancelled and Unknown builds can be retried after diagnosing the trigger, source, token or provider. `pnpm content:sync --check` compares code configuration with the stored models without writing.

Credentials are separate: a builder credential authorizes private build requests, a read-only build token reads the published export, and the authentication secret signs sessions.

### Monitor Trash cleanup

Watch the oldest due deadline (`oldestDueAt` in UTC milliseconds), sweep
counts and failures under `trash-maintenance`. Correlate stalled work by
group ID under `trash-group`. Check the Node dispatcher or the dedicated
Worker schedule before resubmitting anything. A missed notification leaves
the group in the database. A group that removed publications requests one
covering build at closure, even if some rows failed.

Before resuming [automatic cleanup](../content-modeling/#set-trash-retention),
review overdue rows in **Library → Trash** and restore anything to keep.
Setting `retentionDays` to `null` suspends automatic entry deletion only.
Manual actions, group processing and expiry of reviews and results continue.
Include retained drafts, operation records and their media in coordinated
backups. Check the Trash count and saved deadlines on an isolated restore
before starting maintenance.

### Follow a publication to its build

Copy `x-request-id` from the publication response and find the matching `requestId` in the API logs. On Compose, inspect `docker compose logs api dispatcher`. On Cloudflare, use the Worker's logs. The following example uses redacted identifiers and shows only the fields needed for lookup.

```json
{
  "requestId": "req-example",
  "operation": "publish",
  "entryId": "entry-example",
  "modelKey": "posts",
  "mutationOutcome": "committed",
  "eventId": "build-example",
  "targetVersion": 17
}
```

Open the matching ID in Admin **Builds** or request `GET /api/v1/admin/site-builds/build-example` with an administrator session. Detail first appears when the dispatcher claims the event. Before the first claim, the response can be `404`. Publications can share a pending event ID. Each request records its version at commit, and later publications can advance the version the build covers. A replay records `mutationOutcome: "replayed"` and omits the build fields.

Use the build's recorded state to check the outcome. **Accepted** confirms that the provider accepted the hook request. **Succeeded** confirms completion reported by the local builder or tracked deployment. For a failed build, search dispatcher logs for the same `buildId` and its reason, such as `build_failed`. Check the served URL for the expected content.

For collection publication, follow the `groupId` from the submission request to the group's result or the `publication-group` closure record for that ID. Here the group closed with a covering build.

```json
{"requestId":"req-group-example","operation":"submitPublicationGroup","modelKey":"posts","groupId":"group-example"}
{"component":"publication-group","groupId":"group-example","outcome":"closed","eventId":"build-group-example","targetVersion":19}
```

The submitting administrator can also read `GET /api/v1/admin/collections/posts/publication-groups/group-example` and use `receipt.eventId` for the same build lookup. A closed group with no newly published entries has a null receipt. Availability of request and closure records depends on log retention and the running version. A complete durable mutation history is unavailable.

## Back up and restore

Use the CLI from the running, fully migrated Lace release. In a maintenance
window, pause writes and settle in-flight work before using `--quiesced`.
The CLI saves a private directory containing the database, original media,
completion manifest, migration ledger and payload checksums. Keep the matching
source revision, site, configuration, manifests, lockfiles, deployment settings
and secrets separately. Protect backups as sensitive data because the database
can contain password hashes, tokens and sessions.

### Create a backup from Admin

An operator must configure the runner before **Settings → Backups** can
start a backup. The CMS and API-served media can be temporarily unavailable.
Keep backup archives and runner state in separate private directories. Keep
other writers, deployments, migrations and manual backups out of that
maintenance window. Only the runner needs Docker access or the credentials
for D1 export and R2 capture.

On Node/Compose, create three owner-only directories for state, archives, and
the runner socket. Keep state and archives outside Compose bind mounts,
including the builder source. Set `LACE_BACKUP_SOCKET_DIRECTORY` to the socket
directory in the deployment environment. Use both Compose files when starting
or recreating the installation.

```bash
docker compose --project-name lace -f docker-compose.yml -f docker-compose.backup.yml up -d
pnpm exec lace backup runner --config /var/lib/lace-backup/backup-runner.json
```

The runner configuration is a regular JSON file with mode `0600`. This example
uses a Compose project named `lace`. Start Compose with the same project name
through `--project-name lace` or its deployment configuration.

```json
{
  "target": "node",
  "project": "lace",
  "composeFile": "/srv/lace/docker-compose.yml",
  "overlayFile": "/srv/lace/docker-compose.backup.yml",
  "environmentFile": "/srv/lace/.env",
  "socketDirectory": "/var/lib/lace-backup/backup-socket",
  "stateDirectory": "/var/lib/lace-backup/backup-state",
  "archiveDirectory": "/var/lib/lace-backup/archives"
}
```

Run the command as an independently supervised service on the same host as
the Compose project. Its account must control that Compose project and own
the private directories. The API container must be able to connect to the
owner-only socket through the read-only bind mount. The deployment and runner
must use the same Docker Compose version so the runner can verify service
configuration fingerprints.

On Cloudflare, add a `durable_objects.bindings` entry with name
`BACKUP_COORDINATOR` and class `LaceBackupCoordinator`. Add a new migration
tag with `new_sqlite_classes: ["LaceBackupCoordinator"]` and a
`version_metadata` binding named `CF_VERSION_METADATA`. Set
`LACE_BACKUP_ENABLED` to `"true"` and upload a dedicated
`LACE_BACKUP_RUNNER_SECRET` (at least 32 random bytes encoded as base64url)
using Wrangler. Deploy one active version for this installation. Keep the
selected D1 and R2 resources exclusive to writers covered by the maintenance
window.

Use the following private runner configuration on its independent host.
Set `LACE_WRANGLER_CONFIG` in the operator file to an absolute path and use
the usual capture-only Cloudflare credentials there. The runner credential,
D1/R2 credentials, and scoped Workers Scripts Read token serve different
purposes. Replace the example values privately.

```json
{
  "target": "cloudflare-remote",
  "worker": "lace",
  "origin": "https://cms.example.com",
  "operatorEnv": "/var/lib/lace-backup/backup.env",
  "runnerSecret": "<same secret as the Worker binding>",
  "workerReadToken": "<scoped Workers Scripts Read token>",
  "stateDirectory": "/var/lib/lace-backup/backup-state",
  "archiveDirectory": "/var/lib/lace-backup/archives"
}
```

Use the same runner command as for Compose. The managed export uses the D1
API and records its bookmark privately. Keep the journal with the runner
across restarts. If the first D1 request lost its acknowledgement, confirm
termination for the selected database with Cloudflare before recovering the
run. The host logs identify the latest run. If automatic recovery cannot
prove it is safe to resume, first verify that the recorded capture and its
provider work have stopped. Stop the supervisor and run:

```bash
run_id='00000000-0000-4000-8000-000000000000' # Replace with the logged run ID.
pnpm exec lace backup runner --config /var/lib/lace-backup/backup-runner.json \
  --recover-run "$run_id" --confirm-stopped
```

Restart the supervisor after recovery. Keep a verified archive even if CMS
recovery failed. Use the existing CLI restore plan and apply only to fresh,
isolated resources as described below.

### SQLite and private S3

On Compose, stop the API, dispatcher, builder (if configured) and any other
writers. Leave private SILO available and run the backup from the source
project. The one-shot container publishes no additional ports.

```bash
backup_root="$HOME/lace-private-backups"
install -d -m 0700 "$backup_root"
docker compose up -d --wait minio
docker compose run --rm --no-deps -T --workdir /data \
  --volume "$backup_root:/backup" api \
  node /opt/lace/workspace/packages/cli/dist/bin.js backup create \
  --target node --output /backup/cms-snapshot --quiesced
```

In a separate Compose project, configure a fresh SILO volume and set
`LACE_MINIO_BUCKET` to a bucket name different from the source. Leave the target's SQLite path and all journals absent.
Keep API, dispatcher and builder offline. Run the read-only plan and use its
confirmation fingerprint for apply.

```bash
backup_root="$HOME/lace-private-backups"
docker compose up -d --wait minio
docker compose run --rm --no-deps -T minio-init
docker compose run --rm --no-deps -T --workdir /data \
  --volume "$backup_root:/backup:ro" api \
  node /opt/lace/workspace/packages/cli/dist/bin.js backup restore \
  /backup/cms-snapshot --target node

# Enter the confirmation fingerprint shown by the plan.
read -r fingerprint
docker compose run --rm --no-deps -T --workdir /data \
  --volume "$backup_root:/backup:ro" api \
  node /opt/lace/workspace/packages/cli/dist/bin.js backup restore \
  /backup/cms-snapshot --target node --apply --confirm-target "$fingerprint"
```

For native Node, run the same verbs with `--target node` and host archive
paths using the matching CLI and the stopped installation's
`LACE_DATABASE_PATH` and private `LACE_MINIO_*` settings. To replace a storage
server while keeping its volume, follow the separate storage-image procedure.
[Backup CLI settings](../reference/cli-environment/#backup-and-restore) ·
[Switch the object storage image](../deployment/node/#switch-the-object-storage-image)

### Cloudflare D1 and R2

Before capture, block writes through every Worker ingress and service binding,
pause scheduled and independent writers, and wait for propagation and in-flight
work, including `waitUntil`, to finish. Use private operator files with the
matching standalone top-level `DB` and `MEDIA` bindings, the selected D1 API
token and separate bucket-scoped R2 credentials. Prepare a different empty D1
database and R2 bucket for recovery. Keep their Worker undeployed or
disconnected before applying the restore.
[Backup CLI settings](../reference/cli-environment/#backup-and-restore) ·
[Cron Trigger updates](https://developers.cloudflare.com/workers/configuration/cron-triggers/#update-configuration)

```bash
backup_root="$HOME/lace-private-backups"
install -d -m 0700 "$backup_root"
pnpm exec lace backup create --target cloudflare-remote \
  --operator-env .lace/.env.backup.local \
  --output "$backup_root/cloudflare-snapshot" --quiesced
pnpm exec lace backup restore "$backup_root/cloudflare-snapshot" \
  --target cloudflare-remote --operator-env .lace/.env.restore.local

# Enter the confirmation fingerprint shown by the plan.
read -r fingerprint
pnpm exec lace backup restore "$backup_root/cloudflare-snapshot" \
  --target cloudflare-remote --operator-env .lace/.env.restore.local \
  --apply --confirm-target "$fingerprint"
```

D1 export blocks database requests during export. The SQL file must fit the
provider's import file and statement limits. Use the real-account owner drill
with disposable stores before relying on the commands for Cloudflare recovery.
[Cloudflare owner drill](https://github.com/lacecms/lace/blob/main/docs/cloudflare-deployment-handoff.md#rehearse-the-backup-cli-on-disposable-d1-and-r2) ·
[D1 import and export](https://developers.cloudflare.com/d1/best-practices/import-export-data/)

### After restore

For installations with scheduled publication, set both schedule flags to
`false` **before** starting any writer or admitting old deliveries. Keep
the previous deployment disconnected. [Review pending appointments](#review-restored-appointments)
before resuming processing.

Use archives from a trusted operator. A completed capture reports
`BACKUP_CREATED`. If a capture stops before completion, preserve any partial
directory for inspection and choose a new output path. Keep restore targets
offline and under exclusive control. If restore fails after writes begin,
leave the partial stores for inspection and retry with fresh empty resources.

After `RESTORE_VERIFIED`, set up an isolated origin with replacement secrets,
disabled external hooks and a separate build output. Sign in again and check
roles, pending work, drafts, published content and downloaded original media.
Thumbnails regenerate from the originals when enabled. Issue a fresh build
token and rebuild Astro for sites, then check the served routes and media
before cutover. CMS-only installations verify sign-in, content and media.
[Cloudflare thumbnail setup](../deployment/cloudflare/#enable-media-thumbnails)

## Upgrade and roll back

Upgrade a fully migrated and synchronized **1.2.1** installation from template **0.55.0** to **1.2.2** on template **0.56.0**. Some distributed Cloudflare guides name 1.2.0 as the starting point. Install 1.2.1 first. Rehearse the upgrade and recovery on a private copy with verified backups. Installations on RC5 first follow the [published upgrade to 1.0.0](https://github.com/lacecms/lace/blob/v1.0.0/docs/compatibility.md#upgrading-from-rc5). Installations on 1.0.0 follow the [published upgrade to 1.1.0](https://github.com/lacecms/lace/blob/v1.1.0/docs/compatibility.md#upgrading-from-100) and then the [1.1.0 to 1.2.0 upgrade procedure](https://github.com/lacecms/lace/blob/ed655a811f56426512618807d2107b6c8cc363a5/apps/docs/src/content/docs/en/latest/operations/index.md#upgrade-and-roll-back). From 1.2.0, follow the [published upgrade to 1.2.1](https://github.com/lacecms/lace/blob/v1.2.1/docs/compatibility.md#upgrading-from-120) first.

1. **Back up and verify an isolated restore with 1.2.1** before changing packages or migrating. Keep the release, last served site output, configuration, source, package locks, deployment settings, database and original media from the same recovery point.
   - **Docker/VPS:** Follow the [1.2.1 SQLite and object storage backup procedure](https://github.com/lacecms/lace/blob/v1.2.1/packages/create-lace/templates/docs/lace-operations.md#coordinated-sqlite-and-object-storage-backup). Verify the restore with a separate Compose project, database, bucket, origin and build output.
   - **Cloudflare:** Follow the [1.2.1 D1 and R2 backup procedure](https://github.com/lacecms/lace/blob/v1.2.1/packages/create-lace/templates/docs/lace-operations.md#local-d1r2-snapshot-and-remote-owner-procedure). For a deployed Worker, use the remote owner procedure and verify the restore with a separate empty D1 database and R2 bucket. Use the Wrangler persistence snapshot for local development.
2. **Update managed project files.** Generate a pristine project with the target `create-lace` release in a separate directory, using the same project name, site mode and `--cloudflare` choice. From your project, review the plan, then apply it:

   ```sh
   mkdir -p /work/upgrade-target && cd /work/upgrade-target
   pnpm dlx create-lace@1.2.2 create my-site --starter
   cd /work/my-site
   pnpm dlx @lacecms/cli@1.2.2 upgrade --template /work/upgrade-target/my-site
   pnpm dlx @lacecms/cli@1.2.2 upgrade --template /work/upgrade-target/my-site --apply
   ```

   Replace the paths and the site-mode flag with your own.

   The plan is read-only. Files you edited conflict instead of being overwritten; apply then changes nothing and writes proposed files and diffs under `.lace/conflicts/` for you to merge. `lace.config.ts`, the site, README and environment files are never changed. `lace upgrade` does not install packages, migrate databases or contact services.

3. **Update packages and images together.** Install the reviewed CMS dependencies and set `LACE_API_IMAGE` and `LACE_BUILDER_IMAGE` (Compose) to the matching images. If you run Compose with a site, drain the dispatcher and keep builds stopped while adopting the new builder services. Reconcile local overrides for `builder`, `publication-executor` and `preview-executor`, pin the same builder image across them and preserve the existing Compose project and volumes. Update installed block components with `lace add block` as described in [Connect an Astro site](../astro-integration/#update-installed-components).
4. **Migrate the database explicitly.** Compose: stop `api` and `dispatcher`, then run `pnpm db:migrate`. Local Cloudflare: `pnpm cf:db:migrate`. Remote Cloudflare: `pnpm exec lace db migrate --target cloudflare-remote --operator-env .lace/cloudflare-operator.env`. For the published 1.2.2 patch, use the ledger to confirm that `0007_publication_groups.sql` is already present, the first run adds zero entries and a repeat adds zero entries. For builds that include `0008_entry_trash.sql`, follow [Enable entry Trash](#enable-entry-trash) before migrating. Local `cf:*` commands target local D1.
5. **Synchronize configuration** with `pnpm content:sync` or the selected Cloudflare target.
6. **Restart or redeploy and rebuild.** Deploy the Worker or start the Compose CMS with `docker compose up -d --wait web`. For a Compose site, start the matching `builder`, `publication-executor` and `preview-executor` before resuming the dispatcher. Verify the CMS version, sign-in and media. Update the site's Lace packages and rebuild.

For an existing Worker, retain the publication queue and its producer and consumer settings in your own `worker/wrangler.jsonc` before deploying. Preserve existing bindings. Administrative backups are opt-in.

Preserve the existing proxy and storage configuration, including D1 and R2 bindings. Verify the original draft and published values, gallery, sign-in and role, then compare original media bytes. Thumbnails for existing images are generated on request. Cloudflare operators can enable the optional [Images binding](../deployment/cloudflare/#enable-media-thumbnails) in their `worker/wrangler.jsonc` and redeploy. Deploy the CMS before updating the site's SDK and Astro adapter together, then rebuild and verify the served site.

Rollback means restoring the backed-up packages, images, configuration, source, database and media together. `lace upgrade --rollback` restores only the managed project files of the latest upgrade; it does not undo database migrations, uploaded media or content. Migrations are forward-only and a newer engine may store shapes an older one cannot read, so a package-only downgrade is not supported. Builder and Pages caches are disposable and never part of a backup.

Custom code that reads the REST build export directly must follow its pagination and accept build-export format 2; sites using the SDK need the matching SDK version.

### Enable scheduled publication

Use a build containing `0009_publication_schedules.sql` and its matching
executor. Both settings default to off. Use the exact strings `true` and
`false`. Invalid values fail configuration validation.

1. Drain API writes, dispatchers, cron, consumers and active builds. Take a
   coordinated database and media backup and verify a restore. Apply the
   forward migrations after [entry Trash](#enable-entry-trash). Confirm 0009
   appears once in the ledger and a repeat adds nothing. It creates no work.
   Synchronize configuration and deploy matching versions
   of the API, Admin and dispatcher or Worker consumer with both flags off.
   Open **Library → Schedule** and confirm the screen loads. Check that the
   session API reports `intakeEnabled: false`.
2. Check [Node dispatcher ownership](../deployment/node/#run-scheduled-publication)
   or [Worker delivery](../deployment/cloudflare/#run-scheduled-publication).
   After a restore, review pending work first. Enable only
   `LACE_SCHEDULE_PROCESSING_ENABLED=true`. Restart or redeploy. Verify catch-up
   and build dispatch on a staging installation with known due work.
3. Set `LACE_SCHEDULE_INTAKE_ENABLED=true` and restart or redeploy again.
   Check `intakeEnabled` with a signed-in
   [schedule GET](../reference/api/#publication-schedules). On staging, schedule
   a test update, close the editor and verify the revision in **Results**,
   its build and the resulting site. A true flag alone cannot prove delivery.

Close intake alone to drain existing work. Pausing processing also closes
intake. Drain older instances before relying on either pause.

Correlate `publication-schedule` events by `scheduleId`. `overdueMs` measures
delay from the requested time. `attempts` and `retries` count durable claims
and repeat claims. `nextRetryAt` is a UTC millisecond deadline. Delivery retries
are separate. Check `outcome`, any safe `reason` and the published
`targetVersion`. For `summary_unavailable`, reload current state before
acting. Keep draft values, credentials, command keys, payloads and raw errors
out of logs. Publication can succeed before deployment.

### Review restored appointments

Keep both settings off and older writers disconnected. Sign in to the
restored Admin and open [Library → Schedule](../editing-content/#check-the-whole-sites-schedule).
Check **Scheduled** through the last page, including overdue entries. Compare
**Results** with any releases that completed after the backup point.
For each appointment, open the editor and check the draft, scheduler's
current permission, public content and build status. A publisher can choose
**Cancel schedule** and confirm while intake is paused. Refresh both views
to confirm what remains before starting processing.

For a closer look at leases and retries, run this read-only query privately on
the restored SQLite or D1 database.
Times are UTC milliseconds. A due row may still be leased or waiting to retry.

```sql
SELECT s.entry_id, s.schedule_id, s.scheduler_id, s.requested_at,
       s.process_at, s.notify_at, s.attempts, s.lease_until
FROM entry_publication_schedules AS s
JOIN content_entries AS e ON e.id = s.entry_id
WHERE s.state = 'pending' AND e.deleted_at IS NULL
ORDER BY s.requested_at, s.schedule_id;
```

Publishers can also use the [session API](../reference/api/#publication-schedules)
to read and cancel the observed version. Leave leases and receipts untouched.
Start processing with intake closed. Verify that only retained eligible work
runs, check its build and then reopen intake.

For rollback close intake, pause processing and drain all writers. Managed
backup waits for dispatcher shutdown and Worker permits through deferred
writes. Forced termination or uncertain settlement prevents safe capture.
Wait for active claims to settle and reconcile uncertain writes against
committed receipts, public versions and Builds. Prefer forward repair.
If necessary, restore the verified pre-change database, original media,
matching binaries and configuration together while paused. Review pending
work again and rebuild before resuming service. Preserve the migration
ledger. Never run older binaries against the advanced database.

### Enable entry Trash

Trash requires a build that includes `0008_entry_trash.sql`. The published
1.2.2 patch stops at 0007. Follow this procedure for the newer artifacts.
Check that [API clients](../reference/api/#entry-trash) accept `content:purge`
and treat a successful entry DELETE as a reversible move.

1. Block new writes and job submissions. Finish open work, stop consumers
   and scheduled writers, then take a coordinated backup and verify a restore.
2. Run the migration command for your target above. A ledger through 0007
   gains 0008 once. A repeat adds nothing. Existing entries stay active,
   with the same revisions. Earlier permanent deletions cannot be recovered.
3. Deploy matching API, Admin, consumers and maintenance together. Check the
   [Node dispatcher](../deployment/node/#run-trash-maintenance) or
   [Worker trigger](../deployment/cloudflare/#schedule-trash-maintenance).
   Before reopening writes, verify an administrator session, previous draft
   and publication counts, media access and the initially empty Trash.

Prefer a forward fix once Trash is active. An older binary can expose retained
drafts. Never down-migrate a live database. For rollback, block admissions,
drain or reconcile open jobs including groups with
`SELECT count(*) FROM entry_trash_groups WHERE closed_at IS NULL`, then stop
all writers. Restore the verified pre-activation database, media, configuration
and matching deployment together. Reconcile later writes and rebuild and
check the public site before reopening access.

### Adopt entry reference fields

Apply the forward database migrations before starting the matching runtime.
Migration `0006_entry_reference_purpose.sql` preserves existing URL links.
An existing site can upgrade with its current models. To adopt references,
deploy matching engine, admin, CLI, SDK, render and Astro packages and any
site-owned block updates together. Advance the affected model or block
versions, then check and apply configuration sync. Verify a published target
resolves in a site build and, where enabled, in a protected preview.

For rollback, stop the writers and restore the pre-upgrade SQLite backup
or D1 export with its corresponding configuration, package lockfiles,
API and builder artifacts, Worker or Compose deployment, and site source.
Restore the matching media backup if media changed. An older writer cannot
maintain typed references on the upgraded database. Check the restored
installation with its matching artifacts in isolation before reopening it
to writes and rebuilding the public site.

### Password reset links during the upgrade

Upgrade all API instances that handle account changes. No separate migration
or global reset-link purge is required for this fix. After the upgrade, a
password change or account disable invalidates outstanding reset links,
including first-password links. Re-enabling an account also clears any links
left by an older version while that account was disabled.

The previous version did not record enough information to identify all
outstanding links affected by password changes or suspensions that already
ended. An indistinguishable link may still work until its original expiry,
which is at most one hour after issuance. For a known affected enabled
account, use **Users → Send password reset** to supersede the old link
immediately. If the account is still disabled, enable it only when appropriate
and issue a new link. Without email delivery, copy the new link and share it
privately. A binary rollback does not restore deleted links, but it does
remove the protection for subsequent account changes.

## Recover first-administrator setup after an upgrade

If setup is incomplete, stop all older API instances or take older Worker
versions out of rotation and let in-flight setup requests finish before
reopening setup on the upgraded version.

After an interruption, retry with the still-valid original token and the same
email address. If an earlier version already created the administrator, use
the account's established password. A replacement token works for an empty
installation. If the original claim cannot be verified or several accounts
may be involved, keep setup in maintenance while you review ownership
privately or restore a verified pre-setup backup.

If setup is complete, review the recorded setup owner and administrator
roster privately against your access records. Use the existing account
recovery and session controls for confirmed unauthorized accounts.

## Rotate credentials

- **Build token:** create a replacement in Settings, update the server-side site or builder settings, verify a fresh build, then revoke the old token. After a compromise, revoke immediately and accept temporary build downtime.
- **Authentication secret:** replace `LACE_AUTH_SECRET` while writes and dispatch are stopped, recreate the API or redeploy the Worker and expect every user to sign in again.
- **Builder secret and Node storage credentials:** change both sides together (API and dispatcher, and the builder or storage), recreate the affected services and verify that old credentials are refused and new ones work.
- **Deploy hook and Pages token:** replace the provider hook and the Worker secret together and revoke the old hook; rotate the Pages read-only token separately and verify tracking with the replacement.

Review user sessions after an account compromise. If setup is complete, do not try to bootstrap a second first administrator; use account recovery or your tested restore plan. For a revision conflict in Admin, keep the local copy before reloading the server draft; for an invalid configuration, fix the reported field rather than deleting data to force a sync.

## Enable optional features

MCP is disabled by default. [Connect an AI assistant](mcp/) explains enabling it after migrations, proxy routing, client setup, separately consented publication and revocation. The optional interactive API reference at `/api/docs` is described in the [API documentation](../reference/api/).

For protected draft preview, use the [Node setup](../deployment/node/#prepare-protected-draft-preview)
or [Cloudflare setup](../deployment/cloudflare/#prepare-protected-draft-preview).
Doctor reports safe local preview prerequisites under `preview` in both setup
stages. An unconfigured or incomplete optional preview check is skipped and
does not change the normal exit status. For Compose it reads the selected
mount and site directory. For Cloudflare it checks the selected Wrangler
file and the Git-root-relative site in the local checkout. Doctor never
evaluates Astro configuration or downloads deployed secrets. The deployed
configuration and a successful authorized build verify readiness.

Existing installations can apply the forward migrations with preview settings
unset. To withdraw preview while retaining current published content, close
its ingress, stop any preview run and revoke the dedicated credentials and
linked Lace sessions as described in the deployment guides. Leave the additive
preview tables in place. For an engine downgrade, follow the coordinated
backup and restore procedure above.

### Draft preview limits

One preview can build at a time. The 15-minute overall deadline includes capture
and waiting for the runner. Execution and upload share up to 10 minutes within
that deadline. A ready preview expires after 24 hours.

Lace captures up to three pages of published context, with up to 100 entries
and records per page, plus globals on the first page. Capture supports up to
128 models, 8 MiB of stored input and 2,000 media dependencies. The runner
stages originals up to 10 MiB each and 100 MiB in total. Each output package
contains one target HTML page and its resources, with limits of 2,000 files,
32 MiB per file, 100 MiB total and 1 MiB for the manifest.

The runner sends each artifact file in a separate request. The gateway checks
current authorization before serving each page or asset, including conditional,
range and HEAD requests. Site code, dependency installation and Astro's
route enumeration and compilation affect build duration. On Cloudflare,
budget for Actions runner time and Workers, D1 and R2 usage. A successful
preview creation in the local starter test used 49 D1 statements with two
published pages. Capturing more context pages adds reads. Check your
site's workload and your account's available capacity before enabling preview.

## Reference

- [CLI and environment](../reference/cli-environment/): `lace upgrade`, `lace db migrate`, `lace content sync`, `lace doctor` and every setting.
- [API documentation](../reference/api/): the build export format and health and build endpoints.
