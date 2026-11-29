## 1. Publication results

- [x] 1.1 Render every aggregated result in page flow. Remove display slicing and update the loader comment. Replace the expansion test with a multi-page case that reaches the last diagnostic and its prerequisite link on first display. Verify the existing group recovery and retry tests.
- [x] 1.2 Add the determinate progress bar and four labeled badge variants. Exercise an open group across count updates and closure, including failed and already-current entries in the processed count. Verify final build feedback.
- [x] 1.3 Move dismissal to an icon button at the top right. Verify its accessible name, keyboard activation and completed-group callback, and that an open group cannot be dismissed.

## 2. Admin dropdown fields

- [x] 2.1 Align the native collection sort and all three collection filter selects with the shared select trigger. Preserve hit targets, field labels, width constraints and long-value truncation. Run focused collection sort, filter and shared select keyboard tests.

## 3. Build history

- [x] 3.1 Request ten builds per history page through the admin client. Verify the first and continuation URLs and the default request used for publication status.
- [x] 3.2 Place “Load more builds” under the history table. Verify 23 builds render as 10, 20 and 23 rows and that empty, short and exactly ten-row histories offer no continuation. Run the existing Builds tests for details, polling, permissions and cursor recovery.

## 4. Entry title alignment

- [x] 4.1 Remove the negative horizontal margin from the title in the shared entry editor. Verify its accessible label, editing and validation with the existing entry editor tests.
- [x] 4.2 In a browser, compare the title input's left and right bounds with Fields on a page and Blocks on a collection entry in wide and narrow layouts. Check hover, focus and error states, a route-less collection entry, and the static heading on a global.

## 5. Verification and guide

- [x] 5.1 Check the collection screen in a browser with more than 20 results, including a later failure. Check page scrolling, bar updates, reduced motion, badge contrast and top-right dismissal in light and dark themes.
- [x] 5.2 Compare sort, filter and a shared select field at regular and narrow widths. Verify the chevron's trailing inset and vertical center, pointer and keyboard selection, a long selected value, and a visible indicator in forced colors.
- [x] 5.3 Update “Publish selected collection entries” in the editor guide with the progress calculation, full list and close action. Verify the guide distinguishes group completion from site deployment and describes the ten-row history reached through “View builds”.
- [x] 5.4 Run focused admin tests, then root `pnpm typecheck`, `pnpm lint`, `pnpm format:check` and `pnpm exec openspec validate polish-admin-publication-results-and-selects --type change --strict`.
