# Implementation Plan: Séance Skeleton

## Overview

Implement the pnpm workspaces monorepo skeleton for real-time multiplayer web applications. The build proceeds in layers: shared types (core), server infrastructure (WebSocket + Prisma), client React hooks and UI, then the Next.js host app. Each layer is wired to the previous before moving on.

## Tasks

- [x] 1. Scaffold monorepo structure
  - Create `pnpm-workspace.yaml` listing `packages/*` and `apps/*`
  - Create root `package.json` with `workspaces` field, `pnpm dev` and `pnpm db:migrate` scripts, and `concurrently` as a dev dependency
  - Create `packages/core`, `packages/server`, `packages/client`, and `apps/web` directory skeletons with their own `package.json` files; `packages/server` and `packages/client` must declare `packages/core` as a workspace dependency
  - Add `tsconfig.json` files at root and in each package/app with project-reference paths
  - Add `docker-compose.yml` at the monorepo root providing a PostgreSQL 16 service (`seance`/`seance`/`seance`, port 5432)
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6_

- [x] 2. Implement `packages/core` — shared types and protocol
  - [x] 2.1 Define wire protocol types and shared entity types
    - Write `ClientMessage` and `ServerMessage` discriminated-union types
    - Write the `Participant` and `PluginDefinition<S, A>` interfaces
    - Export `ParseError` class (extends `Error`, carries `raw: string`)
    - _Requirements: 7.5, 9.1, 9.2_

  - [x] 2.2 Implement `parseClientMessage`
    - Parse a raw JSON string into a typed `ClientMessage`
    - Throw a `ParseError` for malformed JSON or missing/wrong fields
    - _Requirements: 9.4_

  - [ ]* 2.3 Write property test for ClientMessage round-trip (Property 1)
    - **Property 1: ClientMessage round-trip**
    - Use `fc.oneof` over all three `ClientMessage` variants with random string/UUID fields
    - Encode to JSON then `parseClientMessage`; assert structural equivalence
    - **Validates: Requirements 9.4, 9.5**

- [x] 3. Implement `packages/server` — data layer (Prisma)
  - [x] 3.1 Create Prisma schema and `PrismaService` wrapper
    - Write `packages/server/prisma/schema.prisma` with the `Room` model (`id` UUID PK, `appType` String, `state` Json default `{}`, `createdAt` DateTime default now)
    - Create `packages/server/.env.example` documenting `DATABASE_URL`, `PORT`, and `PUBLIC_ORIGIN`
    - Implement `PrismaService` with `createRoom`, `getRoom`, and `updateRoomState` methods
    - _Requirements: 10.1, 10.2, 10.3_

  - [x] 3.2 Implement `PluginRegistry` and `registerPlugin`
    - Implement `PluginRegistry` as a `Map<appType, PluginDefinition>` module
    - Export `registerPlugin<S, A>` that stores a `PluginDefinition` in the registry; throw if called after `startServer`
    - _Requirements: 7.1, 7.2, 7.3_

- [x] 4. Implement `packages/server` — connection and presence
  - [x] 4.1 Implement `ConnectionRegistry`
    - Write `ConnectionRegistry` mapping `WebSocket → { participantId, roomId }` and `roomId → Set<WebSocket>`
    - Provide `register`, `unregister`, `getParticipantMeta`, and `getRoomSockets` methods
    - _Requirements: 4.1, 4.2, 4.3_

  - [x] 4.2 Implement `PresenceManager`
    - Maintain `Map<roomId, Map<participantId, Participant>>` for active presence
    - Maintain `Map<"roomId:participantId", NodeJS.Timeout>` for 10-second grace-period timers
    - Implement `addParticipant`, `removeWithGrace`, `cancelGrace`, `getPresenceList`, and `replaceConnection` methods
    - _Requirements: 3.1, 3.4, 3.6, 4.1, 4.2, 4.3, 4.5_

  - [ ]* 4.3 Write property test for presence list membership after join (Property 6)
    - **Property 6: Presence list membership after join**
    - Generate random sets of join requests (valid names, ≤ 32 chars); assert each participant appears exactly once in the returned presence list and in the broadcast
    - **Validates: Requirements 3.1, 4.1, 4.5**

  - [ ]* 4.4 Write property test for grace period presence invariant (Property 7)
    - **Property 7: Grace period presence invariant**
    - Generate random participant sets; simulate disconnect + reconnect within / after 10 s using mocked timers; assert presence list membership matches expected outcome
    - **Validates: Requirements 4.2, 4.3**

