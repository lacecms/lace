# admin-remote-state-and-lists Specification

## Purpose

Defines how the Lace browser admin consumes authenticated remote state so users
can establish a session, navigate configured models, and manage collection
entries with clear recovery behavior.

## Requirements

### Requirement: Content landing explains empty and unsynchronized models
The content landing route SHALL show a distinct empty state when the authenticated model list succeeds with no configured models, with guidance to define a page, collection or global in code and run local synchronization. When a configured page or global has no singleton entry, it SHALL explain the likely pending synchronization and give the local command. API failures SHALL remain visible as errors rather than appearing as an empty configuration. Where the API does not expose persisted identity for a collection, the UI SHALL not claim synchronization is complete from an empty entry list alone.

#### Scenario: No configured models
- **WHEN** the content-model API succeeds with an empty list
- **THEN** the landing route shows a no-models explanation and local setup guidance

#### Scenario: Page has no synchronized singleton
- **WHEN** the model API contains a page but its entry list is empty
- **THEN** the landing route explains that local synchronization may be pending and shows `pnpm content:sync`

#### Scenario: Global has no synchronized singleton
- **WHEN** the model API contains a global but its entry list is empty
- **THEN** its Globals card explains that local synchronization may be pending and shows `pnpm content:sync`

#### Scenario: Model API fails
- **WHEN** loading models fails
- **THEN** the landing route shows the API error and does not present the no-models state

### Requirement: The admin client validates credentialed API exchanges
The admin application SHALL send same-origin credentials for its authentication
and `/api/v1/admin/*` requests, validate successful API payloads against the
shared contracts, and map unsuccessful responses to one consistent user-facing
error representation. For API failures, the technical error details SHALL
include the response request ID when the API supplies one; it SHALL not expose
credentials, stack traces, or unvalidated response bodies.

#### Scenario: A validated list response is received
- **WHEN** the authenticated admin application receives a successful content
  model or entry-list response
- **THEN** it uses the shared runtime contract before presenting the response
  data

#### Scenario: An API error has a request ID
- **WHEN** an admin API request fails and its response supplies a request ID
- **THEN** the visible error state provides that ID in technical details without
  exposing credential or server-internal data

### Requirement: Authentication state recovers safely
The admin application SHALL provide accessible email/password sign-in and
sign-out actions. It SHALL preserve only a safe same-origin return location
after sign-in. When a protected remote request establishes that the browser
session is missing or expired, the application SHALL clear stale authenticated
state and redirect to login without rendering protected content or actions.

#### Scenario: A user signs in from a protected return location
- **WHEN** an unauthenticated user signs in successfully after opening a safe
  protected admin location
- **THEN** the application refreshes session state and redirects to that
  location

#### Scenario: A session expires during a protected request
- **WHEN** a protected admin request indicates that its browser session is no
  longer valid
- **THEN** the application clears authenticated remote state and redirects to
  login without retaining protected content or controls

### Requirement: Model navigation and collection lists reflect configured remote state
The authenticated content landing route SHALL load configured content models.
For every page model it SHALL provide a link to that model's singleton editor
route. For every collection model it SHALL provide a link to a model route that
loads its entries through the API's opaque cursor pagination and presents an
accessible next-page action when another cursor exists, together with how many
of the matching entries are shown. Collection entry lists SHALL provide
distinct loading, empty, no-match, error, and populated states: an empty
collection SHALL explain that no entries exist (with a create action only for
roles that may create), a search or status filter that matches nothing SHALL
say so and offer to clear the filters, and a failed list request SHALL show the
error with a retry action. A failed next-page request SHALL keep the already
loaded entries visible. While a changed search, filter, or sort is loading, the
previously shown entries MAY remain visible but SHALL be marked busy.

#### Scenario: Configured page and collection models are loaded
- **WHEN** an authenticated user opens the content landing route
- **THEN** each page model links directly to its singleton editor route and each
  collection model links to its entry-list route

#### Scenario: A collection has another page of entries
- **WHEN** a collection entry-list response includes a next cursor
- **THEN** the user can request the next page without decoding or modifying the
  cursor, and the list states how many of the matching entries are shown

