## Context

The [proposal](proposal.md) records the workspace review. The local dark
theme measured about 1.1:1 for card fill against page, 1.4:1 for card border
against page, 1.9:1 for the search border against page, and 1.2:1 for the
current navigation fill against sidebar. Secondary card text was about 7.2:1,
and Published and Draft text exceeded 10:1 against their badge backgrounds.
These are measurements of the pre-change UI. The current focus outline
surrounds the link text while its pointer target covers the card.

## Goals / Non-Goals

- Keep heading hierarchy, layout, and control states legible alongside the
  open sidebar at 1280 × 720 and 1366 × 768, and allow reflow under zoom.
- Keep rich, configuration-driven summaries and table cells usable with
  keyboard, touch, and assistive technology. Retain existing query, permission,
  loading, and recovery semantics.
- Limit the change to the admin bundle. Model configuration, API responses,
  persisted data, the publication workflow, and public-site theming keep their
  existing contracts.

## Decisions

### Fit the overview to its content area

`pages/content/ContentPage` owns the overview and reuses the content entity's
per-model summary query and status presentation. Size columns from the content
area after the sidebar and gutters. Use a bounded grid with unused tracks
collapsed, approximately 264 CSS px as the minimum comfortable track and
approximately 988 CSS px of working space before allowing three columns. Cap
the overview near 1060 CSS px. A viewport-only breakpoint would reserve tracks
even when they are empty or the workspace is narrower than the window.

Keep the Pages, Collections and Globals order, the singleton edit attribution,
and existing anchors for the sidebar and tour. Use wrapping for paths, labels,
descriptions, and editor names. Keep metadata and summaries anchored to the
bottom of their row. Use token-backed 15 px titles and at least 12 px supporting
text in the overview, with compact vertical spacing. The layout fixture uses
realistic ordinary copy for the six-card height gate and a separate long-copy
case for reflow. Long or more numerous content may scroll vertically.

Keep each card's existing stretched link as its sole interactive target.
Apply the existing focus-width token to the full card on link keyboard focus.
The same link continues to handle pointer and keyboard activation.

### Keep route navigation in the shell

`widgets/admin-shell` owns overview header visibility and nested breadcrumb
construction. Suppress the lone Content crumb on the exact overview, including
its hash targets. Keep the mobile header and sheet trigger, and collapse the
empty desktop strip for the overview. Preserve the sticky header and action
slot for nested routes. The current sidebar route uses the existing active
state and a token-backed leading marker in both navigation presentations.

### Protect collection controls and the first two data columns

`widgets/collection-entries` retains the existing wrapping toolbar, adds an
active status indicator based on its pressed state, and gives Title flexible
space with a readable basis while Status keeps its intrinsic label width.
Constrain long configured text previews without dropping or reordering
columns. Keep the complete formatted text accessible and the full field value
available in the existing entry view. Use the shared Table's labeled scroll
region support for horizontal overflow, keeping keyboard access to cells and
row actions. A viewport-specific column list would hide site-defined fields
and reduce consistency with the editor.

### Separate control contrast from decorative borders

`app/styles/theme.css` remains the color source. Reuse the existing semantic
tokens where they fit, and add a semantic token only when a meaningful
boundary or state needs a different value from a decorative border. Define
any new color token in both themes. Use a clearer dark card surface and border
and stronger field boundary and active-state indications. Keep the established
status meanings and visible status words. Use the select and input primitives
through their existing interfaces. Scope stronger borders to controls that
need them and use the same semantic styling in both themes. Theme switches
continue to resolve the same System, Light and Dark preferences.

Measure boundary and indicator contrast against adjacent rendered colors,
including composited fills and hover, focus, and selected states. Extend the
existing theme token checks and add targeted browser checks because automated
text audits alone do not establish that a control boundary is distinguishable.
These checks use WCAG 2.2 for [text contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)
and [non-text contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html).

## Risks / Trade-offs

- Longer titles, routes, and edit attributions can add height. Keep the
  labels and status readable and allow vertical scroll for those cases.
- Shared token changes may alter unrelated forms and dialogs. Prefer tokens
  scoped by semantic use and run the existing two-theme accessibility suite.
- The overview mock omits editor attribution. The implementation retains the
  display name required by the accepted Pages and Globals behavior.

## Migration Plan

Ship through the existing admin build for Node and Cloudflare. The same UI
consumes the existing contracts on both backends. Deployment and rollback
follow the ordinary admin bundle release process. No data or preference
migration is required.