- [x] 5. Implement `packages/server` — action queue and message handlers
  - [x] 5.1 Implement `RoomActionQueue`
    - Per-room FIFO async queue using promise-chaining (`Map<roomId, Promise<void>>`)
    - Provide `enqueue(roomId, task)` method that runs tasks serially per room
    - _Requirements: 6.5_

  - [ ]* 5.2 Write property test for serial action processing (Property 10)
    - **Property 10: Serial action processing**
    - Generate random sequences of concurrent `dispatch_action` tasks for the same room; assert final state equals sequential application in enqueue order
    - **Validates: Requirements 6.5**

  - [x] 5.3 Implement display name validation helpers
    - `isBlank(name: string): boolean` — true for empty or whitespace-only strings
    - `isOverLength(name: string): boolean` — true when `name.length > 32`
    - _Requirements: 3.3, 3.5_

  - [ ]* 5.4 Write property test for blank display name rejection (Property 2)
    - **Property 2: Blank display name rejection**
    - Generate whitespace-only strings and empty string; assert `isBlank` returns true and a `join_room` using them yields an error with no presence mutation
    - **Validates: Requirements 3.3**

  - [ ]* 5.5 Write property test for display name length enforcement (Property 3)
    - **Property 3: Display name length enforcement**
    - Generate strings with `minLength: 33`; assert `isOverLength` returns true and a `join_room` using them yields an error with no presence mutation
    - **Validates: Requirements 3.5**

  - [x] 5.6 Implement `MessageHandler` and the three message-handler functions
    - Implement size guard (reject > 65 536 bytes with `"Message too large"`)
    - Implement `createRoomHandler`: validate `appType` against `PluginRegistry`, persist room via `PrismaService`, return `room_created`
    - Implement `joinRoomHandler`: validate room existence, display name rules, and `participantId` collision; add to `PresenceManager`; return `room_joined`; broadcast `presence_updated`
    - Implement `dispatchActionHandler`: look up plugin, enqueue action via `RoomActionQueue`, apply reducer, persist state, broadcast `state_updated`; on reducer throw send error only to dispatcher
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 5.1, 5.3, 6.1, 6.2, 6.3, 7.3, 9.3, 9.6_

  - [ ]* 5.7 Write property test for reducer error isolation (Property 4)
    - **Property 4: Reducer error isolation**
    - Generate random states + actions; stub reducer to throw; assert in-memory state and DB mock are unchanged and no `state_updated` is dispatched
    - **Validates: Requirements 6.3, 10.4**

  - [ ]* 5.8 Write property test for state persistence before broadcast (Property 5)
    - **Property 5: State persistence before broadcast**
    - Generate valid state transitions using the in-memory Prisma fake; intercept `updateRoomState` and broadcast calls; assert persist always precedes broadcast and that a fake DB failure suppresses the broadcast
    - **Validates: Requirements 6.2, 10.3, 10.4**

  - [x] 5.9 Implement `startServer` and wire all modules
    - Export `startServer({ port, databaseUrl })` that creates the `ws.Server`, registers the `message`, `close`, and `error` event listeners, and delegates to `MessageHandler`
    - Expose `GET /health` returning HTTP 200 on the same Node `http.Server`
    - _Requirements: 7.2_

- [x] 6. Checkpoint — server unit tests and property tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 7. Implement `packages/client` — WebSocket manager and context
  - [x] 7.1 Implement `WebSocketManager` and `SeanceContext`
    - Write the internal `WebSocketManager` class: open connection on mount, distribute `ServerMessage` values to React state, implement exponential-backoff reconnect (500 ms start, ×2, cap 30 000 ms)
    - On reconnect, re-send `join_room` with `participantId` from `localStorage` key `seance:participantId:{roomId}`
    - Write `SeanceContext` and `SeanceProvider` that wraps `WebSocketManager` state for hooks to consume
    - Create `packages/client/.env.example` documenting `NEXT_PUBLIC_WS_URL`
    - _Requirements: 8.4, 8.5_

  - [ ]* 7.2 Write property test for participantId localStorage round-trip (Property 8)
    - **Property 8: participantId localStorage round-trip**
    - Generate random `roomId` and `participantId` values; simulate a `room_joined` message; assert the value is stored under `seance:participantId:{roomId}` and returned verbatim in the next `join_room` message for that room
    - **Validates: Requirements 3.6, 3.7, 3.8**

  - [x] 7.3 Implement `useRoom`, `usePresence`, and `useSharedState` hooks
    - `useRoom`: returns `{ roomId, joinLink, createRoom, joinRoom, error }`; `createRoom` sends `create_room`; `joinRoom` sends `join_room`
    - `usePresence`: subscribes to `SeanceContext` presence state; re-renders on `presence_updated`
    - `useSharedState<S, A>`: returns `{ state, dispatch, error }`; `dispatch` sends `dispatch_action`; updates on `state_updated`
    - _Requirements: 8.1, 8.2, 8.3, 8.6_

