## Why

A release receipt can pass with two generic journey names, while the harness runs upgrades, media, recovery and other checks. The receipt can also name a commit while executing edited fixtures or configuration, and the protected preview suite currently exercises a separate package and image build. [Lace release audit, item 12](https://chatgpt.com/space/page_422b3a21dfd08191b6efbf905d01ba3b)

This is one exact-artifact evidence session under the roadmap's [CMS 1.1.0 release preparation](../../../../docs/extensibility-roadmap.md#cms-110-release-preparation). It builds on the approved release and upgrade baseline and the packed tests delivered by the [PV1 deployment follow-up](../../../../docs/extensibility-roadmap.md#pv1-deployment-follow-up).

## What Changes

- Write version 2 of `acceptance.json` with a fixed catalog of required journey IDs. Record each ID after its check passes and reject missing, duplicate or unknown IDs. Preserve the applicable upgrade and restore proof.
- Run the full harness and its build-time inputs from a disposable copy of the recorded Git revision. Keep using the generator, tarballs and platform-specific API and builder archives identified by the saved inventory.
- Include packed protected preview and generated preview activation and withdrawal on Node development, Node VPS and local Cloudflare in the same receipt.
- **BREAKING** for release tooling that qualifies a new candidate. GitHub finalization of a new or draft release requires a version 2 receipt. Historical version 1 receipts remain readable under their original rules for import, verification of an existing published release and cleanup.

## Capabilities

### New Capabilities

### Modified Capabilities

- `alpha-release-artifacts` gains versioned receipt validation, source provenance and rules for using historical evidence.
- `generated-project-acceptance` gains protected preview coverage of the saved candidate's artifacts.

## Impact

The change touches the release acceptance runner, evidence reader and writer, GitHub finalization, packed test fixtures and the internal release guide. It uses the pinned Node and pnpm toolchain, Git, Docker, Chromium and a complete publication-eligible inventory. Release inputs and evidence follow architecture [§20](../../../../docs/architecture/workspace.md#20-testing-strategy) and [§25](../../../../docs/architecture/distribution.md#25-planning-defaults-and-remaining-release-decisions).

The release coordinate, supported upgrade origin, runtime behavior and owner-operated real deployment checks follow their existing contracts. The source preview command continues to cover the repository development stack.
