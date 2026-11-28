# Internal documentation index

The [architecture](architecture/README.md) owns product scope and invariants;
[accepted specifications](../openspec/specs/) own detailed capability behavior.
`authoritative` identifies a governing document within that authority order;
`internal note` provides engineering guidance; `historical` preserves decisions
and completed delivery order. Public guides live in `apps/docs`; this directory
is not published. Every user-facing topic has one owner: a remaining note keeps
engineering content and names its public owner page. See [documentation maintenance](documentation-maintenance.md)
for the public/internal topic map and [ADR index](adr/README.md) for decision status.

## Consolidated verification and history

[Verification](verification.md) replaces the former scope traceability,
real-application owner plan, local operations/security notes and internal-link
measurement note. It owns commands, limits, coverage, retained D1 measurements
and dated owner status; individual run results belong to private/local result
directories, and release readiness stays in archived release changes.

Obsolete step reports and JSON inventories were deleted rather than moved.
The last recorded commit containing the step verification directories is
`fde9c5fd` (`git show fde9c5fd:docs/archive/step-34/step-34c-verification.md`).
Git history, [archived changes](../openspec/changes/archive/), archived roadmaps
and ADRs preserve history. The tables below index maintained Markdown files;
the two indexes describe themselves and are excluded from the row count.

## docs/

| File | Status | Details | Public owner |
| --- | --- | --- | --- |
| [alpha-release.md](alpha-release.md) | internal note | §22/§25; artifact preparation, verification and owner publication | — |
| [auth-operations.md](auth-operations.md) | internal note | §14/§21; setup, token, invitation, reset and request-limit internals | [Accounts](../apps/docs/src/content/docs/en/latest/editing-content/accounts.md), [Operations](../apps/docs/src/content/docs/en/latest/operations/index.md) |
| [cloudflare-deployment-handoff.md](cloudflare-deployment-handoff.md) | internal note | §5/§18/§21; real-account deployment and owner checks | [Cloudflare](../apps/docs/src/content/docs/en/latest/deployment/cloudflare.md) |
| [cloudflare-worker.md](cloudflare-worker.md) | internal note | §5/§16/§18; Worker routing, outbox, export budgets, build tracking and verification | [Cloudflare](../apps/docs/src/content/docs/en/latest/deployment/cloudflare.md), [CLI and environment](../apps/docs/src/content/docs/en/latest/reference/cli-environment.md) |
| [collection-queries.md](collection-queries.md) | internal note | §8/§12/§16; collection query matching, SQL and runtime policy | [Content modeling](../apps/docs/src/content/docs/en/latest/content-modeling/index.md), [API](../apps/docs/src/content/docs/en/latest/reference/api.md) |
| [compatibility.md](compatibility.md) | internal note | §7/§22; release, template, contract and rollback compatibility; permanent upgrade guide | [Operations](../apps/docs/src/content/docs/en/latest/operations/index.md) |
| [configuration-synchronization.md](configuration-synchronization.md) | internal note | §8/§16/§22; synchronization planner and guards | [Synchronization](../apps/docs/src/content/docs/en/latest/content-modeling/synchronization.md) |
| [content-import.md](content-import.md) | internal note | §7/§12/§14; import invariants and verification tiers | [Import content](../apps/docs/src/content/docs/en/latest/editing-content/import.md) |
| [database-migrations.md](database-migrations.md) | internal note | §16/§21/§22; migration policy, D1 batches and contract suite | [Operations](../apps/docs/src/content/docs/en/latest/operations/index.md) |
| [documentation-maintenance.md](documentation-maintenance.md) | internal note | §6/§19/§20; public-documentation ownership, page rules and publication | — |
| [internal-url-links.md](internal-url-links.md) | internal note | §8/§9.6/§13; link identities, guards, persistence and rollback | [Internal links](../apps/docs/src/content/docs/en/latest/content-modeling/links.md) |
| [node-api.md](node-api.md) | internal note | §5/§12/§18; Node runtime boundaries and the engine-checkout stack | [Node deployment](../apps/docs/src/content/docs/en/latest/deployment/node.md), [CLI and environment](../apps/docs/src/content/docs/en/latest/reference/cli-environment.md) |
| [extensibility-roadmap.md](extensibility-roadmap.md) | authoritative | Extensibility and pre-1.0 priorities, session boundaries and owner decisions | — |
| [verification.md](verification.md) | internal note | §3/§14/§20/§21; commands, limits, coverage, D1 budgets and owner checks | — |

### Promoted and deleted

These notes held user guidance only; it now lives on the public pages below.
Git history keeps the originals.

