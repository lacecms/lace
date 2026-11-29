## Context

The release entry point in [`generated-project-acceptance.mjs`](../../../../scripts/generated-project-acceptance.mjs) verifies a saved inventory and loads the selected platform's images. It assembles the journey list from several groups after execution. [`release-evidence.mjs`](../../../../scripts/release-evidence.mjs) handles writing and importing receipts, and its validator also serves GitHub finalization and cleanup. [`release-artifacts.mjs`](../../../../scripts/release-artifacts.mjs) already materializes committed source for packaging.

## Goals / Non-Goals

**Goals.** Make each successful release receipt traceable to a reviewed harness revision, an unchanged candidate and a complete, versioned set of checks. Reuse the existing packed run and preview assertions.

**Scope boundary.** Registry publication and hosted deployment continue through the existing owner workflow. The change is confined to scripts, test fixtures and the internal release guide.

## Decisions

### Derive the receipt from completed stages

Implement the [version 2 journey catalog](specs/alpha-release-artifacts/spec.md#requirement-acceptance-evidence-has-a-versioned-journey-contract) in one module in the release tooling. The runner registers successful outcomes against it and the evidence reader compares the receipt's string IDs as a set after checking uniqueness. Keep the run order required by the fixtures, such as restoring the published baseline before the feedback checks. Receipt validation is independent of list order. For a stage covering multiple IDs, record them together after every represented check passes. A shared catalog prevents the runner and validator from drifting. Validating a count would also accept a same-sized list of misspelled or unrelated journeys.

Select the stable-upgrade proof and its two journeys by inventory version. Keep both the RC5 cutover and 1.0.0-origin proof validators on the inventory versions where they already apply. Freeze the catalog and its applicability rules with the schema so a future change to mandatory coverage cannot reinterpret an older receipt.

### Launch release tests from committed source

Put the release entry point in a small launcher behind the existing `pnpm acceptance:release --artifacts` command. Resolve the original artifact path and Git commit before launching the harness. Run a repository-wide clean check and reuse the committed-source archive logic with that fixed SHA. Run the committed harness in a new temporary directory with its package-manager pin, a fresh frozen workspace install and builds without restored Turbo outputs. This also pins transitive test inputs such as the root manifest, Vitest configuration, fixtures, generated test helpers and repository build configuration. A path allowlist would need to follow every new test dependency and would leave ignored build outputs in scope.

Hold the artifact lock across the isolated run and receipt write. Verify the saved inventory, retain the digest of the verified inventory bytes and pass the absolute artifact directory to the child. Resolve host-side probes from the snapshot and product code from the candidate archives. Pass the candidate result back through a private handoff and finish temporary Compose, process and file cleanup before persisting. Recheck the inventory digest and archive checksums before the exclusive write. A caller checkout change after selection has no effect on the run. Use the existing sanitized diagnostics and have observation mode or retained temporary state fail the receipt path.

### Exercise preview against the saved candidate

Extract the preview consumer setup into one shared journey helper. The release caller supplies the generator, tarball map and verified API and builder IDs from its loaded inventory. Create fresh fixtures with the packed generator and use relative vendored tarballs for committed preview source. Reuse the loaded images for the generated Compose entry points and the builder protocol. Prefer direct image IDs where supported. If a fixture needs a local tag, make it unique and confirm the running container ID against the inventory. Candidate image selection takes precedence over workspace image overrides.

Run both `packed-draft-preview` protocol cases and all three `preview-deployments` activation cases from the snapshot. Check structured test results for the required cases before recording IDs so a skipped or uncollected case cannot be mistaken for a pass. The repository-only `preview-node-development` test remains in `acceptance:draft-preview`, which supplies its existing source-built or explicitly overridden images. The release branch uses generated consumers for the same entry points. Running the whole standalone preview command would build a separate artifact set and include the repository development stack. The local Worker exercises D1, R2 and real Lace route/session composition with the existing GitHub boundary stub.

### Preserve historical bytes at every reader

Dispatch on `schemaVersion` inside the shared evidence reader. Apply strict journey validation and coverage metadata checks to version 2 and retain version 1 checks, including its existing proof validation. Enforce version 2 when `release:github` would create or publish a release, in both preview and apply. The already published branch and cleanup continue to prove historical identity against the release tag and verified attachment bytes. Keep the atomic no-overwrite write, the allowlist for public fields and the byte-preserving import. A migration that rewrote historical receipts would change the published attachment hash and infer checks the run did not record.

## Risks / Trade-offs

- The fresh frozen install and preview run add time. Reuse the existing dependency store and saved candidate archives while retaining fresh harness build outputs and the existing consumer lockfile policy.
- Existing journeys share temporary Compose and browser resources. Reuse their sequencing and assert cleanup before accepting a run. Keep fixture overrides scoped to each temporary project and use the existing stage logs for failures.
- Coverage applies to the recorded Linux consumer platform with both-platform preparation smoke retained in the inventory. The hosted VPS and Cloudflare results belong to the exact candidate's owner-operated release verification.

## Migration Plan

Publish the version-aware reader with the version 2 writer and update the release guide. Existing version 1 attachments and cleanup journals retain their recorded bytes. For a saved unpublished set that already has a version 1 receipt, preserve that directory and qualify a separate copy of the verified inventory, status and archives. Any draft with a conflicting attachment follows the existing explicit reconciliation path. Receipt reader and writer changes ship together so that an operator can read the evidence produced by the same checkout.