- [x] 8. Implement `packages/client` — UI components and plugin registration
  - [x] 8.1 Implement `ThemeProvider`, `RoomLobby`, and `PresencePanel`
    - `ThemeProvider`: applies CSS custom properties `--bg: #0d0d0d`, `--accent-purple: #7c3aed`, `--accent-green: #4ade80`; uses system font stack
    - `RoomLobby`: renders display-name input and join button styled with the Halloween theme; calls `joinRoom` on submit
    - `PresencePanel`: renders the Presence_List with display name and join time, styled with the Halloween theme
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5_

  - [x] 8.2 Implement `registerClientPlugin`
    - Write the client-side `PluginRegistry` (`Map<appType, React.ComponentType>`)
    - Export `registerClientPlugin(appType, Component)` marked for `"use client"` modules
    - _Requirements: 7.6_

- [x] 9. Implement `apps/web` — Next.js host application
  - [x] 9.1 Create landing page (`/`)
    - List all `appType` values from the client `PluginRegistry`
    - Render a "Create room" button per `appType`; on click send `create_room` via `useRoom` and navigate to the returned `joinLink`
    - _Requirements: 12.1, 12.2_

  - [x] 9.2 Create room page (`/room/[id]`)
    - Render `RoomLobby` until joined; on `room_joined` replace with the component returned by `registerClientPlugin` for that `appType`
    - Retrieve `appType` from the `room_joined` Protocol_Message
    - _Requirements: 12.3, 12.4_

  - [x] 9.3 Wire workspace dependencies and environment
    - Declare `packages/client` and `packages/core` as workspace dependencies in `apps/web/package.json`
    - Add `apps/web/.env.example` documenting `NEXT_PUBLIC_WS_URL`
    - Add a `SeanceProvider` wrapper in the root layout that initialises `WebSocketManager`
    - _Requirements: 12.5_

- [ ]* 10. Write property test for room creation response invariants (Property 9)
  - **Property 9: Room creation response invariants**
  - Generate random registered `appType` values; call `createRoomHandler` with the in-memory Prisma fake; assert `roomId` matches UUID v4 regex, `joinLink` equals `{origin}/room/{roomId}`, and the persisted initial state equals the plugin's declared `initialState`
  - **Validates: Requirements 2.1, 2.2, 2.3, 2.5, 5.1**

- [ ] 11. Checkpoint — ensure all property tests and unit tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 12. Final checkpoint — full suite passes
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP build.
- Each task references specific requirements for traceability.
- Property tests use [fast-check](https://fast-check.dev/) with a minimum of 100 iterations each; each test file carries a comment `// Feature: seance-skeleton, Property N: <property_text>`.
- Database calls in tests use an in-memory `PrismaService` fake; no live PostgreSQL instance is required.
- `registerClientPlugin` must only be called from `"use client"` modules; calling it from a React Server Component will throw at runtime.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2.1"] },
    { "id": 2, "tasks": ["2.2"] },
    { "id": 3, "tasks": ["2.3", "3.1", "3.2"] },
    { "id": 4, "tasks": ["4.1", "4.2"] },
    { "id": 5, "tasks": ["4.3", "4.4", "5.1"] },
    { "id": 6, "tasks": ["5.2", "5.3"] },
    { "id": 7, "tasks": ["5.4", "5.5"] },
    { "id": 8, "tasks": ["5.6"] },
    { "id": 9, "tasks": ["5.7", "5.8"] },
    { "id": 10, "tasks": ["5.9"] },
    { "id": 11, "tasks": ["6"] },
    { "id": 12, "tasks": ["7.1"] },
    { "id": 13, "tasks": ["7.2", "7.3"] },
    { "id": 14, "tasks": ["8.1", "8.2"] },
    { "id": 15, "tasks": ["9.1", "9.2", "9.3"] },
    { "id": 16, "tasks": ["10"] },
    { "id": 17, "tasks": ["11"] },
    { "id": 18, "tasks": ["12"] }
  ]
}
```
