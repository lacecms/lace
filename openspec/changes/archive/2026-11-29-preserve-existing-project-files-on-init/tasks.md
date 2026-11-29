## 1. Existing-target publication

- [x] 1.1 Implement in-place publication in the shared generator as described in design decisions 1–2. Verify through the compiled executable that `init .` in an empty directory retains the directory identity and generates a valid manifest, and that the named and bare create forms use the same path for an existing target. Retain the existing fresh-target and template snapshot checks.
- [x] 1.2 Add deterministic packaged coverage for preservation and admission. Pause after staging in a real Git repository, update Git metadata with Git, edit the binary README and LICENSE, and verify the latest state, original directory identity, README ownership and output after generation. Cover a regular `.git` worktree file, target replacement with the same allowed names, and refusal of unsupported entries and symlinks. Exercise the preservation path with and without `--cloudflare`.
- [x] 1.3 Verify exclusive publication with deterministic file, directory, and symlink collisions between validation and creation. Verify the occupant and symlink destination stay intact. Stage two generator calls together, let them compete for the same target, and verify that only one project's files and manifest appear.

## 2. Failure recovery and documentation

- [x] 2.1 Implement recovery diagnostics and staging cleanup from design decision 3. Replace the retired backup-rename tests and fault seam with deterministic failures before the first addition, after some file additions, during a file write, and during staging cleanup. Verify target and user bytes, manifest ordering, exact paths, and CLI exit code and output. Follow the reported steps in a partial-output test and verify a successful retry after moving aside only the inspected generated artifacts.
- [x] 2.2 Update `packages/create-lace/README.md` and the current docs site's CLI reference. Verify that both describe in-place initialization and that the CLI reference points to recovery steps covering preserved edits and partial output.

## 3. Completion checks

- [x] 3.1 Run `pnpm exec turbo run test:packaged --filter=create-lace`, then `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, and `pnpm exec openspec validate preserve-existing-project-files-on-init --type change --strict`. Confirm the project-generator scenarios are covered and that the generated templates and manifest schema are unchanged.