#### Scenario: A collection contains no entries
- **WHEN** a collection entry-list response without search or status filter
  contains no items
- **THEN** the model route presents an explicit empty state rather than an empty
  table or a loading indicator

#### Scenario: A filter matches nothing
- **WHEN** a collection has entries but the active search or status filter
  matches none of them
- **THEN** the model route states that no entries match and offers a control
  that clears the search and status filter

#### Scenario: The entry list fails to load
- **WHEN** the first entry-list request for a collection fails
- **THEN** the model route shows the error with its technical details and a
  retry action that repeats the request

#### Scenario: The next page fails to load
- **WHEN** a next-page request fails after the first page was shown
- **THEN** the loaded entries stay visible together with the error

### Requirement: Collection-entry mutations expose permission-aware affordances
The admin application SHALL expose collection-entry creation, duplication and
deletion only where the resolved permissions and the entry's state permit the
action, while treating that visibility as a convenience rather than
authorization. It SHALL submit create, duplicate and delete requests through
the authenticated API and, after a successful mutation, refresh the affected
model and entry-list state. The create action SHALL open a dialog that names
the collection, requires a non-blank title before submission, can be cancelled
without creating anything, and starts empty each time it is opened. After a
successful creation the application SHALL open the new entry in the editor.

Each entry row SHALL offer, to users with `content:write`, a menu button named
"Actions for" the entry's title, reachable and operable by keyboard. The menu
SHALL offer Open, which opens the entry in the editor; Duplicate, which sends
one duplicate request guarded by the row's draft revision and then opens the
copy in the editor; and Move to trash, when the entry is a draft or the user also has
`content:publish`. Users without `content:write` SHALL see no row menu and
SHALL open entries through the title link. Move to trash SHALL require explicit
confirmation in a cancellable dialog that names the entry. For a published
entry the dialog SHALL warn that publication will be removed and site output
will change after the next build. Neither case SHALL require typing. Separate
impact checks SHALL still apply. A failed create, duplicate or delete SHALL keep its dialog open
with the error, or for Duplicate announce the error, and SHALL not change the
list. After a successful deletion, focus SHALL move to the collection heading.
After a dialog opened from the row menu is cancelled, focus SHALL return to that
row's menu button.

#### Scenario: A viewer opens a collection list
- **WHEN** a `viewer` opens a collection model route
- **THEN** it can inspect, search, filter, and sort the entry list but is not
  offered create controls or row action menus

#### Scenario: An editor creates an entry
- **WHEN** an `editor` completes the create-entry action for a collection
- **THEN** the application creates the entry through the API, refreshes the
  collection list, and opens the new entry in the editor

#### Scenario: A blank title cannot be submitted
- **WHEN** an editor opens the create-entry dialog and the title is empty or
  whitespace
- **THEN** the create action is unavailable and no request is sent

#### Scenario: An editor opens the row menu of a published entry
- **WHEN** an `editor` opens the row actions menu of a published entry
- **THEN** the menu offers Open and Duplicate but not Move to trash

#### Scenario: A writer duplicates from the list
- **WHEN** a writer chooses Duplicate in the row actions menu for "First post"
- **THEN** one duplicate request is sent and the editor opens "First post
  (copy)"

#### Scenario: A permitted user deletes an entry
- **WHEN** a permitted user chooses Move to trash in the row actions menu for the
  draft-only entry "First post" and confirms the deletion
- **THEN** the application sends the delete request without asking for the
  title, refreshes affected collection state only after the API confirms
  success, and moves focus to the collection heading

#### Scenario: An admin deletes a published entry from the list
- **WHEN** an admin chooses Move to trash for the published entry "First post"
- **THEN** the confirmation says the page disappears from the site after the
  next build and asks for no typed input

#### Scenario: A user cancels deletion
- **WHEN** a permitted user opens the delete confirmation and cancels it
- **THEN** no delete request is sent, the entry remains listed, and focus
  returns to the row's actions menu button

#### Scenario: Deletion fails
- **WHEN** the API rejects a confirmed deletion
- **THEN** the dialog stays open with the error and the entry remains listed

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

