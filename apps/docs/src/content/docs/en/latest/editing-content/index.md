---
title: Edit and publish content
description: Create entries, edit fields and blocks, publish drafts, and search collection lists in Admin.
kind: guide
verifiedAgainst: 1.2.2
---

Admin edits the content that `lace.config.ts` defines: one draft for each page
and global, and any number of entries in each collection. You save drafts as
you work, publish when content is ready, and a site build then shows the
published version. This guide covers the editor from opening an entry to
publishing it, and how to find entries in long collections.

## Before you start

- An account with the editor or administrator role. Viewers can open every active
  entry and expand every section but cannot change anything. Only
  administrators publish ([users and roles](accounts/)).
- Synchronized models: open **Content** to see the configured pages,
  collections and site globals. A model missing there has not been
  synchronized yet ([synchronization](../content-modeling/synchronization/)).

The optional **Introduction** tour explains Admin for your role. Start it from
the welcome panel, or replay it from the account menu at any time; it never
blocks your work or discards an unsaved draft. Its progress is remembered in
this browser only.

The navigation groups Pages, Collections and Globals follow the order in the
site configuration within each group. Select a group heading to collapse or
expand it; groups start expanded when navigation opens.

On **Content**, select a card to open its page, global or collection.
Collection cards show the total and the statuses with entries. Drafts and
published entries with changes are emphasized. An empty collection shows
**No entries** and still opens its list.

## Create an entry

Pages and globals already have their draft. In a collection, choose **Create
entry**, enter a title and, for a collection with a route, a slug.

The slug follows the title while **Suggest from title** is on: `Café & News`
becomes `cafe-news`. Editing or clearing the slug turns suggestions off until
you turn them on again. Suggestions keep only ASCII letters, digits and
hyphens, so a title such as `Новости` or one made of emoji gives no suggestion:
type a slug, or leave it empty while drafting. A suggestion does not guarantee
uniqueness; publication reports a route conflict. Changing the slug of a
published entry changes its URL after the next build; [CMS links](../content-modeling/links/)
follow the change, manual links do not.

Entries of a collection without a route have only a title: no slug, path or
SEO card.

## Edit fields

Fields follow the model's order, arranged in sections or tabs when the model
declares them.

- **Required** marks a field needed for publication. You can save an
  incomplete draft; the marker's tooltip says "Required for publication only".
- Text fields show their length. Values longer than a limit stay editable, and
  Save explains the problem instead of cutting the text.
- An invalid value, such as a malformed URL or a number out of range, blocks
  Save. The validation summary lists each problem and moves you to the exact
  field, opening the block, tab or list item that contains it.
- Each URL field can link to a manual URL or a CMS entry
  ([internal links](../content-modeling/links/)).

### Groups and lists

Use **Create** to add an absent group or list, and **Clear** (in the list's
actions menu) to remove it. List items appear as compact rows that start
collapsed; each row shows a summary, and a thumbnail with "No alt" when an
image has no alt text. A row's actions menu offers Move up, Move down,
Duplicate and Remove. To reorder with the keyboard, press Space on the drag
handle, move with the arrow keys, press Space again to drop or Escape to
cancel.

