# Admin application

Part of the [Lace architecture](README.md).

## 17. Admin application

The admin is a client-rendered React and Vite single-page application with no
SSR requirement ([ADR 0023](../adr/0023-admin-spa-stack.md)). Its client stack
is listed in [§19](workspace.md#19-dependency-policy); forms validate through
`@hookform/resolvers/valibot`, and dnd-kit gives accessible block ordering.

TanStack Query owns remote state, TanStack Router owns route and
search-parameter state, and React component state owns transient UI state. No
separate global state library is added until a concrete need appears. Every
authorization-dependent affordance comes from the server-computed session
permissions ([§14](security.md)); the API remains the authorization boundary.

### Routes and navigation

The primary routes are `/login`; the public `/accept-invite`,
`/forgot-password` and `/reset-password`; `/account` for any signed-in user;
`/content`, `/content/:modelKey` and `/content/:modelKey/:entryId`; `/media`;
`/trash` (`content:write`); `/builds`; `/schedule` (`content:read`); `/users` (`users:manage`); and
`/settings` (`settings:manage`)
([admin-application-shell](../../openspec/specs/admin-application-shell/spec.md)).

- The content-model response and model kind descriptors drive navigation and
  field forms. Pages and globals open their singleton editor directly.
  Both collection shapes open a paginated entry list. A page or global model
  route points back to the content overview. The admin supplies group labels
  and fallback icons, and configured icons take precedence.
  [Content-model kinds](content-configuration.md#content-model-kinds)
- Shell surfaces never show internal entry or user IDs; the publication card
  also hides ISO timestamps.
- Collection-list search, status, sort and field filters live in the route's
  URL search parameters. The opaque cursor never enters the URL, any
  effective query change resets paging, and a rejected continuation offers a
  restart instead of retrying the stale cursor
  ([admin-remote-state-and-lists](../../openspec/specs/admin-remote-state-and-lists/spec.md),
  [collection-query-options](../../openspec/specs/collection-query-options/spec.md)).
- Any unmatched admin path is a protected catch-all rendered inside the shell,
  so anonymous visitors sign in first.

### Accounts, users and settings

- Accept and reset screens read the token from the URL fragment, remove it
  from the address bar and keep it only in component state, never in the query
  string, router state, query cache or browser storage
  ([admin-account-screens](../../openspec/specs/admin-account-screens/spec.md)).
- Users offers **Create user** and **Invite user** through `users:manage`.
  Direct creation lists the account as Active immediately and sends a link
  to set its first password. Without delivery, the dialog shows the link for
  private handoff. Each user chooses their own password.
- Links or tokens shown once (an undelivered invitation, first-password link
  or reset, a new build or import token) live only in their dialog state
  ([admin-users-and-settings](../../openspec/specs/admin-users-and-settings/spec.md)).
- Settings shows administrators a read-only MCP section in both states, read
  from the authenticated settings status; "enabled" describes configuration,
  not verified connectivity. Deployment configuration stays operator-owned:
  there is no browser toggle and no public status endpoint.
- With MCP enabled, `/admin/mcp/consent` reuses session and sign-in; only
  administrators can grant publication. `/admin/account` lists owned connections
  through session-only routes, hidden by a server-derived capability when MCP is
  disabled. OAuth credentials never enter browser storage
  ([mcp-oauth-delegation](../../openspec/specs/mcp-oauth-delegation/spec.md)).
- Settings includes **Backups** for administrators. A confirmation explains
  maintenance downtime for the CMS and API-served media. The section shows
  the latest confirmed phase, capture and recovery outcomes, and marks
  retained status stale during a transport interruption. An installation
  operator enables the runner and uses the CLI for restore.
  [ADR 0036](../adr/0036-managed-backup-coordination.md)

### Media

The library keeps search, filters, sort and view in the URL. Its picker reuses
the grid, offers active items only and resets its local query on opening.
The library and picker start with 24 items and append by explicit cursor
activation. Grid and list share the loaded pages. Grid, list, picker and editor
field summaries load the same static WebP lazily through the authenticated
admin thumbnail endpoint and keep a visible fallback on failure. Opening the
library detail panel loads the original preview, including animation for GIFs.
Uploads validated for type and size in the browser use `XMLHttpRequest` for
byte progress; other requests use `fetch`, with shared error mapping and response
validation. A media field resolves its stored ID through the detail read, not
loaded pages, and retains it until replaced or removed ([admin-media-library](../../openspec/specs/admin-media-library/spec.md)).

### Schedule

Library places Schedule after Builds in both navigation layouts. The route
and navigation require `content:read` even while scheduling is paused.
The [private list](api.md) covers every active model kind. Scheduled orders
pending work by requested time and marks overdue work using server time.
Results shows the latest outcome per entry, independent of site deployment.
Both views link to the entry editor for details and authorized management.

The URL selects the view. Account- and view-specific query state owns opaque
cursors. Refresh starts at the first page, and an expired continuation offers
a restart. Sign-out clears private state.
See [Admin lists](../../openspec/specs/admin-remote-state-and-lists/spec.md).

### Trash

The Library shows Trash and its site-wide count to writers. Writers browse
retained entries by saved title and collection, see their deadlines and
cleanup status, and restore the saved draft without automatic publication.
Retained rows have no editor link. Only administrators receive permanent
actions, with typed confirmation and a site-wide count for Empty trash.

The editor and collection list share a cancellable move confirmation with
impact review, a warning for lost local edits where relevant and revision-bound
Undo after a successful single move. Bulk selection covers eligible loaded
rows. Submitted groups remain recoverable for the same account, report partial
results and refresh affected views. Signing out clears account-specific data.

### Entry editor

The editor makes draft, published and build status visible and surfaces
optimistic-concurrency conflicts rather than overwriting a newer draft
([admin-draft-editor](../../openspec/specs/admin-draft-editor/spec.md),
[admin-draft-editor-publication](../../openspec/specs/admin-draft-editor-publication/spec.md);
fields, media lists and blocks have their own `admin-draft-editor-*` capabilities).

- "Save and publish" validates, saves and publishes the saved revision with
  one idempotency key; a failed validation or save publishes nothing.
  Lifecycle actions are offered only as permissions and entry state allow
  ([ADR 0008](../adr/0008-entry-lifecycle-commands.md)), and pending lifecycle
  requests lock content mutations. Menus are non-modal Radix menus whose
  confirmations open after the menu closes and return focus to its button.
- The editor reads the private [publication schedule](api.md) separately
  for each active entry and account with `content:read`. It refreshes on
  open, focus, visibility return and lifecycle changes, and once a minute
  while visible, online and able to read. A failed read leaves the last
  observation marked stale and stops polling until recovery. Receipt changes
  refresh live metadata without replacing dirty input or its save revision.
- Publish defaults to immediate delivery to the CMS. With `content:publish`,
  a clean saved draft and enabled intake, a publisher can schedule or replace
  an appointment after reviewing one future instant and consenting to the
  [latest saved draft at execution](publication.md#one-time-scheduled-publication).
  Resolve local minutes against the viewing zone and server clock. Reject
  gaps and require an explicit offset for repeats. Warn writers on Save and
  Revert. Any publisher can cancel pending work even during a pause or
  with unsaved edits. Retain uncertain commands for exact retry only within
  this entry and authorized session. Conflicts require a fresh review.
  Keep the appointment, completion, live revision and covering build evidence
  distinct from each other and from local dispatch.
- Cleared controls hold `null` in form state to prevent React Hook Form from
  restoring loaded defaults; the editor strips those values before save or
  copy. Dates are parsed textually so days never shift.
- Viewers see the editor read-only: native controls sit in a disabled
  fieldset, rich text is not editable and there is no Save or Publish.
- Protected draft preview opens a separate read-only screen while the editor
  stays mounted. The server selects framing for distinct HTTPS hosts that share
  a registrable domain under the public and private suffix rules. The screen
  always offers a fresh top-level handoff. See [ADR 0033](../adr/0033-protected-static-draft-preview.md).
- A global has no title input and saves its stored title unchanged
  ([ADR 0010](../adr/0010-global-models.md)). The admin cannot see
  `LACE_SITE_INDEXING`, so the SEO preview describes the entry, not the
  deployment ([ADR 0011](../adr/0011-seo-system-group.md)).
- Block cards edit the envelope in a Settings tab
  ([ADR 0012](../adr/0012-block-envelope.md)). A hidden card is muted without
  lowering text contrast; reorder announcements name blocks by label and
  position, never by key.
- Composite fields keep UI item identities as transient sidecars that never
  enter stored or public JSON, count normalized defaults, nested lists and
  hidden blocks in the 500-element entry budget, and never silently drop list
  slots ([ADR 0013](../adr/0013-bounded-composite-fields.md)).
- Hidden tabs, settings and conditional fields stay mounted but leave focus
  and the accessibility tree; a relevant error reveals its control
  ([block-settings-visibility](../../openspec/specs/block-settings-visibility/spec.md),
  [conditional-fields](../../openspec/specs/conditional-fields/spec.md)).
  Settings visibility changes only the configuration projection; sync preserves
  snapshots, audit, media references, concurrency guards, published-version
  advancement and build coalescing.
- Guidance (required markers, bounds, counters, placeholders) never
  materializes absent values or blocks an otherwise valid draft save.
- The Tiptap schema declares only allowlisted attributes, so every document
  the editor produces passes the shared validator; rendering derives
  `noopener noreferrer` instead of storing it. Every editable rich-text field
  uses the same paste cleanup for recognized Word and Google Docs HTML.
  All paste follows the [§11 document and URL rules](rendering.md#rich-text)
  ([ADR 0014](../adr/0014-expanded-rich-text-format.md)).
- A focused summary links every validation problem to its control; server
  JSON Pointers, including deep rich-text paths, map to the same locations,
  and unplaceable issues are listed as text.

### Component source and design tokens

Admin UI components are Lace-owned source: shadcn/ui is a generator whose
Radix-based components are copied into the admin once and then edited like any
other Lace code, and no themed component library is a runtime dependency
([ADR 0005](../adr/0005-admin-owned-component-source.md)).

Design tokens are CSS custom properties in the shadcn naming convention plus
typography, spacing, radius, shadow, focus and motion tokens. One theme file is
the only place in admin source that may contain color values; Tailwind's
default palette is removed and components are styled only through utilities
that resolve to tokens. `pnpm lint` rejects raw color literals elsewhere and
arbitrary utility values that replace a typography, radius, shadow,
focus-width or motion token; layout values may stay arbitrary. Light and dark
token sets are scoped by a `data-theme` selector on the document root, so
components need no theme-specific source, and both meet the same contrast
pairs. The System/Light/Dark preference is kept in local storage and applied
before the first screen renders. Inter is self-hosted with a 13px base size
([admin-design-system](../../openspec/specs/admin-design-system/spec.md)).

### Accessibility acceptance

Browser axe audits cover every admin route and main dialog against WCAG 2.x A
and AA in both themes; any violation fails the suite and no rule is disabled
globally. The suite also checks the main editorial flow by keyboard, visible
focus and 375px layouts, including entry-column stacking below blocks. The
local product acceptance walkthrough repeats the audits on real data.

### Source layers

Admin source is organized into layers with a single import direction
([admin-source-structure](../../openspec/specs/admin-source-structure/spec.md)):

```text
app → pages → widgets → features → entities → shared
```

`app` owns bootstrap, providers, router and global styles; `pages` holds route
screens; `widgets` holds composite sections; `features` holds user actions;
`entities` holds domain-facing models, queries and presentation; `shared` holds
the API client, generic UI, utilities and configuration without domain-slice
knowledge.

- A module imports only from layers to its right. Slices of the same layer do
  not import each other.
- `pages`, `widgets`, `features` and `entities` are divided into slices that
  expose their public API only through their `index.ts`. `app` and `shared`
  are not sliced: their public units are the shallowest directories with an
  `index.ts` (such as `app/router` or `shared/ui/Button`), and units of the
  same unsliced layer import each other through those indexes.
- React components live in PascalCase folders with their test and an `index.ts`;
  code outside the folder imports them only through that index. A private
  PascalCase sibling component file with a colocated test may omit the folder
  when it is used only within its slice or unit and is not exported directly
  or transitively from that owner's public index.
- Only `main.tsx` and `test/` environment setup live outside the layers. The
  entry module and tests may import any layer's public API; tests may mount the
  real router but never import another unit's internals.
- Router state is read below `app` through TanStack Router `getRouteApi` with
  string route ids typed by the `Register` augmentation in `app/router`, so no
  runtime import points upward.
- Imports are relative with explicit `.js` extensions; there are no path
  aliases.

`scripts/check-boundaries.mjs`, run by `pnpm lint`, enforces the layer
direction, the slice and component-folder public APIs and component-folder
completeness.
