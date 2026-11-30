## MODIFIED Requirements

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

## ADDED Requirements

### Requirement: Current sidebar navigation has a distinct visible indicator
A sidebar route marked current SHALL have a visible leading indicator in
addition to its selected surface. The link SHALL retain its current-page
semantics and its own distinct keyboard focus indication. The indicator SHALL
appear in both the persistent sidebar and the narrow-screen navigation sheet
for the same current route.

#### Scenario: The current route is visible in dark navigation
- **WHEN** a user opens Content and views its current item in the persistent sidebar or the navigation sheet in dark theme
- **THEN** the item has a leading indicator with at least 3:1 contrast against its own surface and remains identified as the current page by assistive technology
