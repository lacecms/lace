## MODIFIED Requirements

### Requirement: A details panel describes one media item
Activating a tile or list row SHALL open a details panel for that item, labelled by its filename, that SHALL show a larger preview of the original file through the authenticated admin preview endpoint, type, dimensions or an unknown marker, human-readable size, uploader display name, upload date, and lifecycle status. The panel SHALL load the item's usage from the API and SHALL list each visible using entry by title with a link to its editor for active entries or an In trash label for retained entries, its content model, its entry status, and each location as an entry field or a block field together with whether the draft, the published version, or both use it. When the API returns fewer entries than the usage count, the panel SHALL say that more entries use the item than are shown. It SHALL distinguish usage loading and failure from "not used". The panel SHALL offer copying the item's public media URL and SHALL explain that the public URL serves the file only once published content uses it; it SHALL confirm a successful copy and report a failed copy. The panel SHALL be keyboard operable, SHALL trap focus while open, SHALL close on Escape, and SHALL return focus to the tile or row that opened it.

#### Scenario: A used image is inspected
- **WHEN** an editor opens the details of an image used in the draft of entry "Launch" through the hero block's image field
- **THEN** the panel lists "Launch" with a link to its editor and a block location for the hero image field marked as used by the draft

#### Scenario: Usage is truncated
- **WHEN** the item's usage count is 60 and the API returns 50 using entries
- **THEN** the panel lists the 50 entries and states that more entries use the item than are shown

#### Scenario: Usage fails to load
- **WHEN** the usage request fails
- **THEN** the panel shows an accessible error for usage and does not claim the item is unused

#### Scenario: The public URL is copied
- **WHEN** a user activates copy URL and the clipboard accepts the text
- **THEN** the item's public media URL is copied and a confirmation is announced

#### Scenario: The panel closes from the keyboard
- **WHEN** a keyboard user opens the details of a tile and presses Escape
- **THEN** the panel closes and focus returns to that tile

#### Scenario: An animated GIF is opened
- **WHEN** a reader activates a grid tile or list row for an active animated GIF
- **THEN** the details panel requests the original GIF through the authenticated preview endpoint and shows its animation

### Requirement: Media deletion remains confirmed and recoverable
The media details panel SHALL offer deletion of an active item to a permitted writer after explicit confirmation. An unused item takes the ordinary deletion path. The panel SHALL label `deleting` as pending asynchronous removal and offer retry for `delete_failed`.

For a used item the panel SHALL wait for complete usage information. While usage loads, on a read error, or when the list is truncated, deletion SHALL be unavailable. For truncation the panel SHALL explain the 50-entry limit. For published usage it SHALL disable deletion, name each listed entry whose published version uses the item and explain that the published use must be released. For a published-only use it SHALL link to the entry and explain that publishing the edited draft or unpublishing the entry releases that use.

For retained usage the panel SHALL mark each visible retained owner `In trash`, disable ordinary and detaching deletion even for administrators and explain that the owner must be restored and edited or permanently purged. It SHALL NOT link to an inactive editor. For users without Trash access, protected uses SHALL reveal no private owner details.

For complete, active draft-only usage the panel SHALL also require content editing permission. Its confirmation SHALL name each affected entry, explain that only those drafts lose the media, and warn that a missing required field can block publication and an open editor will need to reload.

After confirmation, the library SHALL compare the admitted IDs with the displayed set, send matching entry steps sequentially at their admitted revisions, then finish. A different set SHALL require fresh review before editing. The library SHALL show the number of acknowledged steps out of the confirmed total and offer continuation when the same account returns to the item on the same browser and installation. It SHALL replay an interrupted step with its original revision and stop on conflict or loss of permission.

The library SHALL refresh affected entries, lists and usage after success or possible partial progress. Only a validated final receipt SHALL cause the library to announce that this request queued deletion. On rejection it SHALL preserve the item, show a non-sensitive reason, and explain that some drafts may already have changed if a step was attempted. Controls SHALL support keyboard operation and restore focus predictably when confirmation closes. The API remains authoritative for permission and reference checks.

#### Scenario: An unreferenced item is queued for deletion
- **WHEN** a permitted writer confirms deletion and the API accepts the request
- **THEN** the item is shown as deleting until subsequent remote state confirms its removal

#### Scenario: Deletion is cancelled
- **WHEN** a writer opens the deletion confirmation and cancels it
- **THEN** no deletion request is sent and focus returns to the delete action

#### Scenario: A referenced item cannot be deleted
- **WHEN** the API refuses deletion because content references the item
- **THEN** the item remains in the library and the writer sees the failure without a success claim

#### Scenario: A used item offers guidance instead of deletion
- **WHEN** a writer opens the details of an item whose usage count is 2 and one listed entry's published version uses it
- **THEN** the delete action is unavailable and the panel names that entry as needing its published version to stop using the item first

#### Scenario: A published-only usage explains that publishing releases it
- **WHEN** the only listed entry uses the item in its published version but no longer in its draft
- **THEN** the panel says that publishing or unpublishing that entry releases the item, with a link to the entry

#### Scenario: Draft-only usage is deleted after confirmation
- **WHEN** an editor opens an item used only in the drafts of "Hello" and "About", confirms the dialog that names both entries, and the API accepts the request
- **THEN** the request asks for draft detaching, the item is shown as deleting, and the entries' cached state is refreshed

#### Scenario: Truncated usage cannot be detached
- **WHEN** the item's usage count is 60 and the panel lists 50 entries
- **THEN** the delete action is unavailable and the panel says that more entries use the item than can be changed at once

#### Scenario: A failed deletion is retried
- **WHEN** a permitted writer retries a `delete_failed` item and the API accepts the request
- **THEN** the item returns to a pending deletion state without claiming the object has already been removed

#### Scenario: Closing the tab between steps
- **WHEN** an editor confirms 50 drafts, closes the tab after several saves and returns to the item
- **THEN** the editor can continue the original set, a lost acknowledgment causes no second revision increment, and the library shows pending deletion only after the final receipt

#### Scenario: A newly using entry needs fresh review
- **WHEN** the dialog named two entries and admission returns a different set
- **THEN** the library refreshes usage for confirmation and sends no entry step

#### Scenario: An interrupted operation cannot resume under another account
- **WHEN** a different editor signs in on a browser with a saved detach plan
- **THEN** that account cannot resume the first editor's confirmation

#### Scenario: An image belongs to one active draft and one retained draft
- **WHEN** an administrator opens the image's details
- **THEN** the retained owner is marked In trash and deletion and draft detachment are unavailable
