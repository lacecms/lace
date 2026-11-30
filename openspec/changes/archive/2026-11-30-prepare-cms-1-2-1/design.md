## Context

The artifact source for 1.2.0 was `a55d9ebc`. Its [publication record](../../../../release/published-1.2.0.json) supplies the generator integrity, archive hash, source revision and image digests. Compare that revision through `ac677d4d` for the patch notes. The branch changes content layout and contrast, bulk result presentation, build history pagination, REST/MCP mutation logging, and upgrade and operations guidance. It adds no SQL migration.

## Goals / Non-Goals

Ship the existing changes on both runtimes, with a directly upgradable template and an owner-operated release. The preparation handoff contains source and commands. Artifact identities and qualification results become available only when the owner runs those commands.

## Decisions

1. Use 0.55.0 for the ownership template. The previous stable releases used 0.52.0, 0.53.0 and 0.54.0. Both changed managed guide bytes and new package/image pins need an identifiable target. Reusing 0.54.0 would give two different templates the same identity.
2. Select 1.2.1 in the existing release definition and append 1.2.0 to its published history. Keep the prior publication record immutable. Derive both origin fixtures from the published 1.2.0 generator after matching its archive against that record. Refresh candidate snapshots for all six generator variants from candidate source.
3. The current generated-project release path selects populated upgrades only for 1.2.0. Its journey hardcodes the 1.1.0 origin and its receipt validator expects 0007. Select the origin record, template and ledger expectations by target version in the existing runner and validator. Keep historical receipt validation and the existing v2 journey catalog compatible. Require two patch-specific upgrade proofs, zero applied migrations twice and matching populated ledgers including 0007. Reusing the generic journey list alone would allow incomplete patch evidence.
4. Preserve permanent upgrade anchors. The 1.2.0 tag points to docs from before the branch corrected the pre-upgrade backup instructions. When linking to the earlier procedure, keep the corrected guidance available at a stable revision or under an explicit historical heading. Update architecture §22 and the roadmap to identify the patch's direct origin alongside the previous step.

## Risks / Trade-offs

- A release-wide replacement can corrupt historical evidence or turn an older one-migration example into a current instruction. Update the current coordinates deliberately and check historical links and evidence fixtures separately.
- A pushed source SHA and a new artifact directory identify the owner's build. All later commands use that directory. A retry of publication uses the same files, while a failed preparation requires a fresh directory. Keep staging results and registry identities pending until recorded for 1.2.1.

## Migration Plan

Take a coordinated backup with the installed 1.2.0 release and retain its deployment configuration, media and served output. Review the managed template plan, resolve conflicts, adopt matching 1.2.1 CMS artifacts and run explicit migration and configuration checks on the selected runtime. Deploy the CMS before updating the site's SDK and Astro packages. Rebuild connected sites and check the served result. Recover by restoring the complete matching 1.2.0 set in isolation before switching traffic.
