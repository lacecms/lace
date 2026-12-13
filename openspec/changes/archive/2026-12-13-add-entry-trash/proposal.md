## Why

Deleting a collection entry permanently discards its saved work. A shared trash lets writers recover mistakes while keeping publication explicit and making removal of several related entries reviewable.

## What Changes

- **BREAKING** The existing admin entry DELETE keeps its success status but moves a collection entry to Trash. It retains the latest saved draft, releases any publication and invalidates previews. Restore returns the same ID as a draft. Permanent erasure requires a separate purge.
- Add a shared, searchable Trash view, Undo, restore, permanent deletion and Empty trash. Writers can recover anyone's entries. Only administrators receive the new `content:purge` permission. **BREAKING** Strict session consumers must recognize this permission.
- Support confirmed bulk moves within one collection, bulk restore and purge across collections, and emptying the reviewed whole site. Preserve independent outcomes and one covering build for a group that removed public content.
- Keep trashed drafts in migrations and media protection. Resolve surviving references by ID. Default to 30 days, freeze the deadline at each move and allow a site-wide pause with `trash.retentionDays: null`.

## Capabilities

### New Capabilities

- `entry-trash` — shared lifecycle, visibility, retention, recovery and guarded physical cleanup.
- `entry-trash-groups` — reviewed operations, independent durable outcomes and safe whole-site cleanup.
- `admin-entry-trash` — navigation, list, actions, confirmations, recovery and feedback.

### Modified Capabilities

- `content-domain-rules` — grant purge authority only to administrators.
- `content-use-cases` — authorize reversible removal and isolate inactive entries.
- `content-model-configuration` — validate runtime retention policy.
- `sqlite-schema-and-migrations` — persist trash metadata and durable operations.
- `configuration-synchronization` — migrate retained drafts and protect their models.
- `entry-reference-fields` — distinguish inactive targets and reconnect existing selections.
- `internal-url-links` — exclude inactive sources and preserve reviewed impact across a group.
- `media-use-cases` — guard all deletion and detachment paths.
- `site-build-dispatch` — cover grouped removals at closure.
- `rest-contracts` — extend session, entry and media contracts with guarded trash operations.
- `admin-application-shell` — protect the new route and provide a shared count.
- `admin-remote-state-and-lists` — share selection and replace permanent list deletion.
- `admin-draft-editor` — warn about unsaved local edits on move.
- `admin-draft-editor-publication` — replace permanent deletion and typed confirmation.
- `admin-draft-editor-fields` — distinguish retained and purged references.
- `admin-media-library` — explain protected trash usage.

## Impact

One [backlog](../../../../backlog.md) change combines entry trash and the approved related bulk actions. They share the same deletion identity, authorization, dependency checks and public build obligation. Shipping the old destructive path alongside the new selection flow would make recovery inconsistent.

[Architecture §§4, 8–10, 12, 14–17, 20–22](../../../../docs/architecture/README.md) governs this change. Amend the permission matrix, removal and grouped build invariants before implementation. Apply additive migrations for Node/SQLite and Workers/D1, update shared contracts, Hono/OpenAPI, runtime maintenance, the admin and public guides together. Reuse [collection publication](../../../specs/collection-bulk-publication/spec.md) processing patterns, [preview invalidation](../../../specs/draft-preview/spec.md) and [outbox dispatch](../../../specs/outbox-dispatch/spec.md).

No page, global, media or model trash, automatic republication, revision history, implicit restoration of dependencies, new credential scopes for integrations, or recovery of previously hard-deleted records.
