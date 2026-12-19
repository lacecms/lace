## ADDED Requirements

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