### Requirement: Collection lists present entry state without internal identifiers
Each collection entry row SHALL show the entry title as a link to its editor,
for a collection that declares a route the entry slug (or a neutral note when
it has none), the derived status (draft,
published, or changed), a value for each of the model's configured list fields
in configuration order, the publication date for published or changed entries,
and the relative last-edit time with the last editor's display name, with the
absolute time available to assistive technology and on hover. Rows of a
route-less collection SHALL show neither a slug nor a no-slug note. List-field
column headers SHALL use the field label, falling back to its key. List-field
values SHALL be formatted by field type: booleans as yes or no, numbers with
locale grouping, dates and datetimes as readable dates, select values by their
option, and missing values as a neutral dash. No list surface SHALL show an
entry ID or a user ID. Viewers, editors, and administrators SHALL see the same
row data.

#### Scenario: A changed entry with list fields
- **WHEN** the `posts` model declares list fields `category` (select, label
  "Category") and `featured` (boolean) and an entry titled "Launch" with slug
  `launch` has status `changed`, `category` "news", `featured` true, was
  published on 2026-09-20 and last edited two hours ago by "Ada Editor"
- **THEN** its row shows "Launch" linking to the entry editor, `launch`, a
  Changed status, "news" under "Category", "Yes" under "featured", the
  publication date, "2 hours ago", and "Ada Editor"

#### Scenario: A draft entry without optional values
- **WHEN** a draft entry has no slug, no value for a list field, and no
  publication
- **THEN** its row shows a neutral no-slug note and a dash for the missing list
  value and for the publication date

#### Scenario: Identifiers stay hidden
- **WHEN** any role views a collection list
- **THEN** no cell, header, or control label contains the entry ID or the
  editor's user ID

#### Scenario: A route-less collection list
- **WHEN** any role opens the list of the route-less `testimonials` collection
- **THEN** each row shows the title link, status, list-field values,
  publication date and last edit, and no slug cell, slug column or no-slug
  note

### Requirement: Collection list search, status filter, and sort are URL state
The collection route SHALL keep its title/slug search term, status filter, and
sort order and canonical configured field filters in the route's URL search parameters and SHALL request entries from
the API with exactly those values and the effective sort. The effective sort SHALL be the
URL sort, otherwise the collection's configured `defaultSort`, otherwise `-updatedAt`. Opening or reloading a collection URL with
these parameters SHALL restore the same search box contents, status filter,
sort order, and results. Unsupported status or sort values, and search terms
that are blank or exceed the advertised runtime LIKE policy, SHALL be ignored rather than
causing an error. The collection's own default sort SHALL not be written to the URL, while every other
valid sort, including `-updatedAt` on a collection whose default differs, SHALL be written and restored.
The Sort selector and the sortable column headers SHALL show the effective sort.
Search input SHALL update the URL after the user pauses typing without adding a
history entry per keystroke. The status filter SHALL show the per-status totals
the API reports for the current search. Title, publication date, and last-edit
columns SHALL be sortable from their headers, which SHALL expose the current
sort direction to assistive technology. Changing the search, status, field filters, or sort
SHALL restart pagination at the first page; pagination cursors SHALL never be
written to the URL.

Configured visible field columns SHALL expose sort direction and a filter affordance only for their enabled operations. A Sort selector SHALL expose all enabled sorts including fields absent from listFields; a Filters control SHALL expose all configured filter fields using field labels and native type-appropriate inputs. Active field filters SHALL appear as removable conditions with a clear-all action; clear-all SHALL clear q, status and field filters while retaining the active valid sort. The search hint SHALL describe additional configured fields when present. Field filters and search SHALL combine as defined by collection-query-options. Metadata loading SHALL precede model-dependent URL validation. Structurally invalid or no-longer-enabled URL conditions SHALL be removed without a page error; valid remaining conditions SHALL survive. The API SHALL still reject invalid direct requests. Empty optional filter bounds SHALL mean an omitted bound; zero and false SHALL not be dropped. Invalid drafts of a range SHALL show an inline error and SHALL not issue a query until valid. Search SHALL retain its debounce and replace-history behavior. Existing pending/error/empty-list states SHALL remain truthful, and resetting a no-match view SHALL clear field filters too. Controls SHALL work by keyboard with accessible labels, focus handling and current sort announcements. All roles SHALL see the same read controls.

