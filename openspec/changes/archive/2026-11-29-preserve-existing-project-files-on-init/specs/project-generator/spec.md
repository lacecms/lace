## MODIFIED Requirements

### Requirement: The generator accepts only safe project targets

The `create-lace` executable SHALL support `create <dir>` for a new project, bare `<dir>` as the `pnpm create lace <dir>` shorthand, and `init .` for the current directory. It SHALL resolve the target to an absolute path and SHALL reject a file, a symbolic-link target, an existing directory containing anything other than `.git`, `README.md`, and `LICENSE`, missing or extra positional arguments, and unsupported flags. It SHALL NOT follow an allowed entry that is a symbolic link. An existing `.git` SHALL be a directory or regular file. An existing `README.md` or `LICENSE` SHALL be a regular file.

#### Scenario: New directory
- **WHEN** a user runs `create-lace create my-site` and that path does not exist
- **THEN** a project is created at its resolved path

#### Scenario: pnpm create shorthand
- **WHEN** a user runs `pnpm create lace my-site` and that path does not exist
- **THEN** the executable creates the same project as `create-lace create my-site`

#### Scenario: Existing empty directory
- **WHEN** a user runs `create-lace init .` in an empty directory
- **THEN** the project is generated in the same directory and contains its generated README and ownership manifest

#### Scenario: Existing empty repository
- **WHEN** a user runs `create-lace init .` in a directory containing only `.git` and `README.md` and no other process modifies them
- **THEN** both original entries stay in place with their bytes unchanged and the project files are added

#### Scenario: Existing work is protected
- **WHEN** the target has any other entry, is a file or symbolic link, or a preserved entry is a symbolic link or has an unsupported type
- **THEN** the command exits unsuccessfully with a clear target error and does not change the target

### Requirement: Generation preserves the target on failure

The generator SHALL stage the generated project files in a sibling temporary directory before publication. For an allowed existing directory, it SHALL add files in place and SHALL NOT move or replace the target directory or copy, move, overwrite, or delete any of the original allowed entries. It SHALL revalidate the target and its allowed entries immediately before adding project files and stop if the target directory was replaced or the set or type of allowed entries changed while staging. During publication it SHALL create only unoccupied generated paths, stopping on a conflict without overwriting the occupant, following a conflicting symbolic link, or merging into a directory created by another writer. These rules SHALL apply to every command form that uses an existing target and to every site mode with or without `--cloudflare`.

The generator SHALL write the ownership manifest after the other generated files have been written successfully and SHALL report success only once the generated project is complete. A failure before the first addition SHALL leave the target untouched by the generator. If a failure occurs after an addition, the generator SHALL leave the partial output and staging files available for inspection. It SHALL report the failure, the target and staging paths, and the generated paths it added or partially wrote. Recovery instructions SHALL explain how to preserve any subsequent edits, move aside only the generated output after inspecting it, and retry when the target is eligible again. A staging cleanup failure SHALL identify the remaining staging path and the cleanup action. A failed command SHALL never claim success.

#### Scenario: Concurrent README and Git edits
- **WHEN** another process updates the bytes of `README.md` and `LICENSE` and changes Git metadata under `.git` after staging begins and the target still meets the admission rules
- **THEN** generation succeeds, the latest bytes and Git state are present through the original target path, and the target directory itself is unchanged in identity

#### Scenario: Git worktree metadata
- **WHEN** `init .` runs in an allowed directory whose `.git` is a regular Git worktree file
- **THEN** generation leaves that file in place and does not modify the Git directory it points to

#### Scenario: The existing target changes during staging
- **WHEN** the existing target directory is replaced or its allowed entries change shape before final validation
- **THEN** the command exits with an error and leaves the current contents at the target untouched

#### Scenario: A destination becomes occupied during publication
- **WHEN** another process creates a file, directory, or symbolic link at a generated destination after final validation and before it is created by the generator
- **THEN** the command fails and identifies the conflict, retains the occupant as-is, and reports recovery information for any partial output

#### Scenario: Two initializers compete for one directory
- **WHEN** two generators attempt to publish complete stages into the same existing target and no unrelated failure occurs
- **THEN** one finishes and the other exits with a conflict, and the result contains the successful run's project without files from the other run

#### Scenario: Staging failure
- **WHEN** a template write fails before publication
- **THEN** the original target is unchanged and no partial generated tree appears there

#### Scenario: Publish failure for init
- **WHEN** publication fails after adding some files and before writing the ownership manifest
- **THEN** the CLI exits with code 1 without a success message, the target and all user work remain in place, the manifest is absent, and the reported paths and instructions let the user inspect the partial output and retry after recovery

### Requirement: Root README is user-owned and existing introductions are preserved

Fresh generated projects SHALL contain a root `README.md` classified as user-owned without a digest in the ownership manifest. When an allowed target already contains a regular `README.md`, generation SHALL leave the file in place and classify that path as user-owned without a digest or writing to it. Successful CLI output SHALL direct fresh consumers to README and name the generated scenario guides and `docs/lace-operations.md`. When preserving a README, output SHALL explicitly identify the preserved file, the scenario guide paths, the operations reference, and manual incorporation of Lace instructions. A project generated in a `cms/` directory SHALL place these files inside that installation root. The same rules SHALL apply with and without `--cloudflare`.

#### Scenario: Fresh root quickstart
- **WHEN** a consumer generates a fresh project in `cms/`
- **THEN** `cms/README.md` contains the Lace requirements and scenario guide links, its manifest entry has user ownership without a digest, and CLI output points to README, the scenario guides and the operations guide

#### Scenario: Existing README including arbitrary bytes
- **WHEN** `init .` succeeds in an allowed target containing a regular README
- **THEN** the README retains every existing byte including edits made by another process during generation, its manifest entry is user-owned, and CLI output directs the consumer to the scenario guides, the operations guide and manual incorporation

#### Scenario: Failure while preserving an introduction
- **WHEN** staged generation or publication fails in an allowed target with README
- **THEN** the original README and other allowed entries stay in place with all user edits intact, and the command reports any partial output without claiming successful setup

#### Scenario: Cloudflare ownership parity
- **WHEN** a project is generated with `--cloudflare` and an allowed existing README
- **THEN** the README preservation, ownership and fallback match the default variant, and output also names the Cloudflare guide
