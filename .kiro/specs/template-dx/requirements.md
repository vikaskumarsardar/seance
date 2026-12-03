# Requirements Document

## Introduction

This feature improves the developer experience of the Séance skeleton in four areas: (1) ephemeral actions that update server memory and broadcast without a database write, so high-frequency actions such as Ouija pointer moves do not hit Postgres; (2) a `pnpm remove-app <name>` command that exactly reverses `pnpm new-app`; (3) a GitHub Actions CI workflow; and (4) README documentation for starting an app, a CI badge, and a Limitations section. The Room_State_Cache is also used when participants join and is evicted when a room becomes empty. Automated tests are mandatory deliverables for the server behavior and the removal script; the CI_Workflow is verified by GitHub running it.

## Glossary

- **Server**: The `@seance/server` package, the WebSocket server that handles rooms, actions and persistence.
- **Message_Handler**: The Server component that processes `dispatch_action` messages.
- **Room_Action_Queue**: The Server component that serializes actions per `roomId` through promise chaining.
- **Room_State_Cache**: An in-memory map in the Server from `roomId` to the current full room state.
- **Join_Room_Handler**: The Server function `joinRoomHandler` that processes a participant joining or rejoining a room and sends `room_joined`.
- **Presence_List**: The Server's list of participants currently present in a room, which retains a disconnected participant for the 10-second grace period.
- **Prisma_Service**: The Server component that reads and writes rooms in PostgreSQL; its `updateRoomState` method persists full state.
- **Plugin_Definition**: The `PluginDefinition<S, A>` interface in `@seance/core`.
- **Ephemeral_Action**: An action whose `type` is listed in the plugin's `ephemeralActions` array.
- **Persisted_Action**: An action whose `type` is not listed in the plugin's `ephemeralActions` array.
- **Ouija_App**: The `@seance/ouija` app in `apps/ouija`.
- **Remove_Script**: The Node script `scripts/remove-app.mjs`, run through the root `remove-app` script.
- **New_Script**: The existing `scripts/new-app.mjs`.
- **App_Name**: A kebab-case name passed to the Remove_Script, matching a directory in `apps/`.
- **Marker_Entry**: A line inserted by the New_Script at a `// @seance:imports` or `// @seance:apps` marker in `packages/server/src/apps.ts` or `packages/host/plugins/register.tsx`.
- **CI_Workflow**: The GitHub Actions workflow file `.github/workflows/ci.yml`.
- **README**: The root `README.md`.
- **Scripts_Test_File**: The test file `packages/server/src/scripts.test.ts`, which imports the `.mjs` helper modules from `scripts/` by relative path.

## Requirements

### Requirement 1: Ephemeral action declaration

**User Story:** As an app author, I want to declare certain actions as ephemeral, so that high-frequency actions are shared live without writing to the database.

#### Acceptance Criteria

1. THE Plugin_Definition SHALL provide an optional `ephemeralActions` property of type `string[]`.
2. WHERE a plugin omits `ephemeralActions`, THE Message_Handler SHALL treat every action of that plugin as a Persisted_Action.
3. THE Message_Handler SHALL classify an action as an Ephemeral_Action when the action is an object whose `type` property is a string contained in the plugin's `ephemeralActions`.
4. IF an action is not an object or has no string `type` property, THEN THE Message_Handler SHALL classify the action as a Persisted_Action.

### Requirement 2: In-memory room state cache

**User Story:** As a server operator, I want room state cached in memory after one database load, so that actions do not read Postgres on every dispatch.

#### Acceptance Criteria

1. WHEN the first action for a `roomId` is processed and the Room_State_Cache has no entry for that `roomId`, THE Message_Handler SHALL load the room state from the Prisma_Service and store the state in the Room_State_Cache.
2. WHILE the Room_State_Cache holds an entry for a `roomId`, THE Message_Handler SHALL read the current state for that `roomId` from the Room_State_Cache without calling the Prisma_Service.
3. WHEN a `roomId` is loaded for the first time, THE Message_Handler SHALL call the Prisma_Service room-read method exactly once for that `roomId`, regardless of the number of subsequent actions.
4. IF the room is not found in the database when loading, THEN THE Message_Handler SHALL send an error message to the dispatcher and leave the Room_State_Cache without an entry for that `roomId`.
5. IF the database read fails while loading, THEN THE Message_Handler SHALL send an error message to the dispatcher and leave the Room_State_Cache without an entry for that `roomId`.

### Requirement 3: Action processing and broadcast

**User Story:** As a player, I want every action to be validated by the reducer and shown to all participants, so that ephemeral actions behave like any other shared action.

#### Acceptance Criteria

