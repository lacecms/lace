## MODIFIED Requirements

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
