# admin-media-library Specification

## Purpose

Defines the browser-admin media library for finding, uploading, previewing, reusing, and safely deleting private media through the authenticated API.

## Requirements

### Requirement: Authenticated users can browse and preview media
The `/media` route SHALL show validated media metadata in bounded pages and request subsequent pages using the server's opaque cursor. It SHALL distinguish loading, empty, no-match, and failed list states. It SHALL present items either as a grid of image tiles or as a list, and each item SHALL show its filename and a status indication when it is not active; the list view SHALL additionally show type, dimensions when known, size, uploader display name, upload date, and usage count. It SHALL obtain grid and list thumbnails through the authenticated admin thumbnail endpoint, including for unpublished media, without exposing an object key, storage URL, or credential. A thumbnail SHALL load when its tile or row approaches the viewport and SHALL show the first frame of a GIF as a still image. A failed or unavailable thumbnail SHALL leave the item's metadata, open action and a visible fallback accessible. Browsing and thumbnail failure SHALL NOT initiate an original image request. No library surface SHALL show a raw user ID.

#### Scenario: A library has another page
- **WHEN** an authenticated user loads media and the response has a next cursor
- **THEN** the user can request the next page and inspect its items without decoding the cursor

#### Scenario: An unpublished image is previewed
- **WHEN** an authenticated user opens a library item that is not referenced by published content
- **THEN** its image preview is read through the admin preview endpoint and no private storage location appears in the browser response

#### Scenario: Loading or preview fails
- **WHEN** a media page or image preview fails to load
- **THEN** the UI presents an accessible failure or fallback and does not portray it as an empty successful library

#### Scenario: Previews load lazily
- **WHEN** the library renders a page of tiles
- **THEN** each thumbnail is requested with deferred loading rather than eagerly for off-screen tiles

#### Scenario: The list view shows item facts
- **WHEN** a user switches to the list view
- **THEN** each row shows a thumbnail, filename, type, dimensions or an unknown marker, size, uploader display name, upload date, and usage count

#### Scenario: An existing GIF appears in grid and list
- **WHEN** a reader browses an existing unpublished animated GIF in either view
- **THEN** its thumbnail shows the first frame without animation and without requesting the original

### Requirement: Permitted writers can upload verified media with recoverable feedback
The library SHALL offer upload only to roles allowed to write media. A writer SHALL be able to choose several files at once and SHALL be able to drop files anywhere over the library; the drop target SHALL be visibly indicated while files are dragged over it. The library SHALL identify the accepted size and image-format constraints before submission and SHALL check each file's type and size in the browser before sending it, reporting a local rejection for that file without sending it. Each accepted file SHALL be uploaded to the authenticated media API with its own visible state: queued, uploading with byte progress when the browser reports it, uploaded, or failed with the non-sensitive server error for that file. One file's failure SHALL NOT prevent or undo the other files' uploads. A server-rejected or network-failed file SHALL offer retry; a locally rejected file SHALL require choosing another file. Confirmed uploads SHALL appear as active items in the library without a manual refresh. The API remains authoritative for binary validation and permission.

#### Scenario: An editor uploads an image
- **WHEN** an editor uploads a valid supported image and the API confirms creation
- **THEN** the library shows the uploaded active item, allows preview and reuse, and ends the upload progress state

#### Scenario: An upload is rejected
- **WHEN** a selected file is oversized, has an unsupported format, or the server rejects its bytes
- **THEN** an accessible error is shown for that file, no successful item is added for it, and the user can select another file or retry

#### Scenario: Several files are dropped with mixed results
- **WHEN** an editor drops three files: a valid PNG, a PDF, and a valid JPEG that the server rejects
- **THEN** the PNG is uploaded and reported as uploaded, the PDF is reported as an unsupported type without any request being sent for it, and the JPEG is reported with the server's error and a retry action

#### Scenario: Upload progress is reported per file
- **WHEN** an upload reports that half of a file's bytes have been sent
- **THEN** that file's row shows 50% progress while other files keep their own states