1. WHEN a `dispatch_action` message is received, THE Room_Action_Queue SHALL execute the processing of that action serially with all other actions for the same `roomId`.
2. WHEN an action is processed, THE Message_Handler SHALL compute the new state by calling the plugin reducer with the cached state, the action and the server-assigned participant.
3. WHEN an Ephemeral_Action is processed, THE Message_Handler SHALL replace the Room_State_Cache entry with the reducer result and broadcast `state_updated` with that state to all participants in the room.
4. WHEN an Ephemeral_Action is processed, THE Message_Handler SHALL complete without calling `updateRoomState` on the Prisma_Service.
5. WHEN a Persisted_Action is processed, THE Message_Handler SHALL call `updateRoomState` on the Prisma_Service with the full new state before broadcasting `state_updated`.
6. WHEN a Persisted_Action follows one or more Ephemeral_Actions in the same room, THE Message_Handler SHALL pass to `updateRoomState` the full state that includes the effects of those Ephemeral_Actions.
7. WHEN `updateRoomState` succeeds for a Persisted_Action, THE Message_Handler SHALL replace the Room_State_Cache entry with the new state and broadcast `state_updated` with that state to all participants in the room.
8. IF `updateRoomState` fails for a Persisted_Action, THEN THE Message_Handler SHALL send an error message only to the dispatcher, leave the Room_State_Cache entry unchanged, and broadcast nothing.

### Requirement 4: Ouija ephemeral actions

**User Story:** As an Ouija player, I want pointer moves to be shared live without database load, so that the board feels responsive.

#### Acceptance Criteria

1. THE Ouija_App plugin SHALL declare `ephemeralActions` equal to `["move"]` (see review note in tasks.md).
2. THE Ouija_App plugin SHALL leave every action type other than `move` and `leave` as a Persisted_Action.

### Requirement 5: Server tests for ephemeral actions

**User Story:** As a maintainer, I want automated server tests for ephemeral actions, so that regressions in persistence behavior are detected.

#### Acceptance Criteria

1. THE Server test suite SHALL include a test that dispatches an Ephemeral_Action and asserts that `state_updated` is broadcast to every participant and `updateRoomState` is called zero times.
2. THE Server test suite SHALL include a test that dispatches an Ephemeral_Action followed by a Persisted_Action and asserts that `updateRoomState` is called once with the full state containing the effects of both actions.
3. THE Server test suite SHALL include a test that dispatches multiple actions to one room and asserts that the Prisma_Service room-read method is called exactly once.
4. THE Server test suite SHALL include a test that asserts a failed `updateRoomState` sends an error only to the dispatcher and leaves the Room_State_Cache entry unchanged.
5. WHEN `pnpm test` runs, THE Server test suite SHALL pass together with the existing Message_Handler tests.

### Requirement 6: Remove-app command

**User Story:** As an app author, I want `pnpm remove-app <name>` to undo `pnpm new-app <name>`, so that I can discard a scaffolded app cleanly.

#### Acceptance Criteria

1. THE root `package.json` SHALL define a `remove-app` script that runs `scripts/remove-app.mjs`.
2. WHEN the Remove_Script runs with an App_Name matching an existing directory in `apps/`, THE Remove_Script SHALL delete `apps/<App_Name>` recursively.
3. WHEN the Remove_Script runs with a valid App_Name, THE Remove_Script SHALL remove from `packages/server/src/apps.ts` the Marker_Entry lines for that app, being the `<camel>Plugin` import and the `<camel>Plugin,` list entry.
4. WHEN the Remove_Script runs with a valid App_Name, THE Remove_Script SHALL remove from `packages/host/plugins/register.tsx` the Marker_Entry lines for that app, being the `<camel>Meta` import, the `<pascal>` client import and the `{ meta: <camel>Meta, ... }` entry.
5. WHEN the Remove_Script runs with a valid App_Name, THE Remove_Script SHALL remove the `@seance/<App_Name>` dependency from `packages/server/package.json` and `packages/host/package.json`.
6. WHEN the Remove_Script runs with a valid App_Name, THE Remove_Script SHALL remove the reference with path `../../apps/<App_Name>` from `packages/server/tsconfig.json` and the reference with path `./apps/<App_Name>` from the root `tsconfig.json`.
7. THE Remove_Script SHALL leave the `// @seance:imports` and `// @seance:apps` markers and all entries of other apps unchanged.
8. THE Remove_Script SHALL derive `<camel>` and `<pascal>` from the App_Name using the same rules as the New_Script.
9. WHEN the Remove_Script completes, THE Remove_Script SHALL print next steps that include running `pnpm install` to update the lockfile.
10. WHEN `pnpm new-app <name>` is followed by `pnpm remove-app <name>` for a name not previously present, THE Remove_Script SHALL leave the content of `packages/server/src/apps.ts`, `packages/host/plugins/register.tsx`, both package.json files and both tsconfig.json files equal to their content before `pnpm new-app` ran.

### Requirement 7: Remove-app input validation

**User Story:** As an app author, I want the remove command to reject bad input, so that I cannot delete the wrong folder.

#### Acceptance Criteria