The admin SHALL read listQueryLimits from content-model metadata before
runtime-dependent URL validation. It SHALL apply the advertised character
ceiling and escaped-pattern UTF-8 budget to q/contains (Node 200/null,
Cloudflare 48/50). Search hints SHALL explain the active budget and ASCII-only
case-insensitive behavior. Invalid URL q/contains conditions SHALL be dropped
individually while valid peers survive; no list request SHALL be sent with an
over-budget condition. Invalid editing drafts SHALL remain editable with a
local error and retain the last valid URL/query/results; no silent truncation
or over-budget debounced request SHALL occur. Text equality controls SHALL keep
their shared 200-code-unit limit. Policy changes SHALL enter query-cache identity
and reset pagination, without exposing cursors in URLs.

When a continuation fails with 422 VALIDATION_FAILED naming /after, the list
SHALL keep previously loaded rows visible with a keyboard-accessible Restart
list action. Activating it SHALL discard cached pages/cursors for the current
list and fetch the first page with all valid q/status/sort/field filters
retained, replacing the old page set. It SHALL NOT append restarted rows to old
pages or indefinitely retry the invalid cursor. The restarted result SHALL be
announced accessibly. Viewers, editors and administrators SHALL have the same
recovery. Other retryable read failures SHALL retain the existing retry behavior.

#### Scenario: A filtered list survives a reload
- **WHEN** an editor searches for "launch", selects the Changed filter, sorts
  by title, and reloads the page
- **THEN** the URL carries `q=launch`, `status=changed`, and `sort=title`, and
  after the reload the search box, filter, and title sort are restored and the
  API is queried with the same values

#### Scenario: Unsupported parameters are ignored
- **WHEN** a user opens `/content/posts?status=archived&sort=author`
- **THEN** the list loads unfiltered with the default sort and no error

#### Scenario: Status totals follow the search
- **WHEN** the API reports totals of 4 entries (1 draft, 2 published, 1
  changed) for the search "launch"
- **THEN** the status filter shows All 4, Draft 1, Published 2, and Changed 1

#### Scenario: Sorting from a column header
- **WHEN** a user activates the Title column header on a list sorted by the
  default order
- **THEN** the list is requested sorted by title ascending, the Title header
  reports ascending order, and activating it again requests descending order

#### Scenario: Changing a filter restarts pagination
- **WHEN** a user has loaded a second page and then changes the status filter
- **THEN** the list is requested without a cursor and shows the first page of
  the new filter

#### Scenario: Configured queries survive reload and navigation
- **WHEN** a user applies category and date filters plus a hidden-field sort and reloads or navigates Back/Forward
- **THEN** controls, active conditions, URL, API query and results agree and pagination restarts for changed conditions

#### Scenario: Stale links recover after configuration changes
- **WHEN** an old URL requests a removed filter or field sort
- **THEN** the route drops unsupported conditions after metadata loads, retains valid conditions and uses the collection's default sort if needed without a failed-list screen

#### Scenario: An impossible numeric range is editable
- **WHEN** the user enters a minimum greater than the maximum
- **THEN** the control explains the issue, keeps the draft input and does not replace the last valid results with a rejected request

#### Scenario: An edited string-sort boundary can be recovered
- **WHEN** another writer edits/deletes the boundary draft and Load more fails at /after
- **THEN** the current rows stay visible with Restart list, and keyboard activation requests the same query without after and replaces all prior pages

#### Scenario: Restart retains filter intent
- **WHEN** a viewer restarts a rejected continuation with search, status, hidden-field sort and field filters active
- **THEN** those conditions remain in controls/URL/API requests, no cursor enters the URL, the stale cursor is not retried, and the fresh results are announced

#### Scenario: Cloudflare applies a byte-aware search budget
- **WHEN** the admin loads Cloudflare metadata and a draft q/contains exceeds 50 final escaped UTF-8 bytes despite meeting the character ceiling
- **THEN** it shows a local budget error and keeps the last valid results without sending a request; a stale URL drops only that invalid condition after metadata loads