#### Scenario: A viewer opens the library
- **WHEN** a viewer browses the library
- **THEN** read and preview controls are available while upload, drop-zone, and deletion controls are absent

#### Scenario: An editor uploads an animated GIF
- **WHEN** an editor drops a valid 4 MiB animated GIF into the library
- **THEN** it passes the local type check, is uploaded, and its item is
  labelled GIF and appears under the GIF type filter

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

### Requirement: Library search, type filter, sort, and view are URL state
The `/media` route SHALL keep its filename search term, type filter, tag filter, sort order, and grid or list view in the route's URL search parameters and SHALL request media from the API with exactly the search, type, tags, and sort values. The tag filter SHALL hold up to five tags combined with AND, entered through the shared tag input in the compact toolbar form defined by the toolbar requirement, shown as removable chips, with an accessible name and description stating that items must have all of them. Opening or reloading a library URL with these parameters SHALL restore the same search box contents, type filter, tag filter, sort order, view, and results. Unsupported type, sort, or view values, search terms that are blank or longer than the API accepts, and tags that are not valid after normalization SHALL be ignored rather than causing an error; tags SHALL be normalized, deduplicated, and sorted in ascending order, and only the first five of that order SHALL be kept. Default values (no search, all types, no tags, newest first, grid view) SHALL not be written to the URL. Search input SHALL update the URL after the user pauses typing without adding a history entry per keystroke. Changing the search, type, tags, or sort SHALL restart pagination at the first page; pagination cursors SHALL never be written to the URL. A filtered library with no results SHALL offer to clear the filters instead of claiming the library is empty, and clearing the filters SHALL clear the search, type, and tags.

#### Scenario: A filtered library survives a reload
- **WHEN** an editor searches for "hero", selects the PNG filter, sorts by name, switches to the list view, and reloads the page
- **THEN** the URL carries `q=hero`, `type=image/png`, `sort=filename`, and `view=list`, and after the reload the controls and list view are restored and the API is queried with the same search, type, and sort

#### Scenario: A tag-filtered library survives a reload
- **WHEN** an editor adds the filter tags `project-2026` and `cover` and reloads the page
- **THEN** the URL carries the tags `cover` and `project-2026`, the filter chips are restored, and the API is queried with both tags

#### Scenario: Unsupported parameters are ignored
- **WHEN** a user opens `/media?type=image/svg+xml&sort=author&view=cards`
- **THEN** the library loads unfiltered, newest first, in the grid view, without an error

#### Scenario: Invalid and excess URL tags are ignored
- **WHEN** a user opens a library URL whose tags are `Cover`, `summer trip`, `a`, `b`, `c`, `d`, and `e`
- **THEN** the library filters by `a`, `b`, `c`, `cover`, and `d` without an error, and the URL is rewritten to those five tags

#### Scenario: Changing a filter restarts pagination
- **WHEN** a user has loaded a second page and then changes the type filter or adds a filter tag
- **THEN** media is requested without a cursor and the first page of the new filter is shown

#### Scenario: The tag filter is limited to five tags
- **WHEN** the library is filtered by five tags
- **THEN** the tag filter accepts no further tag and states that at most five tags can be combined

#### Scenario: No media matches the filters
- **WHEN** the search "zzz" or the filter tag `unused` returns no items
- **THEN** the library states that no media matches and offers a control that clears the search, type filter, and tags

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

