# admin-draft-editor-publication Specification

## Purpose
Defines publication and lifecycle actions in the admin draft editor: concurrency, conflict recovery, publish, unpublish, revert, delete, duplicate and their confirmations.

## Requirements

### Requirement: The editor makes publication and draft concurrency explicit
The authenticated entry editor SHALL display, in plain language, the entry's
derived status (draft, published, or published with later changes), the live
revision and when it was published or that the entry is not published, the
current draft revision, the display name of the draft's last editor, and the
draft's update time. It SHALL also display the resolved canonical public path
when the model and draft make one available, and the latest build state known
to the editor. Times SHALL be shown relative to now with the absolute local time
available on demand. Publication details SHALL NOT display raw user or entry
identifiers or ISO timestamps. When no publish or unpublish attempt was made in
the editor, the build state SHALL say that no build was requested from the
editor, with a link to the Builds screen. After a publish or unpublish queued a
build for a published version, the editor SHALL follow persisted build history
and describe the build covering that version (target version greater than or
equal to it) as waiting to be recorded, pending, running, succeeded or failed,
preferring a succeeded, then active, then failed covering build, and SHALL stop
refreshing once the state is terminal. A failed state SHALL say the previous
release stays served and link to Builds. When build history cannot be loaded
the editor SHALL keep the dispatch result and the Builds link rather than
guess. When the current configured build site identity is known, the build
state SHALL name its label. The editor SHALL display the distinct result of the
most recent publish or unpublish attempt, including that it succeeded while its
build is pending, unavailable, rejected, or not dispatched; it SHALL not
represent a dispatch result or a recorded build outcome as confirmed
availability in Astro dev, a manual static deployment or a provider deployment.
Only an `admin` role SHALL be offered publication. Before an admin publishes,
the editor SHALL require explicit confirmation that names the draft revision
that will become live, or says that unsaved changes are saved first, and can be
cancelled. It SHALL then submit the current, or newly saved, draft revision
with a non-empty idempotency key. The browser SHALL retain that key while
retrying the same pending/failed network publish attempt and SHALL replace it
only after the attempt reaches a terminal server response or the user starts a
new confirmed publish attempt.

#### Scenario: An admin reviews publication state
- **WHEN** an admin opens a loaded entry with a collection slug and a current
  published snapshot
- **THEN** the editor shows its derived status, the live and draft revisions,
  the last editor's display name with a relative time, the resolved canonical
  public path, and a build state that does not claim a pending build has
  succeeded, without showing a user ID or an ISO timestamp

#### Scenario: No build was requested from the editor
- **WHEN** a user opens an entry and has not published or unpublished it from
  this editor
- **THEN** the build state says that no build was requested from the editor and
  links to the Builds screen

#### Scenario: A publication's build is followed
- **WHEN** an admin publishes and history later records a pending, then
  succeeded build whose target version covers the publication
- **THEN** the build state changes from pending to succeeded for that version,
  names the configured site label when known, and stops refreshing

#### Scenario: A covering build fails
- **WHEN** the covering build is recorded as failed
- **THEN** the build state says the previous release stays served and links to
  Builds without claiming the publication is visible on the site

#### Scenario: An editor cannot publish
- **WHEN** an `editor` opens a loaded entry
- **THEN** the editor does not offer a publish action, while the API remains the
  authorization boundary if a publication request is attempted independently

#### Scenario: An admin cancels publication
- **WHEN** an admin opens the publish confirmation and chooses Cancel
- **THEN** the dialog closes and no publication request is sent

#### Scenario: A confirmed publish is retried after a network failure
- **WHEN** an admin confirms publication and the browser cannot determine
  whether the request reached the server
- **THEN** a retry sends the same draft revision and idempotency key, and the UI
  uses the server's eventual one-publication result rather than creating a new
  attempt

### Requirement: Revision-conflict recovery preserves local authoring
When a complete-draft save or publish receives `CONTENT_REVISION_CONFLICT`, or
when a background read detects a newer revision while the open draft has unsaved
changes, the editor SHALL retain all current local form values and dirty state and SHALL
present an accessible conflict recovery state. That state SHALL offer explicit
actions to reload the current server draft or copy a stable JSON representation
of the local complete draft. Reloading SHALL replace local values only after
the user selects that action; copying SHALL not mutate the form. The editor
SHALL NOT automatically merge, reload, resubmit, or overwrite the local draft
after a revision conflict.

