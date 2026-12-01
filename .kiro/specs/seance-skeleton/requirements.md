# Requirements Document

## Introduction

Séance is a reusable skeleton template for real-time multiplayer web applications. It provides a pnpm workspaces monorepo containing shared packages for rooms, presence, and generic shared-state synchronisation. App developers plug their own game or collaborative-tool logic in by defining a state type, a set of actions, and a React UI — without modifying any core package. The UI uses a dark Halloween theme with purple and green accents.

## Glossary

- **Room**: An isolated session identified by a unique ID, optionally named, that multiple clients join simultaneously.
- **Room_ID**: A URL-safe unique identifier string assigned to a Room at creation time.
- **Join_Link**: A shareable URL that encodes the Room_ID and routes directly to the room lobby.
- **Participant**: A human user connected to a Room, identified by a display name chosen at join time.
- **Participant_ID**: A UUID v4 string issued by the server on first join and stored by the client in `localStorage`, used to re-identify a returning Participant across reconnections.
- **Presence_List**: The ordered set of Participants currently connected to a Room.
- **Shared_State**: A JSON-serialisable object that is the single source of truth for a Room's application-level data, stored in PostgreSQL and broadcast to all Participants on change.
- **Plugin**: An application-level module that declares a state type, an action type, an action reducer, and a React UI; it integrates with the skeleton without modifying core packages.
- **Action**: A Plugin-defined discriminated-union message sent by a Participant to mutate Shared_State on the server.
- **Reducer**: A pure function `(state: S, action: A, participant: Participant) => S` defined by a Plugin that derives the next Shared_State from the current state and an Action.
- **Core_Package**: The `packages/core` workspace package exporting shared TypeScript types and the wire protocol definitions.
- **Server_Package**: The `packages/server` workspace package containing the Node.js WebSocket server built with the `ws` library.
- **Client_Package**: The `packages/client` workspace package exporting the React hooks `useRoom`, `usePresence`, and `useSharedState`.
- **WebSocket_Server**: The runtime process from Server_Package that manages connections, presence, and state synchronisation.
- **Prisma_Client**: The generated ORM client used by Server_Package to persist Rooms and Shared_State in PostgreSQL.
- **Protocol_Message**: A typed, discriminated-union JSON object sent over the WebSocket connection as defined in Core_Package.

---

## Requirements

### Requirement 1: Monorepo Layout

**User Story:** As a developer scaffolding a new real-time app, I want a pre-structured pnpm workspaces monorepo, so that I can add new app packages without touching core infrastructure.

#### Acceptance Criteria

1. THE Core_Package SHALL be located at `packages/core` and export all shared TypeScript types and Protocol_Message definitions.
2. THE Server_Package SHALL be located at `packages/server` and depend on Core_Package.
3. THE Client_Package SHALL be located at `packages/client` and depend on Core_Package.
4. THE monorepo root `package.json` SHALL declare a `workspaces` field listing `packages/*` and `apps/*`.
5. THE monorepo root SHALL include a `pnpm-workspace.yaml` referencing `packages/*` and `apps/*`.
6. THE `apps/` directory SHALL contain a Next.js application at `apps/web` serving as the host app for the skeleton.

---

### Requirement 2: Room Creation

**User Story:** As a developer building an app on the skeleton, I want an API to create a Room, so that users can start a new multiplayer session.

#### Acceptance Criteria

1. WHEN a create-room request is received with a valid `appType`, THE WebSocket_Server SHALL persist a new Room record to PostgreSQL via Prisma_Client with a generated Room_ID and the provided `appType`.
2. WHEN a Room is persisted, THE WebSocket_Server SHALL return a Protocol_Message of type `room_created` containing the Room_ID, the `appType`, and the Join_Link.
3. THE Join_Link SHALL be a URL of the form `{origin}/room/{Room_ID}`.
4. IF Prisma_Client returns a database error during room creation, THEN THE WebSocket_Server SHALL return a Protocol_Message of type `error` with a human-readable message and SHALL NOT leave a partial Room record in the database.
5. THE Room_ID SHALL be a UUID v4 string.
6. WHEN a create-room request is received with an `appType` that has no registered Plugin, THE WebSocket_Server SHALL return a Protocol_Message of type `error` with the message `"Unknown app type"`.
7. THE `create_room` message SHALL NOT include a display name; the creator joins the Room via a subsequent `join_room` message like any other Participant.

