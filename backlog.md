# Lace backlog

Unscheduled proposals and deferrals live here. The [active roadmap](docs/extensibility-roadmap.md)
tracks selected work. Completed work is indexed in the [documentation archive](docs/README.md#docsarchive)
and [OpenSpec change archive](openspec/changes/archive/). Selecting an item for
the roadmap requires a just-in-time OpenSpec proposal and an explicit apply request.

## Architecture and operations

- **Audit deferrals (2026-11-14, outside the extensibility roadmap):**
  compacting idempotency `response_json` (only rows near the 2 MB D1 limit);
  keeping `site_builds.published_snapshot_id` after the next publication
  instead of `SET NULL`; ETag, `Cache-Control` and CORS on public reads (when
  SSR, preview or mobile clients arrive); one public endpoint family per
  content kind; a generated admin API client. Postgres, JSON field storage,
  revision history, locales, multiple sites and model-key cascades need an
  ADR first (extensibility roadmap §5).

## Content and editing

- **Optional slugs on route-less records (deferred 2026-11-11):**
  `route-less-collections` ships collections without `route` whose entries
  carry no slug. A record lookup key, if a site ever needs one, is a compatible
  relaxation with an optional slug, per-model uniqueness among published
  records on Node and D1, and a `bySlug`-style record lookup.

- **Rich-text internal links (deferred from CE10):** stable navigation
  destinations inside rich text still need a separate scope and planning.

- **CE12 Bounded revision history (C1):** a small number of retained
  published versions with restore. Requires changing the MVP exclusion of
  revision history.

- **Uploaded video (deferred):** the
  [superseded upload and delivery draft](openspec/superseded/2026-11-01-video-a-media-upload-delivery-superseded/SUPERSEDED.md)
  remains historical planning input. No tasks were applied or delta specs
  synchronized. Replan against accepted specs before selecting this work.
  Start by evaluating short H.264 MP4 clips with native `<video>` in the shared
  player. Workers can stream known-length uploads to private R2 and read byte
  ranges, with SILO as the Node equivalent. Measure CPU on a deployed Worker
  before choosing the upload cap and verify seeking on iPhone Safari. Stream
  SHA-256 over the stored bytes for existing import reuse, and integrate range
  delivery with the current publication gate, ETag and cache behavior.

- **Word/Google Docs paste cleanup (deferred from CE8/B1):** normalize source
  markup into supported rich text, preserve meaningful text/lists/links and
  remove unsupported styling and unsafe attributes. Define loss handling and
  test representative clipboard samples. Document-file import, tables and
  image import are separate scope decisions, not implied by this item.
- **General conditional forms (deferred from CE9/B2):** design visibility
  together with conditional validation, dependencies/cycles, hidden-value
  retention and public delivery. Cover groups, per-item list scope, defaults,
  server enforcement and reachable validation errors. Honor the bounded scalar
  block-settings exception in the [content and editor roadmap](docs/archive/content-editor-roadmap.md).

- **Preview extensions (deferred from PV1):** live editing and guest preview links
  need separate proposals. See the [draft preview decision](docs/adr/0033-protected-static-draft-preview.md).

- **Other candidates (unordered):** scheduled publication, bulk list actions beyond
  collection publication, media folders, trash for deleted entries, and content
  localization. Decide localization scope before planning changes to snapshots or routes.