#### Scenario: Node keeps the existing search length
- **WHEN** the admin loads Node metadata and the user supplies a valid 200-code-unit q
- **THEN** the input and request retain the entire term, while lowercase/uppercase Cyrillic remain distinct

#### Scenario: A collection opens in its configured default sort
- **WHEN** an editor opens `/content/projects` for a collection whose `defaultSort` is `field:order`
- **THEN** the list is requested and shown in ascending `order`, the Sort selector and the Order header report ascending order, and the URL carries no `sort`

#### Scenario: The previous default stays in the URL
- **WHEN** the same editor selects "Updated — descending" and reloads the page
- **THEN** the URL carries `sort=-updatedAt`, and after the reload the list is still sorted by last edit descending

#### Scenario: Selecting the configured default clears the URL sort
- **WHEN** an editor on `?sort=-updatedAt` selects "Order — ascending"
- **THEN** `sort` is removed from the URL and the list is requested sorted by `order` ascending

#### Scenario: Collections without a default keep today's behavior
- **WHEN** a collection without `defaultSort` is opened, sorted by title and then by "Updated — descending"
- **THEN** the URL carries `sort=title` and then no `sort`, as before this change

### Requirement: Content landing summarizes site globals
The content landing route SHALL present configured globals in a Globals group
after Pages and Collections, with a `globals` anchor that navigation can target, and
SHALL omit the group when no global is configured. Each global SHALL show its
label, its description when configured, the singleton's derived status
(draft, published, or changed), its relative last-edit time and the last
editor's display name, and SHALL open the singleton editor. A global card
SHALL show no path, route, slug or entry count, and never an entry ID or user
ID. A failed summary request for one global SHALL show that global's error in
place without hiding other models.

#### Scenario: A published global with later edits
- **WHEN** the `settings` global labelled "Site settings" has status
  `changed` and was updated an hour ago by "Ada Editor"
- **THEN** its Globals card shows a Changed status, "1 hour ago" and "Ada
  Editor", links to the singleton editor, and shows no public path

#### Scenario: One global summary fails
- **WHEN** the entry-list request for `settings` fails while `home` succeeds
- **THEN** the Site settings card shows the error and the Home card still
  renders

### Requirement: The model route of a global points to its singleton
Opening the model route of a global (for example `/content/settings`) SHALL
not present a collection entry list, a create action or a count. It SHALL
present the same singleton guidance as a page model route, leading to the
content landing route.

#### Scenario: A user opens a global's model route directly
- **WHEN** a user opens `/content/settings` for the `settings` global
- **THEN** no entry list or create action is shown and the route leads back to
  the content landing route

### Requirement: Collection list controls form a compact responsive toolbar
When configured field sorting is available, the collection list SHALL expose a bounded-width field selector and a separate icon button for direction, instead of repeating ascending and descending in each field option. The selector SHALL expose every enabled system and configured field sort, including fields absent from the table. A long selected label SHALL be visually truncated without widening the toolbar, and its full label SHALL be available in the selection menu and to assistive technology. The direction button SHALL expose the current direction in its accessible name and visibly indicate it. Selecting a field SHALL retain the current direction; activating the button SHALL reverse it. Both controls and sortable headers SHALL reflect the same effective sort, including after URL navigation, and retain existing URL, pagination and query semantics.

Search, status filters, field Filters when available, and sort controls SHALL share a responsive toolbar. At a wide viewport with sufficient space they SHALL appear in one row; when space is insufficient they SHALL wrap without page-level horizontal overflow or hiding controls. Long labels SHALL NOT force unrelated controls to wrap when the bounded selector would fit.

#### Scenario: Reverse a configured field sort
- **WHEN** a user changes the direction of an ascending configured field sort using the direction button
- **THEN** the descending sort is requested and reflected in the URL when non-default, the button and sortable header report descending, and pagination restarts

#### Scenario: Select a long field name
- **WHEN** a user selects a field whose label exceeds the selector width
- **THEN** the selected label is truncated visually, its full name remains available in the menu and accessible name, and the control does not expand to its full text width

