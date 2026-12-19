# admin-application-shell Specification

## Purpose

Defines the browser-admin foundation so authenticated Lace users can navigate
an accessible, responsive shell without exposing protected content or controls
before their session and role have been resolved.

## Requirements

### Requirement: The admin application provides a coherent accessible UI system
The admin application SHALL provide Lace-owned Button, Input, Textarea, Select,
Dialog, Sheet, DropdownMenu, Popover, Tooltip, Toaster, Table, Tabs, Badge,
Skeleton, Calendar, ScrollArea, EmptyState, and ErrorState controls, styled
only through the `admin-design-system` color, typography, spacing, radius,
shadow, focus, and motion tokens using utility classes rather than hand-written
component CSS. Interactive controls SHALL have an accessible name, visible
keyboard focus indication, and contrast suitable for their state. The
application SHALL honour reduced-motion preferences and remain usable at narrow
viewport widths without requiring a horizontal page scroll.

#### Scenario: A keyboard user operates an owned control
- **WHEN** a keyboard-only user reaches an enabled owned control
- **THEN** the control exposes its accessible name, receives a visible focus
  indication drawn from the focus token, and can be operated without a pointing
  device

#### Scenario: Motion reduction is requested
- **WHEN** the browser reports a reduced-motion preference
- **THEN** the application suppresses non-essential transitions and animation

#### Scenario: The shell is viewed on a narrow screen
- **WHEN** an authenticated user opens the admin shell at a narrow viewport
- **THEN** navigation and route content remain reachable without horizontal
  page scrolling

#### Scenario: Owned controls are restyled through tokens
- **WHEN** a theme token value changes
- **THEN** every owned control using that token reflects the new value without
  a component source change

#### Scenario: A notification is raised
- **WHEN** admin code raises a notification through the Toaster
- **THEN** the notification is rendered in a polite live region and offers a
  dismiss control with an accessible name

### Requirement: Session guards prevent protected-content flashes
Before rendering a protected route or protected navigation affordance, the
admin application SHALL resolve the current same-origin browser session. While
that resolution is pending, it SHALL render only a neutral loading state. When
there is no valid session, it SHALL read installation setup state and redirect to
`/setup` while incomplete or `/login` while complete, retaining a safe post-login
return location; a failed state read SHALL show a retryable sanitized error
without rendering protected content; it SHALL not briefly render protected route content
or actions. An authenticated visitor to `/login` SHALL be redirected to the
safe content landing route.

#### Scenario: An anonymous visitor opens a protected entry URL
- **WHEN** a browser without a valid session opens `/content/posts/entry-123`
- **THEN** it sees no entry content or protected controls and is redirected to
  setup while installation setup is incomplete, or the login route after
  completion, with a safe return location

#### Scenario: A session is still being checked
- **WHEN** a browser opens a protected route and session resolution has not
  completed
- **THEN** it sees a neutral loading state and no protected route content or
  navigation affordance

### Requirement: Role-gated shell navigation is enforced at the route boundary
The admin shell SHALL group its navigation into Pages, Collections, Globals,
Library, and Admin, in that order. Pages, Collections and Globals SHALL list the
configured page, collection and global models from the authenticated
content-model response, and a group without models SHALL be omitted. Library
SHALL present Media and Builds navigation to every authenticated session
holding `content:read`. On desktop and mobile, sessions with `content:write` SHALL also see
Trash between Media and Builds, with the site-wide retained count. The protected `/trash`
route SHALL require `content:write`. Hide the count and route content from other sessions.
Refresh counts after moves, restore and purge and when returning to the screen. Admin SHALL present Users navigation only to a session
holding `users:manage` and Settings navigation only to a session holding
`settings:manage`, and the Admin group SHALL be omitted entirely when it would
be empty. A session without the route's permission that opens `/users` or
`/settings` directly SHALL receive an access-denied route state without the
route's protected content or controls. Navigation and route decisions SHALL
use the permission list from the validated session summary, never the role
name. Hiding navigation SHALL be treated only as a user interface affordance
and SHALL not change the API's authorization authority.