| Deleted file | Public page |
| --- | --- |
| `composite-fields.md` | [Groups and lists](../apps/docs/src/content/docs/en/latest/content-modeling/composites.md) |
| `field-guidance.md` | [Content modeling](../apps/docs/src/content/docs/en/latest/content-modeling/index.md), [Configuration](../apps/docs/src/content/docs/en/latest/reference/configuration.md) |
| `form-organization.md` | [Groups and lists](../apps/docs/src/content/docs/en/latest/content-modeling/composites.md), [Editing content](../apps/docs/src/content/docs/en/latest/editing-content/index.md) |
| `mcp.md` | [Connect an AI assistant](../apps/docs/src/content/docs/en/latest/operations/mcp.md), [MCP reference](../apps/docs/src/content/docs/en/latest/reference/mcp.md) |
| `media-tags.md` | [Rich text and media](../apps/docs/src/content/docs/en/latest/editing-content/rich-text-media.md), [API](../apps/docs/src/content/docs/en/latest/reference/api.md) |
| `personal-site-guide.md` | [Getting started](../apps/docs/src/content/docs/en/latest/getting-started/index.md), [Astro integration](../apps/docs/src/content/docs/en/latest/astro-integration/index.md), [Deployment](../apps/docs/src/content/docs/en/latest/deployment/index.md) |
| `rich-text-authoring.md` | [Rich text and media](../apps/docs/src/content/docs/en/latest/editing-content/rich-text-media.md), [Astro integration](../apps/docs/src/content/docs/en/latest/astro-integration/index.md) |
| `site-styling.md` | [Style your site](../apps/docs/src/content/docs/en/latest/astro-integration/styling.md) |

## docs/architecture/

| File | Status | Details |
| --- | --- | --- |
| [README.md](architecture/README.md) | authoritative | §1–§4/§24/§26; product scope, principles, authority order and section map |
| [deployment.md](architecture/deployment.md) | authoritative | §5/§18/§21; system context, development modes and operations |
| [workspace.md](architecture/workspace.md) | authoritative | §6/§19/§20; repository structure, source layout, dependencies and testing |
| [distribution.md](architecture/distribution.md) | authoritative | §7/§22/§25; generated project, compatibility and release defaults |
| [content-configuration.md](architecture/content-configuration.md) | authoritative | §8; content models, fields, blocks and configuration projection |
| [data-model.md](architecture/data-model.md) | authoritative | §9; tables, snapshots, blocks, media, outbox and table diagram |
| [publication.md](architecture/publication.md) | authoritative | §10; publication and unpublication |
| [rendering.md](architecture/rendering.md) | authoritative | §11/§13; block registry, rich text, SDK, render core and Astro adapter |
| [api.md](architecture/api.md) | authoritative | §12; REST resources and contract rules |
| [security.md](architecture/security.md) | authoritative | §14; authentication and authorization |
| [runtimes.md](architecture/runtimes.md) | authoritative | §15/§16; ports, adapters, composition, D1 constraints and runtime deltas |
| [admin.md](architecture/admin.md) | authoritative | §17; admin application |
| [history.md](architecture/history.md) | historical | §23; change-code map and release history |

## docs/adr/

