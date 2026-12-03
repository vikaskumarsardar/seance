# Implementation Plan: template-dx

## Overview

Implementation is in TypeScript (server, core, ouija, tests) and Node ESM `.mjs` (scripts). Work proceeds in this order: the `ephemeralActions` type and classifier in core, the `MessageHandler` state cache with cache-first join and eviction, the Ouija declaration, the `remove-app` script with its shared helper, the CI workflow, and the README. No new workspace package is added and `pnpm-workspace.yaml` is unchanged; the script tests live in `packages/server/src/scripts.test.ts`. Every test task is required.

## Review notes (after implementation)

Four changes were made in code review after Kiro implemented these tasks:

1. **No stale overwrite on join.** `getCachedOrLoad` re-checks the cache after its database read. Joins load outside the room queue, so a queued action could fill the cache while the read was in flight; the older database copy must not replace it.
2. **Ouija persists `leave`.** Only `move` is ephemeral. Hands are saved with every persisted action (e.g. `summon`); if `leave` were ephemeral, departed players' hands would return from the database after a cache eviction and keep pulling the planchette.

3. **`remove-app` handles hand-written apps.** The demo apps don't follow the generated naming (`OuijaBoard`, `retroPlugin`, `retroMeta`), so exact-line removal left their wiring behind and broke the build — found by running `pnpm remove-app ouija` for real. After the exact-match pass, remove-app now also removes every import from `@seance/<name>` (and `/client`) and the list entries that use those identifiers. Regression tests in `packages/server/src/scripts.test.ts`.
4. **Template-proof tests.** `packages/server/src/apps.test.ts` no longer hard-codes the demo app names, so the suite still passes after `pnpm remove-app`.

## Tasks

- [x] 1. Add ephemeral action classification to `@seance/core`
  - [x] 1.1 Add `ephemeralActions` and `isEphemeralAction`
    - In `packages/core/src/index.ts`, add the optional `ephemeralActions?: string[]` property to `PluginDefinition`.
    - Export the pure `isEphemeralAction(plugin, action)` function as specified in the design.
    - Use `.js` import extensions. Add a `test` script and Vitest to `packages/core/package.json` if they are missing.
    - _Requirements: 1.1, 1.2, 1.3, 1.4_

  - [x] 1.2 Write property test for action classification
    - Create `packages/core/src/index.test.ts` with `fast-check` (at least 100 runs).
    - **Property 1: Action classification follows the plugin's ephemeralActions list**
    - Generate arbitrary actions, including non-objects, objects without a `type`, and non-string types, against plugins with and without `ephemeralActions`.
    - **Validates: Requirements 1.1, 1.2, 1.3, 1.4**

