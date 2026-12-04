## 1. Shared block key validation

- [x] 1.1 Export the browser-safe `isBlockKey` predicate from `@lacecms/content`, route the server aggregate through it, and verify the aggregate and packaged-export tests with the existing key grammar.
- [x] 1.2 Use `isBlockKey` in the admin draft resolver, retire the local `isUlid` helper, and verify in `editor-form.test.ts` that named keys and ULIDs pass while malformed keys and repeated named keys report the existing block-level messages.

## 2. Entry editor regression and checks

- [x] 2.1 Add an entry editor regression using the gallery editor route and a persisted Ambient video under key `media`. Switch to Player and verify the save carries the original key and the new playback mode.
- [x] 2.2 Run the focused admin and content tests, root `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, and `pnpm exec openspec validate align-admin-block-key-validation --type change --strict`.
