## Context

[Architecture §17](../../../docs/architecture/admin.md) currently says there is no dedicated Word or Google Docs cleanup. Change that clause first on apply to require shared admin paste normalization under [§11](../../../docs/architecture/rendering.md). Keep the existing ordinary paste scenario and extend it with the [delta](specs/admin-draft-editor-fields/spec.md).

`EntryPage` routes rich-text leaves through `RichTextEditor` in `apps/admin/src/entities/rich-text/`. Its shared `richTextExtensions` already defines constrained nodes, links and history. `richTextDocument` removes absent link options on update. The extension tests parse initial HTML, while `apps/admin/e2e/rich-text.e2e.ts` also dispatches an ordinary clipboard event. Only the latter exercises paste selection and history.

## Goals / Non-Goals

Keep source recognition replaceable and output policy uniform. Make normalization testable with clipboard samples without mounting React or an editor. Keep browser parsing inside the admin slice. A public extension API, server parser, rich-text schema changes and source-specific field configuration are outside this change.

## Decisions

### Separate source interpretation from shared conversion

Use internal TypeScript modules in the rich-text slice with one direction of dependencies. The editor uses a Tiptap extension, the extension uses the normalizer, and the normalizer composes source adapters with a shared converter. Keep adapter types independent of the registry. Extract the existing serializer into a sibling leaf if both the extension and editor need it, avoiding a cycle through `rich-text-extensions.ts`. Preserve the slice's existing public index.

The normalizer accepts HTML and a browser document for inert parsing. It returns either a pass-through decision, a newly built semantic fragment with loss reasons, or a request for text fallback. No React state, selection, clipboard access, network or form callbacks enter it. A small static list registers adapters with two responsibilities, matching structural evidence and interpreting source conventions as semantic hints. The shared converter alone produces nodes and links. Adding a source requires one adapter, registration and fixtures. Verify this with a test-only adapter and the same output checks. A per-block handler would duplicate both behavior and safety decisions. A runtime plugin system adds no value for two built-in sources.

### Recognize structure conservatively

Inspect a detached inert template without mounting source elements. Leave internal editor slices and unrecognized HTML on the existing path. Treat markers as hints only, never as proof of trust. Match Word-specific class tokens such as `MsoNormal` or `MsoListParagraph*`, Word generator metadata or `mso-list` declarations, and Docs wrapper IDs beginning with `docs-internal-guid-`. Ignore lookalikes in visible text, URLs and comments. With conflicting source evidence use only common semantic conversion and skip speculative reconstruction.

- **Word.** Group consecutive list paragraphs by list identity and level. Read marker kind from explicit list metadata or an identifiable generated marker run such as `mso-list:Ignore`. Start a new group at a changed identity, break or incompatible kind. Nest under the previous item only when the parent exists. Suppress only confirmed generated markers after reconstruction. Preserve ambiguous runs as paragraphs. Map explicit `MsoHeading1` through `MsoHeading4` to headings. Ignore Office placeholders and conditional metadata without swallowing neighboring text.
- **Google Docs.** Unwrap the source container. Respect normal-weight resets on bold wrappers, per-run weight, italic and line-through declarations and semantic tags. Preserve actual heading levels and list structure, attaching a directly following nested list to the preceding item when unambiguous. Never infer headings from size or lists from indentation alone.

### Build a fresh fragment

Walk in document order, preserving text across span boundaries without trimming each run. Ignore metadata, script, style, embedded documents and non-content branches. Read only the small set of semantic inline declarations, without applying CSS. Rebuild supported structure with text nodes and fresh elements, never by interpolating source strings, cloning attributes or mounting clipboard DOM. Preserve code whitespace. Flatten unsupported heading levels and disallowed nested headings to paragraphs. Represent each table row as a paragraph with hard breaks between non-empty cells. Skip images and objects. Record distinct reasons for table and object loss.

Read the raw decoded href attribute without resolving it against a base URL. Use `isSafeUrl` from `@lacecms/content`, retaining only the existing new-tab and nofollow options. Unwrap rejected links. The active schema and `validateRichTextDocument` remain authoritative. Regex stripping would lose list cues and text boundaries. Passing through cleaned source attributes would create a second trust policy.

### Commit one validated replacement

Use one extension in `richTextExtensions`. Declare the already locked Tiptap companion `@tiptap/pm` directly through the workspace catalog at the matching version for plugin, model and history imports. Keep browser hooks local to each editor.

1. Use the HTML transform stage to intercept recognized rich HTML before the default clipboard parser. Let ProseMirror choose its ordinary text and code paths first. For handled HTML, retain the result only for the current synchronous paste and supply an empty substitute to the default parser. Consume the pending result in the paired paste handler, guarding editability and clearing it on every exit. Keep drop, ordinary paste and subsequent events independent. A handler operating only on the already parsed slice loses Word list metadata.
2. Parse the fresh fragment with the active schema in the current selection context. Preserve block structure for whole blocks and inline continuity for partial text. Build a candidate replacement on a fresh transaction. Check for usable content, valid schema structure and a valid complete serialized document via `richTextDocument` and `validateRichTextDocument` before dispatch. Avoid secondary paste rules that could reinterpret literal text after validation.
3. On failure or empty output, build one fresh candidate from the event's plain text using text nodes and line boundaries. Never parse that text as HTML. If both attempts fail, consume the event without dispatch. This prevents accidental deletion of a selection and a second native insertion.
4. Isolate the accepted transaction with history boundaries so adjacent typing stays separate. Let the usual update callback propagate the document once. Never replace the entire editor value as a cleanup step. The existing explicit save, expected revision, validation and conflict handling apply unchanged.

### Explain meaningful loss in the affected editor

Pass reason codes to `RichTextEditor` through an instance-local callback. Use a visible polite status near the field, coalescing reasons into one message and clearing stale feedback on the next edit or paste. Announce a rejected paste without marking the existing value invalid. Keep focus and the existing description and error references. Routine style removal stays quiet. No clipboard payloads in logs, analytics or error messages.

## Risks / Trade-offs

- Clipboard variants can lack evidence. Preserve ordinary safe paste when markers are missing. Keep small anonymized Word and Docs HTML/plain-text pairs with expected JSON, including negative samples and mixed scripts.
- Malformed or deeply nested HTML can overload traversal. Use bounded traversal and guard parsing and validation failures with the same fallback policy. Verify that hostile elements trigger no requests in a browser.
- Selection fitting can flatten headings or merge lists. Assert the exact saved structure for empty fields and test partial replacement, immediate typing, undo, redo and a subsequent ordinary paste in two editors.

## Migration Plan

Ship with the admin bundle on both runtimes. No data migration, API change or block version bump is required. Reverting the admin restores ordinary paste for future edits. Already saved content remains valid, and discarded source presentation cannot be recovered from stored JSON.