- [x] 2. Add the room state cache, cache-first join and eviction to the server
  - [x] 2.1 Add the cache and update `MessageHandler.dispatchActionHandler`
    - In `packages/server/src/messageHandler.ts`, add a `Map<roomId, { appType, state }>` cache and a `getCachedOrLoad(roomId)` helper.
    - `getCachedOrLoad` calls `prisma.getRoom` only on a cache miss and stores `{ appType, state }` on success. On not-found or a thrown read it returns `null` and creates no cache entry.
    - In the dispatch task, send an error to the dispatcher when the helper returns `null`. Otherwise run the reducer on the cached state.
    - For an ephemeral action (using `isEphemeralAction`), update the cache and broadcast `state_updated` without calling `updateRoomState`.
    - For a persisted action, call `updateRoomState` first, then update the cache and broadcast. On failure, send an error to the dispatcher only, leave the cache unchanged, and broadcast nothing.
    - Leave the `RoomActionQueue` chaining and `createRoomHandler` unchanged.
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8_

  - [x] 2.2 Implement cache-first `joinRoomHandler`
    - In `packages/server/src/messageHandler.ts`, replace the direct `prisma.getRoom` call in `joinRoomHandler` with `getCachedOrLoad`.
    - Use `room.appType` and `room.state` from the result for both the reconnect and new-join `room_joined` messages.
    - On `null`, send an error to the joining socket only and leave the cache without an entry.
    - Leave name validation, the collision check and presence logic unchanged.
    - _Requirements: 11.1, 11.2, 11.3, 11.4_

  - [x] 2.3 Evict the cache entry when a room's presence list becomes empty
    - In `packages/server/src/messageHandler.ts`, extend the `onExpired` callback passed to `presence.removeWithGrace` in `handleClose`.
    - After broadcasting `presence_updated`, if `presence.getPresenceList(roomId)` is empty, enqueue a task on the room's `RoomActionQueue` that re-checks emptiness and then deletes the cache entry.
    - Leave `PresenceManager` unchanged so it stays unaware of the cache.
    - _Requirements: 12.1, 12.2, 12.3, 12.4_

  - [x] 2.4 Write property test for single database read per room
    - Extend `packages/server/src/messageHandler.test.ts`, keeping the existing tests passing.
    - **Property 2: Room state is read from the database exactly once per room**
    - Generate sequences that mix joins with ephemeral and persisted actions.
    - **Validates: Requirements 2.1, 2.2, 2.3, 5.3, 11.1, 11.2**

  - [x] 2.5 Write property test for failed initial load
    - In `packages/server/src/messageHandler.test.ts`.
    - **Property 3: A failed initial load leaves no cache entry and errors only the dispatcher**
    - Cover room-not-found and read-throws, for both dispatch and join. Assert that a following action or join retries the load.
    - **Validates: Requirements 2.4, 2.5, 11.4**

  - [x] 2.6 Write property test for ephemeral broadcast without persistence
    - In `packages/server/src/messageHandler.test.ts`.
    - **Property 4: Ephemeral actions broadcast the reducer result without persisting**
    - Assert that every participant receives `state_updated` and that `updateRoomState` is called zero times.
    - **Validates: Requirements 3.3, 3.4, 5.1**

  - [x] 2.7 Write property test for cumulative persisted state
    - In `packages/server/src/messageHandler.test.ts`.
    - **Property 5: Persisted actions persist the cumulative state and broadcast on success**
    - Dispatch zero or more ephemeral actions, then one persisted action. Assert that `updateRoomState` is called once with the full state, before the broadcast.
    - **Validates: Requirements 3.5, 3.6, 3.7, 5.2**

  - [x] 2.8 Write property test for failed persistence
    - In `packages/server/src/messageHandler.test.ts`.
    - **Property 6: A failed persistence call errors only the dispatcher and leaves the cache unchanged**
    - Assert that only the dispatcher receives an error, that nothing is broadcast, and that a following action reduces from the pre-failure state.
    - **Validates: Requirements 3.8, 5.4**

  - [x] 2.9 Write property test for cache-first join after ephemeral actions
    - In `packages/server/src/messageHandler.test.ts`.
    - **Property 7: A new join sees the cached state after ephemeral actions**
    - Dispatch N ≥ 0 ephemeral actions, then join a new participant. Assert that no extra `getRoom` call happens and that the `room_joined` state equals the cached state.
    - **Validates: Requirements 11.1, 11.3**

  - [x] 2.10 Write unit tests for cache eviction
    - In `packages/server/src/messageHandler.test.ts`, using fake timers.
    - Eviction: join one participant, dispatch an ephemeral action, close the socket, advance 10 s, and assert that a following join calls `getRoom` again and receives the persisted state (ephemeral changes discarded).
    - Rejoin keeps entry: rejoin before the 10 s mark and assert that the entry stays and no extra `getRoom` call occurs.
    - Non-empty room keeps entry: close one of two participants, advance 10 s, and assert that the entry stays and no extra `getRoom` call occurs.
    - _Requirements: 12.1, 12.2, 12.3, 12.4_

- [x] 3. Declare Ouija ephemeral actions
  - [x] 3.1 Add `ephemeralActions` to `ouijaPlugin`
    - In `apps/ouija/src/index.ts`, set `ephemeralActions: ["move", "leave"]`.
    - _Requirements: 4.1, 4.2_

  - [x] 3.2 Write unit tests for the Ouija declaration
    - Create `apps/ouija/src/index.test.ts`.
    - Assert that `ephemeralActions` equals `["move", "leave"]`.
    - Assert that `isEphemeralAction` returns false for `ask` and `summon` and true for `move` and `leave`.
    - _Requirements: 4.1, 4.2_

