## MODIFIED Requirements

### Requirement: Incoming usages require informed lifecycle confirmation
Delete and unpublish SHALL expose a paginated impact view of all current draft
and published URL source entities and exact URL locations, with draft, published-visible
and published-hidden groups distinguished. For unpublish, usages in the target's
own publication disappear with that publication and SHALL NOT require additional
acknowledgment; its retained draft usages SHALL be shown. For a move to Trash, exclude the target's own outgoing uses from external impact.
Retained drafts SHALL preserve stored URLs but be excluded as active sources. Restore SHALL
reactivate their outgoing usages. Incoming IDs SHALL remain unresolved for public navigation
until the same target is published again. Group reviews SHALL bind each target's evidence and
allow only known earlier group removals to reduce that evidence without new confirmation.
Published-visible external URL usages SHALL require explicit additional confirmation
bound to the target/action, existing target revision/snapshot guards, actor and
the observed incoming dependency revision. Without acknowledgment the command
SHALL fail with `CONTENT_LINKS_IN_USE`; an outdated impact receipt SHALL fail
with `CONTENT_LINK_IMPACT_CHANGED`. Both SHALL be HTTP 409 with no writes.
Draft-only and hidden usages SHALL warn but SHALL NOT require the additional
published-link acknowledgment. Confirmation SHALL NOT bypass permissions,
singleton restrictions or existing lifecycle preconditions. No blanket force
flag or rewriting of sources SHALL substitute for the observed impact.
An acknowledgment SHALL apply to URL impact only. Typed reference dependencies
SHALL be evaluated independently under entry-reference-fields.

#### Scenario: Confirmed unpublication
- **WHEN** an authorized publisher reviews published incoming URL links, there is no blocking typed dependency, and the publisher submits the current impact receipt with explicit acknowledgment
- **THEN** unpublication succeeds atomically, keeps source IDs and drafts unchanged, advances published state and requests a rebuild

#### Scenario: Incoming link changes during confirmation
- **WHEN** a source is published, unpublished, hidden, removed or changes a referenced location after impact was read
- **THEN** the stale confirmation fails before target mutation and the UI can load a fresh impact view

#### Scenario: Publication races destination removal
- **WHEN** one operation publishes a new incoming reference while another confirms removal
- **THEN** either publication precedes removal and invalidates its receipt, or removal precedes publication and makes publication fail target validation; an unreviewed incoming link is never accepted by both operations

#### Scenario: Existing permission and cardinality restrictions
- **WHEN** a viewer confirms removal, an editor unpublishes, or an administrator deletes a page/global singleton
- **THEN** existing authorization/cardinality failures remain in force and no receipt grants extra authority

#### Scenario: A URL target returns as a draft
- **WHEN** a linked target is moved with current consent, its former path is reused and it is restored
- **THEN** the link keeps its original ID, public navigation stays unavailable until republication and the new path owner never receives that link
