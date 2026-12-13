## 1. Align the manifest contract before implementation

- [x] 1.1 Record the post-EX8 maintenance session and correct architecture §7 first. Cross-check RF8X D6, the RC2 changelog and the upgrade-planner delta. Verify that only an explicit `site` record selects a mode.
- [x] 1.2 Cover a missing site record in either input, valid CMS-only and matching starter/existing selections, and doctor with absent versus malformed manifests. Run the CLI upgrade-input, packaged upgrade-command and doctor tests. Verify refusal leaves both trees untouched.

## 2. Establish the 1.2.2 publication record

- [x] 2.1 Verify the published tag and four GitHub assets against their source and digests. Validate the matching receipt, generator hash, sixteen npm integrities and both image indexes and platform manifests. Write `release/published-1.2.2.json` using the previous record format and test mismatched source, hash and incomplete platform coverage without live services.
- [x] 2.2 Keep the selected version, origin and prior records unchanged. Test that fresh publication-eligible preparation rejects an already recorded release before building while read-only checks, saved receipt verification and historical cleanup still work. Run release-model, artifacts and lifecycle tests.
- [x] 2.3 Update the release guide, compatibility table, roadmap and stale current-release claims in architecture history. Verify links to the record and separate local coverage from dated owner results, pending checks and the excluded VPS patch rehearsal. Preserve original handoffs and the 2026-12-12 decisions.

## 3. Require stable upgrade and recovery evidence

- [x] 3.1 Add a regression using a synthetic successor with matching inventory and receipt identities. Prove the existing omission for an unlisted version, then test target policy resolution against the verified origin, fixture provenance, version, channel and migration expectations. Reject absent, stale and inconsistent declarations.
- [x] 3.2 Use the shared decision in full release acceptance and the stable upgrade journey. Test both runtime calls, first and repeated migration results, preserved data and isolated recovery for a supported future patch. Inject a failed or skipped runtime and failed cleanup and assert no new receipt. Keep prerelease and diagnostic behavior covered.
- [x] 3.3 Enforce the policy independently when reading receipts. Test deletion of each runtime proof, missing restore, wrong generator or image, altered schema or ledger, wrong media or output, schema downgrade and unknown policy. Verify legitimate historic v1 and v2 evidence including RC5, 1.0.0, 1.1.0, 1.2.0 with 0007 and both patches.
- [x] 3.4 Run release acceptance, evidence, publication, lifecycle and cleanup tests plus the two local populated upgrade journeys with matching inputs. Verify original SDK reads, media, thumbnails, rebuild and restore on Node/SQLite/SILO and Worker/local D1/R2. Use disposable outputs and preserve released artifacts.

## 4. Correct upgrade and provisioning guidance

- [x] 4.1 Align Getting Started, Operations, the generated guides and permanent links with the 1.2.1 → 1.2.2 origin and templates 0.55.0 → 0.56.0. Test rejection of a direct jump from 1.2.0 and verify earlier links, recovery on the installed version, zero migrations and the isolated builder startup order.
- [x] 4.2 Align Cloudflare handoff permissions, inputs, provisioning order, binding checks and disposable cleanup with the Worker template and public guide. Add a documentation test that fails if the Queue, producer, matching consumer or existing-queue preservation is omitted.
- [x] 4.3 Regenerate affected current snapshots and managed hashes. Run template fixture, generator and packed upgrade checks for default and Cloudflare projects. Verify managed conflict refusal, user-file and binding preservation, clean replan and unchanged published fixtures. Run `pnpm docs:check`.

## 5. Exercise the current PR revision

- [x] 5.1 Add the bounded Chromium editor smoke job to the main CI workflow and its aggregate. Run the exact selected Admin Playwright cases locally. Test that both execute, that missing, skipped, failed or cancelled coverage blocks quality, and that other partitions and same-run build reuse are preserved.
- [x] 5.2 Update the generated acceptance workflow and developer instructions. Test a parsed workflow event matrix covering exact label addition, unrelated labels, labelled and unlabelled synchronization, label removal followed by a push, rapid updates on one PR, separate PRs and manual dispatch. Verify read-only permissions and cancellation isolation.

## 6. Retire completed planning material and validate

- [x] 6.1 Move the extensibility roadmap into `docs/archive/`, repair relative links and update planning references, indexes and test path exceptions. Preserve the progress log, outstanding verification work and RC5 task 2.4 decision. Verify the RC5 link against its actual location without archiving another OpenSpec change.
- [x] 6.2 Reconcile `backlog.md` against accepted capabilities, including conditional fields, remaining audit deferrals and superseded uploaded video. Confirm that completed work is historical, pending owner checks remain discoverable and no successor roadmap or video change was introduced. Run docs-links, docs-reference, root-scripts and specs-index tests.
- [x] 6.3 Run root `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm spec:validate` and `pnpm exec openspec validate harden-release-checks-and-reconcile-1-2-2 --type change --strict`. Review the diff for unchanged release coordinates, historical evidence, Ambient behavior and manual verification scope.