#### Scenario: Restore and change a sort
- **WHEN** a user opens a URL with a valid descending field sort and selects a different field
- **THEN** the controls first report the URL sort and the newly selected field remains descending

#### Scenario: Narrow viewport
- **WHEN** the toolbar does not fit on one row
- **THEN** its controls wrap, remain keyboard operable and visible, and do not cause page-level horizontal overflow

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

### Requirement: Collection search guidance is available on demand
The collection search SHALL offer a labelled information control adjacent to the input that reveals the configured searchable fields, the active runtime search budget, and ASCII-only case-insensitive behavior. The information SHALL be available by pointer, keyboard and touch, dismissible by Escape, and accessible to assistive technology. Ordinary guidance SHALL NOT occupy a permanent multi-line block below the input. An invalid search draft SHALL instead show an associated, actionable visible inline error while retaining the draft and last valid query and results; it SHALL NOT issue an invalid request. Existing runtime limits, search matching, debounce and URL behavior remain unchanged.

#### Scenario: Open search guidance
- **WHEN** a user activates the information control by keyboard or touch
- **THEN** the configured searchable fields and active runtime budget and case behavior are available, and Escape dismisses the guidance

#### Scenario: Exceed the runtime pattern budget
- **WHEN** a search draft exceeds the advertised escaped-pattern byte budget
- **THEN** an associated inline error explains the limit, the draft remains editable, and the last valid results and query remain until a valid search is entered

### Requirement: Only an authentication failure starts session recovery
The admin application SHALL treat a protected API response as an expired
session only when its status is `401`. It SHALL then run the existing
recovery: clear authenticated remote state and redirect to login. A `403`
response SHALL be shown as that request's access-denied or error state. It
SHALL NOT re-read the session, clear remote state or leave the current screen.

#### Scenario: Session expired during a save
- **WHEN** a draft save returns `401` `AUTHENTICATION_REQUIRED`
- **THEN** the application clears authenticated remote state and redirects to
  login, keeping the dirty-editor leave confirmation

#### Scenario: Permission denied during an action
- **WHEN** a signed-in editor's request returns `403` `AUTHORIZATION_DENIED`
- **THEN** the editor stays on the current screen, sees the request's error
  state, and no session re-read or redirect happens

### Requirement: Build history can be traversed from Admin

Builds SHALL request the ten newest builds on first load and show all available rows if fewer exist. While older builds are available, an accessible “Load more builds” button below the history table SHALL request and append the next ten records or the remaining records on the last page. The button SHALL disappear when there is no continuation. Every loaded row SHALL retain the existing detail and status behaviors, including administrator retry for eligible records. Polling and manual request or retry refreshes SHALL preserve a coherent newest-first list without duplicating rows. The entry editor SHALL continue its bounded current build-status polling independently of the history pages opened on Builds.

#### Scenario: An administrator reaches older build history

- **WHEN** an administrator opens Builds with 23 recorded builds and uses the button twice
- **THEN** the table shows 10, then 20, then all 23 in newest-first order, the button disappears, and detail and retry work for eligible older rows.

#### Scenario: History fits on the first page

- **WHEN** there are ten or fewer builds
- **THEN** Builds shows all available records or its empty state and offers no load-more button.

#### Scenario: A new build appears during polling

- **WHEN** Builds has loaded more than one page and a poll detects a new build newer than the displayed rows
- **THEN** it appears first and no build is shown twice across the refreshed pages.

### Requirement: Operational lists recover from invalid continuations
Admin SHALL keep cursors for Users, Pending invitations, Builds and
Assistant connections in query state. Each list SHALL advance beyond the
loaded pages through its own continuation action and keep existing items
visible if that request fails. For an invalid continuation it SHALL offer
to reload the affected list from the first page and discard the rejected
continuation. Session failures SHALL follow the existing session recovery path.

#### Scenario: Loading another page returns an invalid cursor
- **WHEN** an authorized Admin client requests a second page and receives
  the `/after` validation failure
- **THEN** the first page remains visible, the recovery action requests
  without `after`, and the invalid cursor is discarded on restart