#### Scenario: A concurrent save conflicts
- **WHEN** a writer saves a changed draft and the API returns
  `CONTENT_REVISION_CONFLICT`
- **THEN** the writer's current title, slug, fields, and ordered blocks remain
  editable, and the editor offers reload-server-draft and copy-my-JSON actions

#### Scenario: Reload is explicitly chosen
- **WHEN** a writer selects reload-server-draft from a revision-conflict state
- **THEN** the editor fetches and adopts the validated current server draft,
  clears the conflict state, and does not issue another save or publish request

#### Scenario: Copy preserves the conflicted form
- **WHEN** a writer selects copy-my-JSON from a revision-conflict state
- **THEN** the editor copies the local complete-draft representation and leaves
  the same local values and conflict recovery state visible

#### Scenario: A background read reveals the conflict before any write

- **WHEN** a newer draft arrives while the local form has unsaved changes
- **THEN** an accessible alert explains that the draft changed elsewhere, and offers Reload server draft and Copy my JSON without requiring an attempted save
- **AND** copying includes the local draft's content and block order, excludes editor-only transient state and leaves unfinished controls intact

#### Scenario: Explicit reload fails and the writer retries

- **WHEN** a writer selects Reload server draft and the read fails with a recoverable error
- **THEN** the editor shows the failure, retains local input, the baseline revision and the recovery actions, and allows retry
- **AND** when a retry returns a validated current draft for the same entry, the editor adopts its values and revision, clears unfinished input and the alert, and shows a clean form without sending a write

#### Scenario: Save and publish encounters a conflict already detected by a read

- **WHEN** an authorized writer confirms Save and publish with valid local edits based on revision 4 after a refresh has reported revision 5
- **THEN** the save uses revision 4, and a revision conflict preserves the local form and sends no publish request

### Requirement: Later draft edits remain separate from public output
After a successful publication, the editor SHALL adopt the returned entry as
its baseline and continue to treat later complete-draft edits as unpublished
local/draft changes. It SHALL present the current published snapshot separately
from the editable draft and SHALL not claim that a subsequent save changed the
published public output unless a later publication succeeds.

#### Scenario: A later save follows publication
- **WHEN** an admin publishes an entry and then saves a changed draft without
  publishing again
- **THEN** the editor shows the newer draft revision as unpublished changes and
  retains the prior published state/path as the current public output

### Requirement: The editor offers entry lifecycle actions in one menu
The entry editor SHALL offer an "Entry actions" menu button in the shell header, after Save and Publish, when the signed-in user has `content:write` or `content:publish`. The menu SHALL be operable by keyboard and SHALL contain only the actions that the user's permissions and the entry's state allow; when they allow none, the menu SHALL say that no actions are available, so the button keeps its place and focus after an action:

- Duplicate: `content:write` and a collection entry.
- Revert to published: `content:write`, a published entry, and a saved draft whose revision differs from the published revision or a form with unsaved changes.
- Unpublish: `content:publish` and a published entry.
- Move to trash: `content:write`, a collection entry, and `content:publish` when the entry is published.

Page entries SHALL NOT offer Duplicate or Move to trash. A viewer SHALL see no menu. The menu SHALL be a convenience; the API SHALL remain the authorization boundary. Each action SHALL be unavailable while another lifecycle, save or publish request of the editor is pending. A failed action SHALL keep its dialog open with the error, SHALL keep the form values and dirty state, and SHALL NOT change the displayed entry. On success, focus SHALL return to the menu button unless the action navigates away.

#### Scenario: An admin opens the menu of a published collection entry
- **WHEN** an admin opens the entry actions menu of a published collection entry whose saved draft has later changes
- **THEN** the menu offers Duplicate, Revert to published, Unpublish and Move to trash

#### Scenario: An editor opens the menu of a published collection entry
- **WHEN** an editor opens the entry actions menu of a published collection entry without draft changes
- **THEN** the menu offers Duplicate only

#### Scenario: An editor opens the menu of a draft-only collection entry
- **WHEN** an editor opens the entry actions menu of a collection entry that was never published
- **THEN** the menu offers Duplicate and Move to trash

#### Scenario: An admin opens the menu of a published page
- **WHEN** an admin opens the entry actions menu of a published page whose draft matches its publication
- **THEN** the menu offers Unpublish only

#### Scenario: A viewer opens an entry
- **WHEN** a viewer opens any entry
- **THEN** the editor shows no entry actions menu

