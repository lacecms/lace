## Context

The admin's `loadPublicationResults` follows all cursors in pages of 20 before returning one result. `CollectionPublication` polls active groups and recovers the group after navigation. `PublicationResults` then slices the aggregated items and places them in a height-capped list. The collection sort and three filter fields use native selects. Other dropdown fields use the shared Radix `SelectTrigger`.

## Goals / Non-Goals

Keep the changes within admin presentation and its editor guide. The publication API, query keys, polling cadence, checkpoints and reviewed retry flow already supply the required behavior on Node and Worker.

## Decisions

1. Render the aggregated items directly in the existing ordered list. Remove the local display limit, expansion button and inner scroll cap. Keep stable row keys, field paths, edit links, prerequisite links and review checkboxes where they are. Only the data loader needs the page-size constant.
2. Use the aggregate counts from the first result page of each poll. Processed equals published + already current + failed. Total adds pending. Give the bar an accessible publication-specific name, current value and maximum. Animate the fill between observed values using the existing motion tokens and honor reduced motion. Stop showing the active bar on closure. Keep the separate build receipt below the list.
3. Use the shared Badge variants for published (success), already current (secondary), failed (destructive) and pending (warning). Give the completed panel a header with a trailing ghost icon button using the existing dismiss callback and an accessible name. Keep the heading and button clear of each other at narrow widths.
4. Preserve native form semantics in the sort and filter controls. Use one shared native select presentation with a decorative, pointer-transparent chevron, native arrow suppression, and reserved trailing text space. Match the shared Radix trigger's existing three-unit horizontal padding and icon size. Keep both triggers' chevrons from shrinking and allow long values to truncate. This avoids changing keyboard navigation, form labeling or filter event handling to fix spacing.

5. Builds already uses cursor pagination and a “Load more builds” button, but its client omits the page size. Allow an optional limit on `listBuilds` and have the Builds history query pass `limit=10` on both first-page and continuation requests. Keep the cursor hook and its refresh behavior. Place the continuation button directly below the history table and keep initial-load error recovery available even when no table is mounted. The publication status lookup shares the client and should keep its existing default.

6. In the shared entry editor, the full-width title input has a negative horizontal margin (`-mx-2`) that shifts its border box toward the sidebar. Remove that margin at the title call site and keep its internal text padding. Use the existing main column for both the title and the Fields or Blocks section. Globals already render their system-owned label at the column start.

## Risks / Trade-offs

- Rendering a full group can push the collection table below the fold. The configured group size bounds the list, the page provides one scroll surface and the close control sits at its beginning.
- Rows from later pages can advance while an open group is being read. Drive the bar and summary from the same counts and let the next poll refresh them together.
- A custom native indicator can become hard to see in forced colors. Check that a single visible arrow and an operable field remain available in that mode.
