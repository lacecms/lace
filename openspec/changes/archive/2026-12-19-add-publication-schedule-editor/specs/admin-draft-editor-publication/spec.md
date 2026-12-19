## ADDED Requirements

### Requirement: Readers see the appointment alongside live content

For every active page, collection entry and global, the editor SHALL show the current appointment or latest result to a session with `content:read` on both Node and Cloudflare. It SHALL keep the existing live status, draft revision and author separate. Pending work SHALL show Scheduled, the scheduler's display name and the requested instant in the viewer's local date, time, zone and date-specific UTC offset. Once due according to server time, pending work SHALL indicate that it is waiting for execution. The editor SHALL NOT claim completion based on elapsed time or expose internal identifiers, raw ISO timestamps or command metadata.

#### Scenario: A viewer opens a scheduled update
- **WHEN** a viewer opens a published page with a later scheduled draft
- **THEN** the live revision and status remain visible alongside the appointment and scheduler, with no management actions

#### Scenario: An overdue appointment remains pending
- **WHEN** the server reports a pending 09:00 appointment at 09:05 while the device clock reads 08:55 in the same zone
- **THEN** the card shows waiting for execution and the original requested time without initiating publication

#### Scenario: A schedule read is unavailable
- **WHEN** the editor cannot load or validate the schedule
- **THEN** it distinguishes unavailable or stale information from a successful empty read, offers recovery and blocks new schedule commands based on unknown state
- **AND** ordinary editing and immediate publication remain available according to permissions

### Requirement: Publication review distinguishes immediate and scheduled actions

Ordinary Publish SHALL open in immediate mode each time, retaining the existing clean publish and dirty Save and publish workflows. Only a session with `content:publish` SHALL have scheduling controls. Creating or replacing an appointment SHALL require available intake, a clean saved draft with a reviewed revision and fresh explicit consent, initially unchecked. Unsaved or unresolved draft changes SHALL require separate save or conflict recovery and renewed review. Selecting scheduling SHALL never save or publish implicitly.

Review SHALL explain that execution can be delayed, the latest saved draft at execution includes later saves by editors, imports and MCP even after the requested time, unsaved edits stay private and site delivery follows a build. It SHALL explain that a routed path is provisional, a global affects pages using it and a route-less record can appear on other pages. Globals and route-less records SHALL show no invented path. Review SHALL identify the appointment or previous result being replaced when applicable.

#### Scenario: A dirty publisher chooses scheduling
- **WHEN** an administrator switches from Save and publish to scheduling with unsaved edits
- **THEN** the dialog directs them to save separately and sends no save, publication or schedule mutation
- **AND** after saving, the new revision requires review and consent before scheduling

#### Scenario: Immediate publication stays the default
- **WHEN** the publisher dismisses a scheduling review and reopens Publish on a dirty form
- **THEN** confirming Save and publish runs the existing validation, save and immediate publication sequence without a schedule command

#### Scenario: A global is scheduled
- **WHEN** a publisher reviews a saved global
- **THEN** the dialog describes the effect on pages using that content after a build, names no URL and requires consent to include later saves

#### Scenario: Collection delivery varies by model
- **WHEN** a publisher reviews a routed entry and then a route-less record
- **THEN** the first review explains that the route is rechecked without reservation and the second describes pages using the record without a path

### Requirement: A local release minute identifies one future instant

The publisher SHALL choose a valid local calendar date and minute in the browser's zone. The editor SHALL reject a missing local minute and require explicit selection of an offset for a repeated minute. It SHALL show the local choice, zone, offset for that instant and corresponding UTC time before confirmation. It SHALL compare against server time, accept only future instants for new appointments and submit the selected instant once as canonical UTC. Changing the selection or zone SHALL require renewed review and consent.

#### Scenario: A local time does not exist
- **WHEN** the publisher enters 02:30 on 14 March 2027 in America/New_York before the spring transition
- **THEN** the dialog reports the missing minute and blocks submission without advancing it to 03:30