### Requirement: Unpublish is confirmed with its public consequence
Choosing Unpublish SHALL open a confirmation dialog that can be cancelled. It SHALL say that the entry's public path stops working after the next site build, that the draft and its unsaved changes are kept, and that publishing again makes the current draft public. For a page it SHALL say that the page's fixed path will return 404 after the next build. For a global the dialog SHALL ask to unpublish the site content and SHALL say that pages showing it fall back to their defaults after the next site build, without naming a path. For an entry of a route-less collection the dialog SHALL say that the entry disappears from the pages that list it after the next site build, without naming a path or saying that a path stops working. Confirming SHALL send one unpublish request with the publication the editor displays as the expected published snapshot and with a new idempotency key. A retry of the same attempt after a network failure SHALL reuse that key. On success the editor SHALL adopt the returned entry without discarding unsaved form changes, SHALL show the entry as not published, SHALL follow the queued build in the publication card as it does after a publication, and SHALL announce the result. When the publication changed or disappeared in the meantime, the dialog SHALL show the API's conflict or not-published error and SHALL offer to reload the entry.

#### Scenario: An admin unpublishes a collection entry
- **WHEN** an admin confirms Unpublish for a published collection entry
- **THEN** one unpublish request carries the displayed publication and an idempotency key, the publication card reads "Not published" and follows the queued build, and the draft revision is unchanged

#### Scenario: An admin unpublishes a page
- **WHEN** an admin opens Unpublish for a published page
- **THEN** the confirmation says that the page's fixed path will return 404 after the next build

#### Scenario: An admin unpublishes a global
- **WHEN** an admin opens Unpublish for the published `settings` global
- **THEN** the confirmation asks "Unpublish this site content?" and says that pages showing it fall back to their defaults after the next site build

#### Scenario: An admin cancels Unpublish
- **WHEN** an admin opens Unpublish and chooses Cancel
- **THEN** no request is sent and focus returns to the entry actions menu button

#### Scenario: Unpublish keeps unsaved changes
- **WHEN** an admin with unsaved changes in the form unpublishes the entry
- **THEN** the form keeps the unsaved values and the dirty state after the entry reads as not published

#### Scenario: The publication changed elsewhere
- **WHEN** an admin confirms Unpublish and the API reports a revision conflict
- **THEN** the dialog stays open with the error and a reload action, and the entry stays displayed as published

#### Scenario: An admin unpublishes a route-less entry
- **WHEN** an admin opens Unpublish for a published entry of the route-less
  `testimonials` collection
- **THEN** the confirmation says that the entry disappears from the pages that
  list it after the next site build and names no path

### Requirement: Revert to published is confirmed with what is lost
Choosing Revert to published SHALL open a confirmation dialog that can be cancelled. It SHALL say that the draft is replaced with the published version and SHALL list what is lost: the saved draft changes since the last publication when the saved draft differs from the publication, and the unsaved changes in the form when the form is dirty. When the saved draft differs from the publication, confirming SHALL send one revert request with the displayed draft revision as the expected revision, SHALL replace the form values with the returned draft, and SHALL show the entry as published. When only the form differs from a saved draft that matches the publication, confirming SHALL discard the unsaved changes locally without a request. A revision conflict SHALL keep the dialog open with the error and SHALL keep the local form values.

#### Scenario: A writer reverts saved draft changes
- **WHEN** a writer confirms Revert for a published entry whose saved draft revision is ahead of its publication
- **THEN** one revert request carries the displayed draft revision, the form shows the published title, slug, fields and blocks, the entry reads as published, and no publish or build request is sent

#### Scenario: A writer reverts unsaved changes only
- **WHEN** a writer has unsaved changes on a published entry whose saved draft matches its publication and confirms Revert
- **THEN** no request is sent and the form shows the saved draft without unsaved changes

#### Scenario: The confirmation lists both losses
- **WHEN** a writer with unsaved changes opens Revert for an entry whose saved draft is ahead of its publication
- **THEN** the confirmation names the saved draft changes since the last publication and the unsaved changes as lost

### Requirement: Deletion from the editor is confirmed in proportion to its effect

Choosing Move to trash SHALL open a cancellable confirmation dialog naming the saved title and explaining that only the latest saved draft can be restored. For published entries it SHALL explain that the publication leaves the site on the next build and must be published again after restore. Neither case SHALL require typed input. Existing URL and typed reference reviews SHALL still apply. Confirmation SHALL send one DELETE guarded by the displayed revision. Success SHALL return to the collection list without a second discard prompt, remove the row, focus the collection heading and announce the move with Undo. Failure SHALL keep the dialog, error and local edits visible.

