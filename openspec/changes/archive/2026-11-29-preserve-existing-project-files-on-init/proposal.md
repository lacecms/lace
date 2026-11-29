## Why

`create-lace init .` copies allowed entries and then replaces the existing directory. The current generator checks entry names before publication, so a newer README edit or Git metadata update can be lost. [Lace 1.0 release audit, finding 9](page://page_422b3a21dfd08191b6efbf905d01ba3b)

## What Changes

- Stage generated files and add them to the existing directory in place. Keep the target directory and its `.git`, `README.md`, and `LICENSE` at their original paths so concurrent edits survive.
- Stop on publication conflicts without overwriting occupied paths. If a failure follows the first addition, report the partial output and how to recover while keeping the user's work.
- Apply the same behavior to `init .`, `create <dir>`, and the bare directory form when they use an allowed existing target. Keep the current target validation, template variants, and ownership rules.
- Verify the change against the packaged executable and its generator with a real Git repository, an empty directory, and deterministic publication failures.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- [project-generator](../../../specs/project-generator/spec.md) owns in-place publication, preservation of allowed entries, and recovery after partial publication.

## Impact

This is one generator maintenance session for audit finding 9, independent of EX1–EX8 in the [delivery roadmap](../../../../docs/extensibility-roadmap.md). It follows the generated-project boundary in [architecture §7](../../../../docs/architecture/distribution.md#7-generated-user-project) and the packaged test conventions in [architecture §20](../../../../docs/architecture/workspace.md#20-testing-strategy). It has no implementation dependencies on other audit findings.

The change affects `packages/create-lace`, its packaged tests, and its documentation. Default and Cloudflare projects use the same host filesystem path. Fresh-target generation, template content and versions, existing-site integration, upgrades, and release preparation are outside this session.