### Requirement: Administrators publish selected loaded collection rows
Collection lists SHALL offer accessible per-row selection and a mixed-state select-all checkbox to authorized administrators when bulk publication is available. The same selection SHALL support Move to trash for writers even when publication is unavailable. Writers without publication permission SHALL only select draft-only rows. Viewers SHALL have no selection controls. Select all SHALL affect only eligible loaded rows of the current query at the time of selection. Loading the next page SHALL preserve existing selections and leave new rows unchecked. A changed query or collection SHALL clear the unsubmitted selection. Confirmation SHALL identify the collection, selected entries, count and reviewed draft revisions. Cancelling SHALL make no mutation request.

#### Scenario: Only loaded results are selected
- **WHEN** 20 of 240 matches are loaded, the admin selects all and then loads 20 more
- **THEN** only the initial 20 are checked, the header indicates partial selection and confirmation covers those 20

#### Scenario: An editor selects all
- **WHEN** an editor with no publication authority selects all with two drafts and three published entries loaded
- **THEN** only the drafts are selected, Move to trash is available and Publish is absent

### Requirement: Results keep failed rows actionable
The table SHALL show progress and terminal counts of published, already current and failed entries. Successful and already-current rows SHALL be deselected. Failed entries SHALL remain selected with their individual actionable reasons, including in an accessible results view if the current filter hides a row. Resuming the operation after navigation or refresh SHALL recover its recorded results. Retrying failures SHALL require confirmation of the newly reviewed revisions. Build status SHALL use the existing coverage and deployment semantics.

#### Scenario: A mixed group finishes under a status filter
- **WHEN** eleven entries publish and one fails while the table is filtered to drafts
- **THEN** the admin sees the summary, the failed row and reason, can correct and retry just that selection, and can follow the covering build separately

### Requirement: The publication panel presents the entire group

On first display and after recovery, the panel SHALL show every group member in recorded order in the page's normal scroll flow, without an expansion control or an independently scrolling result list. Each entry SHALL retain its label, revision and applicable diagnostics. Each outcome SHALL have both a visible text label and a theme-aware status color.

#### Scenario: A later result needs attention

- **WHEN** a recovered group has 50 entries and the last entry failed
- **THEN** the administrator can scroll the page directly to the last entry, read its failed status and diagnostic, and use its review controls.

#### Scenario: Rows have mixed outcomes

- **WHEN** a group contains published, already current, failed and pending entries
- **THEN** each row shows its corresponding labeled status in both light and dark themes.

### Requirement: The panel reports publication progress and offers dismissal on completion

While the group is open the admin SHALL show an accessible progress bar measuring processed entries against the total. The fill SHALL animate when the reported count advances and SHALL update without animation when reduced motion is requested. The panel SHALL offer a keyboard-operable close icon named “Dismiss results” in the upper-right corner only after group closure.

#### Scenario: A poll reports a mixture of outcomes

- **WHEN** 7 of 20 entries have published, 2 were already current and 1 failed
- **THEN** progress reads 10 of 20 and the remaining 10 entries are pending.

#### Scenario: A completed result is dismissed

- **WHEN** the group closes with a covering build still in progress
- **THEN** the panel shows the final counts and separate build feedback, and activating its upper-right close icon dismisses the panel.

### Requirement: Schedule lists current work and the latest outcome per active entry

Schedule SHALL provide Scheduled and Results views for pages, globals, routed collection entries and route-less records. Each row SHALL show the current saved title, model label, scheduler display name and requested time, and link to that entry's existing editor. All times SHALL use the viewing zone and the offset applicable to each instant. The list SHALL hide internal identifiers and raw timestamps and SHALL offer no mutations. Editor permissions SHALL continue to govern management.

Scheduled SHALL preserve ascending requested time and ascending schedule ID ties, including leased and deferred work. At or after the requested instant according to server time, a pending row SHALL indicate waiting for execution. Results SHALL preserve descending completion time and descending schedule ID ties. It SHALL show actual completion time, distinguish Published, Already current, Cancelled and Failed, show the recorded revision for the first two and explain the safe reason for the last two. A publication outcome SHALL NOT imply successful deployment.

