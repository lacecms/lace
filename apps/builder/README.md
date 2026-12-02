# Fixed-command VPS builder

Build the image from the repository root:

```sh
docker build -f apps/builder/Dockerfile -t lace-builder:local .
```

Use the matching Compose definitions to start the three image roles. `builder`
stages inputs from the read-only `/source` mount and writes validated static
releases to `/output`. `publication-executor` owns the existing `builder-cache`
volume and connects to the published export API. `preview-executor` uses its
own job volume and registry network. The coordinator talks to each executor
over a Unix socket on its private job volume. The executors run install and
Astro as an unprivileged user in separate containers with read-only system
filesystems. Each executor clears its work and temporary files between jobs.
The executor supervisor
fences every descendant before returning a result. A recorded job blocks new
execution until the coordinator confirms its executor is idle.

Select the Astro project through deployment-only `LACE_BUILD_SITE_DIR`
(default `site`) and `LACE_BUILD_OUTPUT_DIR` (default `dist`). Repository
Compose selects `apps/site`. Standalone installations select `.` and require
a root `package.json`, `pnpm-lock.yaml` and direct Astro dependency. A
selected workspace package also needs the root `pnpm-workspace.yaml` and
the installation lockfile. Compose resolves `LACE_BUILD_SOURCE_ROOT` to an
existing, readable host directory.

The publication executor runs `pnpm install --frozen-lockfile` and then
`pnpm --dir <site> exec astro build --outDir <output>`. The input copy
excludes operator environment files, TLS material, Wrangler state, CMS data,
Git, dependencies and old build output. Secret-free `.dev.vars.example`
files are retained. The coordinator rejects escaping or linked paths and
incomplete output. Workspace dependencies must be consumable by the direct
Astro command. The reference Astro configuration bundles workspace sources.

For an existing root Astro site with CMS in `cms/`, use host source `..`, site `.` and output `dist`; for a workspace with `web/`, use host source `..`, site `web` and output `dist`. External source needs the user-owned published-export SDK/version integration. See the generated operations guide's Selecting the build site section. Use compatible Step 29A or later artifacts; published alpha images do not acquire these settings retroactively.

Provide `LACE_BUILDER_SECRET` (at least 32 characters, shared only with the API),
`LACE_API_BASE_URL` (trailing slash), `LACE_BUILD_TOKEN` (read-only published
export token), and optionally `LACE_PUBLIC_BASE_URL`. Optional
`LACE_BUILD_SITE_URL` (absolute HTTP(S) site base URL without credentials,
query or fragment) and `LACE_SITE_INDEXING` (`on` or `off`) are passed
unchanged to the site build, where the published-site loader uses them for
canonical URLs, the sitemap and `robots.txt`; empty values are omitted and an
invalid value stops the builder at startup naming the setting. Configure the Node API
with `LACE_BUILDER_URL` and the same `LACE_BUILDER_SECRET`. The builder listens
on container port 8788; Compose connects it to the API through an internal
network without publishing that port. `/health` returns only `{"status":"ok"}`.

The API sends `POST /build` with `Authorization: Bearer <secret>` and exactly
`{"buildId":"...","targetVersion":N}`. Responses contain a fixed status, a
fixed-vocabulary log summary, and on failure one safe reason code. Build output
and environment values are never returned. Static output is under
`/output/releases/`; `/output/current` is a
relative symlink switched only after a complete version-matched build. The two
most recent successful releases are kept. If a build fails, `current` remains
unchanged. Roll back by atomically replacing `current` with a relative symlink
to the retained previous release.

## Source failures

The source copy excludes the installation-root `AGENTS.md` and
`CLAUDE.md` service documents. These
entries are skipped whether regular files or links; their targets are never
read. The same filenames inside site source are not excluded. All other
included links fail, even if their targets are inside the installation.

Authenticated failures may include `path`, an installation-relative ASCII
entry of at most 512 characters. Absolute locations, link targets, credential
paths, unsafe filenames and raw tool output are omitted. Responses are bounded
to 1024 bytes. Builds preserves the specific reason as `error`, the optional
entry as `errorPath`, and shows the build ID and a correction. Pending failures
are automatically retried; after eight failed attempts administrators can retry.

| Reason | Correction |
| --- | --- |
| `source_symlink` | Replace the included link with a regular source entry. |
| `source_unreadable` | Restore read/traverse access for the image's `node` user. |
| `source_missing` | Restore the required file or directory, such as the root lockfile. |
| `source_special_file` | Replace the FIFO/socket/device with regular source. |
| `source_invalid` | Check selected paths, manifests, Astro dependency and layout. |
| `install_failed` | Check the frozen root lockfile and dependency availability. |
| `build_failed` | Run the selected Astro build locally and correct its source/output. |
| `version_changed` | Build the latest version after publication settles. |

The application also recognizes `trigger_unavailable`, `build_timeout`, and
`invalid_build_event`; `provider_failed` is the unknown-error fallback. Neither
failure nor a queued retry changes the last successful release.

Upgrade the API, dispatcher, admin, builder image and managed Compose definitions
together. Stop dispatch and drain builds before replacing the builder roles.
Keep the Compose project name and the `static-output` and `builder-cache`
volumes. Keep builds stopped while reconciling local overrides or while an
executor is unavailable. Nginx can serve the current release throughout this
work. After restarting the matched roles, request a publication build and,
when enabled, create a private preview. Existing reason-only build
errors remain readable; path-bearing errors use JSON in the existing SQL text
column without a schema migration. Before downgrading, stop dispatch, back up
state and replace validated structured errors with their reason strings,
discarding path metadata. Do not delete history or change statuses/attempts.