### Requirement: The media picker dialog reuses the library
The admin SHALL offer media selection as a modal dialog labelled by the field it chooses for. The dialog SHALL open in single mode unless its caller requests the multiple mode defined by the multiple-selection requirement; the behavior in this requirement applies to both modes except where it names single mode. The dialog SHALL present active media as the library's image tiles, with the same lazy authenticated thumbnails, filename search, type filter, tag filter, sort, and 24-item cursor batches, and SHALL distinguish loading, empty, no-match, and failed list states. Each picker tile SHALL show the item's alt text, truncated to one line with the full text available, or state that the item has no alt text. Its search, type filter, tag filter, and sort SHALL be local to the dialog: they SHALL NOT be written to the URL, SHALL NOT change the `/media` route's state, and SHALL reset to their defaults each time the dialog opens. Items pending or failing deletion SHALL NOT be offered as choices. In single mode the dialog SHALL indicate which tile is the field's current selection, and activating a tile SHALL choose that item and close the dialog. For roles allowed to write media, the dialog SHALL accept dropped files and a multi-file "Upload images" picker with the library's per-file type and size checks, progress, server errors, and retry; in single mode each confirmed upload SHALL offer to be chosen directly from its upload row, and SHALL appear in the grid when it matches the current filters. In single mode uploading SHALL NOT choose an item. The dialog SHALL be keyboard operable, SHALL trap focus while open, SHALL close without changing the value on Escape or its close control, and SHALL return focus to the field control that remains after closing. Escape pressed while a tag suggestion list is open SHALL close only that list.

#### Scenario: A keyboard user chooses media
- **WHEN** a keyboard user opens the picker from a media field, moves to a tile, and presses Enter
- **THEN** the dialog closes, the field holds that item, and focus is on the field's Replace action

#### Scenario: The picker is dismissed
- **WHEN** a user opens the picker and presses Escape
- **THEN** the dialog closes, the field value is unchanged, and focus returns to the control that opened it

#### Scenario: Picker filters are local
- **WHEN** a user filters the picker to PNG images and the tag `cover`, closes it, and opens it again
- **THEN** the URL never carried the filters and the reopened picker shows all types and tags, newest first

#### Scenario: The picker is filtered by tag
- **WHEN** a user adds the filter tag `project-2026` in the picker
- **THEN** media is requested with that tag from the first page and only matching active items are offered

#### Scenario: Picker tiles show alt text
- **WHEN** the picker lists an item with alt text "Red bicycle" and an item without alt text
- **THEN** the first tile shows "Red bicycle" and the second states that it has no alt text

#### Scenario: An uploaded item is chosen from its upload row
- **WHEN** a writer uploads "fresh.png" in a picker filtered to JPEG images and activates the upload row's use action
- **THEN** the dialog closes and the field holds the uploaded item even though the grid did not show it

#### Scenario: A viewer opens the picker
- **WHEN** the picker dialog is open for a user whose role is `viewer`
- **THEN** active items can be browsed, filtered by tag, and previewed while upload and drop-zone controls are absent

#### Scenario: A viewer sees a media field in the read-only editor
- **WHEN** a viewer opens an entry whose media field holds an item
- **THEN** the field shows that item's thumbnail and filename without Choose media, Replace, or Remove, and the picker cannot be opened from it

#### Scenario: Items pending deletion are not offered
- **WHEN** a picker page contains an active item and an item whose status is `deleting`
- **THEN** only the active item is shown as a choice

### Requirement: Media browsing loads explicit batches of 24
The Media library and picker SHALL request 24 results per API page. A fresh visit to the library, an opening of the picker or a new effective filter, search or sort SHALL start with the first page. The library's grid and list SHALL share the same loaded results. When the API provides a next cursor, the surface SHALL show a centered, visibly emphasized **Load more media** button immediately below the results. Activation SHALL request the next cursor and append returned eligible items in API order, preserving displayed items and existing selections. Continuation SHALL require activation and SHALL use cursor availability to determine whether more results can be requested.

While continuation is pending, the button SHALL communicate loading and prevent duplicate activation. On success, the UI SHALL announce the updated displayed count. If focus is still on the continuation control, focus SHALL move to the first appended result or a results status if the control disappears and no result is appended. If focus has moved elsewhere, the append SHALL preserve it. On failure, the UI SHALL retain the current items, announce the error and offer retry for the same continuation. When the last page is reached, the button SHALL disappear and the displayed count SHALL remain visible.

#### Scenario: A large library opens
- **WHEN** a reader opens a library with at least 49 matching items
- **THEN** the client requests 24 on the initial page and shows those items with a centered continuation button
- **THEN** scrolling without activating the button does not request the next page

