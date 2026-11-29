## 1. Define and read the versioned receipt

- [x] 1.1 Define the version 2 journey catalog and dispatch receipt validation by schema version in the release evidence reader. Test a complete set in different orders, missing preview and recovery IDs, duplicate and unknown IDs, non-string entries, unsupported schema versions, mismatched inventory identities and missing release-specific proof.
- [x] 1.2 Add separate historical fixtures in the release lifecycle tests. Verify that RC5-style version 1 evidence imports byte-for-byte, and that 1.0.0 and 1.1.0 version 1 evidence retain their origin-specific checks. Verify published-release attachment comparison and cleanup recovery with the original bytes.

## 2. Run and record the candidate checks

- [x] 2.1 Point `acceptance:release` at the isolated harness launcher. Reuse committed-source materialization, install the pinned workspace graph with a frozen lockfile and build host probes fresh from the snapshot. Add focused launcher tests with a temporary Git repository for staged, unstaged and non-ignored untracked source, poisoned ignored output, a later caller checkout change and a harness revision distinct from the artifact source.
- [x] 2.2 Record successful existing journeys at their completion points, with explicit starter, recovery, persistence and shipping scan coverage. Keep upgrade proof collection, both runtime paths and all existing checks. Test that an injected stage failure or a skipped required operations case cannot produce complete coverage, and that observe-only publication visibility is rejected on the receipt path.
- [x] 2.3 Share preview setup between the standalone and saved-artifact paths. Run the packed protocol and generated activation projects with the inventory generator, tarballs and selected image IDs in release mode. Verify that all five cases contribute evidence on success, that failed or skipped cases prevent success and that workspace image overrides and source packages cannot replace the selected artifacts. Exercise `acceptance:draft-preview` with its repository development case still enabled.

## 3. Enforce the release gate

- [x] 3.1 Wire version 2 persistence to the isolated full-run result and require it in GitHub preview and apply for a new or draft release. Keep the artifact lock through cleanup, final inventory and archive revalidation and the exclusive write. Extend lifecycle tests for collisions, changed inventory or archive bytes, failed cleanup, existing receipts, historical published verification and refusal of a version 1 receipt before any new GitHub mutations.
- [x] 3.2 Update `docs/alpha-release.md` with the pinned harness preflight, receipt versions, exact-artifact preview coverage, local platform limits and recovery for a saved unpublished candidate with version 1 evidence. Check the documented commands, lifecycle behavior and rollout against the focused tests.

## 4. Verify the integrated workflow

- [x] 4.1 Run the focused release, acceptance and cleanup tests. From a clean committed harness, run `release:verify` followed by `acceptance:release --artifacts <prepared-directory>` on a complete publication-eligible candidate inventory. Verify its unchanged digest and archive hashes, the pinned harness revision, all five preview IDs, Node and local Worker outcomes, applicable upgrade and restore proof and the full version 2 journey set. Check that an injected preview or cleanup failure leaves an equivalent saved set without a success receipt.
- [x] 4.2 Run `pnpm typecheck`, `pnpm lint`, `pnpm format:check` and `pnpm exec openspec validate bind-release-acceptance-evidence --type change --strict`. Record exact local coverage and the owner-operated release checks in the implementation handoff.