#### Scenario: An editor views the shell
- **WHEN** a session with the `editor` role opens the content landing route
  of a configuration with pages, collections and globals
- **THEN** it receives the Pages, Collections, Globals, and Library navigation
  groups and no Admin group, Users, or Settings navigation affordance

#### Scenario: A configuration has no globals
- **WHEN** the content-model response contains only page and collection models
- **THEN** the shell shows no Globals group

#### Scenario: A viewer opens an administrator route directly
- **WHEN** a session with the `viewer` role opens `/users`
- **THEN** it receives an access-denied state and no user-management controls

#### Scenario: An administrator opens an administrator route
- **WHEN** a session with the `admin` role opens `/settings`
- **THEN** it receives the settings-route foundation within the shared shell
  and the Admin navigation group with Users and Settings

#### Scenario: A session holds only one administrative permission
- **WHEN** a session summary grants `settings:manage` but not `users:manage`
- **THEN** the Admin group shows Settings without Users, and `/users` renders
  the access-denied state

#### Scenario: An editor and viewer share a browser
- **WHEN** an editor views Trash and a viewer signs in after the editor signs out
- **THEN** the viewer sees no Trash navigation or cached count and a direct visit to /trash shows access denied without loading retained entries

### Requirement: Admin entry redirects to the content home
The admin application SHALL redirect the `/admin/` entry path to `/admin/content` and apply the usual session guard before showing protected content.

#### Scenario: Anonymous visitor opens admin entry
- **WHEN** an unauthenticated visitor opens `/admin/`
- **THEN** the visitor reaches setup while installation setup is incomplete, or
  sign-in after completion, with a safe return location and sees no protected
  content

#### Scenario: Authenticated visitor opens admin entry
- **WHEN** an authenticated visitor opens `/admin/`
- **THEN** the visitor reaches the content landing screen

#### Scenario: A completed installation opens setup directly
- **WHEN** an anonymous visitor opens `/admin/setup` after installation completion
- **THEN** the visitor reaches sign-in with no setup form and no registration action

#### Scenario: Setup state cannot be read
- **WHEN** an anonymous entry or setup navigation cannot read installation state
- **THEN** a sanitized retryable error appears without setup fields or protected content

### Requirement: Admin shell exposes logout
The authenticated shell SHALL expose a user menu that shows the signed-in
user's display name and role and offers a keyboard-operable log out action.
The display name SHALL come from the same-origin session response (the user's
name, otherwise their email); when neither is available the menu SHALL show a
neutral label and SHALL never show the user's internal identifier. Successful
logout SHALL invalidate the browser session and clear protected cached state;
a failed logout SHALL show an error and leave the user signed in.

#### Scenario: Administrator logs out
- **WHEN** an administrator opens the user menu, activates log out, and the
  auth endpoint confirms success
- **THEN** the shell clears protected state and navigates to sign-in

#### Scenario: The user menu identifies the signed-in user
- **WHEN** a session whose response names the user "Ada Editor" with the
  `editor` role opens any protected route
- **THEN** the user menu shows "Ada Editor" and "Editor" and does not show the
  user's internal identifier

#### Scenario: The session response carries no name
- **WHEN** the session response has neither a name nor an email
- **THEN** the user menu shows a neutral signed-in label instead of an
  identifier

#### Scenario: Logout fails
- **WHEN** the auth endpoint rejects the logout request
- **THEN** the shell shows the error and keeps the protected route rendered

### Requirement: The user menu offers theme selection
The authenticated shell's user menu SHALL offer a Theme choice with the
options System, Light, and Dark, presented as a single-selection group that
exposes the currently stored preference as checked. The choice SHALL be
operable with the keyboard alone in both the wide-screen sidebar and the
narrow-screen navigation sheet. Selecting an option SHALL store the theme
preference and apply the resolved theme immediately, without a reload and
without changing the current route or unsaved editor state.

#### Scenario: A user switches to the dark theme
- **WHEN** a signed-in user opens the user menu and selects Dark
- **THEN** the admin restyles in the dark theme immediately, the Dark option is
  reported as checked the next time the menu opens, and the current route is
  unchanged