#### Scenario: The clock repeats a minute
- **WHEN** the publisher enters 01:30 on 7 November 2027 in America/New_York before the fall transition
- **THEN** confirmation waits for a choice between UTC−04:00 and UTC−05:00
- **AND** choosing UTC−05:00 shows 06:30 UTC and submits `2027-11-07T06:30:00.000Z` after consent

#### Scenario: The device clock is ahead
- **WHEN** the server reports 10:00 UTC, the device reads 10:20 UTC and the selected instant is 10:10 UTC
- **THEN** the device clock alone does not block the review and a server rejection if the minute has passed prompts a new choice

#### Scenario: Keyboard review and dismissal
- **WHEN** a publisher uses only the keyboard to select the mode, date, time, repeated offset and consent, then dismisses the dialog
- **THEN** controls have accessible names, errors identify their fields, focus stays inside the open dialog and returns to the trigger on dismissal without a write

### Requirement: Publishers manage an observed appointment independently of authorship

Any current browser publisher SHALL be able to schedule or change time under the admission rules and explicitly confirm cancellation of pending work even with a dirty form or disabled intake. A new PUT SHALL carry the reviewed saved revision, observed schedule version (explicit null only for verified absence), requested UTC instant and true latest-draft acknowledgement. A DELETE SHALL carry only the observed pending version in its body. Each new confirmation SHALL use a fresh idempotency key and prevent overlapping submissions, save shortcuts and lifecycle writes while pending. Success SHALL show the validated returned state without changing draft values or inferring a new publication. Actions SHALL announce the outcome and return focus to a surviving trigger or the publication section.

#### Scenario: The first appointment is confirmed
- **WHEN** a publisher sees an empty schedule with intake enabled, reviews saved revision 4 and explicitly accepts publication of the latest saved draft at a future instant
- **THEN** one PUT carries revision 4, a null expected version, the selected UTC instant and true acknowledgement with a new key
- **AND** the card shows the returned appointment without a draft save, immediate publication or build request

#### Scenario: A second publisher takes over
- **WHEN** a different publisher confirms a new time for a scheduled collection entry at saved revision 7
- **THEN** one PUT includes revision 7 and the reviewed version, and the card shows the returned scheduler and time while the prior publication remains live

#### Scenario: A new appointment replaces a result
- **WHEN** a publisher schedules a saved entry after a previous failed appointment
- **THEN** PUT uses the result's version and the returned pending appointment replaces that result

#### Scenario: Intake is disabled with edits in progress
- **WHEN** a publisher with unsaved work sees a pending appointment while intake is disabled
- **THEN** new scheduling and replacement are unavailable with an explanation, but cancellation requires only review of that appointment
- **AND** confirming cancellation sends one DELETE without a draft guard or save and retains the unsaved work and live state

#### Scenario: A role changes during review
- **WHEN** the current session loses publication permission while a review or retry is open
- **THEN** management actions disappear and the former publisher cannot submit or retry, while remaining read access still shows the appointment

### Requirement: Writers understand the effect of changes on pending publication

While an appointment is pending the editor SHALL warn writers before Save, including shortcut use, and in Revert review that the latest saved draft can be published automatically. Saving or reverting SHALL preserve the appointment. The editor SHALL explain the cancellation consequence of successful immediate publication, unpublication or moving to Trash when pending work is known. It SHALL retain existing validation, discard and impact safeguards and reconcile the actual server state without issuing an extra cancellation.

#### Scenario: An editor contributes to scheduled content
- **WHEN** a writer with no publication permission edits a scheduled draft
- **THEN** a warning is visible before saving and the writer sees no publish, schedule, reschedule or cancellation control
- **AND** saving advances the draft without changing the appointment or live revision

#### Scenario: Reverting a scheduled draft
- **WHEN** a writer opens Revert to published on a scheduled entry
- **THEN** the dialog explains both the existing loss of changes and that the appointment remains active after the revert

#### Scenario: Immediate publication succeeds
- **WHEN** an administrator publishes now despite a pending appointment
- **THEN** the editor refreshes the schedule and shows the returned cancellation reason without sending DELETE or losing the immediate build status

### Requirement: Schedule refresh and conflicts preserve local authoring

