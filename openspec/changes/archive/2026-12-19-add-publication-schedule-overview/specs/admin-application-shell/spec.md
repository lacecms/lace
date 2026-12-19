## ADDED Requirements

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
