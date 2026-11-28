# Lace backlog

- **Extensibility roadmap (selected 2026-11-14):** planned in
  [`docs/extensibility-roadmap.md`](docs/extensibility-roadmap.md) from the
  unfinished RF9C–RF9F sessions and the open findings of the API, backend and
  database audit of 2026-11-14. Order: EX1 test foundation → EX2 shared write
  plans → EX3 typed outbox events → EX4 route policies and security use cases
  → EX5 model kind descriptor, with the dependencies in its §4. EX6 covers
  trusted client identity and production Compose ingress and can start
  independently. EX7 updates the pnpm toolchain after RC5 publication.
  Each session gets its own just-in-time OpenSpec change.
  Progress is tracked in the roadmap's progress log.

- **Refactoring roadmap (implemented, archived 2026-11-14):** RF1–RF8 and
  RF9A–RF9B plus four audit changes; kept in
  [`docs/archive/refactoring-roadmap.md`](docs/archive/refactoring-roadmap.md).

- **Audit deferrals (2026-11-14, outside the extensibility roadmap):**
  compacting idempotency `response_json` (only rows near the 2 MB D1 limit);
  keeping `site_builds.published_snapshot_id` after the next publication
  instead of `SET NULL`; ETag, `Cache-Control` and CORS on public reads (when
  SSR, preview or mobile clients arrive); one public endpoint family per
  content kind; a generated admin API client. Postgres, JSON field storage,
  revision history, locales, multiple sites and model-key cascades need an
  ADR first (extensibility roadmap §5).

- **Site migration roadmap (implemented, archived 2026-11-01):** SM1–SM5
  (twelve sessions) delivered and merged in lacecms/lace#63; every change is
  archived and synchronized. The roadmap moved to
  [`docs/archive/site-migration-roadmap.md`](docs/archive/site-migration-roadmap.md).

- **Per-model navigation icons (implemented, archived 2026-11-17):** model
  links in the admin sidebar support a Lucide name or one Unicode emoji,
  with the model kind's icon as the fallback. See the archived
  [model icons change](openspec/changes/archive/2026-11-17-add-admin-model-icons/).

- **Optional slugs on route-less records (deferred 2026-11-11):**
  `route-less-collections` ships collections without `route` whose entries
  carry no slug. A record lookup key, if a site ever needs one, is a compatible
  relaxation: an optional slug with per-model uniqueness among published
  records (a uniqueness store and migration on Node and D1) and a
  `bySlug`-style record lookup. Related, but separate: bulk publication for many
  small entries (see "bulk list actions" below).

- **Shared Astro video player (implemented, archived 2026-11-17):**
  `videoEmbed` and gallery video items use `LaceVideo` for provider markup and
  playback. Existing content uses the same block definitions. See the
  [archived change](openspec/changes/archive/2026-11-17-shared-astro-video-player/).

- **Alpha.8 release preparation (implemented, archived 2026-10-30):**
  `prepare-alpha-eight-release` prepared alpha.8/next with template 0.39.0,
  sixteen packages including MCP and API/builder images for both Linux
  platforms. Source/audit gates, independent saved-artifact verification and all
  22 exact-artifact journeys passed for `.release-artifacts/alpha-8-retry-1`.
  Archived at `openspec/changes/archive/2026-10-30-prepare-alpha-eight-release`;
  both capability deltas are synchronized. Publication and real deployments
  remain separate owner actions; deferred capabilities below retain their order.

- **MCP3 Claude Code and Gemini CLI setup (implemented, archived 2026-10-29):**
  `add-claude-and-gemini-mcp-guides` extends the implemented MCP2 Settings card
  with client-specific OAuth setup and sign-in examples, preserving selected
  permissions. Depends on MCP2; no provider or backend changes.
  Archived at `openspec/changes/archive/2026-10-29-add-claude-and-gemini-mcp-guides`;
  the capability delta is synchronized.

- **MCP2 MCP Settings and local activation (implemented, archived 2026-10-29):**
  `add-mcp-settings-and-local-enablement` verifies local Compose flag forwarding
  and adds an always-visible, read-only MCP configuration section to Admin
  Settings with canonical endpoint and permission-aware client setup examples.
  Follows MCP1; preserves OAuth, tool authority, and unrelated roadmap ordering.
  Archived at `openspec/changes/archive/2026-10-29-add-mcp-settings-and-local-enablement`;
  all three capability deltas are synchronized.

- **MCP1 Optional OAuth content assistant (implemented, archived 2026-10-29):**
  `add-oauth-mcp-server` adds opt-in stateless MCP in the existing Node/Worker
  deployment, Better Auth account delegation, explicit consent and revocable
  connections. REST and MCP share portable content operations and contract
  projections. Only model/list/get/create/save-draft are allowed; publication,
  unpublication and all content deletion remain forbidden. Media and broader
  administration are deferred. Provider/SDK compatibility and SQLite/D1 atomicity
  gates pass; all 26 tasks are complete and seven capabilities are synchronized.
  Archived at `openspec/changes/archive/2026-10-29-add-oauth-mcp-server`; verification
  records the pre-existing release template identity blocker separately. Other
  selections below retain their scope and ordering.

- **DOC1 Public documentation (selected):** private Astro/Starlight application,
  English latest (alpha.7), locale/version foundation, changed-input Pages
  publication from main, product README and contributor guide. Delivered through
  `add-starlight-documentation`; independent of the deferred CE sequence.