#### Scenario: A reader loads and retries a batch
- **WHEN** the first continuation fails and the reader retries
- **THEN** the initial items remain usable and one request is sent for the same cursor
- **THEN** success appends the next eligible items and announces the new displayed count

#### Scenario: Keyboard focus follows a newly loaded batch
- **WHEN** a keyboard user activates the button and leaves focus there until a batch arrives
- **THEN** focus moves to the first appended item without activating it

#### Scenario: A picker page has no selectable items
- **WHEN** a continuation returns only items pending or failing deletion and another cursor exists
- **THEN** the picker keeps its selection and continuation control and lets the reader request the next batch

#### Scenario: A library switches layout after loading more
- **WHEN** a reader has loaded two batches in grid view and switches to list view
- **THEN** the same results appear in the same order without resetting their pagination

#### Scenario: A picker opens after other results were expanded
- **WHEN** a reader opens the picker after appending more results in the library or a previous picker session
- **THEN** the new picker starts with the first page and its own continuation control

### Requirement: Writers edit media descriptive metadata in the details panel
The details panel SHALL show the item's alt text, caption, focal point, and
tags. For a user allowed to write media and an item whose status is `active`,
the panel SHALL offer a single-line alt text input limited to 1,000
characters, a multi-line caption input limited to 2,000 characters, the
focal-point control, a tag editor using the shared tag input limited to 20
tags, and explicit Save and Discard actions that are enabled only while a
value differs from the loaded item. Tags SHALL be compared as sets, so
re-adding a removed tag leaves the form unchanged. Save SHALL send only the
changed values through the media metadata update, with an empty text value or
a reset focal point sent as a clear and changed tags sent as the complete
tag set (an empty set clears them), and SHALL guard the update with the
version of the item the form was loaded from. Saving SHALL disable the form
controls, SHALL NOT close the panel, and on success SHALL replace the loaded
item with the returned item, update every displayed copy of the item, refresh
the tag suggestions and counts when the tags changed, and announce the
result: that a site build was requested when the update requested one, and
otherwise that the metadata was saved. A validation or network failure SHALL
keep the typed values and show an accessible error; a tag validation failure
SHALL identify the rejected tag. When the update reports that the item changed
since it was loaded, the panel SHALL load the newer item, show an accessible
conflict message, and offer to discard the local values in favour of the newer
ones or to save the writer's own changes over the newer version; saving over it
SHALL send only the values the writer changed, so values the writer did not
touch keep the newer version's content, and tags the writer changed SHALL
replace the newer version's complete tag set. It SHALL NOT overwrite the newer
version without that choice. Closing the panel while values, including tags,
are unsaved SHALL ask for confirmation, and keeping the edits SHALL leave the
panel open with its values. Users who cannot write media, and items pending or
failing deletion, SHALL see the values read-only without inputs, with the tags
listed as text or stated as none. When the item has no alt text, the panel
SHALL show a non-blocking warning that images using it without their own alt
text are presented as decorative.

#### Scenario: A writer describes an image
- **WHEN** an editor opens the details of an active image, types alt text
  "Red bicycle" and a caption, and activates Save
- **THEN** one metadata update is sent with that alt text and caption and the
  item's current version, the panel shows the saved values with Save disabled,
  and the change is announced

#### Scenario: A writer tags an image
- **WHEN** an editor opens the details of an active image tagged `cover`, adds
  the tag `project-2026`, removes `cover`, and activates Save
- **THEN** one metadata update is sent carrying only the tags
  `["project-2026"]` and the item's current version, the panel shows the chip
  `project-2026` with Save disabled, and it announces that the metadata was
  saved without a site build

#### Scenario: Removing all tags clears them
- **WHEN** a writer removes the only tag of an item and saves
- **THEN** the update carries an empty tag set and the panel shows no tags

#### Scenario: Re-adding a removed tag is not a change
- **WHEN** a writer removes the tag `cover` and adds `cover` again
- **THEN** Save and Discard stay disabled

#### Scenario: The tag editor is limited to 20 tags
- **WHEN** an item has 20 tags
- **THEN** the tag editor accepts no further tag and states that an item can
  have at most 20 tags