#### Scenario: The menu is operated by keyboard
- **WHEN** a keyboard user opens the user menu, moves to the Light option with
  the arrow keys, and presses Enter
- **THEN** the light theme is applied and stored

#### Scenario: The choice is made in the navigation sheet
- **WHEN** a user on a narrow screen opens the navigation sheet, opens the
  user menu, and selects System
- **THEN** the admin follows the browser color-scheme preference

### Requirement: Shell navigation reflects configured content
Each page model in the Pages group and each global model in the Globals group
SHALL link directly to its singleton entry editor when the singleton exists,
and SHALL otherwise link to the content overview section of its kind, where
synchronization guidance is shown. Each collection model in the Collections
group SHALL link to its entry list and SHALL show the collection's total entry
count once it is known. Navigation items SHALL use the model's label, falling
back to its key, SHALL carry an icon that is hidden from assistive technology,
and SHALL mark the item matching the current location as the current page. A
failed count or singleton lookup SHALL not hide the navigation item or block
the route content. Creating, deleting, saving, or publishing an entry SHALL
refresh the affected counts and singleton links.

#### Scenario: A collection count is shown
- **WHEN** the entry-list totals for the `posts` collection report 12 entries
- **THEN** the Posts navigation item links to `/content/posts` and shows 12,
  and its accessible name states the entry count

#### Scenario: A page opens its singleton editor
- **WHEN** the `home` page model has a synchronized singleton entry
- **THEN** its Pages navigation item links to that entry's editor route

#### Scenario: A global opens its singleton editor
- **WHEN** the `settings` global model labelled "Site settings" has a
  synchronized singleton entry
- **THEN** the Globals group lists "Site settings", linking to that entry's
  editor route without a count

#### Scenario: A global is not synchronized yet
- **WHEN** the entry list of the `settings` global is empty
- **THEN** its Globals navigation item links to the Globals section (`#globals`)
  of the content overview

#### Scenario: The current location is marked
- **WHEN** a user is on `/content/posts/entry-1`
- **THEN** the Posts navigation item is marked as the current location

#### Scenario: A count request fails
- **WHEN** the entry-list request for a collection fails
- **THEN** its navigation item remains available without a count and the route
  content still renders

#### Scenario: A created entry updates the count
- **WHEN** an editor creates an entry in `posts`
- **THEN** the Posts navigation count is refreshed from the API

### Requirement: Current sidebar navigation has a distinct visible indicator
A sidebar route marked current SHALL have a visible leading indicator in
addition to its selected surface. The link SHALL retain its current-page
semantics and its own distinct keyboard focus indication. The indicator SHALL
appear in both the persistent sidebar and the narrow-screen navigation sheet
for the same current route.

#### Scenario: The current route is visible in dark navigation
- **WHEN** a user opens Content and views its current item in the persistent sidebar or the navigation sheet in dark theme
- **THEN** the item has a leading indicator with at least 3:1 contrast against its own surface and remains identified as the current page by assistive technology

### Requirement: Sidebar model items show the configured icon
In both the desktop sidebar and narrow-screen navigation sheet, a model item
SHALL display its configured icon as the corresponding Lucide glyph or
emoji text. A model with an omitted icon or an unrecognized icon value from
the metadata API SHALL display the existing fallback for its kind. The
fallbacks are FileText for pages, Layers for collections, and Globe for
globals. Each icon SHALL be decorative and hidden from assistive technology,
with the visible model label, accessible link name, and current-page and
entry-count behavior supplied by the existing navigation item.

#### Scenario: Global models are visually distinct
- **WHEN** Navigation configures `"menu"` and Site settings configures
  `"⚙️"`
- **THEN** each navigation surface shows a menu glyph beside Navigation and
  a gear emoji beside Site settings, with accessible names derived from the
  existing labels

#### Scenario: A missing or unrecognized value uses the kind fallback
- **WHEN** metadata omits `icon` or supplies a name absent from the admin's
  supported catalog
- **THEN** the item shows its kind fallback and the link stays usable