#### Scenario: An admin deletes a published entry
- **WHEN** an administrator chooses Move to trash for published "First post"
- **THEN** the dialog explains publication removal and allows confirmation after the applicable checks without entering the title

#### Scenario: A writer deletes a draft-only entry with unsaved changes
- **WHEN** a writer accepts the loss of local edits and confirms a draft-only move
- **THEN** no implicit save occurs, the list opens with focus on its heading and Undo can recover only the saved work

#### Scenario: A mistyped title
- **WHEN** an administrator moves an entry from the editor, then opens Delete permanently in Trash and mistypes the saved title
- **THEN** the move required no typed input, permanent deletion remains disabled and the saved draft remains recoverable

#### Scenario: A writer cancels
- **WHEN** the writer dismisses the confirmation
- **THEN** no DELETE is sent, the current edits remain and focus returns to the menu

### Requirement: Duplicate opens the copy
Choosing Duplicate SHALL send one duplicate request with the displayed draft revision as the expected revision, without a confirmation dialog. The copy SHALL be made from the last saved draft. On success the editor SHALL announce the copy and navigate to it; when the form has unsaved changes, the existing discard-changes prompt SHALL apply to that navigation, and choosing to stay SHALL keep the form and leave the copy in the collection. A failure SHALL be shown in the editor without navigation.

#### Scenario: A writer duplicates a clean entry
- **WHEN** a writer chooses Duplicate on the saved entry "First post"
- **THEN** one duplicate request is sent and the editor opens "First post (copy)" without a slug

#### Scenario: A writer duplicates with unsaved changes
- **WHEN** a writer with unsaved changes chooses Duplicate
- **THEN** the copy is created from the last saved draft and the discard-changes prompt asks before the editor opens the copy

### Requirement: Publish saves unsaved changes first
When the draft form has unsaved changes, the admin's publish control SHALL read "Save and publish" and SHALL remain available. Its confirmation SHALL say that the unsaved changes are saved as a new draft revision that then becomes the public version. Confirming SHALL first validate the form. When validation fails, the dialog SHALL close, no save or publish request SHALL be sent, and the validation summary SHALL take focus. Otherwise the editor SHALL send one complete-draft save and, only after it succeeds, one publish request for the saved revision with a new idempotency key. When the save fails, no publish request SHALL be sent and the editor SHALL present the save failure exactly as for Save, including server validation issues and revision conflicts. When the publish request fails after the save succeeded, the editor SHALL keep the saved draft and SHALL offer the existing publish retry with the same idempotency key. While the save and publish run, both Save and the publish control SHALL be unavailable.

#### Scenario: An admin saves and publishes in one action
- **WHEN** an admin changes the title and confirms Save and publish
- **THEN** one draft save is sent, then one publish request for the new revision, and the entry reads as published at that revision with no unsaved changes

#### Scenario: Local validation blocks save and publish
- **WHEN** an admin clears a required field and confirms Save and publish
- **THEN** no save or publish request is sent and the validation summary takes focus

#### Scenario: The server rejects the save
- **WHEN** an admin confirms Save and publish and the save returns validation issues
- **THEN** no publish request is sent, the issues appear at their locations and in the summary, and the unsaved values remain

#### Scenario: Publishing fails after the save
- **WHEN** the save succeeds and the publish request cannot reach the server
- **THEN** the editor shows the saved revision without unsaved changes and Retry publish resends the same revision and idempotency key

### Requirement: A published entry links to its page on the site
When the entry is published, the model resolves a public path, and the deployment configures the build site's URL, the publication card SHALL present the path as an "Open on site" link to that path resolved against the site URL, opening in a new browsing context without referrer or opener access. Its accessible name SHALL include the path and SHALL say that it opens in a new tab. When the entry is not published, the path SHALL stay as text marked as not yet public. When no site URL is configured or the site identity cannot be read, the path SHALL stay as text.

#### Scenario: A published post with a configured site URL
- **WHEN** a user opens the published entry at `/posts/first-post` and the site URL is `https://example.com/blog/`
- **THEN** the publication card links "Open on site" to `https://example.com/blog/posts/first-post` in a new tab

#### Scenario: No site URL is configured
- **WHEN** a user opens a published entry and the build-site identity has no URL
- **THEN** the publication card shows the public path as text without a link

### Requirement: Destructive dialogs show link impact and require acknowledgment

