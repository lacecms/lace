# entry-trash-groups Specification

## Purpose

Let writers review and recover the outcome of many reversible moves or restores and let administrators permanently remove a precisely confirmed selection.

## Requirements

### Requirement: Review fixes a bounded selection

A bulk move SHALL cover 1–100 distinct active IDs in one collection. Bulk restore and purge SHALL accept 1–100 distinct retained IDs across collections. Review SHALL bind actor, action, saved titles, collection identities, expected revisions, publication states and impact evidence. It SHALL distinguish drafts, publications, blockers and warnings. Separate explicit consent SHALL cover reviewed draft typed usages and published-visible URL impact as applicable. Invalid scope, missing consent, expired review or insufficient authority SHALL prevent admission. No review or cancellation SHALL alter content. Pending or failed impact reads SHALL prevent confirmation.

#### Scenario: A mixed collection is submitted for a move
- **WHEN** two active IDs from different collections are supplied, a singleton is supplied, a selection contains duplicates or the selection exceeds 100
- **THEN** the operation is rejected without creating executable work

#### Scenario: Independent acknowledgments
- **WHEN** a selected entry has both published-visible URL usages and draft reference usages and the writer acknowledges only the links
- **THEN** confirmation is rejected until the distinct draft impact is acknowledged

#### Scenario: Restore across models
- **WHEN** an editor confirms retained entries from Posts and Authors
- **THEN** only those reviewed IDs are eligible for restore regardless of who deleted them

### Requirement: Moves respect dependencies and report partial results

Processing SHALL attempt selected published typed referrers before their targets, recheck every live blocker, revision, publication, impact and current actor authority at commit, and keep each member's result independent. Only reviewed usages removed by successful group members may disappear from confirmed evidence without new review. Unselected or failed referrers SHALL continue to block affected targets. No operation SHALL expand the selection. Stale, unavailable or denied rows SHALL report actionable failures without undoing completed rows. Later members SHALL continue when independent. A changed risk SHALL require fresh review.

#### Scenario: Selected dependencies in reverse order
- **WHEN** B is selected before A and published A selects B in the same collection
- **THEN** A is moved first and B can follow if all remaining checks pass

#### Scenario: A selected blocker fails
- **WHEN** A's revision changes before execution, A still publishes a reference to B and independent C is also selected
- **THEN** A reports a revision conflict, B reports its blocker and C moves successfully

#### Scenario: A new incoming link appears
- **WHEN** another source adds a published-visible link to a selected target after confirmation
- **THEN** the reviewed consent cannot remove that target and the result requests a new review

### Requirement: Empty trash uses the reviewed whole site

Empty trash SHALL require purge authority and confirmation of the unfiltered total across all collections. It SHALL reject changed membership before admission even if the total is unchanged. Processing SHALL cover the confirmed set in bounded resumable portions beyond the selection limit. Restored, already removed or replaced members SHALL be skipped safely and accounted for. New deletions SHALL never join running work.

#### Scenario: Membership changes during review
- **WHEN** one entry leaves and another arrives between review and confirmation of 120 entries
- **THEN** the confirmation is stale, no group is admitted and the administrator must review again

#### Scenario: Later arrivals during cleanup
- **WHEN** the administrator confirms 250 entries from a view filtered to two and another writer restores and re-trashes one pending entry
- **THEN** processing includes all original collections, accounts for the replaced member as skipped and preserves its new incarnation

### Requirement: Durable execution and one covering build

Confirmation SHALL durably admit work before responding. An actor-scoped request key SHALL replay the same operation for identical input and conflict on different input during its lifetime. Only the initiating session principal with current required authority SHALL inspect results. The submitter SHALL be able to recover an admitted group by request key after loss of the submission response. Each successful mutation SHALL commit with exactly one member result. Lease loss, duplicate delivery, bounded transient retries and process failure SHALL preserve those results on both runtimes. Terminal failures SHALL have stable reasons. Processing SHALL resume without the browser. Results and replay protection SHALL last seven days after closure. Publicly effective moves SHALL trigger one logical covering build at closure per site-build-dispatch. Restore, purge, empty and draft-only groups SHALL trigger none.

#### Scenario: Response lost and consumer restarted
- **WHEN** a confirmed submission is retried after a lost response and processing restarts after two committed rows
- **THEN** the original group resumes with both outcomes intact, no duplicate mutations and one terminal result per member

#### Scenario: Administrator loses authority
- **WHEN** an administrator loses publish authority after moving one publication and before moving another
- **THEN** the second publication remains, its row reports denial and closure still covers the first removal

#### Scenario: Concurrent permanent operations
- **WHEN** a selected purge races a restore and another group empties Trash
- **THEN** at most one transition commits per deletion and each losing operation accounts for the missing or changed member