- [x] 4. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 5. Implement `pnpm remove-app`
  - [x] 5.1 Create the shared helper and update `new-app.mjs`
    - Create `scripts/appNames.mjs`, exporting `deriveNames`, `APP_NAME_PATTERN`, `MAX_APP_NAME_LENGTH`, `validateAppName`, and `wiringLines` for the exact marker lines that `new-app.mjs` inserts.
    - Refactor `scripts/new-app.mjs` to import them, with no change to its CLI output.
    - In `scripts/new-app.mjs`, resolve the root as `process.env.SEANCE_ROOT ?? <scripts dir>/..`. Wrap the body in an exported `addApp(root, name, title)` that runs only under the direct-execution guard.
    - Add the `remove-app` script to the root `package.json`, running `node scripts/remove-app.mjs`.
    - Do not add a `scripts` workspace package, and do not change `pnpm-workspace.yaml` or the root tsconfig references.
    - _Requirements: 6.1, 6.8_

  - [x] 5.2 Write unit tests for the shared helper
    - Create `packages/server/src/scripts.test.ts`, importing `../../../scripts/appNames.mjs` by relative path.
    - Test `deriveNames` and `validateAppName` on valid names, invalid names, and a 41-character name.
    - If `tsc` rejects the untyped `.mjs` imports in the server build, add a minimal declaration file under `packages/server/src/`.
    - _Requirements: 6.8, 7.2, 8.3_

  - [x] 5.3 Implement `scripts/remove-app.mjs`
    - Export `removeApp(root, name)` returning `{ ok, warnings }` or `{ ok: false, message }`, and `defaultRoot()` honoring `SEANCE_ROOT`. Run the CLI body only under the direct-execution guard.
    - Validate the name and check that `apps/<name>` exists. On failure print the message to stderr, exit non-zero, and write nothing.
    - Remove the marker lines from `packages/server/src/apps.ts` and `packages/host/plugins/register.tsx`, using `wiringLines`. Print a warning naming the file when an expected entry is missing, and continue.
    - Remove the dependency from both package.json files and the references from the server and root tsconfig.json files.
    - Delete `apps/<name>` and print next steps that include `pnpm install`.
    - Preserve file formatting, including the trailing newline, so that add followed by remove restores the original bytes.
    - _Requirements: 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.10, 7.1, 7.2, 7.3, 7.4_

  - [x] 5.4 Write property test for the add/remove round trip
    - In `packages/server/src/scripts.test.ts`, import `addApp` and `removeApp` from the `.mjs` files in `scripts/` by relative path.
    - Seed a temporary directory with copies of the real wiring files and `templates/app`, so the real `apps/`, `packages/` and root `tsconfig.json` stay untouched.
    - **Property 8: Removing an app undoes adding it**
    - **Validates: Requirements 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.10, 8.1, 8.3, 8.4**

  - [x] 5.5 Write example and CLI tests for remove-app
    - In `packages/server/src/scripts.test.ts`.
    - Unknown name: run `node scripts/remove-app.mjs <unknown-name>` with `SEANCE_ROOT` set to a temporary copy of the wiring files. Assert a non-zero exit status and that every file equals its snapshot.
    - Assert that the root `package.json` defines `remove-app` pointing at `scripts/remove-app.mjs`.
    - Assert that a successful removal prints output containing `pnpm install`.
    - Assert that a wiring file with one missing marker line still gets its other entries removed and a warning naming the file.
    - _Requirements: 6.1, 6.9, 7.1, 7.3, 7.4, 8.2_

- [x] 6. Add the CI workflow
  - [x] 6.1 Create `.github/workflows/ci.yml`
    - Trigger on push and pull_request to `main`, use Node 20, run `corepack enable`, then `pnpm install --frozen-lockfile`, `pnpm build` and `pnpm test` in that order.
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6_

- [x] 7. Update the README
  - [x] 7.1 Add the badge and the two sections to `README.md`
    - Add the CI badge linking to `vikaskumarsardar/seance`'s `ci.yml`.
    - Add a "Start your own app" section covering `pnpm new-app`, `pnpm install`, `SEANCE_APPS`, `ephemeralActions` and `pnpm remove-app`.
    - Add a "Limitations" section of at most 10 lines covering single-process cache memory, loss of ephemeral changes on server restart and after a room's cache entry is evicted (until the next persisted action), and no horizontal scaling.
    - _Requirements: 10.1, 10.2, 10.3, 10.4_

- [x] 8. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- All tasks, including tests, are required.
- Each property test is a separate sub-task that references its design property.
- Tests that touch wiring files run only against a temporary directory.
- The CI workflow is verified by GitHub running it, and the README by review.
- Sub-tasks that edit the same file are in separate waves.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "2.1", "3.1"] },
    { "id": 2, "tasks": ["2.2", "3.2"] },
    { "id": 3, "tasks": ["2.3"] },
    { "id": 4, "tasks": ["2.4"] },
    { "id": 5, "tasks": ["2.5"] },
    { "id": 6, "tasks": ["2.6"] },
    { "id": 7, "tasks": ["2.7"] },
    { "id": 8, "tasks": ["2.8"] },
    { "id": 9, "tasks": ["2.9"] },
    { "id": 10, "tasks": ["2.10"] },
    { "id": 11, "tasks": ["4"] },
    { "id": 12, "tasks": ["5.1", "6.1", "7.1"] },
    { "id": 13, "tasks": ["5.2", "5.3"] },
    { "id": 14, "tasks": ["5.4"] },
    { "id": 15, "tasks": ["5.5"] },
    { "id": 16, "tasks": ["8"] }
  ]
}
```