| File | Status | Details |
| --- | --- | --- |
| [0001-package-dependency-boundaries.md](adr/0001-package-dependency-boundaries.md) | authoritative | ADR 0001: Preserve package dependency boundaries |
| [0002-d1-batches-and-node-transactions.md](adr/0002-d1-batches-and-node-transactions.md) | authoritative | ADR 0002: Use guarded D1 batches and interactive Node transactions |
| [0003-media-reference-projection-and-deletion.md](adr/0003-media-reference-projection-and-deletion.md) | authoritative | ADR 0003: Project media references and delete objects asynchronously |
| [0004-fixed-command-vps-builder.md](adr/0004-fixed-command-vps-builder.md) | authoritative | ADR 0004: Use a private fixed-command VPS builder |
| [0005-admin-owned-component-source.md](adr/0005-admin-owned-component-source.md) | authoritative | ADR 0005: Generate admin components as Lace-owned source |
| [0006-shared-rendering-core-and-installed-block-source.md](adr/0006-shared-rendering-core-and-installed-block-source.md) | authoritative | ADR 0006: Share rendering logic as packages and install block markup as source |
| [0007-schema-evolution-during-sync.md](adr/0007-schema-evolution-during-sync.md) | authoritative | ADR 0007: Evolve populated content models during configuration sync |
| [0008-entry-lifecycle-commands.md](adr/0008-entry-lifecycle-commands.md) | authoritative | ADR 0008: Entry lifecycle commands |
| [0009-media-metadata.md](adr/0009-media-metadata.md) | authoritative | ADR 0009: Media metadata |
| [0010-global-models.md](adr/0010-global-models.md) | authoritative | ADR 0010: Global models |
| [0011-seo-system-group.md](adr/0011-seo-system-group.md) | authoritative | ADR 0011: SEO system group |
| [0012-block-envelope.md](adr/0012-block-envelope.md) | authoritative | ADR 0012: Block envelope |
| [0013-bounded-composite-fields.md](adr/0013-bounded-composite-fields.md) | authoritative | ADR 0013: Bounded composite fields |
| [0014-expanded-rich-text-format.md](adr/0014-expanded-rich-text-format.md) | authoritative | ADR 0014: Expanded shared rich-text format |
| [0015-mcp-publication-scope.md](adr/0015-mcp-publication-scope.md) | authoritative | ADR 0015: MCP publication scope |
| [0016-import-credentials.md](adr/0016-import-credentials.md) | authoritative | ADR 0016: Import credentials |
| [0017-content-import-client.md](adr/0017-content-import-client.md) | authoritative | ADR 0017: Content import client |
| [0018-conditional-fields.md](adr/0018-conditional-fields.md) | authoritative | ADR 0018: Conditional fields |
| [0019-error-model.md](adr/0019-error-model.md) | authoritative | ADR 0019: One portable error model and classifier |
| [0020-source-layout.md](adr/0020-source-layout.md) | authoritative | ADR 0020: Domain source layout and shrinking size baseline |
| [0021-single-site-static-architecture.md](adr/0021-single-site-static-architecture.md) | authoritative | ADR 0021: Single-site installation with a static Astro site |
| [0022-hono-rest-valibot-schemas.md](adr/0022-hono-rest-valibot-schemas.md) | authoritative | ADR 0022: Hono REST API with Valibot schemas |
| [0023-admin-spa-stack.md](adr/0023-admin-spa-stack.md) | authoritative | ADR 0023: Admin single-page application stack |
| [0024-sqlite-dialect-capability-adapters.md](adr/0024-sqlite-dialect-capability-adapters.md) | authoritative | ADR 0024: One SQLite dialect with capability adapters |
| [0025-better-auth-role-permissions.md](adr/0025-better-auth-role-permissions.md) | authoritative | ADR 0025: Better Auth with role-mapped permissions |
| [0026-code-defined-models-two-snapshots.md](adr/0026-code-defined-models-two-snapshots.md) | authoritative | ADR 0026: Code-defined models with draft and published snapshots |
| [0027-outbox-triggered-rebuild.md](adr/0027-outbox-triggered-rebuild.md) | authoritative | ADR 0027: Publication through an outbox-triggered rebuild |
| [0028-spec-driven-delivery-toolchain.md](adr/0028-spec-driven-delivery-toolchain.md) | authoritative | ADR 0028: Spec-driven delivery and workspace toolchain |
| [0029-rc1-baseline.md](adr/0029-rc1-baseline.md) | authoritative | ADR 0029: rc1 is the oldest supported state |
| [0030-rc2-oldest-supported.md](adr/0030-rc2-oldest-supported.md) | authoritative | ADR 0030: rc2 is the oldest supported release |
| [0031-route-less-collections.md](adr/0031-route-less-collections.md) | authoritative | ADR 0031: Route-less collections |
| [0032-outbox-contract-boundary.md](adr/0032-outbox-contract-boundary.md) | authoritative | ADR 0032: Share durable outbox contracts through a dedicated subpath |
| [0033-protected-static-draft-preview.md](adr/0033-protected-static-draft-preview.md) | authoritative | ADR 0033: Protected single-page draft preview |
| [0034-acyclic-entry-reference-fields.md](adr/0034-acyclic-entry-reference-fields.md) | authoritative | ADR 0034: Acyclic entry reference fields |
| [0035-stable-rc5-upgrade-origin.md](adr/0035-stable-rc5-upgrade-origin.md) | authoritative | ADR 0035: RC5 is the upgrade origin for Lace 1.0 |
| [0036-managed-backup-coordination.md](adr/0036-managed-backup-coordination.md) | authoritative | ADR 0036: Coordinate managed backups outside serving runtimes |

## docs/archive/

| File | Status | Details |
| --- | --- | --- |
| [content-editor-roadmap.md](archive/content-editor-roadmap.md) | historical | §8/§17; completed CE content/editor delivery order |
| [mvp-implementation-roadmap-summary.md](archive/mvp-implementation-roadmap-summary.md) | historical | §23; completed MVP roadmap summary |
| [mvp-implementation-roadmap.md](archive/mvp-implementation-roadmap.md) | historical | §23; completed MVP delivery order and sessions |
| [refactoring-roadmap.md](archive/refactoring-roadmap.md) | historical | §6/§16; completed RF refactoring delivery order and audit follow-up |
| [site-migration-roadmap.md](archive/site-migration-roadmap.md) | historical | §7/§13; completed SM site-migration delivery order |