### Requirement: The shell header shows breadcrumbs without internal identifiers
The route header SHALL present breadcrumb navigation that locates the current
model by its label, entry by its title, or resource screen by its name for
Media, Builds, Users, and Settings. The content overview SHALL use its page
heading as its visible title and SHALL omit the redundant single Content
breadcrumb. When the persistent sidebar is visible, the overview SHALL omit the
empty header strip. Below the sidebar breakpoint, the overview SHALL keep the
header's Open navigation control in its existing sticky position.

The editor of a page or global singleton SHALL be located by the content
overview and the model label only. Every breadcrumb except the last SHALL be a
link, and the last SHALL be marked as the current page. A model breadcrumb
SHALL use the model's label, falling back to its configured key. While an entry
title is loading or unavailable the breadcrumb SHALL use a neutral word.
Breadcrumbs SHALL never show an entry ID or a user ID. Where rendered, the header
SHALL remain visible at the top of the viewport while the route content scrolls,
and SHALL offer the current screen a place for its page-level actions beside
the breadcrumbs. A screen without actions SHALL leave that place empty.

#### Scenario: The content overview is open on a laptop
- **WHEN** a user opens the content overview at 1280 × 720
- **THEN** the persistent sidebar identifies Content as current, the workspace shows one Content heading, and there is no single-item breadcrumb or empty header strip

#### Scenario: The content overview is open below the sidebar breakpoint
- **WHEN** a keyboard user opens the content overview at 375 CSS px wide
- **THEN** the sticky Open navigation control opens the navigation sheet, focus can return to the control on dismissal, and the page heading identifies the screen without a duplicate breadcrumb

#### Scenario: A collection entry is open
- **WHEN** a user opens an entry titled "First post" in the `posts` collection
  labelled "Posts"
- **THEN** the header breadcrumbs read Content, Posts, First post, with Content
  and Posts as links and First post as the current page

#### Scenario: A page singleton is open
- **WHEN** a user opens the singleton editor of the `home` page
- **THEN** the breadcrumbs read Content and the page label, without the entry
  ID

#### Scenario: A global singleton is open
- **WHEN** a user opens the singleton editor of the `settings` global labelled
  "Site settings"
- **THEN** the breadcrumbs read Content and Site settings, with Site settings
  as the current page and no link to a model list

#### Scenario: An entry title is still loading
- **WHEN** the entry has not loaded yet
- **THEN** the last breadcrumb shows a neutral "Entry" label, not the entry ID

#### Scenario: A screen places actions in the header
- **WHEN** the entry editor is open
- **THEN** its save and publication actions appear inside the header beside the
  breadcrumbs, and they leave the header when the user navigates to a screen
  that provides no actions

### Requirement: Narrow screens open navigation in a focus-safe sheet
Below the medium breakpoint the shell SHALL hide the persistent sidebar and
provide an "Open navigation" header control that opens the same navigation in
a modal sheet from the leading edge. The sheet SHALL trap focus while open,
close on Escape, on its close control, or when a navigation item is activated,
and SHALL return focus to the opening control when it closes. The shell SHALL
provide a skip link to the main content as the first focusable element, and
the keyboard order SHALL follow skip link, navigation, header, then route
content.

#### Scenario: A narrow-screen user opens and dismisses navigation
- **WHEN** a keyboard user at a narrow viewport activates "Open navigation" and
  then presses Escape
- **THEN** the navigation sheet opens with focus inside it and, on close, focus
  returns to "Open navigation"

#### Scenario: A narrow-screen user navigates from the sheet
- **WHEN** a user activates the Media item in the open sheet
- **THEN** the sheet closes and the Media route renders

#### Scenario: A keyboard user skips navigation
- **WHEN** a keyboard user presses Tab once on a protected route and activates
  the skip link
- **THEN** focus moves to the main route content

### Requirement: The sign-in screen is a focused, accessible card
The `/login` route SHALL render a centered sign-in card, outside the
authenticated shell, with the Lace name, a "Sign in" heading, labelled email
and password fields, and a submit button. The email field SHALL receive focus
when the screen opens. The password field SHALL offer a keyboard-operable
toggle whose accessible name and pressed state describe whether the password
is visible. While a sign-in request is pending the submit button SHALL be
disabled and announce "Signing in…". A rejected sign-in SHALL show the
sanitized error inside the card as an alert, keep the entered email, and
issue no navigation. A successful sign-in SHALL continue to the safe return
location, or to `/content` when none was requested.