**Add** inserts a new item and opens it. In a list of images, such as a
gallery, **Add** opens the media picker instead: select several images in
order, then confirm with **Add N images**
([media](rich-text-media/#add-several-images-to-a-list)).

The list header shows its count against the maximum. When an entry reaches a
list's maximum or the entry-wide limit of 500 list items, Add and Duplicate are
disabled with an explanation; removing and reordering stay available.

### Select and reuse entries

Open a reference field to search its allowed models by title. Each result
shows its title, model and publication status. Route-less records can be
selected. To fill a list, choose the entries in order and confirm the
selection. Use the row controls or the same keyboard drag controls to reorder
them. You can pick the same entry more than once. Viewers can inspect saved
selections.

Draft-only targets are available for selection in a saved draft. Publish
each target used by a visible field or block before publishing the source.
Lace checks for cycles in saved drafts, including hidden selections, and
checks delivered publications independently. To reverse a published
dependency from A → B to B → A, first clear B from A and save A, then
select A in B and save B. Publish A before B. A cycle error can identify
the saved correction to publish first.

## Conditional fields

Some fields apply only when another field selects them, for example a Video URL
that appears when an item's Type is Video. Changing that field shows and hides
the dependent fields immediately, in each list item separately. Values you
typed in a hidden field are kept: switch back and they reappear. Hidden values
are saved with the draft but never published, and a hidden field is never
required.

If a hidden field holds a value that cannot be saved, such as an invalid URL,
it stays shown with a note naming the field that controls it, so you can fix or
clear it. A publication problem in a field that no longer applies disappears
from the validation summary. Revert to published restores only published
values, so it discards hidden draft values.

## Work with blocks

Blocks are the ordered sections of an entry. Use **Add block** after the list,
or the insert control between two blocks, to choose from the block types the
model allows; the menu can be filtered by name or description.

Each block is a card. Its header shows the block's type, a one-line summary and
its `#anchor`, and stays visible when you collapse the card. The card's actions
menu offers Move up, Move down, Duplicate, Hide block or Show block, and
Remove. After Remove, a notice offers **Undo** until your next block action.
With two or more blocks, **Collapse all blocks** and **Expand all blocks** next
to the Blocks heading change only what is shown; blocks with errors stay
expanded.

An expanded card has two tabs:

- **Content** holds the block's fields.
- **Settings** holds the **Anchor** (lowercase letters, digits and hyphens,
  starting with a letter, unique in the entry), **Hide on site**, the block's
  own settings and **CSS classes**. With a valid anchor, **Copy link** copies
  the entry's URL with `#anchor`.

A hidden block shows a **Hidden** badge. It stays in the draft and in the
published content but is not rendered on the site, and its missing required
values do not block publication. Duplicating a block copies its settings,
classes and hidden state but not its anchor.

## Preview a saved draft

On an installation where the operator has enabled protected draft preview, save a page or
routed collection entry, then choose **Create preview**. Admins and editors
can create and replace previews. Viewers can open an existing preview with
their Lace session. Complete required fields and visible blocks first.
Unsaved edits disable create, recreate and retry. You can still open an
existing preview while keeping your unsaved edits.

Open the ready result to see the captured revision and expiry. With compatible
HTTPS origins you can switch between desktop and narrow widths. **Open in new
tab** also works when the browser needs a top-level sign-in. A preview URL
requires a current authorized Lace session.

Preview uses the published versions of the entries that the draft selects.
If a visible selection is draft-only, publish that target and create the
preview again from the same saved draft. Publishing a route-less record may
also update any public page that lists the whole collection. A ready preview
keeps its captured target content when the target later changes.

Each result expires 24 hours after it becomes ready. Save, revert and
unpublish retain the captured result and its original expiry. Publishing the
entry, deleting it or its model, or deleting included media invalidates the
preview. An admitted replacement immediately closes the previous preview.

One preview can build at a time across the installation, without a queue.
The overall limit is 15 minutes including runner wait, and checkout, dependency
installation, rendering and upload share at most 10 minutes within that limit.
After a failure or timeout, fix the reported issue, then choose **Retry
preview** to build the current saved revision. A run never retries itself.
The package allows up to 2,000 files, 32 MiB per file, 100 MiB total and a
1 MiB manifest. Ask your operator about provider capacity and configuration
if retries continue to fail.

## Publish and manage entries

**Save** stores the complete draft as a new revision. **Publish** makes the
saved draft public and requests a site build; with unsaved changes the button
reads **Save and publish** and saves first. The dialog opens with **Publish
now** selected. Later saves can go public automatically if a publication
is scheduled.

The publication card shows the status (draft, published, or published with
later changes), revisions, the last editor, the public path and the state of
the build that covers your publication. When the site URL is configured,
**Open on site** opens the published page.

The **Entry actions** menu offers what your role and the entry allow:

- **Duplicate** (collection entries) creates a copy from the last saved draft
  and opens it.
- **Revert to published** replaces the draft with the published version and
  lists what you would lose.
- **Unpublish** removes the entry from the site after the next build and keeps
  its draft.
- **Move to trash** removes a collection entry and keeps its last saved draft.
  Save first to keep local edits. Check the saved title and confirm without
  typing it. Cancelling leaves local edits in place.

Unpublish and Move to trash show every entry that links to this one and may ask you
to confirm that working links will stop navigating
([internal links](../content-modeling/links/#delete-or-unpublish-a-linked-entry)).

Use **Where used** to find direct reference selections and open the exact
source field or block. If a service page selects a review and the review
selects Anna, Anna's list shows the review's Author field. The service page
appears in the review's own list.

A delivered published reference blocks moving its target to Trash or unpublishing it.
Clear or replace the selection on the source and publish that correction to
release the blocker. If only saved drafts select the target, you can
unpublish it and keep those selections. Before moving it to Trash, review
and acknowledge the draft uses separately from any link warnings. Writers
see **In trash** at each saved selection, then **Deleted entry** after
permanent deletion. Replace or clear unavailable selections before preview
or publication, or restore and publish the same target to reconnect them.

## Schedule a publication

Open **Publication** on a page, collection entry or global. Everyone who can
read the entry can see its schedule alongside the live version. **Scheduled**
shows who set the time and when publication can start, in your current time
zone. The draft's last editor may be someone else.

**Before saving or reverting**, check for a schedule. Both actions leave it
active. Lace publishes the latest draft saved when execution runs, including
later changes from editors, imports and MCP. For example, if the requested
time is 09:00 and processing resumes at 09:05, a 09:03 save can go public.
Unsaved edits stay private.

1. As an administrator, save your draft separately and resolve any conflict.
   Choose **Publish** and select **Schedule for later**. If scheduling is
   paused, ask your operator about [scheduled publication](../operations/#enable-scheduled-publication).
2. Review the saved revision. Enter a future date and minute in the browser's
   time zone. If the clock skips that minute, choose another. If it occurs
   twice, choose the UTC offset. Check both the local and UTC times against
   your intended release. Lace uses server time to decide whether it is still
   in the future.
3. Check the effect on the site. Lace rechecks a provisional path when it
   runs and does not reserve it. Globals affect pages that use them. Records
   without routes can appear on other pages.
4. Accept publication of the latest saved draft, including later saves, and
   choose **Confirm schedule**. This replaces any previous result. You can
   close the browser.

Any administrator can choose **Change time** and review a new appointment.
The last person to schedule it must still have permission when execution
runs. **Cancel schedule** asks for confirmation and keeps unsaved edits.
Cancellation also works during a pause. Publishing immediately, unpublishing
or moving to Trash cancels pending publication on success. A duplicate starts
without a schedule.

**Waiting for execution** means the requested time has passed and Lace has
yet to report an outcome. Check the completion time and revision under
**Published** or **Already current**. A cancelled or failed run shows the
reason. For **Published**, use **View builds** to [follow the covering
build](../operations/#follow-a-publication-to-its-build). The site can change
later, after a successful build and deployment. A failed build leaves the
previous release in place.

If the schedule is unavailable or stale, choose **Retry schedule read**.
If a request had an uncertain result, check the card and use **Review
previous request** and **Retry exact request** in the same editor session.
A conflict requires reviewing the latest schedule and saved draft again.
Keep local work or copy it before reloading a changed draft.

### Check the whole site's schedule

Open **Library → Schedule** after **Builds**. Viewers, editors and
administrators can check every active entry, including globals and collection
records without a public URL. Select a title to open its editor. Only a
publisher can change or cancel the appointment there.

- **Scheduled** lists the earliest requested time first. A row marked
  **Waiting for execution** is still pending. Check the scheduler and the
  latest saved draft before making changes.
- **Results** lists the most recent completions first. Compare the requested
  and completed times in your time zone. **Published** shows the revision
  saved to the CMS and the target public version. Open **Publication → View
  builds** to check delivery. **Already current** means that revision was
  already published and needed no new build. **Cancelled** and **Failed**
  explain why the run stopped. Correcting a failed draft requires a new
  appointment or immediate publication.

The title reflects the latest save, even if an earlier revision was published.
Scheduling again replaces the previous result. Use **Load more** for the next
page. **Refresh** starts over, as does returning to the tab. Choose **Restart
list** if the list changed while you were paging. You can bookmark either
view. A bookmark opens the first page.

## Move and restore collection entries

This feature requires a [Trash-enabled deployment](../operations/#enable-entry-trash).
Editors and administrators share **Library → Trash**. Editors can move
unpublished drafts. Only administrators can move published entries. Pages,
globals and media have no Trash action.

1. Choose **Move to trash** from a row or the editor. The entry leaves active
   lists and its previews expire. A publication disappears from the API
   immediately and from the static site after the next successful build.
2. Choose **Undo** after a single move, or open **Trash**, search by saved
   title or filter by collection, and choose **Restore**. Either action
   immediately returns the saved draft under its original ID, even if a
   different writer moved it. Unsaved edits and earlier publications are lost.
3. Choose **Open entry** to check the draft. Restore leaves dependencies in
   place and warns about unavailable references. Check the slug in case
   someone reused the path. Publish separately when the draft is ready.

For a group, select up to 100 eligible rows in one collection and review
the draft and publication counts before moving them. **Select all loaded
entries** leaves later pages unchecked. In Trash you can **Restore selected**
across collections. Review the titles and confirm. Processing continues
when you leave. Return in the same tab and account to see results, including
after a refresh. Successful rows stay changed. Check each failure and review
the failed rows again before retrying. One build covers the group's public
removals when processing finishes.

Trash normally keeps an entry for 30 days. **Due for cleanup** means you can
still restore it until deletion completes. **No deadline** means it stays
until someone takes action. See [retention settings](../content-modeling/#set-trash-retention).

**Permanent deletion cannot be undone.** Administrators can choose **Delete
permanently** and type the exact saved title. For **Delete selected
permanently** or **Empty trash**, type `DELETE`. Empty trash covers the
reviewed total across **all collections**, even with a search or filter
active. Check the total before confirming. Later arrivals are excluded.

## Publish selected collection entries

As an administrator, open a collection and check the entries you want to
publish. **Select all loaded entries** checks the rows currently on screen,
including any pages you have already loaded. **Load more entries** leaves the
new rows unchecked. Changing the search, filter, sort or collection clears
an unsubmitted selection. Collections with and without public routes work
the same way.

Choose **Review publication** and check each title and saved draft revision.
If the selection exceeds the displayed limit, uncheck rows before reviewing.
**Cancel** returns to the table. **Confirm publication** starts work on the
reviewed revisions. You can close the tab and return to this collection in
the same browser and account. You can also bookmark the results URL. If the
connection drops during confirmation, choose **Recover confirmed submission**
to retrieve the original attempt.

**Publication results** shows the published, already current, failed and
pending counts. The progress bar counts published, already current and failed
entries as processed and compares them with the total selected. Scroll the
page to review the full list, including entries hidden by a filter or removed
since submission. Results remain available for seven days after completion.
Successful and already-current rows leave the selection. For a failed row,
follow its diagnostic, edit and save the draft, then return to the collection.
Deselect any failures you want to skip and choose **Review publication** to check
the latest revisions before confirming a new attempt. To close a completed
group's results, select **Dismiss results** (the × in the upper-right corner).

Published entries become available to the API as they finish. When the group
closes, Lace requests one covering site build if it published any new revision.
The results show the covering build's status separately. **View builds** opens
the ten most recent builds, or all recorded builds if there are fewer than ten.
Use **Load more builds** below the table to see older records. A provider
acknowledgement means the provider received the request. A successful covering
build confirms deployment.

## Resolve conflicts and check builds

When you return to the Admin tab, the editor checks for a newer draft. A clean
editor shows the latest revision. If you have unsaved edits and someone else
saved a newer draft, **Draft changed elsewhere** appears and your open form
keeps your work. Saving against an older revision also shows this conflict.

**Copy my JSON** copies your draft content and block order and leaves the form
intact. For example, if you cleared a numeric list item, the JSON contains its
last stored number and the input stays empty in the form.

**Reload server draft** replaces your unsaved edits once the latest server
draft loads. If the read fails, your form stays open and you can try again.

Open **Builds** for the site build results. During local development, reload
existing routes after publication and restart the site for new or renamed
slugs. An automatic Compose build serves the new release only after it
succeeds; a failed build keeps the previous release. A Cloudflare deploy hook
reported as accepted does not prove that a deployment completed.

## Search, sort and filter collections

A collection list shows each entry's title, slug (for collections with a
route), status, the configured columns, publication date and last edit.
When the columns exceed the available width, scroll horizontally inside the
table. With a keyboard, Tab to the table's labeled region and use the arrow
keys to scroll. Select an entry title to open its complete fields, including
text shortened in the list. Above the table you can:

- **Search** titles and slugs, plus any extra fields the model enables. The
  information button beside the box describes what is searched and the active
  search limits.
- **Filter by status**: draft, published or changed. The totals follow your
  search and field filters.
- **Sort** by title, publication date, last edit or an enabled field. Choose a
  field and use the arrow button to reverse its direction. Sortable
  column headers sort too. The list opens in the collection's default order,
  normally the last edit.
- **Filter by fields** with the Filters control or a column's filter button.
  Text and URL fields offer Equals and Contains, numbers Equals and ranges,
  booleans Equals, selects Any of, dates and datetimes ranges, and every field
  Is set or Is not set. Conditions on different fields must all match; several
  selected options match any of them.

Search, status, sort and field filters are part of the page URL, so reload,
Back and shared links restore them. Each active condition can be removed on its
own; **Clear filters** removes search, status and field conditions and keeps
the sort.

Matching ignores ASCII case only: `Е`, `е`, `Ё` and `ё` are different letters,
and no transliteration happens. `%`, `_` and backslash match themselves. Empty
values sort last in either direction; zero and false are values. Date ranges
include both ends; datetimes compare in UTC. Search is limited to 200
characters on Node and to 48 characters (fewer for non-ASCII text) on
Cloudflare; an invalid search or filter stays editable and the list keeps the
last valid results until you fix it.

**Load more** fetches the next page. If it reports that the list changed (for
example, because the entry at the page boundary was saved), the loaded rows
stay visible: choose **Restart list** to reload from the first page with your
search, filters and sort kept.

## Reference

- [Configuration reference](../reference/configuration/): the model options
  behind these controls, such as `listFields`, `listOptions` and `layout`.
- [API reference](../reference/api/): entry, draft and publication endpoints
  for direct requests.
