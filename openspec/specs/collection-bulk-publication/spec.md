# collection-bulk-publication Specification

## Purpose

Lets an administrator publish confirmed collection drafts independently and recover the complete group result across retries, process restarts and browser disconnects.

## Requirements

### Requirement: Admission fixes the scope and identity of a group
The admin REST API SHALL accept a nonempty bounded explicit set of unique entry IDs and expected draft revisions for one configured collection, including route-less collections. Only a browser administrator with publication authority SHALL submit or inspect bulk operations. A request key scoped to the actor and a fingerprint of the collection and selected pairs SHALL identify the group. Durable admission SHALL precede acknowledgement. Malformed input, mixed collections, singleton models and over-limit selections SHALL fail without partial admission. A row that disappears after review SHALL produce a missing-entry result. Status reads SHALL expose counts, a bounded page of row results with stable identity and a final build receipt when applicable.

#### Scenario: Submission response is lost
- **WHEN** the same authorized actor resends the same selected revisions with the same key
- **THEN** the API returns the existing group even if it has finished, while a different selection under the live key yields a conflict

#### Scenario: Publication permission is missing
- **WHEN** an editor, viewer, import credential or delegated token submits the selection or requests group results
- **THEN** the API denies the operation without creating work or exposing row details

### Requirement: Each row has one durable outcome
Each member SHALL reach published, already current, or failed. Changed revisions SHALL fail before already-current classification. Publication SHALL retain standalone content, route, reference, preview and concurrency checks. A row SHALL act only on a member of the confirmed collection under the initiating actor's current publication authority. The processor SHALL attempt selected prerequisites first when their confirmed drafts can resolve publication-order blockers. Work outside the selection SHALL require independent user action. Failed rows SHALL identify the cause and affected field or prerequisite when available. Public reads MAY observe committed members during processing.

#### Scenario: Mixed result
- **WHEN** one confirmed entry is valid, one already current and a third concurrently edited
- **THEN** one snapshot is published, one row is skipped and the third reports a revision conflict without overwriting the edit

#### Scenario: A selected reference requires another row
- **WHEN** a selected review references an unpublished selected author in the same collection
- **THEN** the author is processed first and the review can succeed; a failed author yields an actionable review error while independent rows finish

#### Scenario: Actor loses permission during the job
- **WHEN** the initiating account is removed or loses publication authority before more rows are processed
- **THEN** further rows fail authorization and earlier successes count toward final build dispatch

### Requirement: Both deployments recover unfinished work
Cloudflare SHALL use Queues to deliver bounded portions of D1-backed work. Node VPS and Node development SHALL process the same durable state through SQLite polling. Every accepted group SHALL remain discoverable after loss of a notification, consumer or client. Duplicate deliveries and concurrent claims SHALL preserve one result per row and one terminal transition per group. Content validation conflicts SHALL terminate their row. Transient processing failures SHALL allow bounded retries and an actionable terminal result when the retry budget is exhausted and storage is available.

#### Scenario: Crash between commit and notification
- **WHEN** group admission succeeds and the producer stops before sending, or a consumer stops between portions
- **THEN** server-side recovery resumes from committed results without an open browser

#### Scenario: A delivery is repeated after completion
- **WHEN** an expired lease holder or duplicate delivery attempts work after another worker committed it
- **THEN** results, snapshots, public version and the final build receipt remain stable
