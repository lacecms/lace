## 1. Astro URL rewriting

- [x] 1.1 In `packages/astro/src/preview/urls.ts`, classify anchors before applying generation checks to resources, following design decisions 1–2. Extend `html.test.ts` to verify `/p/press-release` resolves under `/journal/` with query, fragment and new-tab attributes, including variants with the public base already present and the exact current generation prefix. Keep coverage for fragment-only and external links, local files, downloads and originals. Run `pnpm --filter @lacecms/astro test src/preview/html.test.ts` and require `PREVIEW_RENDER_FAILED` for foreign-generation image, CSS, file and explicit download references and for missing local assets.

## 2. Packed preview and documentation

- [x] 2.1 Extend the existing-site fixture and its browser assertions for the public `/p/press-release` link. Build the packages with `pnpm exec turbo run build --filter=@lacecms/astro --filter=create-lace`, then run `pnpm exec vitest run --config vitest.verification.config.mjs --project preview-astro`. Verify both generations build, expose one preview page, resolve the link against `/journal/`, retain `#details` on the preview page and load required assets only under their own generation prefix. Keep the existing ordinary published-build comparison.
- [x] 2.2 Update the Astro integration guide under “Adopt protected draft preview”. Verify it shows the `/p/press-release` public navigation example and explains that referenced private resources belong to the current generation.

## 3. Completion checks

- [x] 3.1 After the focused tests, run `pnpm typecheck`, `pnpm lint`, `pnpm format:check` and `pnpm exec openspec validate preserve-public-navigation-in-draft-preview --type change --strict`. Confirm that the shared Astro pass covers both runners and that the delivery and artifact contracts have no implementation changes.
