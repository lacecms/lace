## ADDED Requirements

### Requirement: Schedule operations are session-only on both runtimes

Node and Worker SHALL expose the three entry schedule methods and the schedule list through the same versioned application. All responses, including errors, SHALL carry `Cache-Control: no-store`. Both reads SHALL require a browser session with `content:read`. PUT and DELETE, including replays, SHALL require a session with `content:publish` and the existing browser mutation origin and CSRF protections. Bearer credentials SHALL have no cookie fallback. No new import or MCP operation SHALL be granted.

#### Scenario: A session is missing
- **WHEN** a client without a valid session requests a schedule or list
- **THEN** the API returns 401 with `WWW-Authenticate: Session realm="lace"` and no protected information

#### Scenario: Credentials are constrained
- **WHEN** an editor or viewer attempts a mutation, a Bearer client presents even a valid session cookie on any schedule route, or a mutation has an untrusted origin
- **THEN** the API returns 403 without schedule disclosure, replay or mutation

### Requirement: Schedule handlers preserve committed decisions and replay order

After authentication, authorization and shape validation, the API SHALL use the existing management command with the session actor, entry and canonical input. It SHALL recognize the latest matching key before mutable admission checks. Identical retries SHALL return the current committed state. Changed operation or canonical input under that actor's latest key for the entry SHALL conflict. Stale commands SHALL NOT overwrite successors. Production compositions SHALL keep intake disabled until deployment activation. Reads, authorized replay and cancellation SHALL remain available independently of intake.

#### Scenario: A publisher schedules an update for live content
- **WHEN** a publisher confirms a valid saved draft at a strictly future instant with enabled intake
- **THEN** PUT and reload show the committed pending appointment and version while the entry ETag, public reads, build export and build work stay unchanged

#### Scenario: Admission fails
- **WHEN** a fresh PUT with current observations requests now or earlier, lacks consent, or fails saved draft, route or dependency validation with intake enabled
- **THEN** the API returns 422 and preserves all previous work and content

#### Scenario: Intake is unavailable
- **WHEN** a publisher submits a valid new or replacement PUT with current observations in the paused composition
- **THEN** the API returns 503 and GET still reports disabled intake and the unchanged record or absence

#### Scenario: Two tabs race
- **WHEN** two publishers submit valid replacements with different times for the same pending version
- **THEN** one PUT returns 200, the other returns 409 and both readers can GET the winning appointment

#### Scenario: A save overtakes admission
- **WHEN** a draft save invalidates the reviewed revision before PUT commits
- **THEN** PUT returns 409 and leaves the previous schedule unchanged

#### Scenario: Keys are local to the actor and entry
- **WHEN** B replaces A's appointment using the same key text with the current version, or A uses that text for a different entry
- **THEN** each request is evaluated as a new command and cannot replay A's previous response

#### Scenario: The original acknowledgement was lost
- **WHEN** the same actor retries an accepted PUT after processing and intake pause, supplying the original revision through an equivalent strong tag
- **THEN** the API returns 200 with the current receipt despite the elapsed time and creates no appointment or build
- **AND** changing the time or using DELETE under that same key returns 409

#### Scenario: Cancellation supersedes the original PUT
- **WHEN** a cancellation commits, its identical retry arrives, then the original PUT is retried
- **THEN** DELETE replay returns the same cancelled result and the superseded PUT returns 409 without recreating work

#### Scenario: Publication beats cancellation
- **WHEN** the controlled processor commits publication before DELETE can cancel the observed pending version
- **THEN** DELETE returns 409 and GET identifies the completed publication with its revision and target version, leaving it live

### Requirement: The API description covers the schedule surface

Generated and live OpenAPI SHALL describe all four mounted operations even during intake pause, with session-only security, applicable path, body, query and header constraints, response variants and enforced errors. Schedule registration SHALL leave existing entry, public and delegated contracts intact.

#### Scenario: A client inspects the paused API
- **WHEN** a client reads OpenAPI on either runtime before intake activation
- **THEN** both mutations require the key, PUT describes revision alternatives and unavailable intake, DELETE describes cancellation, and list documentation includes the two views, limit bounds and cursor errors
