# Internal documentation index

The [architecture](architecture/README.md) owns product scope and invariants;
[accepted specifications](../openspec/specs/) own detailed capability behavior.
`authoritative` identifies a governing document within that authority order;
`internal note` provides engineering guidance; `historical` preserves decisions
and completed delivery order. Public guides live in `apps/docs`; this directory
is not published. Every user-facing topic has one owner: a remaining note keeps
engineering content and names its public owner page. See [documentation maintenance](documentation-maintenance.md)
for the public/internal topic map and [ADR index](adr/README.md) for decision status.

No roadmap is active. The [Scheduled Publication roadmap](archive/scheduled-publication-roadmap.md)
records the completed SP1–SP6 sessions. Select future work from the [backlog](../backlog.md).
The [verification list](verification.md#outstanding-verification)
retains outstanding work. Archived OpenSpec handoffs that cite the former
roadmap path refer to the [historical roadmap](archive/extensibility-roadmap.md).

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
| [verification.md](verification.md) | internal note | §3/§14/§20/§21; commands, limits, coverage, D1 budgets and owner checks | — |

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

The [ADR index](adr/README.md) lists each decision, its current status and any
successor.

## docs/archive/

| File | Status | Details |
| --- | --- | --- |
| [scheduled-publication-roadmap.md](archive/scheduled-publication-roadmap.md) | historical | Scheduled publication SP1–SP6 delivery order, scenarios and local verification |
| [extensibility-roadmap.md](archive/extensibility-roadmap.md) | historical | EX1–EX8, pre-1.0 priorities, release history and owner decisions |
| [content-editor-roadmap.md](archive/content-editor-roadmap.md) | historical | §8/§17; completed CE content/editor delivery order |
| [mvp-implementation-roadmap-summary.md](archive/mvp-implementation-roadmap-summary.md) | historical | §23; completed MVP roadmap summary |
| [mvp-implementation-roadmap.md](archive/mvp-implementation-roadmap.md) | historical | §23; completed MVP delivery order and sessions |
| [refactoring-roadmap.md](archive/refactoring-roadmap.md) | historical | §6/§16; completed RF refactoring delivery order and audit follow-up |
| [site-migration-roadmap.md](archive/site-migration-roadmap.md) | historical | §7/§13; completed SM site-migration delivery order |