#### Scenario: Visitor opens sign-in
- **WHEN** an anonymous visitor opens `/login`
- **THEN** the sign-in card is shown with focus in the email field and no protected navigation

#### Scenario: Password visibility is toggled
- **WHEN** the visitor activates the password visibility toggle
- **THEN** the password is shown as text and the toggle reports itself pressed with a name that offers to hide it

#### Scenario: Sign-in is rejected
- **WHEN** the authentication boundary rejects the submitted credentials
- **THEN** the card shows the error as an alert, keeps the entered email, and the visitor stays on `/login`

#### Scenario: Sign-in succeeds with a return location
- **WHEN** a visitor redirected from `/content/posts` signs in successfully
- **THEN** the admin navigates to `/content/posts`

### Requirement: Unknown admin paths render a not-found route in the shell
Any admin path that matches no admin route SHALL be handled by a protected
catch-all route. For an authenticated visitor it SHALL render, inside the
shell with its navigation, a "Page not found" state with a "Page not found"
breadcrumb and a link back to Content, and SHALL issue no protected resource
request for the unknown path. An anonymous visitor SHALL instead be redirected
to setup while installation setup is incomplete, or to sign-in after completion,
with the unknown path as the safe return location. Malformed model
keys SHALL continue to render the client not-found state without requesting
protected model data.

#### Scenario: Signed-in user opens an unknown path
- **WHEN** an authenticated editor opens `/admin/does-not-exist`
- **THEN** the shell renders with its navigation, the breadcrumb reads "Page not found", the main content shows "Page not found" with a link to Content

#### Scenario: Anonymous visitor opens an unknown path
- **WHEN** a browser without a valid session opens `/admin/does-not-exist`
- **THEN** it is redirected to setup while incomplete, or to sign-in after completion,
  with `/does-not-exist` as the return location and sees no protected content

### Requirement: Screen states are consistent and retryable
Every admin screen SHALL present loading as a named busy status with
placeholder lines, empty results as an empty state with a title, a
description, and, where the user can act, a primary action, and failures as
an alert with a sanitized description and optional request ID. Every error
state for a failed remote read that can be repeated SHALL offer a "Try again"
action that repeats the read. The access-denied state SHALL name the missing
permission and link back to Content. Empty, not-found, and access-denied
states SHALL use a decorative icon hidden from assistive technology.

#### Scenario: A remote read fails
- **WHEN** the users, token, settings-status, collection-entry, or media-list read fails for a reason other than an expired session
- **THEN** the screen shows an alert with a Try again action, and activating it repeats that read

#### Scenario: Access is denied
- **WHEN** a viewer opens `/settings`
- **THEN** the access-denied state explains that their role lacks permission and links to Content

### Requirement: Every admin route passes automated accessibility checks
The browser test suite SHALL run an automated accessibility audit using the
WCAG 2.0, 2.1, and 2.2 level A and AA rules against every admin route once it
has finished loading: setup, sign-in, the content home, a collection list, the entry
editor for a page and for a collection entry, the media library, Builds,
Users, Settings, the access-denied state, and the not-found route. It SHALL
also audit the main dialogs while they are open: the add-block menu, the media
picker, the publication confirmation, the create-user dialog, and the
build-token dialog including its once-shown token step. Sign-in, every
authenticated route above, and the main dialogs SHALL be audited in both the
light and the dark theme. Any violation SHALL
fail the suite and report the rule and the affected elements. No rule SHALL be
disabled globally; a rule MAY be excluded only for a named third-party element
with a recorded reason.

#### Scenario: A route is audited
- **WHEN** the accessibility suite opens an admin route and its loading state
  has resolved
- **THEN** the audit reports no WCAG A or AA violation for that route