---

### Requirement 3: Joining a Room

**User Story:** As a user following a join link, I want to enter a Room by typing only my display name, so that I can join without creating an account.

#### Acceptance Criteria

1. WHEN a join-room request is received with a valid Room_ID and a non-empty display name, THE WebSocket_Server SHALL add the Participant to the Room's Presence_List and return a Protocol_Message of type `room_joined` containing the Room_ID, the `appType`, the full Presence_List, the current Shared_State, and the assigned `participantId`.
2. WHEN a join-room request is received with a Room_ID that does not exist, THE WebSocket_Server SHALL return a Protocol_Message of type `error` with the message `"Room not found"`.
3. WHEN a join-room request is received with an empty display name, THE WebSocket_Server SHALL return a Protocol_Message of type `error` with the message `"Display name is required"`.
4. WHEN a join-room request is received with a display name that is already in use in the Room and the `participantId` in the request does not match the existing Participant holding that name, THE WebSocket_Server SHALL return a Protocol_Message of type `error` with the message `"Display name already taken"`.
5. THE display name SHALL be limited to 32 characters; WHEN a display name exceeds 32 characters, THE WebSocket_Server SHALL return a Protocol_Message of type `error` with the message `"Display name must be 32 characters or fewer"`.
6. WHEN a join-room request is received with a `participantId` that matches an existing Participant in the Room, THE WebSocket_Server SHALL replace the stale WebSocket connection with the new connection instead of adding a new Presence_List entry.
7. WHEN a join-room request is received without a `participantId`, THE WebSocket_Server SHALL generate a new UUID v4 `participantId` and return it in the `room_joined` Protocol_Message.
8. THE Client_Package SHALL store the `participantId` in `localStorage` keyed by Room_ID and include it in subsequent `join_room` messages for that Room.

---

### Requirement 4: Presence Broadcasting

**User Story:** As a Participant in a Room, I want to see a live list of everyone currently in the Room, so that I know who I am playing or collaborating with.

#### Acceptance Criteria

1. WHEN a Participant joins a Room, THE WebSocket_Server SHALL broadcast a Protocol_Message of type `presence_updated` containing the full updated Presence_List to all Participants already in the Room.
2. WHEN a Participant's WebSocket connection closes, THE WebSocket_Server SHALL start a 10-second grace period before removing the Participant from the Presence_List; IF the Participant reconnects with a matching `participantId` within the grace period, THEN THE WebSocket_Server SHALL cancel the removal.
3. WHEN a Participant's grace period expires without reconnection, THE WebSocket_Server SHALL remove the Participant from the Presence_List and broadcast a Protocol_Message of type `presence_updated` containing the updated Presence_List to all remaining Participants.
4. WHILE a Room has zero remaining Participants, THE WebSocket_Server SHALL retain the Room record and its Shared_State in PostgreSQL.
5. THE Presence_List broadcast SHALL include each Participant's display name and a join timestamp (ISO 8601 string).

---

### Requirement 5: Shared State Initialisation

**User Story:** As a Plugin author, I want the server to initialise a Room's Shared_State from my Plugin's initial state, so that every Participant sees a consistent starting state.

#### Acceptance Criteria

1. WHEN a Room is created, THE WebSocket_Server SHALL store the Plugin's initial Shared_State as a JSON column in the Room's database row via Prisma_Client.
2. WHEN a Participant joins a Room, THE WebSocket_Server SHALL include the current Shared_State in the `room_joined` Protocol_Message.
3. THE initial Shared_State SHALL be `{}` (empty object) when no Plugin is registered for the Room's app type.

