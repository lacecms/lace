## Implementation verification — 2026-11-30

Chromium verified the Content overview and collection table in light and dark
at 1280 × 720, 1366 × 768 and 375 CSS px wide. All six overview cards fit
without scrolling at both laptop sizes. At 375 CSS px the cards stack, the
toolbar wraps and keyboard scrolling stays inside the table region. A
1600 px viewport also verified three-card layout and long-label reflow down
to 520 and 375 CSS px.

The browser checks covered keyboard and off-title pointer card activation,
full-card focus, current navigation in the sidebar and sheet, and retained
status filter selection on a restored URL. Checks used rendered colors for
field boundaries, focus, active-state indicators and hovered card text. The
Users accessibility fixture now includes the existing list totals so that
the dialog audit reaches its user actions.

| Check | Result |
| --- | --- |
| Focused admin Vitest | 114 passed across 22 files |
| Content workspace, collection toolbar, navigation overflow and two-theme accessibility Playwright | 68 passed |
| Collection toolbar, collection query and entry-action Playwright | 16 passed, including real Node/SQLite and local D1 query coverage |
| Root typecheck, Oxlint and boundaries, Oxfmt | Passed |
| Strict OpenSpec validation | Passed |

The browser runs used local fixtures and servers. The change is ready for
review in the workspace.