#### Scenario: A route is audited in the dark theme
- **WHEN** the accessibility suite opens an admin route with the stored theme
  preference `dark` and its loading state has resolved
- **THEN** the audit reports no WCAG A or AA violation for that route

#### Scenario: A dialog is audited
- **WHEN** the suite opens one of the main dialogs
- **THEN** the audit of the page with the dialog open reports no WCAG A or AA
  violation

#### Scenario: A violation is introduced
- **WHEN** an admin route renders a control without an accessible name or text
  below the required contrast
- **THEN** the accessibility suite fails and names the rule and the element

### Requirement: The main editorial flow completes with the keyboard alone
An administrator SHALL be able to sign in, reach a collection from the
navigation, open an entry, add a block, save the draft, publish it through the
confirmation dialog, and open and dismiss a Users dialog using only keyboard
input. An administrator SHALL likewise be able to open a global from the Site
navigation group, edit and save its fields, publish it through the
confirmation dialog, and revert later draft changes through the entry actions
menu using only the keyboard. Every control reached on that path SHALL show a
visible focus indication, dialogs SHALL move focus into themselves when
opened, and closing a dialog SHALL return focus to the control that opened it.

#### Scenario: Keyboard-only walkthrough
- **WHEN** a keyboard-only administrator performs the main editorial flow
  without a pointing device
- **THEN** every step completes, each focused control shows a visible focus
  indication, and focus returns to each dialog's opener when it closes

#### Scenario: Keyboard-only global walkthrough
- **WHEN** a keyboard-only administrator opens "Site settings" from the Site
  group, changes the site name, saves, publishes, changes the tagline, saves
  and reverts to published
- **THEN** every step completes with visible focus, the publish confirmation
  states that the change affects every page after the next site build, and
  the form shows the published values after the revert

### Requirement: Builds route supports inspection and recovery
The `/builds` screen SHALL load persisted history, show status and target version for each build, and expose a detail view with build ID, provider ID, timestamps, requester, request reason, and sanitized failure information. For a failed build or a pending build awaiting retry with an error, the detail view SHALL show a fixed reason-specific explanation, the validated source-relative entry path when supplied, and a concrete correction/next action. `source_symlink` SHALL tell the operator to replace the included link with regular source without following it; `source_unreadable` SHALL name restoring builder read/traverse access; `source_missing` SHALL name restoring the required entry; `source_special_file` SHALL name replacing the entry with a regular file/directory. Other closed codes SHALL have stage-appropriate guidance, with generic provider guidance reserved for unknown failures. The view SHALL render path text without interpreting it as markup or a navigable URL and SHALL NOT invent a path from current site identity. It SHALL use the shared admin loading, empty, error, and session recovery states. An administrator SHALL be able to request a build and retry a build whose status is `failed`, `cancelled`, `unknown`, or `accepted`; other roles SHALL see read-only information.

#### Scenario: Failed build
- **WHEN** an administrator views a failed build
- **THEN** the screen presents its specific sanitized explanation, correction, safe path when available, build ID and a retry action whose receipt refreshes history

#### Scenario: Accepted build can be retried
- **WHEN** an administrator views an `accepted`, `cancelled`, or `unknown` build
- **THEN** the screen offers the retry action, and it is absent for `pending`, `running`, and `succeeded` builds

#### Scenario: Restricted role
- **WHEN** an editor or viewer opens `/builds`
- **THEN** persisted builds and diagnostic/correction text remain visible but request and retry controls are absent

#### Scenario: Empty history
- **WHEN** no build has been claimed yet
- **THEN** the screen shows an actionable empty state for administrators and a read-only empty state for other roles

#### Scenario: Pending failure remains actionable
- **WHEN** a source failure is waiting for automatic retry
- **THEN** its detail view presents the reason, correction and correlation ID without adding a retry action or claiming publication success

#### Scenario: Corrected source publishes successfully
- **WHEN** an administrator corrects the named entry, retries the failed build and selects the resulting successful record
- **THEN** the view shows success without stale diagnostic text while the previous failed record remains inspectable

