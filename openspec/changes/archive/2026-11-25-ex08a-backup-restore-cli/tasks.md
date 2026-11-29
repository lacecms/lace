## 1. Command and resource selection

- [x] 1.1 Register the backup verbs and shared results in the packaged CLI. Verify help, explicit targets, required flags, duplicate argument rejection, exit codes and single-object JSON. Check that help and invalid input initialize no storage client.
- [x] 1.2 Implement target resolution for file-backed SQLite/private S3 and the selected remote D1/R2 bindings. Verify explicit binding and account identity, safe private operator files, supported jurisdictions, credential precedence and sanitized provider failures. Prove that unrelated CLI commands retain their current operator file behavior.

## 2. Backup creation

- [x] 2.1 Implement versioned private backup directories and completion publication. Verify duplicate output reservation, missing or invalid completion manifests, links and malformed payload paths, stable manifest and confirmation digests, and interrupted writes.
- [x] 2.2 Implement WAL-safe SQLite backup and full remote D1 export. Assert that create requires the maintenance confirmation, verifies the selected release ledger, captures committed SQLite WAL data, and passes only the verified account and DB binding to pinned Wrangler.
- [x] 2.3 Implement paginated media capture, streamed hashing and original verification against the recorded catalog. Verify metadata, multi-page buckets, legacy media without a stored hash, derivative omission, missing or changed originals and failure without completion publication.

## 3. Restore

- [x] 3.1 Implement read-only restore plans, target-specific emptiness checks, archive integrity and release validation, and explicit target confirmation. Verify that changed payloads or bindings, wrong runtime or release, existing SQLite sidecars, source resources and nonempty targets fail before mutation.
- [x] 3.2 Implement apply on both targets with separate database and bucket locks, no-replace SQLite publication, remote D1 import, object restoration and readback. Verify that overlapping applies sharing either resource fail and that interrupted upload, import or readback reports partial state without modifying the source or reusing a populated target.

## 4. Delivered workflow and verification

- [x] 4.1 Include the required CLI entry point in the matching production API image. Exercise the packaged one-shot Compose path with private SILO and no extra published port. Capture and restore into a new Compose project, then verify fresh sign-in, distinct drafts and published content, pending work, original media and an Astro rebuild. Exercise the no-site path without a builder.
- [x] 4.2 Run the packaged remote adapter end to end against controlled D1 and R2 responses, including the populated schema import path and redacted provider failure cases. Deliver an owner-run staging procedure for disposable remote resources covering export/import limits, the original media and an isolated sign-in/build after restore. Record real-account verification separately and require its success before claiming production Cloudflare qualification.
- [x] 4.3 Update the generated operations guide and the public operations and CLI reference with copyable invocations, settings, maintenance prerequisites, separate project backup, partial-failure recovery and operator verification after restore. Check the generated guides for all affected site modes and validate links.
- [x] 4.4 Run the narrow CLI/packaged/Compose checks, then root `pnpm typecheck`, `pnpm lint`, `pnpm format:check` and `pnpm exec openspec validate ex08a-backup-restore-cli --type change --strict`. Record which checks exercised real stores and which used controlled providers.
