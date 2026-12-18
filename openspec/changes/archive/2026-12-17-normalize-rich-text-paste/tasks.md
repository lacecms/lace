## 1. Architecture and fixtures

- [x] 1.1 Update the paste clause in `docs/architecture/admin.md` before implementation. Verify §17 requires shared cleanup across rich-text fields and still defers to the unchanged §11 format and URL rules.
- [x] 1.2 Add small, anonymized Word and Docs clipboard samples with HTML, plain text, expected structured results and loss reasons. Include nested lists, adjacent runs, links, ordinary lookalikes, tables and objects. Check expected documents with `validateRichTextDocument` in a colocated test.

## 2. Reusable conversion in the admin rich-text slice

- [x] 2.1 Define the normalizer, adapter contract and shared inert conversion in `apps/admin/src/entities/rich-text/`. Test a third, test-only adapter without React or an editor. Verify unknown input passes through and the common policy handles breaks, code, headings, quotes, rules, links, table text, omitted objects, hostile attributes and malformed or deeply nested input.
- [x] 2.2 Register the Word adapter. Verify styled headings, list identity and level changes, generated marker removal, normal paragraphs ending lists and ambiguous numbered text against the Word fixtures.
- [x] 2.3 Register the Docs adapter. Verify normal-weight wrappers, styled spans, spacing, hard breaks, safe links, nested semantic lists and mixed source evidence against expected fragments and loss reasons.

## 3. Shared editor and author feedback

- [x] 3.1 Declare `@tiptap/pm` at the matching catalog version in the admin and update the lockfile. Verify the admin resolves the same Tiptap companion version and no unrelated versions change.
- [x] 3.2 Register the extension once in `richTextExtensions` and validate complete candidate replacements with the existing serializer and content validator. Test actual paste events for both sources, partial selections, undo/redo isolation, literal fallback, invalid candidates, empty rejection and unchanged selection and history on failure.
- [x] 3.3 Add field-local status feedback to `RichTextEditor`. Verify with component tests that loss reasons are announced together, routine cleanup is quiet, the next edit clears stale feedback, focus and error associations survive and read-only or neighboring editors stay untouched.
- [x] 3.4 Run `pnpm --filter @lacecms/app-admin test src/entities/rich-text`. Confirm ordinary HTML, internal copies, text-only and code paste, subsequent events and existing editing behavior still pass.

## 4. Browser verification and documentation

- [x] 4.1 Extend `apps/admin/e2e/rich-text.e2e.ts` with clipboard events for block, model and nested fields. Assert identical validated content, accessible loss feedback, selection recovery, isolated undo/redo, no resource loads or implicit saves, viewer protection, explicit save/reload and revision conflict recovery. Run `pnpm --filter @lacecms/app-admin test:e2e rich-text.e2e.ts`.
- [x] 4.2 Update `apps/docs/src/content/docs/en/latest/editing-content/rich-text-media.md` with supported paste, losses, fallback and undo. Retire the delivered backlog item after verification. Run `pnpm docs:check` and check that the guide makes no file, table or media import promise.
- [x] 4.3 Run `pnpm typecheck`, `pnpm lint`, `pnpm format:check` and `pnpm exec openspec validate normalize-rich-text-paste --type change --strict`. Verify no API, storage, renderer or block schema changes appear in the diff.