### Requirement: Build statuses explain what they prove
Builds history, Builds detail, and the entry publication details SHALL show, next to every displayed build status, an info button that opens the design-system popover, not a hover-only tooltip. The popover SHALL state what the status means, what it proves about the public site, and the next action, using one shared status description map for all seven statuses. The button SHALL have an accessible name containing the status, SHALL open and close with pointer, touch, Enter, Space, and Escape, SHALL return focus to the button on close, and SHALL keep content reachable at 375px width without horizontal page scrolling. The build-specific safe failure reason and correction SHALL remain visible beside the status rather than inside the popover only. No description SHALL claim the site was deployed from `pending`, `running`, `accepted`, `cancelled`, `unknown`, or `failed`; only `succeeded` SHALL say the build proved publication.

#### Scenario: Keyboard user inspects an accepted build
- **WHEN** a user tabs to the info button beside an `accepted` status and presses Enter
- **THEN** a popover explains the provider accepted the request, that Lace has not confirmed the public site changed, and to check the provider or retry, and Escape returns focus to the button

#### Scenario: Every status has a description
- **WHEN** Builds displays builds in each of the seven statuses
- **THEN** each status shows its own info button and popover text from the shared map, and an automated accessibility audit with an open popover reports no WCAG A/AA violation

#### Scenario: Narrow screen
- **WHEN** a user opens a status popover on a 375px wide screen
- **THEN** the popover content is fully visible and the page does not scroll horizontally

### Requirement: Builds detail shows provider tracking progress
The Builds detail view SHALL show the provider stage in human-readable form and the last successful check time when present, SHALL refresh while the selected build is `pending` or `running`, and SHALL show fixed explanation and next action text for each tracking reason: Pages build or deploy failure, cancellation, skip, missing Pages Read permission, deployment not found, rejected request, tracking timeout (naming the timeout setting), and tracking not configured. Reasons for `cancelled` and `unknown` builds SHALL be presented as guidance rather than as a failure, and no text SHALL claim publication for any status other than `succeeded`.

#### Scenario: Running tracked build
- **WHEN** an administrator views a `running` build at Pages stage `deploy`
- **THEN** the detail shows the provider ID, stage "Deploy", the last check time, and updates when the build finishes

#### Scenario: Unknown after timeout
- **WHEN** a user views an `unknown` build with `tracking_timeout`
- **THEN** the detail explains that tracking stopped at the deadline, tells them to check the deployment in Pages and retry or raise the timeout, and an administrator sees the retry action

### Requirement: Admin authorization affordances derive from session permissions
The admin application SHALL load the signed-in user's identity, role and
permission list from the validated authenticated session-summary contract, and
SHALL treat a missing, malformed or unauthenticated summary as no session. Every
authorization-dependent affordance SHALL be decided by one shared permission
check against that list:

- entry editing, saving and creation require `content:write`;
- publication requires `content:publish`;
- media upload, deletion and selection into editable fields require `media:write`;
- build request and retry require `settings:manage`;
- Users requires `users:manage`, and Settings requires `settings:manage`.

The role SHALL be used only for presentation, such as the user-menu label and
user-list badges. Admin source SHALL NOT compare the signed-in session's role
with role names to decide access, and an automated repository check SHALL fail
when it does. For the existing `admin`, `editor` and `viewer` roles, every
screen SHALL expose the same affordances as before this requirement.

#### Scenario: Viewer opens an entry
- **WHEN** a session without `content:write` opens an entry
- **THEN** the editor is read-only and offers no Save, Publish or block-editing
  controls

#### Scenario: Editor opens a draft
- **WHEN** a session with `content:write` but without `content:publish` opens a
  saved draft
- **THEN** it can edit and save but is offered no Publish action

#### Scenario: Role comparison is introduced in admin source
- **WHEN** admin source outside presentation helpers compares the session role
  with `"admin"`, `"editor"` or `"viewer"` to gate behavior
- **THEN** the repository's automated admin policy check fails

#### Scenario: Session summary is malformed
- **WHEN** the session-summary response fails contract validation
- **THEN** the admin treats the visitor as signed out and renders no protected
  content