1. IF the Remove_Script runs without an App_Name, THEN THE Remove_Script SHALL print a usage message and exit with a non-zero status without modifying any file.
2. IF the App_Name does not match the pattern `^[a-z][a-z0-9]*(-[a-z0-9]+)*$` or exceeds 40 characters, THEN THE Remove_Script SHALL print an invalid-name message and exit with a non-zero status without modifying any file.
3. IF `apps/<App_Name>` does not exist, THEN THE Remove_Script SHALL print an unknown-app message and exit with a non-zero status without modifying any file.
4. IF a marker entry expected by the Remove_Script is not found in a wiring file, THEN THE Remove_Script SHALL continue removing the remaining entries and print a warning naming the file.

### Requirement 8: Remove-app tests

**User Story:** As a maintainer, I want automated tests for the Remove_Script, so that it stays an exact inverse of the New_Script.

#### Acceptance Criteria

1. THE Scripts_Test_File SHALL include a round-trip test that copies the repository wiring files to a temporary directory, runs the New_Script helpers then the Remove_Script helpers against that directory, and asserts the wiring files equal their original content.
2. THE Scripts_Test_File SHALL include a CLI test that runs the Remove_Script with an unknown App_Name and asserts a non-zero exit status and no modified file.
3. THE Scripts_Test_File SHALL import the New_Script and Remove_Script helpers from the `.mjs` files in `scripts/` by relative path.
4. WHEN `pnpm test` runs, THE Server test suite SHALL include the Scripts_Test_File.

### Requirement 9: CI workflow

**User Story:** As a maintainer, I want CI on every push and pull request to main, so that broken builds and tests are caught early.

#### Acceptance Criteria

1. THE CI_Workflow SHALL exist at `.github/workflows/ci.yml`.
2. THE CI_Workflow SHALL trigger on `push` to the `main` branch and on `pull_request` targeting the `main` branch.
3. THE CI_Workflow SHALL run on Node.js version 20.
4. THE CI_Workflow SHALL enable pnpm through `corepack`.
5. WHEN the CI_Workflow runs, THE CI_Workflow SHALL execute `pnpm install --frozen-lockfile`, then `pnpm build`, then `pnpm test`, in that order.
6. IF any CI_Workflow step exits with a non-zero status, THEN THE CI_Workflow SHALL report the run as failed.

### Requirement 10: README documentation

**User Story:** As a new developer, I want the README to explain how to start my own app, so that I can build on the skeleton quickly.

#### Acceptance Criteria

1. THE README SHALL contain a "Start your own app" section that documents `pnpm new-app`, `pnpm install`, selecting apps with `SEANCE_APPS`, marking actions as ephemeral with `ephemeralActions`, and discarding an app with `pnpm remove-app`.
2. THE README SHALL display a CI status badge linking to the CI_Workflow of the GitHub repository `vikaskumarsardar/seance`.
3. THE README SHALL contain a "Limitations" section that states the Room_State_Cache is held in a single Server process memory, that ephemeral changes are lost on Server restart and after a room's cache entry is evicted until the next persisted action, and that horizontal scaling to multiple Server instances is not supported.
4. THE Limitations section SHALL contain no more than 10 lines of text.

### Requirement 11: Cache-first room join

**User Story:** As a participant, I want to receive the latest room state when I join or refresh, so that I do not see state that predates recent ephemeral actions.

#### Acceptance Criteria

1. WHEN a participant joins a room and the Room_State_Cache holds an entry for that `roomId`, THE Join_Room_Handler SHALL send `room_joined` containing the state from the Room_State_Cache without reading the state from the Prisma_Service.
2. WHEN a participant joins a room and the Room_State_Cache has no entry for that `roomId`, THE Join_Room_Handler SHALL read the room from the Prisma_Service, store the read state in the Room_State_Cache, and send `room_joined` containing that state.
3. WHEN a participant joins or refreshes after one or more Ephemeral_Actions in the same room, THE Join_Room_Handler SHALL send `room_joined` containing the state that includes the effects of those Ephemeral_Actions.
4. IF the room is not found in the database when the Join_Room_Handler reads on a cache miss, THEN THE Join_Room_Handler SHALL send an error message to the joining participant and leave the Room_State_Cache without an entry for that `roomId`.

### Requirement 12: Cache eviction

**User Story:** As a server operator, I want the cache entry of an empty room removed, so that Server memory does not grow without bound.

#### Acceptance Criteria

1. WHEN the Presence_List of a room becomes empty after the 10-second grace period expires, THE Server SHALL remove the Room_State_Cache entry for that `roomId`.
2. WHEN a participant rejoins a room within the grace period, THE Server SHALL keep the Room_State_Cache entry for that `roomId`.
3. WHEN a participant joins a room after the Room_State_Cache entry for that `roomId` was evicted, THE Join_Room_Handler SHALL load the state from the Prisma_Service and store it in the Room_State_Cache.
4. WHEN the Room_State_Cache entry for a room is evicted, THE Server SHALL discard ephemeral changes made since the last Persisted_Action in that room.