#### Scenario: Saving published media requests a build
- **WHEN** the update of an image used by published content reports a queued
  site build
- **THEN** the panel announces that the metadata was saved and a site build
  was requested

#### Scenario: Only changed values are sent
- **WHEN** a writer changes only the caption of an item that already has alt
  text, a focal point, and tags
- **THEN** the update carries only the caption

#### Scenario: Clearing alt text
- **WHEN** a writer empties the alt text input of an item with alt text and
  saves
- **THEN** the update clears the alt text and the missing-alt warning appears

#### Scenario: A concurrent change is detected
- **WHEN** another user changed the item after the panel loaded it and the
  writer saves
- **THEN** the panel shows a conflict message with the newer values available,
  keeps the writer's values, and writes nothing until the writer chooses to
  discard them or save them over the newer version

#### Scenario: Saving over a newer version keeps untouched values
- **WHEN** the writer changed only the caption, another user changed the alt
  text meanwhile, and the writer chooses to save over the newer version
- **THEN** the update carries only the caption with the newer version's tag,
  and the panel shows the other user's alt text with the writer's caption

#### Scenario: Saving tags over a newer version replaces its tags
- **WHEN** the writer changed the tags to `cover` and `travel`, another user
  meanwhile tagged the item `archive`, and the writer chooses to save over the
  newer version
- **THEN** the update carries the tags `["cover", "travel"]` and the panel
  shows exactly those tags

#### Scenario: Unsaved values are protected on close
- **WHEN** a writer has changed the alt text or the tags without saving and
  presses Escape with no suggestion list open
- **THEN** a confirmation asks whether to discard the changes, and choosing to
  keep editing leaves the panel open with the typed values

#### Scenario: A viewer sees metadata read-only
- **WHEN** a user whose role is `viewer` opens the details of an item with alt
  text, a caption, and the tag `cover`
- **THEN** the panel shows the values and the tag as text without inputs,
  focal-point dragging, tag removal, or Save

#### Scenario: Items pending deletion are not editable
- **WHEN** an editor opens the details of an item whose status is `deleting`
- **THEN** the metadata and tags are shown read-only

### Requirement: The focal point is set by pointer or keyboard
For an editable item, the panel preview SHALL act as a focal-point control.
Clicking or dragging on the displayed image SHALL place the focal point at the
pointer position, expressed as fractions of the displayed image's width and
height from its top-left corner and clamped to 0–1. The control SHALL show a
marker at the current point and SHALL expose it as one keyboard-focusable
element whose accessible name and value state the point as percentages from
the left and top, or that no focal point is set and the image is centred. With
the marker focused, the arrow keys SHALL move the point by 1 percentage point
and Shift with an arrow key by 10 percentage points, starting from the centre
when no point is set, and SHALL NOT scroll the panel. A reset action SHALL
clear the focal point. Focal-point changes SHALL be local form values saved
with the other metadata. A read-only panel SHALL show the marker without
accepting pointer or keyboard changes.

#### Scenario: Clicking sets the focal point
- **WHEN** a writer clicks the preview at three quarters of its width and one
  quarter of its height
- **THEN** the focal point becomes 75 % from the left and 25 % from the top,
  and Save becomes available

#### Scenario: Dragging moves the focal point
- **WHEN** a writer presses on the preview, drags to its bottom-right corner
  and beyond, and releases
- **THEN** the focal point follows the pointer and ends at 100 % from the left
  and 100 % from the top

#### Scenario: A keyboard-only user sets the focal point
- **WHEN** a keyboard user tabs to the focal-point marker of an item without a
  focal point, presses Right Arrow twice and Shift+Up Arrow once, and saves
- **THEN** the announced point is 52 % from the left and 40 % from the top and
  the update carries x 0.52 and y 0.4

#### Scenario: The focal point is reset
- **WHEN** a writer activates the reset action on an item with a focal point
  and saves
- **THEN** the update clears the focal point and the control states that the
  image is centred

