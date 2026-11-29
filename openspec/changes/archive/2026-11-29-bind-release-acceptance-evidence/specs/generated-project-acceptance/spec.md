## ADDED Requirements

### Requirement: Exact-artifact acceptance exercises protected preview on the release candidate

The full saved-artifact acceptance run SHALL generate and install its preview consumers using the selected inventory's generator and package archives. Node preview journeys SHALL use the applicable API and builder images loaded from that inventory for the tested platform. The local Worker SHALL run the installed packed runtime against local D1 and R2 and MAY simulate GitHub at the provider boundary. The run SHALL refuse a mismatching image or package identity and shall complete the preview checks before recording success. Local coverage SHALL be reported as local in the receipt and in the release handoff.

The receipt SHALL record protected preview protocol coverage on Node and local Worker and standard activation and withdrawal on generated Node development, Node VPS and local Worker. Each generated entry point SHALL exercise disabled or incomplete configuration, successful opt-in and a protected saved-draft render, and withdrawal with persistent state preserved. The existing public output and ordinary CMS operations SHALL continue to work under the accepted preview activation contract.

#### Scenario: Generated entry points exercise preview for the saved candidate

- **WHEN** the operator runs full release acceptance for a prepared inventory
- **THEN** the protected preview and activation suites use that inventory's installed code and loaded images and record their successful runtime-specific journey IDs in its receipt

#### Scenario: Preview artifacts are substituted

- **WHEN** an operator image override, workspace package or rebuilt image would replace a selected artifact
- **THEN** the release checks keep the verified artifact identity or fail before issuing a success receipt

#### Scenario: Only a focused or source preview command runs

- **WHEN** the operator runs `acceptance:draft-preview` or a focused release diagnostic
- **THEN** the result is available as diagnostic evidence and the command writes no full release receipt
