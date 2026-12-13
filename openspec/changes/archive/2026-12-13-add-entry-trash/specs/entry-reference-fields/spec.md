## MODIFIED Requirements

### Requirement: Typed selections identify reusable content independently of routing

A single selection SHALL store the raw opaque entry ID in the snapshot's content
JSON. A list of selections SHALL store those IDs in authored order. Model fields,
including page, collection and global fields, groups, list items and block data
SHALL support selections. An entry selected for a reference MUST belong to this
installation and to a page or collection model declared by the field, including
collections without routes. A new selection MUST identify an existing active entry. Trashed entries SHALL NOT be selectable.
A permitted unpublished target SHALL be selectable and savable in drafts.
Published and draft content SHALL retain the original ID across changes to
target title, path, slug, fields or publication. The target's copied fields,
URL and title SHALL NOT become authored source data. Descriptor traversal alone
SHALL discover typed selections. Ordinary URL links, rich text, arbitrary
strings, block settings and SEO metadata SHALL NOT contribute typed edges.

#### Scenario: A service selects three reviews
- **WHEN** a service page selects three existing route-less reviews in the order C, A, B and another page selects review A
- **THEN** each page keeps its own ordered IDs and the same review can serve either page without a route or duplicate content

#### Scenario: A caller bypasses the picker
- **WHEN** a caller submits an unknown ID as a new selection, a global or an entry of a model outside the descriptor
- **THEN** the save fails at that field or list item without changing the draft, including when another model has the same title

### Requirement: Remaining draft selections can be repaired after deletion

Confirmed deletion SHALL leave any incoming draft selections at their existing
locations and their sources' revisions unchanged. The editor SHALL identify
each unresolved selection for writers as `In trash` while retained and `Deleted entry` after purge,
and permit removal or replacement. Readers without Trash access see only an unavailable selection.
Retained drafts SHALL remain in saved-draft cycle validation but SHALL NOT count as active sources
for removal impact. Restore SHALL reconnect surviving selections by ID without modifying source
revisions or restoring other entries. A restored target remains unavailable for delivery until published.
Updates to the same existing draft SHALL permit retaining or reordering such
selections within the same reference field/list, including unrelated edits,
without permitting a new missing ID, additional occurrence, or transfer of a
missing ID to a different reference field or source. Availability SHALL be
rechecked before every publication or preview that delivers the selection.

#### Scenario: Keep an old missing selection while repairing the draft
- **WHEN** a review is deleted after draft-only confirmation and the editor changes the page title or reorders that page's review list
- **THEN** its draft saves with the dangling selection marked as In trash, while adding a second occurrence of the missing ID or copying it into another field fails

#### Scenario: Repair a page before preview or publication
- **WHEN** a delivered field still selects the deleted review
- **THEN** preview and publication give a location-specific error, and clearing the optional selection or choosing an available published review resolves that issue

#### Scenario: Duplicate would propagate a deleted target
- **WHEN** an editor duplicates a draft with a retained missing review
- **THEN** the operation identifies the missing selection and creates no copy until the source is repaired

#### Scenario: Reverting would reintroduce a missing selection
- **WHEN** a published hidden block still selects a deleted review and the current draft has already removed it
- **THEN** revert rejects the restored missing occurrence without modifying the draft

#### Scenario: A retained target returns
- **WHEN** an author selected by a draft is moved after acknowledgment, restored and later published
- **THEN** the draft first shows In trash, then resolves the same author as a draft, then can deliver the selection without editing it

#### Scenario: The target is permanently removed
- **WHEN** a retained target is purged while another saved draft still selects it
- **THEN** the editor shows Deleted entry at the original location and can clear or replace it