### Requirement: Media usage names SEO image locations
The media details panel SHALL describe an SEO image usage as
"SEO image · <states>", where states is "Draft", "Published" or "Draft and
published". It SHALL never show block keys.

#### Scenario: Show an SEO image usage
- **WHEN** a media item is the published SEO image of the entry "Hello"
- **THEN** the usage list shows "Hello" with "SEO image · Published"

### Requirement: Tags are entered through a keyboard-operable autocomplete input
Every place that accepts media tags in the admin (the details-panel tag editor
and the library and picker tag filters) SHALL use one tag input: the chosen
tags shown as chips, each with a remove control named after its tag, followed
by a text input exposed as a combobox with a list of suggestions. Suggestions
SHALL come from the admin tag catalog, matched by the normalized prefix of the
typed text, SHALL show each tag with its media count, SHALL omit tags already
chosen in that input, and SHALL be requested only after the user pauses typing.
Arrow keys SHALL move through the suggestions, Enter SHALL add the active
suggestion or, without one, the typed text, and a comma SHALL add the typed
text before it. Typed text SHALL be normalized exactly as the API does
(surrounding spaces trimmed, ASCII letters lowercased) before it is added; text
that is not a valid tag SHALL remain in the input with an accessible message
naming the allowed characters (ASCII letters, digits and hyphen, 1–40
characters) and SHALL NOT be added. Adding a tag already chosen SHALL clear the
input without duplicating the chip. Backspace in an empty input SHALL remove
the last chip. Escape SHALL close an open suggestion list without closing the
surrounding panel or dialog; with the list closed, Escape SHALL keep the
surrounding behavior. Each addition and removal SHALL be announced. When the
input reaches its tag limit it SHALL stop accepting text and SHALL state the
limit. A failed or slow suggestion request SHALL NOT block typing and adding
a valid tag, and a failure SHALL be stated without an error dialog.

#### Scenario: A keyboard user adds a suggested tag
- **WHEN** the catalog holds `project-2026` (3 items) and `portrait` (5 items)
  and a keyboard user types "pro", presses ArrowDown, and presses Enter
- **THEN** the suggestions list `project-2026` with its count, the chip
  `project-2026` is added, the input is empty, and the addition is announced

#### Scenario: Typed text is normalized
- **WHEN** a user types " Cover-Shot " and presses Enter
- **THEN** the chip `cover-shot` is added

#### Scenario: Invalid text is explained and kept
- **WHEN** a user types "summer trip" and presses Enter
- **THEN** no chip is added, the text stays in the input, and a message states
  that tags use ASCII letters, digits and hyphens only

#### Scenario: A comma adds the tag before it
- **WHEN** a user types "travel," into the input
- **THEN** the chip `travel` is added and the input is empty

#### Scenario: Backspace removes the last chip
- **WHEN** the input holds the chips `cover` and `travel`, its text is empty,
  and the user presses Backspace
- **THEN** the chip `travel` is removed and the removal is announced

#### Scenario: Escape closes only the suggestions
- **WHEN** the suggestion list of the details-panel tag editor is open and the
  user presses Escape
- **THEN** the suggestion list closes and the details panel stays open

#### Scenario: Suggestions fail to load
- **WHEN** the tag catalog request fails and the user types "cover" and presses
  Enter
- **THEN** the chip `cover` is added and the input states that suggestions are
  unavailable

### Requirement: Uploads receive the active tag filter
When files are uploaded from the library or the picker while a tag filter is
active, each upload SHALL carry exactly the filter's tags, captured when the
file entered the upload queue. While a tag filter is active and the user may
write media, the upload area SHALL state which tags new uploads receive. A
retried upload SHALL use the tags captured for that file, even if the filter
changed since. Uploads made without an active tag filter SHALL carry no tags.
A confirmed upload SHALL refresh the tag suggestions and counts.

#### Scenario: An upload in a filtered library is tagged
- **WHEN** an editor filters the library by `project-2026` and uploads
  "hero.png"
- **THEN** the upload request carries the tag `project-2026`, the upload area
  stated that new uploads receive it, and the uploaded item appears in the
  filtered library