---

### Requirement 6: Shared State Synchronisation

**User Story:** As a Participant in a Room, I want state changes made by any Participant to appear on my screen in real time, so that all players see the same game or document.

#### Acceptance Criteria

1. WHEN a Participant sends a Protocol_Message of type `dispatch_action`, THE WebSocket_Server SHALL apply the Plugin Reducer to the current Shared_State and the Action to produce a next Shared_State.
2. WHEN the Reducer produces a next Shared_State that differs from the current Shared_State, THE WebSocket_Server SHALL persist the next Shared_State to PostgreSQL and broadcast a Protocol_Message of type `state_updated` containing the full next Shared_State to all Participants in the Room.
3. IF the Reducer throws an error, THEN THE WebSocket_Server SHALL return a Protocol_Message of type `error` to the dispatching Participant and SHALL NOT mutate the current Shared_State.
4. WHEN a Participant reconnects to an existing Room, THE WebSocket_Server SHALL send the most recently persisted Shared_State in the `room_joined` Protocol_Message, so that the Participant resumes from the current state.
5. THE WebSocket_Server SHALL process `dispatch_action` messages for a given Room serially, so that concurrent actions do not produce conflicting states.

---

### Requirement 7: Plugin System

**User Story:** As an app developer, I want to register a Plugin with the skeleton by providing a state type, an action type, and a Reducer, so that I can build a custom real-time app without modifying core packages.

#### Acceptance Criteria

1. THE Server_Package SHALL export a `registerPlugin` function that accepts a Plugin definition object containing an `appType` string, an `initialState` value, and a `reducer` function.
2. WHEN `registerPlugin` is called before the WebSocket_Server starts, THE WebSocket_Server SHALL route `dispatch_action` messages from Rooms whose `appType` matches to the registered Reducer.
3. WHERE no Plugin is registered for a Room's `appType`, THE WebSocket_Server SHALL return a Protocol_Message of type `error` with the message `"No plugin registered for this app type"` when a `dispatch_action` message is received.
4. THE Plugin Reducer SHALL receive the current Shared_State, the dispatched Action, and the dispatching Participant as arguments.
5. THE Core_Package SHALL export a `PluginDefinition<S, A>` generic type that Plugin authors use to type their Plugin registration objects.
6. THE Client_Package SHALL export a `registerClientPlugin` function that accepts an `appType` string and a React component; WHEN a Participant joins a Room, THE Client_Package SHALL render the component registered for that Room's `appType`.

---

### Requirement 8: Client React Hooks

**User Story:** As a frontend developer building on the skeleton, I want typed React hooks for room state, presence, and shared state, so that I can build UI without writing WebSocket plumbing.

#### Acceptance Criteria

1. THE Client_Package SHALL export a `useRoom` hook that returns the Room_ID, the Join_Link, and a `createRoom` function and a `joinRoom` function.
2. THE Client_Package SHALL export a `usePresence` hook that returns the current Presence_List and re-renders the component when the Presence_List changes.
3. THE Client_Package SHALL export a `useSharedState<S, A>` generic hook that returns the current Shared_State of type `S` and a `dispatch` function that sends an Action of type `A` to the server.
4. WHEN the WebSocket connection is lost, THE Client_Package SHALL attempt to reconnect with exponential backoff starting at 500 ms, up to a maximum interval of 30 000 ms.
5. WHEN the WebSocket connection is re-established, THE Client_Package SHALL automatically re-join the Room and restore Presence and Shared_State.
6. THE `useSharedState` hook SHALL accept a generic type parameter `S` and return Shared_State typed as `S`, so that Plugin authors get compile-time type safety.

---

### Requirement 9: Wire Protocol

**User Story:** As a contributor to the skeleton, I want all client–server messages to follow a documented typed protocol, so that adding new message types is safe and consistent.

#### Acceptance Criteria

