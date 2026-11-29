## Context

`generateProject` is the shared path for all CLI forms and package callers. In `packages/create-lace/src/generator/project.ts`, it copies the allowlisted entries into a sibling stage, compares root entry names, renames the original directory to a backup, then renames the staged copy into place. `cli/run.ts` already maps generator errors to exit code 1 and prints setup guidance after success. The [specification](specs/project-generator/spec.md) defines the replacement contract.

## Goals / Non-Goals

**Goals.** Preserve the original directory and allowed entries, including edits made by Git or an editor while staging. Publish only new paths. Distinguish a safe retry after a pre-publication failure from manual recovery after paths have been added.

**Non-goals.** Automatic resume after process termination, a general filesystem transaction, and a new ownership manifest schema are outside the design.

## Decisions

1. **Split publication by target existence.** Keep the sibling stage, existing template rendering, hashes, and manifest construction in the generator. For an existing target, record its filesystem identity (device and inode) and the allowlisted names and types. Validate these again after staging, using order-independent comparison. Read only the metadata needed for validation. README presence determines whether the stage includes a new README or only records its user-owned manifest entry. Leave `.git` opaque, including the regular file used by a linked worktree. When the target was absent at validation, keep the existing staged-directory publication path. Copying user files and comparing them again would leave a window for edits between comparison and replacement, and would still change the objects open processes use.

2. **Create generated paths exclusively.** For an existing target, reserve the generated `.lace` directory with non-recursive exclusive creation before adding payload files. This gives two initializers of the same target a common conflict point. Build the other needed directories the same way and reuse only directories created by this invocation. Check the identity of the target and of each generated parent before adding descendants. Use an exclusive file open (`wx`) for each leaf and copy its bytes from the independent stage. Publish `.lace/manifest.json` as the final file after the payload has been written and closed. Keep directory and file creation in the generator domain. The existing CLI continues to render the generator's result or error. Plain renames can overwrite existing destinations on some platforms, and a separate lock would add its own cleanup and recovery state. The exclusive operations use Node's filesystem APIs for both the default and `--cloudflare` templates.

3. **Keep recovery data after a partial publication.** Track successful directory creations and file opens so a file interrupted during writing is included in the diagnostics. Report the failing operation or occupied path, the absolute target and stage paths, and the relative paths created by the run. Keep staging independent of the published files so it remains a reference when inspecting changes. Clean the stage when publication succeeds or when it fails before adding anything, reporting the remaining stage on cleanup failure. Keep the existing success-with-cleanup-warning convention. Automatic rollback of destination paths could remove later edits to newly generated files, so recovery asks the user to inspect and move aside only the listed generated artifacts, removing a generated directory only once it is empty. The conflict occupant is excluded from the list.

## Risks / Trade-offs

- A failed file write can leave an incomplete file at a path acquired by that run. The file is listed for inspection. Manifest publication begins only after the payload succeeds, and the CLI reports a manifest write failure as an incomplete generation.
- An abrupt termination can bypass CLI diagnostics. The sibling stage and any added paths remain available for inspection. Package guidance covers manual inspection before moving generated artifacts or retrying.
- Identity checks and exclusive creation cover ordinary local edits, competing generator runs, and destination collisions. Arbitrary relocation of an ancestor between filesystem operations is outside the transaction guarantees of the path-based Node APIs.

## Migration Plan

The fix ships in `create-lace` and applies to future generation. Existing installations remain readable by the existing manifest and upgrade tooling. The package guide replaces the old backup-rename instructions with recovery steps for in-place publication. A retry uses the usual target validation after the operator has dealt with any partial output.