#### Scenario: A retry keeps the original tags
- **WHEN** an upload queued under the filter `travel` fails, the editor clears
  the filter, and retries the upload
- **THEN** the retried request carries the tag `travel`

#### Scenario: A picker upload is tagged
- **WHEN** a writer filters the picker by `cover` and drops "fresh.png" into it
- **THEN** the upload request carries the tag `cover`

#### Scenario: An unfiltered upload has no tags
- **WHEN** an editor uploads a file with no tag filter active
- **THEN** the upload request carries no tags

### Requirement: The media picker offers a multiple selection mode
In multiple mode the picker dialog SHALL let the user build an ordered selection of active media and confirm it once. The dialog's title SHALL name the list it adds to, and its description SHALL state that activating images selects them. Activating a tile by pointer, Enter or Space SHALL toggle that item in the selection without closing the dialog. Each tile SHALL expose its selected state to assistive technology as a pressed toggle, keep the filename as its accessible name, and show selected tiles with a visible check and their one-based position in the selection. The selection SHALL keep the order in which items were selected; deselecting an item SHALL remove it and renumber the items after it. The selection SHALL be held by media identifier and SHALL survive search, type, tag and sort changes and loading more pages within the same opening, including items not currently shown; it SHALL start empty each time the dialog opens.

The dialog SHALL show a polite live status stating how many items are selected and, when the caller supplies a capacity, how many more can be selected, and SHALL offer Clear selection while the selection is not empty. The dialog SHALL never let the selection exceed the capacity supplied by its caller. When the selection reaches the capacity, tiles that are not selected SHALL be unavailable for selection while staying focusable, SHALL be described by the reason, and the status SHALL state that the limit is reached and name the limit's cause as supplied by the caller; deselecting an item SHALL make selection available again.

When the caller supplies the media identifiers already present in its target, each tile for such an item SHALL say that it is already in that target, naming it (for example "Already in Images"), and SHALL remain selectable.

For roles allowed to write media, uploads in multiple mode SHALL behave as in single mode except that a confirmed upload SHALL be appended to the selection automatically, in the order uploads are confirmed, while capacity remains. A confirmed upload that does not fit SHALL stay unselected and its row SHALL say that the selection limit is reached. Each confirmed upload row SHALL offer a toggle that selects or deselects its item under the same capacity rule, whether or not the grid shows it. Rejected and failed uploads SHALL never be selected.

The dialog SHALL offer a confirm action naming the count, for example "Add 12 images" or "Add 1 image", which SHALL be disabled while the selection is empty, and a Cancel action. Confirming SHALL hand the selected items to the caller in selection order and close the dialog. Escape, Cancel and the close control SHALL close the dialog, discard the selection and change nothing; a confirmed upload stays in the library either way. Multiple mode SHALL NOT mark any tile as the current choice. Viewers SHALL NOT be offered multiple mode.

#### Scenario: Toggling builds an ordered selection
- **WHEN** a writer activates the tiles "c.jpg", "a.jpg" and "b.jpg" in that order, then activates "a.jpg" again
- **THEN** "c.jpg" is marked 1, "b.jpg" is marked 2, "a.jpg" is not selected, the status reads that 2 items are selected and the confirm action reads "Add 2 images"

#### Scenario: A keyboard user selects with Space and Enter
- **WHEN** a keyboard user focuses a tile, presses Space, moves to another tile and presses Enter
- **THEN** both tiles are reported as pressed, the dialog stays open and focus stays on the last activated tile

#### Scenario: Selection survives filtering
- **WHEN** a writer selects two images, filters the picker by the tag `project-2026` and selects three matching images
- **THEN** the status reports 5 selected and confirming hands over all five in selection order, including the two not shown by the filter

#### Scenario: The capacity is reached
- **WHEN** the caller supplies a capacity of 3 because the list allows at most 50 items and holds 47, and the writer selects three images
- **THEN** the status states that the limit is reached and that Images allows at most 50 items, other tiles cannot be selected and describe why, and deselecting one image makes selection available again

