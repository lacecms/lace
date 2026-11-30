## MODIFIED Requirements

### Requirement: Content landing summarizes pages and collections
The content landing route SHALL present configured pages and collections as
separate groups. Each page SHALL show its label, public path, the singleton's
derived status (draft, published, or changed), its relative last-edit time,
and the last editor's display name, and SHALL open the singleton editor. Each
collection SHALL show its label, route pattern when configured, total entry
count and each nonzero count of published, changed, and draft entries from
the API's per-status totals, and SHALL open the collection's entry list.
Nonzero changed and draft counts SHALL carry a visible textual label and
stronger emphasis than the published count. A confirmed empty collection
SHALL show "No entries" as its summary and SHALL retain its link to the list.
The overview SHALL never show an entry ID or user ID. A failed summary request
for one model SHALL show that model's error in place without hiding the other
models, and the existing no-models, missing-singleton, and API-error states
SHALL be preserved.

#### Scenario: A published page with later edits
- **WHEN** the `home` page singleton has status `changed`, was updated two
  hours ago by "Ada Editor"
- **THEN** the Home page card shows a Changed status, "2 hours ago", and "Ada
  Editor", and links to the singleton editor

#### Scenario: A collection with mixed statuses
- **WHEN** the `posts` totals report 5 entries with 3 published, 1 changed, and
  1 draft
- **THEN** the Posts card shows 5 entries with 3 published, 1 changed, and
  1 draft, emphasizes Changed and Draft, and links to `/content/posts`

#### Scenario: Collections report zero for some or all statuses
- **WHEN** Projects reports 63 total, 52 published, 0 changed and 11 draft entries, and Notes reports zero total entries
- **THEN** Projects shows 63 entries, 52 published and an emphasized 11 drafts, while Notes shows "No entries" with no status counters and remains linked to its list

#### Scenario: A route-less collection has entries
- **WHEN** a route-less collection has 62 entries, all published
- **THEN** its card shows the total and published count, with no route pattern or zero status counters

#### Scenario: One model summary fails
- **WHEN** the entry-list request for `posts` fails while `home` succeeds
- **THEN** the Posts card shows the error and the Home card still renders

#### Scenario: A viewer opens the overview
- **WHEN** a `viewer` session opens the content landing route
- **THEN** it sees the same summaries as an editor and no create or delete
  actions

## ADDED Requirements

### Requirement: Content overview cards fit the workspace and provide a full-card focus cue
The overview SHALL provide one main heading followed by the configured Pages,
Collections, and Globals sections in their existing order. Each section SHALL
fit its card columns to both the number of cards and its available inline
space. A section with two cards SHALL use two columns where two readable cards
fit without horizontal page scrolling. Three columns SHALL appear only when
at least three cards and enough working space are available. When two cards
cannot fit, the section SHALL reflow to one column in the existing order.
The workspace SHALL have a bounded content width on wide screens.

Card titles SHALL use a 15 CSS px type size at default settings. Card paths,
descriptions, status text, and edit metadata SHALL use at least 12 CSS px.
Long labels and supporting text SHALL fit or wrap within their cards without
overlapping status indicators. The collection status summaries and global
edit metadata SHALL align at the bottom of cards in the same row.

Each available model card SHALL preserve its full-area pointer target and one
keyboard link to the existing destination. The visible keyboard focus
indicator SHALL surround that card. Unavailable cards SHALL retain their
existing loading, missing, or error presentation.

#### Scenario: Two cards per section fit on small laptops
- **WHEN** an overview with two pages, two collections and two globals is viewed at 1280 × 720 or 1366 × 768 in either theme
- **THEN** each section has two occupied columns, and all six cards with ordinary model labels and descriptions are visible without scrolling on initial display

#### Scenario: The grid responds to the actual workspace
- **WHEN** the viewport or zoom narrows the working area until two cards cannot fit, including at 375 CSS px
- **THEN** cards reflow into one column in the same order with no horizontal page scroll, and a long label, route or editor name stays within the card without overlapping the status

#### Scenario: A larger section has enough space for three cards
- **WHEN** a section contains at least three cards and its workspace can display three readable columns
- **THEN** the section uses three columns and preserves card order

#### Scenario: A card receives focus or a pointer activation
- **WHEN** a user tabs to a page, collection or global card or activates it by pointer outside the title
- **THEN** the whole card is the visible focus target when focused, and keyboard activation and pointer activation open the same destination

### Requirement: Collection tables prioritize entry identity in constrained space
Collection lists SHALL preserve the Title link, labeled Status, configured
columns in their declared order, and existing row actions and data. At small
laptop widths, Title SHALL receive priority over long descriptive fields and
each Status label SHALL fit without truncation. Long configured text values
MAY be visually shortened in the list, with their full values available to
assistive technology and in the existing authorized entry view. When all
columns cannot fit, horizontal scrolling SHALL be confined to a labeled,
keyboard-reachable table region. Search, sort, status and configured field
filters SHALL remain visible and usable as their toolbar wraps. The selected
status filter SHALL retain its pressed semantics and have a visible shape
or marker in addition to its background tint. The table and toolbar SHALL
preserve existing query and publication behavior.

#### Scenario: A populated collection has long text at laptop widths
- **WHEN** a list with a long configured description and several configured columns is opened at 1280 × 720 or 1366 × 768
- **THEN** the title remains usable and the full status label is visible, the descriptive column does not displace them, and the full description is available from the row's entry link

#### Scenario: Available columns and controls exceed the viewport
- **WHEN** a keyboard user opens a wide table at 375 CSS px or narrows the browser through zoom
- **THEN** the toolbar wraps, the table region can be focused and scrolled to every column and row action, and the page has no horizontal overflow

#### Scenario: A status filter is restored from the URL
- **WHEN** a user opens the collection list with a valid non-default status filter
- **THEN** the restored filter is visibly marked and reports its pressed state in both themes, and its existing query, counts and results are unchanged
