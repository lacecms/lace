## ADDED Requirements

### Requirement: First-administrator setup has one installation-wide winner

On Node and Cloudflare, successful first setup SHALL make the enabled administrator, credential, recorded singleton owner and consumption of all outstanding setup tokens visible together. A failed or losing setup SHALL leave no new account, usable credential or actor projection. Claim validity, normalized email binding and incomplete installation state SHALL hold at the winning write. The public setup state and permanent post-completion `404` SHALL retain their existing contract.

#### Scenario: Overlapping valid setup requests

- **WHEN** two independent requests use distinct valid tokens and distinct emails on an incomplete installation
- **THEN** exactly one completes, only its credential permits sign-in, its user is the singleton owner, and both tokens are consumed
- **AND** the losing request receives the existing not-found outcome without a user, credential or attribution row for its email

#### Scenario: Duplicate or conflicting submission

- **WHEN** setup requests overlap with the same token and normalized email, the same token and different emails, or distinct tokens and the same email
- **THEN** at most one setup commits, an unsuccessful request cannot replace the winning credential, and after completion every repeat receives the existing 404

#### Scenario: Interruption before or after commit

- **WHEN** setup fails before the atomic writes commit
- **THEN** no new administrator can sign in, and a still-valid same-token/email retry can complete setup
- **WHEN** the commit succeeds but the HTTP response is lost
- **THEN** setup state reports complete after restart, retry returns 404, and the original winner can sign in

#### Scenario: An older installation has an interrupted setup

- **WHEN** an incomplete installation has a still-valid previously claimed token and its matching normalized email
- **THEN** retry can complete a claim-only setup or resume its unambiguous already-created administrator without replacing the existing password or creating a second account
- **AND** a conflicting claim cannot adopt that administrator or create another one
