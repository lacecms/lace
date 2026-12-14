# Lace backlog

No roadmap is active. Choose future work here and prepare a just-in-time
OpenSpec proposal before requesting explicit apply. The
[completed extensibility roadmap](docs/archive/extensibility-roadmap.md),
[documentation archive](docs/README.md#docsarchive) and
[OpenSpec change archive](openspec/changes/archive/) preserve delivery history.
[Outstanding verification](docs/verification.md#outstanding-verification)
tracks the remaining local runs and owner checks.

## Architecture and operations

Remaining [audit deferrals](docs/archive/extensibility-roadmap.md#4-delivery-overview)
from 2026-11-14 include the following.

- Compact idempotency `response_json` for rows approaching the 2 MB D1 limit.
- Consider retaining `site_builds.published_snapshot_id` after the next
  publication instead of clearing it with `SET NULL`.
- Evaluate ETag, `Cache-Control` and CORS for ordinary anonymous content reads.
  [Build export and admin ETags](openspec/specs/rest-contracts/spec.md) already ship.
- Review endpoint families per content kind and a generated admin API client.
- Consider pruning the OpenSpec change archive separately.

Changes to the SQLite dialect, JSON field storage, revision history,
locales, single-site scope or model-key cascades require an ADR first.
See [owner decisions](docs/archive/extensibility-roadmap.md#5-owner-decisions-2026-11-14).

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
  [Embedded video](openspec/specs/video-embeds/spec.md) is supported.
  Storage, range delivery, upload limits and device testing for uploaded
  files remain open design questions.

- **Word/Google Docs paste cleanup (deferred from CE8/B1):** normalize source
  markup into supported rich text, preserve meaningful text/lists/links and
  remove unsupported styling and unsafe attributes. Define loss handling and
  test representative clipboard samples. Document-file import, tables and
  image import are separate scope decisions, not implied by this item.

- **Conditional logic beyond siblings.** [Conditional fields](openspec/specs/conditional-fields/spec.md)
  already support sibling select and boolean controllers in models, groups,
  grouped list items and block data. Hidden values retain draft validation
  and stay out of public projections. Block settings have separate
  [presentation rules](openspec/specs/block-settings-visibility/spec.md).
  Cross-scope dependencies, chained rules and compound predicates would
  need a new proposal under [ADR 0018](docs/adr/0018-conditional-fields.md).

- **Preview extensions (deferred from PV1):** live editing and guest preview links
  need separate proposals. See the [draft preview decision](docs/adr/0033-protected-static-draft-preview.md).

- **Other candidates (unordered):** scheduled publication, bulk list actions beyond
  collection publication and [entry Trash](docs/architecture/publication.md#trash-globals-and-lifecycle-commands), media folders and content
  localization. Decide localization scope before planning changes to snapshots or routes.