### Requirement: Typed client routes cover the admin surface
The admin application SHALL provide typed client routes for `/login`,
`/content`, `/content/:modelKey`, `/content/:modelKey/:entryId`, `/media`,
`/builds`, `/users`, and `/settings`. Refreshing one of these client routes
through the configured API/admin composition SHALL render the corresponding
admin client route rather than an API or health fallback response. The content
landing and content-model routes SHALL present their remote-state behavior.

#### Scenario: A model-entry route is refreshed
- **WHEN** a browser refreshes `/content/posts/entry-123` through the admin
  deployment
- **THEN** the admin application renders the entry-route foundation and does
  not treat the path as an unknown API resource

#### Scenario: An invalid model key is presented
- **WHEN** a browser opens a content-model route whose parameter does not match
  the route's model-key grammar
- **THEN** the application renders its client not-found state without issuing a
  request for protected model data

### Requirement: Model navigation follows declaration order and supports collapsing
Within each Pages, Collections and Globals group, model links SHALL follow their relative declaration order in the configured content array, including after a configuration reload. The group order SHALL remain Pages, Collections, Globals, followed by the existing permitted resource groups. Empty and unauthorized groups SHALL retain existing omission rules. Reordering declarations SHALL change navigation order without changing structural identity or requiring content migration.

Each non-empty model group SHALL have a labelled keyboard-operable disclosure that reports its expanded state. Groups SHALL start expanded when the navigation mounts; collapsing one SHALL hide its links from the accessibility tree and keyboard sequence, and expanding it SHALL restore their configured order. Collapse state SHALL be transient and independent for each group; it SHALL NOT alter configuration or other users' navigation. Desktop navigation and the narrow-screen navigation sheet SHALL both support this behavior. The navigation SHALL retain one scrollable area rather than adding independent group scroll areas, so all groups and permitted resource links remain reachable at short viewport heights and with many models.

#### Scenario: Interleaved configuration order
- **WHEN** the content array declares page Z, collection B, page A and collection A in that order
- **THEN** Pages shows Z before A and Collections shows B before A, while the group order remains Pages then Collections

#### Scenario: Reorder without a content migration
- **WHEN** only model declarations are reordered and the configuration is reloaded
- **THEN** the sidebar reflects the new relative order and structural identities and synchronization classification remain unchanged

#### Scenario: Collapse and expand by keyboard
- **WHEN** a user collapses Pages with the keyboard
- **THEN** its disclosure reports collapsed, its links leave the tab order, and other groups remain unchanged; expanding restores its links in configured order

#### Scenario: Many models on a short screen
- **WHEN** expanded model groups exceed the available navigation height on desktop or in the mobile sheet
- **THEN** the user can scroll the navigation to reach every permitted link and collapse or expand each model group

### Requirement: Schedule is a protected Library destination for content readers

The desktop sidebar and mobile navigation sheet SHALL offer Schedule immediately after Builds to sessions with `content:read`, including when intake is closed. The protected `/schedule` route SHALL enforce the same permission before loading schedule data. Both views SHALL mark Schedule current and identify the screen as Schedule in the breadcrumb. The route SHALL retain the existing session guard, safe sign-in return and keyboard navigation.

#### Scenario: A viewer opens Schedule on a phone
- **WHEN** a signed-in viewer opens Library at 375 CSS pixels during an intake pause and activates Schedule after Builds
- **THEN** the sheet closes, the Schedule screen opens and the navigation identifies Schedule as current without offering Trash or schedule management

#### Scenario: A writer uses desktop navigation
- **WHEN** a session with read and write permissions opens Library in the sidebar
- **THEN** the items appear in order as Media, Trash, Builds and Schedule and selecting Results keeps the Schedule breadcrumb

#### Scenario: An anonymous visitor follows a Results link
- **WHEN** a signed-out visitor opens `/admin/schedule?view=results` on a configured installation
- **THEN** no protected data loads before authentication and signing in with read permission returns the visitor to Results

#### Scenario: A session lacks the read permission
- **WHEN** an authenticated session without `content:read` opens the route directly
- **THEN** Schedule is absent from both navigation surfaces and the route shows access denied without a schedule list request or cached rows
