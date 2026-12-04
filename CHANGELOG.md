# Changelog

Important changes and required upgrade actions; preparation alone does not
announce publication. See [release status and evidence](docs/alpha-release.md).

## 1.2.2

- The admin can save entries with imported block keys, including blocks grouped in lists.
- Compose isolates publication and preview site builds from the coordinator and served output.
- Initial administrator setup commits atomically. Password reset links are invalidated when an account's credentials or verified email change.
- Upgrade from 1.2.1 with template `0.56.0` and matching packages and images. A fully migrated SQLite or D1 database applies zero migrations. Compose installations with a site must adopt the new builder services before resuming builds. [Upgrade procedure](docs/compatibility.md#upgrading-from-121)

## 1.2.1

- The Content overview fits collection cards to the available space. Collection tables keep titles and statuses visible on smaller screens, and dark mode gives controls and keyboard focus clearer contrast.
- Bulk publication shows the full ordered result list, progress and individual outcomes. Build history loads ten records at a time.
- Operators can follow a REST or MCP content mutation from its request ID to the committed event and covering site build. The operations guide also clarifies backup and recovery before upgrading.
- Upgrade from 1.2.0 with template `0.55.0` and matching packages and images. A fully migrated SQLite or D1 database applies zero migrations. [Upgrade procedure](docs/compatibility.md#upgrading-from-120)

## 1.2.0

- Publish selected collection entries together and review or retry individual failures in the admin.
- Create coordinated database and media backups from the CLI or from Settings when enabled, and restore them to an isolated deployment with the CLI.
- Draft previews retain public navigation, initialization preserves existing project files, and SDK cancellation covers response body reads.
- Upgrade from 1.1.0 with template `0.54.0`, matching packages and images, and migration `0007_publication_groups.sql`. Existing Workers need the publication queue configuration. [Upgrade procedure](docs/compatibility.md#upgrading-from-110)

## 1.1.0

- The media library and picker load results in pages and use private, cached thumbnails. Optimized Astro builds can use the same thumbnails for image placeholders.
- Administrators can create users directly and share a first-password link when mail delivery is unavailable.
- Link-impact confirmation for unpublishing and deleting entries stays tied to the usages the editor reviewed.
- Upgrade directly from published 1.0.0 to template `0.53.0`. The SQLite and D1 migration chain is unchanged. Cloudflare thumbnail generation uses an optional Images binding. [Upgrade procedure](docs/compatibility.md#upgrading-from-100)

## 1.0.0

- Upgrade directly from RC5. Back up the database and media together, adopt matching packages, images and template 0.52.0, apply five forward migrations, synchronize and rebuild. [Upgrade procedure](docs/compatibility.md#upgrading-from-rc5)
- VPS Compose uses SILO for object storage. Preserve the stopped MinIO volume and verify existing media after the switch.
- Protected saved-draft previews are opt-in on both deployment targets. Entry reference fields can link content by stable ID.
- Custom REST clients can use revision ETags for conditional writes and cursors for protected lists, including build history.

## 0.1.0-rc5

- Production Compose removes the API host port and binds Nginx to loopback by default; update your TLS proxy and host clients before restarting ([upgrade guide](https://github.com/lacecms/lace/blob/v0.1.0-rc5/docs/compatibility.md#upgrading-from-rc2)).
- Protected REST requests with missing or invalid credentials now return `401 AUTHENTICATION_REQUIRED`; permission and request-origin denials remain `403`, and OpenAPI reflects the contract.
- Cloudflare dispatch now follows committed outbox work, including MCP publication; the exported `producesDispatchWork` helper is removed.
- MCP OAuth rejects an incorrect PKCE verifier with `400 invalid_grant`, reflecting the updated OAuth provider.
- Rate limits retain the trusted client identity while processing request bodies, and expired idempotency records and superseded snapshots are maintained consistently.
- Upgrade all packages, both images and template `0.50.0` together; back up first, apply the forward database migration, synchronize configuration and rebuild the site ([upgrade guide](https://github.com/lacecms/lace/blob/v0.1.0-rc5/docs/compatibility.md#upgrading-from-rc2)).

## 0.1.0-rc4

- Collection lists have refined search, filtering and sorting controls, and admin navigation handles overflow more clearly.
- Content import now uses the media response version for conditional updates, preventing incorrect concurrency failures.
- Upgrade all Lace packages, both images and the project template (`0.49.0`) together. Back up first, run migrations and synchronization, and rebuild the site; existing rc2 gallery upgrade guidance still applies ([upgrade guide](https://github.com/lacecms/lace/blob/v0.1.0-rc5/docs/compatibility.md#upgrading-from-rc2)).

## 0.1.0-rc3

- Build collections without public routes and configure a default sort for the editor list.
- Place gallery items in the grid and display images at their natural size; upgrading gallery definitions requires model version bumps, synchronization and updated installed source ([upgrade guide](https://github.com/lacecms/lace/blob/v0.1.0-rc5/docs/compatibility.md#upgrading-from-rc2)).
- The entry editor has a refined layout, and Site is now named Globals in the admin.
- Remote Cloudflare D1 migration handles a fresh database when its ledger query returns HTTP 400.
- Upgrade all Lace packages, both images and the project template (`0.48.0`) together. rc2 is the oldest supported release; back up before upgrading and rebuild the site after synchronization.

## 0.1.0-rc2

- The database starts from one baseline migration: an rc1 database is refused with `SCHEMA_UNSUPPORTED` and must be recreated, then content synchronized and restored ([upgrade guide](docs/compatibility.md)).
- Support for releases before rc1 is removed: built-in block identity migrations, build-export format 1, the legacy structure hash and manifests without a site record.
- Errors are more precise: MCP account and rate-limit failures have their own codes (`RATE_LIMITED`), an unexpected setup failure returns `500` instead of `404`, and a public collection slug over 100 characters returns `422`.
- Public contracts are tightened: admin entry/media list `limit` is documented as 1–100, four `…Source` inputs are required, `jsonValueSchema`/`jsonObjectSchema` refuse arrays with named properties, `hasMatchingBlockDefinitions` matches blocks by type in any order, the security ports are split (`AccountSecurityPort`, `SessionSecurityPort`, `TokenSecurityPort`) and `@lacecms/platform-node` no longer exports `./test`.
- Upgrade every Lace package, both images and the project template (`0.47.0`) together.

## 0.1.0-rc1

- Choose video aspect ratios and ambient playback, and mix images with accessible YouTube/Vimeo videos in galleries.
- Organize media with tags and select several images at once.
- Import content and media with scoped, expiring credentials, offline validation and repeatable publication.
- Show fields conditionally while preserving hidden draft values and omitting them from published content.
- Optionally grant MCP assistants separate publishing permission through explicit consent; unpublication and deletion remain unavailable.
- Upgrade engine, site and builder together, apply migrations 0014–0015 and review gallery schema 5, conditional definitions and installed source before synchronization ([upgrade guide](https://github.com/lacecms/lace/blob/v0.1.0-rc1/docs/compatibility.md#rc1-upgrade-and-rollback)).

## 0.1.0-alpha.8

- Configure reusable list layouts and compact media rows, and embed YouTube or Vimeo videos with optional image previews.
- Link content by stable entry identity; unavailable destinations render safely, with coordinated SDK/site adoption of build-export format 2.
- Configure collection sorting, filters and additional search fields for draft editing without changing published order.
- Optionally connect OAuth assistants through MCP with explicit consent, revocable access and five read/draft tools; publishing and deletion remain unavailable.
- Update authentication, HTTP and build dependencies with upstream security fixes.
- Upgrade engine, site and builder together, apply migrations 0010–0013 and review installed components and deployment configuration before synchronization ([upgrade guide](https://github.com/lacecms/lace/blob/v0.1.0-alpha.8/docs/compatibility.md#alpha-8-upgrade-and-rollback)).

## 0.1.0-alpha.7

- Upload GIF images and reuse unchanged originals with conditional media requests; larger valid images now pass the VPS proxy.
- Astro renders responsive WebP variants, preserving GIF animation, with eligible blurred placeholders and an optional full-size lightbox.
- Image blocks and gallery items accept links that take precedence over the lightbox.
- Site builds reuse image/package caches; successful content-hashed assets cache for thirty days while HTML revalidates.
- Upgrade engine, site and builder together, review installed components and deployment files, then synchronize image/gallery schemas; no new SQL migration since alpha.6 ([upgrade guide](https://github.com/lacecms/lace/blob/v0.1.0-alpha.8/docs/compatibility.md#alpha-7-upgrade-and-rollback)).

## 0.1.0-alpha.6

- Build exports are paginated and version-bound; the SDK assembles pages and handles publication conflicts.
- Public SDK reads accept additive API fields while retaining required-field and rendering safety checks.
- Media used only by drafts can be detached and deleted with confirmation; published references remain protected.
- Upgrade API, SDK, site and builder together; custom export clients must follow cursors, with no new database migration since alpha.5 ([upgrade guide](https://github.com/lacecms/lace/blob/v0.1.0-alpha.8/docs/compatibility.md#alpha-6-upgrade-and-rollback)).

## 0.1.0-alpha.5

- Schema evolution supports field rename/removal hints and block migrations; entries gain unpublish, revert, duplicate and delete actions.
- Media gain descriptions and resolved public references; global models and SEO provide site-wide settings and metadata.
- Blocks support anchors, classes, hidden state and settings; nested fields, Gallery and Navigation expand content composition.
- Rich text adds code, rules and link options; organized forms add guidance and slug suggestions.
- Upgrade engine and site packages together, apply pending migrations and review public-contract and backup boundaries ([upgrade guide](https://github.com/lacecms/lace/blob/v0.1.0-alpha.8/docs/compatibility.md#alpha-5-upgrade-and-rollback)).