Future capabilities deferred from the completed
[content and editor roadmap](docs/archive/content-editor-roadmap.md).
Selecting an item requires a just-in-time OpenSpec proposal and explicit apply.

These items are outside the final planned wave. CE10–CE12 retain their relative
order; the two deferred editor topics require separate scope/session planning
when selected and do not yet have an implementation order or new CE numbers.

- **CE10 Internal URL links (implemented 2026-10-23):**
  `ce10-internal-url-links` implements stable entry-ID destinations in ordinary URL
  fields, including nested model/global/block data. Block settings retain their
  existing select/boolean/number/text allowlist.
  Resolve published paths at build time, track indexed incoming usages, require
  additional reviewed confirmation for deletion/unpublication affecting published
  links, and render unavailable targets without navigation. Add one Link block
  with button/text appearances; put Hero then CTA last in the block picker.
  D1 reads/writes are bounded, with no per-link build requests. Migration 0010
  and format-2 export are implemented; populated model removal stays forbidden.
  See `docs/internal-url-links.md` and its verification record. Specs synchronized
  and change archived on 2026-10-24 at
  `openspec/changes/archive/2026-10-24-ce10-internal-url-links`.
- **Entry reference fields (implemented and archived 2026-11-22):**
  [REL1](docs/extensibility-roadmap.md#pre-10-priority-rel1--entry-reference-fields)
  followed saved-draft preview. The [archived change](openspec/changes/archive/2026-11-22-add-entry-reference-fields/proposal.md)
  covers typed selections, direct usage and lifecycle rules, SDK and editor
  integration in six sessions.
- **Rich-text internal links (deferred from CE10):** stable navigation
  destinations inside rich text still need a separate scope and planning.
- **CE11 Responsive images (C3):** width variants and `srcset` through
  Astro image optimization or Cloudflare Images, using CE3 dimensions and
  focal point.
- **CE12 Bounded revision history (C1):** a small number of retained
  published versions with restore. Requires changing the MVP exclusion of
  revision history.

- **Image delivery (selected 2026-10-18, three changes in order; replaces
  CE11):** build-time variants through the Astro image pipeline, WebP only.
  - **A `images-a-media-format-caching`:** done (archived 2026-10-18).
  - **B `images-b-build-variants-lightbox`:** done (archived 2026-10-18;
    GIFs became animated WebP variants instead of unchanged copies).
  - **C `images-c-deploy-caching`:** done (archived 2026-10-18).
  - **D `images-d-image-links`:** done (archived 2026-10-18; optional `link`
    on `image` blocks and gallery items, taking precedence over the lightbox).
- **Video embeds (selected 2026-10-22):** implement `video-embed-block`
  first: built-in `videoEmbed`, YouTube/Vimeo URL validation, optional preview
  image from the existing media library, render-core description and a site-owned
  Astro renderer. Without a preview render a lazy iframe; with a preview load the
  player on explicit activation. No video-file upload dependency. Implemented;
  specs synchronized and change archived 2026-10-31 at
  `openspec/changes/archive/2026-10-31-video-embed-block`.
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
- **Conditional forms (deferred from CE9/B2; selected 2026-10-31 as SM5 of the
  site migration roadmap):** design declarative visibility
  together with conditional validation, dependencies/cycles, hidden-value
  retention and public delivery. Cover groups, per-item list scope, defaults,
  server enforcement and reachable validation errors; do not ship a partial
  visibility-only mechanism as CE9. Completed LIST2 implements the bounded scalar
  block-settings exception recorded in the archived roadmap; it does not select general conditional forms.

- **CQ1 Configurable collection queries (implemented 2026-10-25):**
  `add-configurable-collection-queries` adds opt-in admin draft field sorting,
  typed filters and extra literal LIKE search on Node and D1. ASCII case is
  ignored, Cyrillic case is retained. Node/VPS keeps the 200-code-unit search
  limit; Cloudflare uses 48 code units and at most 50 UTF-8 bytes in the escaped
  LIKE pattern, advertised to the admin and enforced before reads. Includes an additive public-projection identity migration and
  guarded sync classification so query-only changes avoid builds while SEO
  changes retain them; legacy unknown identities rebuild conservatively once.
  Custom string sorts use bounded entry/revision cursor anchors with indexed
  continuation lookup and explicit restart after anchor edits/deletion; long
  field values do not expand transport cursors. Public order/content and bulk
  actions stay outside this scope. Specs synchronized and change archived at
  `openspec/changes/archive/2026-10-25-add-configurable-collection-queries`.

Further candidates, not yet ordered: scheduled publication (C2, an MVP
exclusion), bulk list actions (collection publication selected as [BP1](docs/extensibility-roadmap.md#bp1--collection-bulk-publication)), media folders (tags are selected as SM3),
trash for deleted entries, and an early
decision on whether localized content will ever be supported, because locales
would affect snapshot and route keys.

Saved-draft preview was selected on 2026-11-17 as pre-1.0 priority PV1 in the
[active roadmap](docs/extensibility-roadmap.md#pre-10-priority-pv1--protected-saved-draft-preview).
[The proposal](openspec/changes/archive/2026-11-21-add-protected-draft-preview/proposal.md) covers
protected static single-page preview. Live editing and guest preview links
remain deferred.
