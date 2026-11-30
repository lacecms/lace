## 1. Select the patch

- [x] 1.1 Record the 1.2.1 session on the roadmap and the direct origin in architecture §22. Match `release/upgrade-origin.json` against the revision, template, generator integrity and SHA-256 in `release/published-1.2.0.json`. Compare the published migration chain to the candidate.
- [x] 1.2 Append 1.2.0 to publishedVersions and select 1.2.1/latest and template 0.55.0 in the release definition, sixteen public manifests, both runtime identities, Docker defaults, generator inventory, generated dependencies, workflows, image pins and block requirements. Review the sixteen packages, two images and both platforms with the source-only release plan.

## 2. Prepare upgrade inputs and guidance

- [x] 2.1 Capture the default and Cloudflare origin fixtures from the integrity-matched published generator. Refresh candidate snapshots for all six project variants and affected source assertions. Compare manifests, managed hashes and version pins for each variant.
- [x] 2.2 Update the acceptance runner, stable upgrade journey and receipt validator for the 1.2.0 origin and zero-step first/repeat migration on both runtimes. Add regression cases covering wrong origins, extra migration, absent restore and omitted runtime. Preserve old evidence cases, including 0007 for 1.2.0.
- [x] 2.3 Update managed upgrade instructions, installed guides, current catalog and operator docs, compatibility, migration notes and changelog. Check the patch notes against the branch delta from the published source and follow the historical link to the corrected 1.1.0 backup steps. Mark the candidate and its outstanding qualification explicitly.

## 3. Hand off the release source

- [x] 3.1 Validate this OpenSpec change with the project-pinned CLI. Review the source diff for stale current coordinates and check the command blocks below against the scripts. Hand the owner the commands and pending status. Building, checking built output, real deployment qualification and publication are owner actions following this source handoff.

Source preparation passed the release plan, fixture and receipt unit tests, documentation source checks, repository lint, formatting and strict OpenSpec validation. The owner commands below cover the outstanding build and qualification, including the root typecheck, whose dependency graph builds packages.

### Owner build

After applying this change, commit and push the reviewed shipping revision to the Lace GitHub repository. Use a clean checkout of that exact commit, the pinned pnpm and a Docker builder capable of running both Linux platforms. Run from the repository root. The output directory must be new. The version assertion prevents an older checkout from building into the patch directory.

```sh
candidate=.release-artifacts/1.2.1
node -e "require('node:assert/strict').equal(require('./release/alpha.json').version, '1.2.1')" &&
  pnpm install --frozen-lockfile &&
  pnpm release:check &&
  pnpm release:plan &&
  pnpm release:prepare --output "$candidate"
```

### Owner verification

Continue on success at each step. Review the existing dependency and license gate and the project checks as with the preceding release.

```sh
candidate=.release-artifacts/1.2.1
pnpm release:verify --output "$candidate" &&
  pnpm acceptance:release --artifacts "$candidate" &&
  pnpm test &&
  pnpm compat:mcp &&
  pnpm typecheck &&
  pnpm lint &&
  pnpm format:check &&
  pnpm openapi:check &&
  pnpm spec:validate &&
  pnpm docs:check &&
  pnpm --filter @lacecms/app-docs test:variants &&
  node scripts/dependency-audit.mjs --output "$candidate/dependency-audit.json" &&
  pnpm release:publish:npm --artifacts "$candidate" --dry-run &&
  pnpm release:publish:images --artifacts "$candidate" --dry-run
```

### Owner publication

Record the matching inventory digest, acceptance, real VPS and remote Cloudflare upgrade/restore results and owner approval. Authenticate to npm, GHCR and GitHub. Publish the exact files in the accepted directory and review the GitHub preview before the final command.

```sh
candidate=.release-artifacts/1.2.1
pnpm release:publish:npm --artifacts "$candidate" &&
  pnpm release:publish:images --artifacts "$candidate" &&
  pnpm release:github --artifacts "$candidate"
```

```sh
pnpm release:github --artifacts .release-artifacts/1.2.1 --apply
```

After successful finalization, record the immutable identities in `release/published-1.2.1.json` and link the record from the compatibility guide and roadmap.
