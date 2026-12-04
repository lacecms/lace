## Context

`packages/content` owns the stable key grammar and the server's ordered aggregate validation. The admin already consumes that package for client-safe validation, including block anchors. Its draft resolver currently checks block keys with a local `isUlid` helper. The block editor generates keys separately when it adds or duplicates a block.

## Goals / Non-Goals

- Give the admin and server one definition of a valid stable block key. Preserve the existing validation paths and messages for malformed and duplicate keys.
- Keep key generation, draft serialization, and the server's API and persistence contracts outside the implementation scope.

## Decisions

1. Expose a browser-safe `isBlockKey` predicate from `@lacecms/content`, following the existing `isBlockAnchor` pattern. The predicate uses the current server grammar. Use it in the server aggregate and the admin draft resolver, which can retire its local `isUlid` helper. A second regex in the admin would allow the two rules to drift again.
2. Keep the existing uniqueness checks in each aggregate validator so errors retain their current locations and messages. The admin's draft resolver continues to run before submission. Rekeying imported blocks would replace stable identities in the draft and require content writes for entries whose keys are already valid on the server.
3. Verify the normal entry editor save flow with an imported gallery fixture. Assert that the request carries `playback: "player"` alongside the original `key: "media"`. Resolver-level tests cover malformed and duplicate key errors, and the content package's aggregate and packaged-export tests cover the shared rule and its public entry point.

## Risks / Trade-offs

- Sharing a format predicate could accidentally change server admission if its grammar changes as part of the fix. Reuse the current grammar byte for byte and run the existing aggregate tests for named keys, ULIDs, malformed keys, and duplicates.
- The predicate adds a public content package export. Check the packaged export inventory as well as workspace imports.

## Migration Plan

The fix ships with the matching admin and content package versions through the normal Lace release. Stored keys and revisions require no migration. A version rollback restores the old browser validation rule without a data rollback.
