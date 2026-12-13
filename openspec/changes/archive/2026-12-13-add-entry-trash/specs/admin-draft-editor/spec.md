## MODIFIED Requirements

### Requirement: Unsaved drafts are explicit and protected
The entry editor SHALL start clean from the loaded server draft, show a
distinct dirty state after an editable value differs from that draft, and SHALL
not implicitly save on typing, navigation, route reload, or unmount. Before an
in-application navigation or browser unload that would discard a dirty draft,
it SHALL require the writer to explicitly choose whether to leave. The
in-application choice SHALL be a modal alert dialog that traps focus, and
dismissing it SHALL count as choosing to stay. Choosing to stay SHALL retain the
current local values. The navigation to the collection list after a confirmed,
successful deletion of the entry SHALL NOT ask, because the writer has already confirmed
that only the saved draft moves to Trash. A dirty editor SHALL warn that local edits
will be lost. Cancelling or failure SHALL keep the dirty form. Loading, local-validation, saving, saved, and save-failure states SHALL
be distinguishable without relying only on color.

#### Scenario: A dirty writer navigates away
- **WHEN** a writer changes a field and then attempts to navigate away from the
  entry route
- **THEN** the application asks for explicit confirmation in a modal alert
  dialog before discarding the draft and retains the local values when the
  writer chooses to remain or dismisses the dialog

#### Scenario: A writer leaves a pristine editor
- **WHEN** a writer has not changed the loaded draft and navigates away
- **THEN** navigation proceeds without a discard confirmation and no save
  request is sent

#### Scenario: A dirty writer deletes the entry
- **WHEN** a writer with unsaved changes confirms deletion of the entry and the
  API confirms it
- **THEN** the collection list opens without a discard confirmation
