## Why

Editors have to repair lists and formatting after pasting from Microsoft Word or Google Docs. The [backlog item deferred from CE8/B1](../../../backlog.md#content-and-editing) can be addressed once in the editor shared by every admin rich-text field.

## What Changes

- Recognize Word and Google Docs clipboard HTML automatically. Keep readable text, supported structure, emphasis and safe links while removing source layout, generated markers and unsafe markup.
- Use one reusable admin module with separate source adapters and a common conversion policy. Adding another source should require no changes to field components.
- Keep table text in reading order, omit embedded objects, fall back to literal text when necessary and leave the selection intact when nothing can be inserted. Explain significant loss locally and support one-step undo.
- Preserve ordinary paste, internal copies, plain-text paste, code editing and view-only access. Verify representative samples through the clipboard, save and reload.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `admin-draft-editor-fields` — Extend [shared rich-text authoring](../../specs/admin-draft-editor-fields/spec.md) with source recognition, normalization, loss handling and editing guarantees for all rich-text leaves.

## Impact

One backlog change covers the browser editor, its tests and the [editing guide](../../../apps/docs/src/content/docs/en/latest/editing-content/rich-text-media.md). [Architecture §17](../../../docs/architecture/admin.md) explicitly excludes dedicated cleanup today. Update that statement first during apply, before wiring the feature. Preserve [§11](../../../docs/architecture/rendering.md), [§§6, 19 and 20](../../../docs/architecture/workspace.md), [admin-source-structure](../../specs/admin-source-structure/spec.md), [content-validation](../../specs/content-validation/spec.md) and [draft save semantics](../../specs/admin-draft-editor/spec.md).

Reuse Tiptap and `@lacecms/content` in the admin. No public package, external service, CLI or server import, document-file or RTF parsing, table nodes, image uploads, internal entry links, per-field options or new formatting features. Existing documents, APIs, rendering, storage and block versions stay unchanged on Node and Cloudflare.