#### Scenario: Uploads join the selection
- **WHEN** a writer with one selected image uploads "one.png" and "two.png", which are confirmed in that order
- **THEN** both are selected after the first image in confirmation order and the confirm action reads "Add 3 images"

#### Scenario: An upload does not fit
- **WHEN** the selection is at capacity and an upload is confirmed
- **THEN** the uploaded item is not selected, its row says that the selection limit is reached, and the item can be selected after another item is deselected

#### Scenario: Already-used media is marked
- **WHEN** the target list already holds "hero.jpg" and the writer opens the picker
- **THEN** the "hero.jpg" tile says "Already in Images" and can still be selected

#### Scenario: Cancelling discards the selection
- **WHEN** a writer selects four images and presses Escape
- **THEN** the dialog closes, nothing is handed to the caller, and reopening the picker starts with an empty selection and default filters

#### Scenario: The confirm action requires a selection
- **WHEN** a writer opens the picker in multiple mode without selecting anything
- **THEN** the confirm action is disabled and the status reads that no items are selected

### Requirement: Library and picker share a two-row filter toolbar
The `/media` library and the media picker dialog SHALL present their filters in
one toolbar layout. At widths of 40rem and above the first row SHALL hold the
filename search (taking the remaining width), the type filter, and, at the
end, the sort control and, where offered, the grid/list toggle; the second row
SHALL hold the tag filter, its help control and, at the end, "Clear filters"
while any search, type or tag filter is active. The type filter SHALL be a
single bordered segmented group of toggle buttons ("All" and each type) with
the pressed state exposed, styled like the grid/list toggle. Below 40rem the
controls SHALL stack in the same reading order (search, type filter, sort
with the toggle, tag filter with its help control, then "Clear filters"),
without horizontal page scrolling at 320 px, and the type
segments SHALL wrap inside their group when they do not fit. The order of
controls in the accessibility tree and tab sequence SHALL follow this visual
order in both layouts.

The toolbar's tag filter SHALL use the shared tag input in a compact form: a
single bordered field the height of the search input with a leading tag icon,
the chosen tags as removable chips inside the field before the text input
(wrapping inside the field when they do not fit), the placeholder "Filter by
tag", and no visible label. Its combobox SHALL keep the accessible name
"Filter by tags (all must match)" and SHALL be described by the text "Items
must have all tags". Next to the field, an information icon button named
"About tag filters" SHALL show that text in a tooltip on pointer hover and on
keyboard focus, dismissible with Escape without closing a surrounding dialog.
All tag input behavior (suggestions, keyboard handling, normalization, the
five-tag limit message, announcements, Escape inside the picker, uploads
tagged with the active filter) SHALL be unchanged. The details-panel tag
editor SHALL keep its visible label and chip list above the input.

#### Scenario: Wide picker toolbar
- **WHEN** a writer opens the media picker at a dialog width of 56rem and adds the filter tags `project-2026` and `portrait`
- **THEN** search, the type segments and sort share the first row, and the tag field with both chips inside it, the information icon and "Clear filters" share the second row, with no control wrapping onto a third row

#### Scenario: Help text by pointer and keyboard
- **WHEN** a user hovers the information icon, then tabs onto it, then presses Escape inside the picker
- **THEN** the tooltip "Items must have all tags" appears on hover and on focus, Escape hides it, and the picker stays open

#### Scenario: Screen reader hears the rule without the tooltip
- **WHEN** a screen-reader user focuses the tag filter combobox
- **THEN** it is announced as "Filter by tags (all must match)" with the description "Items must have all tags"

#### Scenario: Narrow library
- **WHEN** the library is shown at 320 px wide with two filter tags
- **THEN** search, type segments, sort with the view toggle, the tag field and "Clear filters" are stacked in that order, chips wrap inside the tag field, nothing scrolls horizontally, and axe reports no violations

#### Scenario: Details panel keeps its tag editor
- **WHEN** a writer opens the details panel of a media item
- **THEN** its tag editor shows the visible label "Tags", the chip list and the input as before
