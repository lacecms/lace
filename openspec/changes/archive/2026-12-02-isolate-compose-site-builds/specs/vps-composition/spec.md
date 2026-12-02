## MODIFIED Requirements

### Requirement: VPS composition persists the builder cache

Production Compose definitions SHALL assign the dedicated named builder cache volume exclusively to the publication executor. The volume SHALL remain separate from release, database, media and preview storage. Upgrading a generated or repository deployment SHALL preserve the existing cache volume identity, static release volume and Nginx ingress.

#### Scenario: Builder restarts keep the cache

- **WHEN** the publication executor is recreated with the same Compose project
- **THEN** the next publication can reuse the existing cache and the preview executor has no access to it

#### Scenario: No-site project

- **WHEN** a generated project without a site starts its stack
- **THEN** it defines neither a builder nor a builder cache volume