Move to trash and Unpublish dialogs in entry screens and collection rows SHALL load the
paginated URL impact view, expose all entities and locations through continuation,
distinguish published-visible links from draft and hidden links, and explain
the post-build non-navigating fallback. Published-visible impact SHALL require
an initially unchecked explicit acknowledgment before a new destructive
submission is enabled. A coherent result containing only draft, hidden or no
incoming links SHALL allow a new submission without that checkbox, subject to
the existing lifecycle and typed reference checks.

The acknowledgment SHALL bind to the exact server receipt shown for the current
dialog session, target and action. Source pages and any location pages shown in
the review SHALL agree on that receipt. A successful refresh or continuation
with the same receipt SHALL preserve the acknowledgment within that review.
During active loading or read failure the dialog SHALL block new submission and
distinguish the read state from zero usages. Continuations SHALL remain available
on demand.

A changed receipt, mixed receipts, or an HTTP 409 indicating changed or
unacknowledged URL impact SHALL invalidate the prior acknowledgment. The dialog
SHALL announce the change and show current, coherent impact before allowing
another confirmation. A discarded acknowledgment SHALL stay cleared even if
its former receipt appears again, and opening a new review SHALL start with
fresh consent. A new submission that requires consent SHALL send the exact
receipt the editor explicitly acknowledged.

The dialog SHALL preserve local editor content, existing focus return, typed
reference checks, permissions and target revision error handling. Within an
open Unpublish dialog a retry of a submitted request after a network failure
SHALL keep its original expected publication, idempotency key and URL
acknowledgment. If the review has since changed, the dialog SHALL identify
retrying that request as a retry of the prior submission and SHALL require a
definite response before starting a new unpublish attempt. A rejection for URL
impact SHALL retire the old attempt and require review of the current impact.

#### Scenario: Impact lookup fails
- **WHEN** an incoming source or requested location page fails to load
- **THEN** the dialog displays retryable failure, does not present it as zero usages and blocks a new destructive submission

#### Scenario: Background refresh replaces acknowledged impact
- **WHEN** a successful background read replaces receipt A and its visible incoming URL usages with receipt B and different usages in an open Move to trash or Unpublish dialog
- **THEN** the dialog announces the change, displays B's usages with consent cleared and blocks a new submission until the editor explicitly checks the box for B
- **AND** the next new submission sends B's acknowledged receipt

#### Scenario: A continuation belongs to another review
- **WHEN** a source or location continuation returns receipt B while the displayed review uses A
- **THEN** the dialog invalidates consent and refreshes from the first source page without displaying the mixed pages as one review
- **AND** a later response carrying A does not restore the discarded acknowledgment

#### Scenario: More pages arrive for the same review
- **WHEN** a background refresh or an on-demand continuation succeeds with the same receipt throughout the open review
- **THEN** the dialog presents the loaded locations and retains any consent for that receipt

#### Scenario: Incoming set changes
- **WHEN** Move to trash or Unpublish returns `CONTENT_LINK_IMPACT_CHANGED` or `CONTENT_LINKS_IN_USE` for the submitted URL impact
- **THEN** the dialog stays open, announces the change, reloads the review and requires renewed consent if published-visible links remain
- **AND** any unsaved editor content remains recoverable

#### Scenario: Refresh removes the last published-visible link
- **WHEN** a successful refresh replaces acknowledged published-visible impact with a receipt for draft, hidden or no impact
- **THEN** the dialog shows that result without the published-link checkbox and permits a new submission once the other lifecycle checks pass

#### Scenario: Consent belongs to one dialog session
- **WHEN** an editor closes and reopens a destructive dialog, or its target or action changes, and published-visible impact is shown
- **THEN** the checkbox starts unchecked even if a receipt from an earlier review is cached

#### Scenario: Network retry after the review changes
- **WHEN** an Unpublish response is lost after submission with receipt A and a successful refresh then shows receipt B
- **THEN** the prior submission can be retried only with its original request data and idempotency key
- **AND** if that retry returns an impact conflict, a subsequent new attempt requires fresh consent for the current published-visible impact and a new key

### Requirement: Publication of a route-less entry names no path
The publication card of an entry of a route-less collection SHALL show its
status, revisions, editor, times and build state like any entry, and SHALL
show no public path, not-yet-public path text or "Open on site" link. The
publish confirmation and result announcement SHALL name no path.

#### Scenario: A published testimonial
- **WHEN** an admin opens a published `testimonials` entry while a site URL is
  configured
- **THEN** the publication card shows the publication and build state and no
  path or "Open on site" link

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