The editor SHALL refresh the schedule on entry and review open, focus, relevant lifecycle changes and bounded polling while visible. It SHALL stop polling on loss of access, departure or read failure, and support recovery. Refresh SHALL preserve dirty or unfinished input, validation, the editing baseline and navigation protection. A changed schedule version or a changed saved revision relevant to PUT SHALL invalidate the affected unsubmitted review. A 409 SHALL retire that attempt, announce the conflict, refresh schedule and entry and require fresh review before another command. Obsolete responses SHALL NOT overwrite a newer observation or another entry's state.

#### Scenario: Cancellation conflicts with a replacement
- **WHEN** a publisher attempts cancellation from an outdated screen with unsaved edits and receives 409
- **THEN** the editor keeps all edits, displays the replacement and requires confirmation of its version with a new key before cancelling it

#### Scenario: A newer revision arrives during review
- **WHEN** a focus refresh returns revision 8 during a consented review of revision 7
- **THEN** the publisher must review revision 8 and give fresh consent before a new PUT

#### Scenario: A different writer saves and execution finishes
- **WHEN** a visible editor with unfinished local input polls and discovers publication of a newer saved revision
- **THEN** it refreshes live information and shows the outcome while preserving the original save precondition, validation, dirty state and conflict recovery

#### Scenario: An old read resolves late
- **WHEN** a pending read returns after successful cancellation or after switching entries
- **THEN** it cannot restore the old appointment and polling for the previous entry ends on departure

### Requirement: Ambiguous schedule commands can be retried exactly

For an inconclusive PUT or DELETE the editor SHALL offer an explicit retry within the same mounted entry and authorized session using the original operation, entry, payload and idempotency key. A refresh or changed time SHALL NOT turn a retry into a new command. A definitive response SHALL retire the attempt. The editor SHALL show safe, actionable failures without exposing unvalidated bodies, silently issuing another write or discarding edits. Session changes and sign-out SHALL prevent reuse of another actor's data or attempts.

#### Scenario: The original acknowledgement was lost
- **WHEN** an accepted PUT loses its response, the time passes and the publisher retries after a refresh
- **THEN** the original UTC timestamp, revision, version, acknowledgement and key are replayed unchanged and a returned published result is displayed without creating another appointment

#### Scenario: A cancellation response is inconclusive
- **WHEN** a DELETE response cannot be validated and the publisher retries after reopening the review
- **THEN** the same cancellation key and pending version are sent even if the latest read changed, and a conflict requires fresh review

#### Scenario: A definite rejection requires correction
- **WHEN** the server rejects an invalid saved draft or time with 422, reports unavailable intake with 503 or reports an inactive entry with 404
- **THEN** the editor identifies the rejected input, unavailable scheduling or missing target respectively without claiming success, clearing local work or treating the rejection as an empty schedule

#### Scenario: Access fails during a request
- **WHEN** the API denies management with 403
- **THEN** the editor shows the denial without re-reading the session, redirecting or clearing local edits
- **AND** a 401 instead invokes existing session recovery and dirty-navigation protection

### Requirement: The latest schedule outcome distinguishes publication from delivery

The card SHALL distinguish Published, Already current, Cancelled and Failed, with the original requested instant and scheduler, actual completion time, actual revision where supplied and a readable reason for cancellation or failure. Only a published receipt SHALL link its target to Builds and follow a covering build using existing coverage and terminal-state rules. It SHALL keep the receipt distinct from local dispatch and never infer deployment from publication or missing history.

#### Scenario: A publisher returns in a different time zone
- **WHEN** a delayed publication requested for 12:00 UTC completes at 12:08 UTC at revision 9 and the publisher reopens in a UTC+05:30 zone
- **THEN** the card shows 17:30 requested and 17:38 completed, revision 9 and a Builds link for the receipt without rewriting the appointment

#### Scenario: Delivery fails after publication
- **WHEN** the receipt targets version 30 and persisted history shows a failed covering build for version 31
- **THEN** the result remains Published, the build failure is separate and the editor makes no claim that the release is live on the site

#### Scenario: No build target exists
- **WHEN** execution finds the draft already current, a publisher cancels or execution fails because the scheduler lost authority
- **THEN** the corresponding result shows the actual revision or reason without attributing another action's build to it
