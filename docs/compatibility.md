# Compatibility baseline

Lace 1.2.2 supports a direct upgrade from fully migrated and synchronized
1.2.1 (ownership template 0.55.0). Earlier installations can follow the
[1.2.0](#upgrading-from-120), [1.1.0](#upgrading-from-110), [1.0.0](#upgrading-from-100)
or [RC5](#upgrading-from-rc5) procedure to reach the patch origin.

The [historical baseline and dependency audit](https://github.com/lacecms/lace/blob/v1.0.0/docs/compatibility.md)
record the initial tool selection, disposable smoke test and dependency engine metadata.

## Supported runtime ranges

These ranges describe supported environments. The tested versions are listed below.

| Boundary | Supported range | Notes |
| --- | --- | --- |
| Node.js | 24.x LTS, starting at 24.12.0 | Node runs the VPS API, builder, CLI, and local tooling. |
| pnpm | 12 or later | The project declares a minimum; CI selects a concrete version. |
| SQLite | 3.35 or later | Node uses `better-sqlite3`; Cloudflare D1 is verified separately. |
| Wrangler | 4.x | Cloudflare development and deployment tooling. |
| Browsers | Current and immediately previous stable Chrome, Edge, Firefox, and Safari | Applies to the Admin SPA. |

## CI tooling

The [workspace setup action](../.github/actions/setup-workspace/action.yml)
selects the pinned Node and pnpm versions, caches the pnpm store and checks the
frozen install. The [CI workflow](../.github/workflows/ci.yml) defines the
quality checks and generated-project journeys.

The source boundary checker runs through `pnpm lint` and enforces the
[workspace architecture](architecture/workspace.md).

## Release line

Stable artifacts use npm `latest`; prereleases use `next`. One release
definition (`release/alpha.json`) pins the package, generator and API/builder
image version together with the generator's ownership template version;
mixing artifacts from different versions is unsupported.

| Release | Template | Status |
| --- | --- | --- |
| `1.2.2` | `0.56.0` | [Published 2026-12-04](../release/published-1.2.2.json) · [Qualification](#122-publication-and-qualification) |
| `1.2.1` | `0.55.0` | [Published 2026-11-30](../release/published-1.2.1.json) |
| `1.2.0` | `0.54.0` | [Published 2026-11-29](#120-publication-and-qualification) |
| `1.1.0` | `0.53.0` | Published direct upgrade origin for 1.2.0 |
| `1.0.0` | `0.52.0` | Published direct upgrade origin for 1.1.0 |
| `0.1.0-rc5` | `0.50.0` | Published direct upgrade origin for 1.0.0 |
| `0.1.0-rc4` | `0.49.0` | Published release |
| `0.1.0-rc3` | `0.48.0` | Published release |
| `0.1.0-rc2` | `0.47.0` | Historical release |

After GitHub finalization, record publication in `release/published-<version>.json`.
The release definition keeps the published version selected until the next
candidate is chosen. In that selection change, append the previous version to
`publishedVersions` and advance the selected version together. The release
validator rejects a selected version already in `publishedVersions`.

### 1.2.2 publication and qualification

The [v1.2.2 receipt](https://github.com/lacecms/lace/releases/download/v1.2.2/acceptance.json)
covers 32 local journeys, both populated upgrades and restores, and two-platform
image smoke checks. The [release guide](alpha-release.md) identifies the artifacts.
The [maintenance review](../openspec/changes/archive/2026-12-13-harden-release-checks-and-reconcile-1-2-2/design.md#d3-separate-publication-facts-from-qualification)
mentions a Worker deployment. Its exact revision and scope are unverified here.
On [2026-12-12](verification.md#owner-confirmed-status--2026-12-12) the owner
confirmed bulk publication and imported galleries. Backup and isolated restore
on both platforms, real-project preview, email and entry references remain pending.
The owner excluded the VPS patch rehearsal from the manual plan. This leaves
automated coverage intact and establishes no VPS upgrade pass or release approval.

### 1.2.0 publication and qualification

GitHub published `v1.2.0` on 2026-11-29 from artifact source
`a55d9ebc5bed229771dc19328f5651e3db83ef5d`. The inventory SHA-256 is
`d49ed338446a328e477991441b599339a87a31c70e8665f705da30b2fbe48c0e`.
The release record contains all sixteen npm integrities, the generator archive
SHA-256 and the API and builder index and platform digests.
[Versioned record](../release/published-1.2.0.json) ·
[GitHub release](https://github.com/lacecms/lace/releases/tag/v1.2.0) ·
[Inventory](https://github.com/lacecms/lace/releases/download/v1.2.0/inventory.json) ·
[npm verification](https://github.com/lacecms/lace/releases/download/v1.2.0/publication-npm.json) ·
[GHCR verification](https://github.com/lacecms/lace/releases/download/v1.2.0/publication-images.json).

The acceptance harness ran from `7b740626d7a36450db709f3ebc61cd10d492afc1`
against the saved artifacts on `linux/arm64`. It passed 32 journeys and
verified populated 1.1.0 upgrades and isolated restores on Node/SQLite/SILO
and Worker/local D1/R2. Both upgrades applied 0007 once and applied zero
migrations on repeat. API and builder smoke checks passed on `linux/amd64`
and `linux/arm64`. [Acceptance receipt](https://github.com/lacecms/lace/releases/download/v1.2.0/acceptance.json).

| Owner-operated environment | 1.2.0 deployment | 1.2.0 coordinated restore |
| --- | --- | --- |
| Real VPS with SQLite and S3 | Unverified | Unverified |
| Remote Cloudflare with D1 and R2 | Unverified | Unverified |

The release evidence covers local acceptance. The owner verification record
contains an attestation for `0.1.0-alpha.4`; the 1.2.0 preparation handoff
lists the real-environment checks as pending.
[Owner verification](verification.md#owner-checks-on-real-infrastructure) ·
[Dated preparation handoff](../openspec/changes/archive/2026-11-30-prepare-cms-1-2-0/tasks.md#prepared-artifact-set).

## Minimum requirements and tested versions

Engine declarations state minimums only. The repository root, the generated CMS
`package.json` and every public Lace package declare Node `>=24.12.0`; the root
and generated CMS also declare pnpm `>=12`. Release validation
(`scripts/release-model.mjs`) rejects any other declaration, including the
former `<25`/`<13` upper bounds. Doctor evaluates the consumer project's own
declaration, so a project that keeps an explicit upper bound is still held to it.

A version that satisfies a minimum is **eligible**, not tested. Reproducibility
versions and dependency locks are separate from the minimums:

| Pin | Value | Where |
| --- | --- | --- |
| Tested Node | `24.12.0` | CI workflows and the recorded baseline |
| Image Node | `24.22.3` | Local development and API/builder image stages; image smoke verification is separate |
| Preparation Node | major `24` or later | `release:prepare` gate (`scripts/release.mjs`); eligible, not tested |
| Tested pnpm | `12.21.0` | Verified on 2026-11-22 for the RC6 artifact set |
| Root package-manager metadata | `pnpm@12.21.0` | Required by Turborepo and selected by Corepack; Corepack selects this version; set `npm_config_manage_package_manager_versions=false` when using a different installed pnpm |
| Generated project package manager | `engines.pnpm` `>=12` only | No `packageManager` or `devEngines.packageManager`: Corepack bundled with Node 24.12.0 rejects a range there, so the generated project uses whichever eligible pnpm is installed or activated; release validation rejects a range in either field |
| Preparation pnpm | `12` or later | Release preparation gate; eligible versions require a frozen install |
| Image pnpm | `12.21.0` for the current candidate | API build and builder image use the exact workspace pin |
| Acceptance pnpm | `12.21.0` for the current candidate | The harness selects the workspace pin for installs and commands in disposable consumers |
| Dependencies | exact versions | `pnpm-lock.yaml` and the workspace catalog |

On 2026-11-22, Node `24.12.0` and pnpm `12.21.0` passed a clean frozen install and native SQLite query on macOS arm64. The packed starter and local Worker passed. Both API and builder images passed smoke checks on `linux/amd64` and `linux/arm64` with Node `24.22.3`. Full exact-artifact acceptance passed on `linux/arm64` for revision `0f8f8be0`. The saved inventory and acceptance receipt are in `.release-artifacts/ex7a-0f8f8be0/`. See the [EX7A verification record](../openspec/changes/archive/2026-11-22-ex07a-upgrade-pnpm-toolchain/verification.md) for the hashes and dependency review.

A newer Node or pnpm major enters the tested matrix only after a recorded check
on that exact version: frozen install of the workspace and a packed generated
consumer, native `better-sqlite3` loading, CLI generation and `lace doctor`,
`pnpm build` of a generated site, and the relevant runtime smoke (Node API
readiness; local Worker bundle and `cf:dev` for Cloudflare). Record the exact
version, platform, date and passing scope here. Adding a tested major does not
change the minimums or the pins above, and it is never real-account
verification.

## Baseline refresh policy

Refreshes must resolve current stable releases from their upstream channels, run the
disposable smoke check on the selected Node LTS, update the catalog and lockfile
together, and record the new selection date. Framework major upgrades require
test and migration review, as required by the architecture dependency policy.

## Public contract evolution

The public delivery contract (`/api/v1/public/*` responses and the build
export) evolves under one policy.

- **Compatible (no version change):** adding an optional key, or a key older
  consumers may ignore, to a public response, a public entry, block, global,
  media item or the build export. `@lacecms/sdk` parses responses with
  tolerant schemas that ignore and remove unknown keys, so a site build keeps
  working against a newer API of the same line.
- **Breaking:** removing a key, changing its type, or changing the meaning of
  a value consumers rely on. Such a change requires a new build-export
  `formatVersion` (for the export) or `/api/v2` (for REST responses).
- **Version pairing:** within one major line, the API must be the same or a
  newer minor than the site's `@lacecms/sdk`. A newer SDK may rely on keys an
  older API does not send.
- **Custom SDK clients:** `LaceClient` retains its 1.0.0 member set. The
  `createLaceClient()` factory also exposes the typed build-thumbnail read.
- **Strict by design:** rich-text grammar, block `schemaVersion` matching and
  block data validation do not tolerate unknown values; they are safety and
  rendering contracts. Upgrading block definitions or the rich-text format
  still requires matching site packages.
- **Server output stays strict:** the API validates every public response
  with strict schemas, and the generated OpenAPI document describes them with
  `additionalProperties: false`. External clients generated from that
  document should nevertheless ignore unknown properties, because later
  releases of the same line may add them.
- **Error codes stay open:** `LaceHttpError.code` is typed
  `LaceErrorCode | (string & {})`, so an error code introduced by a newer API
  is reported instead of failing as a contract violation. Code that assigns
  `code` to a `LaceErrorCode` variable must narrow it first.

The build export carries `formatVersion` (currently `2`, with internal-link
manifests). The SDK declares the highest format it supports and rejects a
newer export with `LaceUnsupportedExportFormatError`; the published-site
loader reports it as `invalid_export` with advice to upgrade `@lacecms/sdk`.

### Build-export paging

The paging contract consumers follow (page shapes, cursors, version conflicts
and restarts, ETags) is public: see
[Consume exports safely](../apps/docs/src/content/docs/en/latest/reference/api.md#consume-exports-safely).
The page byte budget (4,000,000 stored bytes) is sized for the Workers Free
plan's 128 MB memory and 50 D1 queries per invocation; staying within its
10 ms CPU limit is best effort, because one maximal entry can exceed it on
its own page.

## Deploy the isolated Compose builder

Pause the dispatcher and let the current build finish. Stop the builder
services while applying the managed-template plan and reconciling operator
overrides for `builder`, `publication-executor` and `preview-executor`.
Pin the matching builder image across the three services. Review the resolved
model privately. Keep the existing Compose project and its `static-output`
and `builder-cache` volumes. Nginx can continue serving the current release.

Start the matched builder services and then resume the dispatcher. Verify the
current release, publish one new version and, if enabled, create a private
preview. If an executor is unavailable or rollback is required, keep builds
offline while restoring a matched configuration and verifying public serving.
The older single-container builder gives site code access to the checkout and
release volume. Keep that builder stopped during recovery.

## Upgrading from 1.2.1

The Cloudflare guide shipped in 1.2.2 incorrectly starts at 1.2.0.
[Install 1.2.1 first](#upgrading-from-120). Back up and rehearse a
coordinated restore with the installed 1.2.1 tools.
Adopt template 0.56.0 and matching 1.2.2 packages and images. Keep the existing
Worker queue, D1, R2 and optional Images bindings. A fully migrated ledger
already contains 0007. Run explicit migration twice and expect zero additions
both times. For Compose with a site, follow the
[isolated builder cutover](#deploy-the-isolated-compose-builder) before resuming
builds. Verify configuration and original media, deploy the CMS, then update
the site packages and rebuild. If cutover fails, restore the matching 1.2.1
deployment and data in isolation, keeping the older builder offline.
[Operator procedure](../apps/docs/src/content/docs/en/latest/operations/index.md#upgrade-and-roll-back).

## Upgrading from 1.2.0

Back up and rehearse a coordinated restore with the installed 1.2.0 tools.
Adopt template 0.55.0 and matching 1.2.1 CMS packages and images. A fully
migrated SQLite or D1 ledger already contains 0007. Run explicit migration
twice and expect zero additions both times. Follow the
[published 1.2.1 operator procedure](https://github.com/lacecms/lace/blob/v1.2.1/apps/docs/src/content/docs/en/latest/operations/index.md#upgrade-and-roll-back)
before proceeding to 1.2.2.

## Upgrading from 1.1.0

Back up the 1.1.0 database, private media, configuration, project files and served output together. Adopt template `0.54.0` and the matching packages and images. Apply `0007_publication_groups.sql` once on SQLite or D1. A second migration adds zero entries. For Cloudflare, provision the publication queue and copy the producer and consumer settings into the operator-owned Wrangler file. Deploy the CMS before updating the site's SDK and Astro adapter. Rebuild and verify the site. On failure, restore the coordinated 1.1.0 backup and matching runtime. [1.1.0 backup and upgrade procedure](https://github.com/lacecms/lace/blob/ed655a811f56426512618807d2107b6c8cc363a5/apps/docs/src/content/docs/en/latest/operations/index.md#upgrade-and-roll-back).

## Upgrading from 1.0.0

Use the [published 1.1.0 procedure](https://github.com/lacecms/lace/blob/v1.1.0/docs/compatibility.md#upgrading-from-100) before proceeding to 1.2.0.

## Upgrading from RC5

Follow the [published RC5-to-1.0.0 procedure](https://github.com/lacecms/lace/blob/v1.0.0/docs/compatibility.md#upgrading-from-rc5)
before proceeding to 1.1.0.
