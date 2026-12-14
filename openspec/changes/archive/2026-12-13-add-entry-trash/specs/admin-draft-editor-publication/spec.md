## MODIFIED Requirements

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