1. THE Core_Package SHALL export a `ClientMessage` discriminated union type covering: `create_room`, `join_room`, and `dispatch_action`.
2. THE Core_Package SHALL export a `ServerMessage` discriminated union type covering: `room_created`, `room_joined`, `presence_updated`, `state_updated`, and `error`.
3. WHEN a message is received that does not conform to the `ClientMessage` schema, THE WebSocket_Server SHALL return a Protocol_Message of type `error` with the message `"Invalid message format"` and SHALL NOT crash.
4. THE Core_Package SHALL export a `parseClientMessage` function that parses a raw JSON string and returns a typed `ClientMessage` or throws a typed `ParseError`.
5. FOR ALL valid `ClientMessage` values, encoding then parsing SHALL return an equivalent `ClientMessage` (round-trip property).
6. WHEN a WebSocket message is received whose byte length exceeds 65 536 bytes, THE WebSocket_Server SHALL return a Protocol_Message of type `error` with the message `"Message too large"` and SHALL NOT process the message further.

---

### Requirement 10: Persistence and Room Survival

**User Story:** As a user who refreshes the browser, I want to return to the same room state I left, so that a page reload does not reset the game or document.

#### Acceptance Criteria

1. THE Prisma_Client schema SHALL include a `Room` model with fields: `id` (UUID, primary key), `appType` (string), `state` (JSON), `createdAt` (DateTime).
2. WHEN a Participant navigates back to a Join_Link, THE WebSocket_Server SHALL load the Room's Shared_State from PostgreSQL and include it in the `room_joined` Protocol_Message.
3. WHEN Shared_State is updated, THE WebSocket_Server SHALL persist the full next Shared_State to the `state` column of the Room row before broadcasting `state_updated`.
4. IF a database write fails during state persistence, THEN THE WebSocket_Server SHALL return a Protocol_Message of type `error` to the dispatching Participant and SHALL NOT broadcast the failed state to other Participants.

---

### Requirement 11: Halloween UI Theme

**User Story:** As a user of any app built on the skeleton, I want a consistent dark, Halloween-themed UI, so that the template has a distinctive visual identity.

#### Acceptance Criteria

1. THE Client_Package SHALL provide a `ThemeProvider` component that applies a dark background (`#0d0d0d`), primary accent colour purple (`#7c3aed`), and secondary accent colour green (`#4ade80`) via CSS custom properties.
2. THE Client_Package SHALL provide a `RoomLobby` component that renders the join form (display name input and join button) styled with the Halloween theme.
3. THE Client_Package SHALL provide a `PresencePanel` component that renders the Presence_List with each Participant's display name and join time, styled with the Halloween theme.
4. WHERE a custom font is not provided by the Plugin, THE Client_Package SHALL use the system font stack as the default typeface.
5. THE `ThemeProvider`, `RoomLobby`, and `PresencePanel` components SHALL be exported from Client_Package and usable independently by Plugin UI code.

---

### Requirement 12: Next.js Host App

**User Story:** As a developer evaluating the skeleton, I want a minimal Next.js app at `apps/web` that lists available app types and hosts room sessions, so that I can see the skeleton working end-to-end without writing additional code.

#### Acceptance Criteria

1. THE `apps/web` application SHALL include a landing page that lists all `appType` values registered via `registerClientPlugin` and renders a "Create room" button for each.
2. WHEN a "Create room" button is clicked, THE `apps/web` application SHALL send a `create_room` Protocol_Message with the corresponding `appType` and navigate to the resulting Join_Link.
3. THE `apps/web` application SHALL include a `/room/[id]` page that renders the `RoomLobby` component until the Participant has joined, then replaces it with the React component registered for the Room's `appType`.
4. THE `/room/[id]` page SHALL retrieve the Room's `appType` from the `room_joined` Protocol_Message and use it to select the correct registered client plugin component.
5. THE `apps/web` application SHALL depend on Client_Package and Core_Package as workspace dependencies.