#### Scenario: A viewer checks the entire site
- **WHEN** a viewer opens Scheduled with an overdue collection entry, a scheduled page and a later scheduled global
- **THEN** all three are reachable in time order with the first marked waiting and each opens its read-only editor without management controls

#### Scenario: A route-less record reaches its deadline
- **WHEN** the server clock reaches the requested instant while the browser clock is behind and the record remains pending
- **THEN** the record shows waiting ahead of future work and links to the editor without inventing a public path or reporting completion

#### Scenario: Publication completes before deployment
- **WHEN** the scheduled publication of revision 6 commits while its build remains pending and a later save creates revision 7
- **THEN** refreshed Scheduled omits the entry and Results shows its current saved title, Published, the requested and actual times, revision 6 and the receipt's target public version without claiming deployment

#### Scenario: Other outcomes remain distinct
- **WHEN** a reader opens Results after a cancellation, a failed validation and an already-current global
- **THEN** the newest completion appears first, Cancelled and Failed explain their respective reasons without a revision and Already current shows its actual revision without implying a new build

#### Scenario: A follow-up release is scheduled
- **WHEN** a publisher opens the editor from Results and schedules the same active entry again
- **THEN** fresh Results omits the former outcome and Scheduled contains exactly one new appointment with the current scheduler and time
- **AND** the current public version remains unchanged

### Requirement: Schedule navigation and pagination recover from changing data

The selected view SHALL be URL state using `view=pending` for Scheduled and `view=results` for Results, with Scheduled the default for absent or invalid input. The client SHALL use validated, bounded, same-origin session reads of `/api/v1/admin/publication-schedules`. Cursors SHALL remain in account- and view-specific query state. An accessible continuation action SHALL appear only while a next page is available. The list SHALL distinguish loading, empty, failed and stale states.

Opening a view, returning to it, regaining focus or visibility and explicit refresh SHALL request a fresh first page. Successful refresh SHALL replace the prior traversal. Continuations SHALL preserve server order without duplicate entries. No superseded response SHALL overwrite a newer observation or another view. Recoverable errors SHALL preserve previously loaded rows with a warning and accessible recovery. A rejected cursor SHALL offer a first-page restart without retrying that cursor.

#### Scenario: A reader navigates through history
- **WHEN** a reader loads two Scheduled pages, selects Results, reloads and then navigates back
- **THEN** reload opens Results and Back restores Scheduled with a fresh first request, without any cursor in the browser URL or shared between views

#### Scenario: Times tie across pages
- **WHEN** consecutive pages contain distinct appointments with equal times
- **THEN** Load more appends each once in the returned order and disappears after the final page

#### Scenario: A replacement moves an entry during paging
- **WHEN** a pending entry moves into the next page after a replacement and a continuation or earlier refresh arrives late
- **THEN** the list never shows two rows for that entry, a new traversal reflects its replacement and no older response can restore its former time

#### Scenario: The page boundary has disappeared
- **WHEN** a continuation receives a 422 validation issue at `/after` after the boundary entry was trashed
- **THEN** loaded rows remain visible with a restart action and activating it requests the same view without `after` and drops the stale chain

#### Scenario: A list read fails
- **WHEN** a network failure or invalid successful payload interrupts a refresh
- **THEN** the user sees a sanitized error and retry with prior rows marked stale, or an initial error if no page succeeded, never an empty success

### Requirement: Private schedule lists end with authorization

Schedule SHALL clear protected observations and continuations on sign-out or session expiry and prevent late responses from restoring them. Only authentication failure SHALL invoke sign-in recovery. Permission denial SHALL hide the protected list without signing out an authenticated user.

#### Scenario: Accounts change during a request
- **WHEN** a first reader signs out during Load more and another reader signs in before that response arrives
- **THEN** the second reader starts with a new first page and sees no rows or continuations from the previous session

#### Scenario: Access changes on refresh
- **WHEN** a refresh receives 403 after a successful read
- **THEN** the route withholds all schedule rows and shows access denied without redirecting to sign-in

#### Scenario: Session expires on continuation
- **WHEN** a continuation receives 401
- **THEN** the protected list clears and sign-in recovery retains only the safe return location for the selected view
