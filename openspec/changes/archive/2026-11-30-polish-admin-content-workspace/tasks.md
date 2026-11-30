## 1. Theme and shell

- [x] 1.1 Refine the dark page, sidebar and card treatment and add semantic styling for collection field boundaries, active markers and focus through the shared theme. Extend the existing token tests for affected text, boundary and indicator pairs in both themes. Verify rendered search and select contrast before focus and when hovered or focused.
- [x] 1.2 Compact the Content overview header and add the current item marker to the shared sidebar navigation. Verify the lone overview crumb is absent, the narrow navigation sheet and skip link retain keyboard behavior, and nested breadcrumbs and header actions still work. Cover persistent and sheet navigation in the shell tests.

## 2. Content overview and collection lists

- [x] 2.1 Update Content cards for count-aware layout, readable type, bottom-aligned metadata, and full-card focus. Update ContentPage tests for sparse and mixed totals, confirmed empty collections, route-less models, singleton edit attribution, partial summary failure, and viewer navigation. Verify that Tab and Enter and an off-title pointer click activate the same card link.
- [x] 2.2 Give Title and Status priority in the collection table, preserve configured columns and full text access, and make the overflow region keyboard reachable. Add the selected status indicator without changing query or selection behavior. Verify the existing table and toolbar tests, configured sorting and filtering, URL-restored status, and publication selection and actions.
- [x] 2.3 Update the current editing guide's Content and collection-list sections to describe the summary states and how to reach configured columns and full entry details on narrow screens. Verify the documented controls and language against the implemented UI.

## 3. Browser and repository verification

- [x] 3.1 Add targeted admin browser coverage with six populated overview cards and a collection with several configured fields and a long description. In both themes, verify all six ordinary cards fit at 1280 × 720 and 1366 × 768, three cards can share a row in a wider workspace, long labels stay within cards, and the overview reflows at 375 CSS px. Verify the narrow toolbar, keyboard table scroll and row actions, contrast of rendered control states, and absence of page-wide horizontal overflow. Run the affected browser tests and existing two-theme accessibility checks.
- [x] 3.2 Run the focused admin component tests, then root `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, and `pnpm exec openspec validate polish-admin-content-workspace --type change --strict`. Record the verified browser widths and themes in the change handoff.
