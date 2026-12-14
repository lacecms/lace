## MODIFIED Requirements

### Requirement: Default role permissions
The system SHALL represent the global roles `admin`, `editor`, and `viewer` and
the permissions `content:read`, `content:write`, `content:publish`, `content:purge`,
`media:write`, `users:manage`, and `settings:manage`. The default matrix SHALL
grant every permission to `admin`; grant `content:read`, `content:write`, and
`media:write` to `editor`; and grant only `content:read` to `viewer`.
Authorization SHALL check requested permissions through an actor rather than
comparing role strings in callers. A missing permission SHALL fail with the
stable authorization error code.

#### Scenario: Editor saves but cannot publish
- **WHEN** an actor with the `editor` role requests `content:write` and then
  `content:publish`
- **THEN** the write permission is granted and the publish permission is
  rejected with the stable authorization error code

#### Scenario: Viewer can read only
- **WHEN** an actor with the `viewer` role requests `content:read`,
  `content:write`, or `media:write`
- **THEN** only the read permission is granted

#### Scenario: Permanent deletion is administrator-only
- **WHEN** an administrator, an editor and a viewer request `content:purge`
- **THEN** only the administrator receives the permission and both others are denied
