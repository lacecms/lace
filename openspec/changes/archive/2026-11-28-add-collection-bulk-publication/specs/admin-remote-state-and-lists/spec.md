## ADDED Requirements

### Requirement: Administrators publish selected loaded collection rows
Collection lists SHALL offer accessible per-row selection and a mixed-state select-all checkbox to authorized administrators when bulk publication is available. Select all SHALL affect only loaded rows of the current query at the time of selection. Loading the next page SHALL preserve existing selections and leave new rows unchecked. A changed query or collection SHALL clear the unsubmitted selection. Confirmation SHALL identify the collection, selected entries, count and reviewed draft revisions. Cancelling SHALL make no request.

#### Scenario: Only loaded results are selected
- **WHEN** 20 of 240 matches are loaded, the admin selects all and then loads 20 more
- **THEN** only the initial 20 are checked, the header indicates partial selection and confirmation covers those 20

### Requirement: Results keep failed rows actionable
The table SHALL show progress and terminal counts of published, already current and failed entries. Successful and already-current rows SHALL be deselected. Failed entries SHALL remain selected with their individual actionable reasons, including in an accessible results view if the current filter hides a row. Resuming the operation after navigation or refresh SHALL recover its recorded results. Retrying failures SHALL require confirmation of the newly reviewed revisions. Build status SHALL use the existing coverage and deployment semantics.

#### Scenario: A mixed group finishes under a status filter
- **WHEN** eleven entries publish and one fails while the table is filtered to drafts
- **THEN** the admin sees the summary, the failed row and reason, can correct and retry just that selection, and can follow the covering build separately
