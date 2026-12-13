## MODIFIED Requirements

### Requirement: Reference controls select records by declared model

At every declared reference field, including nested model, global and block
data, the editor SHALL show the selected entry's title, model and publication
status. A writer SHALL be able to search the field's allowed models by title,
page through results, and select an existing draft-only or published entry.
Search SHALL be debounced and obsolete results SHALL NOT replace those of a
newer search. Opening or inspecting a control SHALL preserve form values and
dirty state. The editor SHALL resolve distinct selected IDs in bounded batches.
A removed selection SHALL retain its ID, show `In trash` for retained targets to writers and `Deleted entry` after purge, and allow
the writer to replace or clear it. Readers without Trash access SHALL see an unavailable label only. Neither type of missing target SHALL appear in search. A temporary lookup failure SHALL offer
retry and SHALL NOT label an existing selection as deleted.

#### Scenario: Select a testimonial without a route

- **WHEN** a writer searches a field restricted to testimonials and selects a draft-only testimonial on the second result page
- **THEN** the control shows its title and draft status and the saved value is its ID, regardless of its lack of a public path

#### Scenario: The picker is inspected by a viewer

- **WHEN** a user with read-only permission opens a source containing reference fields
- **THEN** the selected titles and statuses are inspectable and mutation actions are unavailable

#### Scenario: A previously selected target was deleted

- **WHEN** a writer opens a draft after reviewed deletion of a selected testimonial
- **THEN** the control shows In trash for the retained entry, retains its field position on unrelated draft saves and lets the writer repair the selection

#### Scenario: A target is restored
- **WHEN** the writer refreshes a source whose selected target was restored as a draft
- **THEN** the existing selection resolves by ID and shows its draft status with no edit to the source
