# admin-entry-trash Specification

## Purpose

Give writers one place to find and restore removed entries and a clear distinction between reversible and permanent actions.

## Requirements

### Requirement: Browse shared Trash

The Trash screen SHALL show all retained collection entries to writers, most recent deletion first with a stable tie break. It SHALL offer title search, collection filter, load more, loading, retry, empty and no-match states. Rows SHALL present saved title, collection, deleting actor, deletion time and remaining retention. Display no deadline distinctly, indicate paused cleanup, mark due entries and emphasize fewer than three days remaining without relying on color alone. Rows SHALL NOT open an editable draft. Use keyboard-operable controls, accessible labels, predictable focus return and announced results on desktop and narrow screens.

#### Scenario: Search a long list
- **WHEN** a writer filters Trash to Posts, searches a title and loads another page
- **THEN** only matching retained rows appear, ordering stays stable, and changing the query clears prior pages and selection

#### Scenario: Automatic cleanup is paused
- **WHEN** the list contains an overdue dated entry and an undated entry during a pause
- **THEN** the writer can distinguish the saved deadline from indefinite storage and sees cleanup is paused

### Requirement: Reversible actions preserve informed choice

Move to trash SHALL require a cancellable confirmation without typed input. Explain that only the saved draft can return, show publication consequences and preserve all existing impact reviews. For bulk moves show collection, titles, count, draft and publication totals, blockers and warnings before confirmation. After a successful single move offer Undo for that exact deletion. Single Restore and Undo SHALL restore without another dialog. Bulk restore SHALL show a cancellable confirmation with count and selected entries. On successful single restore offer Open entry and communicate any unresolved references. No action SHALL automatically republish.

#### Scenario: Confirm a mixed move
- **WHEN** an administrator reviews eight drafts and four published entries
- **THEN** one dialog shows twelve titles, the split and next-build consequences and requires the applicable acknowledgments without a text challenge

#### Scenario: Undo a publication removal
- **WHEN** a writer chooses Undo following a successful move of a published entry
- **THEN** the saved draft returns, Open entry goes to that draft and the site remains unpublished for that entry

### Requirement: Irreversible actions require typed confirmation

Only sessions with `content:purge` SHALL see permanent actions. Delete permanently on a row SHALL require the exact saved title. The bulk purge action and Empty trash SHALL require the literal `DELETE` and show the affected count and irreversible consequence. Empty trash SHALL always explain its site-wide scope regardless of filtering. Cancellation, mismatch, stale review or empty scope SHALL prevent execution.

#### Scenario: The administrator types the wrong value
- **WHEN** the saved title differs in case or the administrator types lowercase delete for a group
- **THEN** the confirmation remains disabled and no mutation is sent

#### Scenario: Empty from a filtered screen
- **WHEN** a filter shows two of seventy rows and the administrator opens Empty trash
- **THEN** the dialog explicitly names all seventy across all collections and cancelling preserves them all

### Requirement: Selection and results remain recoverable

Select all SHALL cover only eligible loaded rows and new pages SHALL start unchecked. A query change SHALL reset the unsubmitted selection. Show selection count, limit, progress, per-entry outcome, reasons, summary and covering build when available. On refresh or navigation recover submitted work for the same account. Clear successes, retain actionable failures and make results accessible even outside the current filter. A retry of failed members SHALL require fresh review and confirmation. Refresh affected content, references, media, counts and build state after success or possible partial progress.

#### Scenario: Mixed results after navigation
- **WHEN** ten of twelve entries move while the user is away and two fail
- **THEN** the returning writer sees ten successes, both failures with reasons and a way to review just the failed rows
