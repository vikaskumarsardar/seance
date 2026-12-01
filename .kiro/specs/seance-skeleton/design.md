# Design Document

## Overview

Séance is a pnpm workspaces monorepo that provides a reusable skeleton for real-time multiplayer web applications. The skeleton handles all WebSocket connection management, presence tracking, and shared-state synchronisation so that Plugin authors only need to supply a state type, an action type, a pure reducer, and a React UI component.

The system consists of three workspace packages (`packages/core`, `packages/server`, `packages/client`) and one host application (`apps/web`). The server uses Node.js with the `ws` library backed by PostgreSQL through Prisma ORM. The client uses React hooks that abstract the WebSocket protocol entirely. A dark Halloween UI theme (deep black, purple, green) is provided out of the box.

**Key design decisions:**

| Decision | Choice | Rationale |
|---|---|---|
| Transport | Raw WebSockets (`ws`) | Minimal dependency, full control over the wire protocol, no Socket.IO abstraction overhead |
| Persistence | PostgreSQL via Prisma | Typed schema, generated client, JSON column for Shared_State, easy migrations |
| State distribution | Full-state broadcast | Simplest consistency model; diff/patch can be added per-Plugin later |
| Cross-package types | `packages/core` only | Single source of truth for the wire protocol; both server and client depend on it |
| Serial action processing | Per-room async queue | Prevents optimistic-concurrency conflicts without distributed locking |
| Plugin registration | `registerPlugin` / `registerClientPlugin` | Decoupled extension point; core packages never import app code |

---

## Architecture

```mermaid
graph TD
    Browser["Browser\n(Next.js / React)"]
    ClientPkg["packages/client\n(React hooks + UI)"]
    CorePkg["packages/core\n(Types + Protocol)"]
    ServerPkg["packages/server\n(ws + Prisma)"]
    PG["PostgreSQL\n(Rooms + Shared State)"]
    AppsWeb["apps/web\n(Next.js host)"]

    AppsWeb --> ClientPkg
    AppsWeb --> CorePkg
    ClientPkg --> CorePkg
    ServerPkg --> CorePkg
    ServerPkg --> PG
    Browser --> AppsWeb
    Browser <-->|"WebSocket (ws://)"| ServerPkg
```

### Runtime Flow

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Server (ws)
    participant DB as PostgreSQL

    B->>S: create_room { appType }
    S->>DB: INSERT Room (UUID, appType, initialState)
    S-->>B: room_created { roomId, appType, joinLink }

    B->>S: join_room { roomId, displayName, participantId? }
    S->>DB: SELECT Room WHERE id = roomId
    S-->>B: room_joined { roomId, appType, presenceList, state, participantId }
    S-->>Others: presence_updated { presenceList }

    B->>S: dispatch_action { roomId, action }
    S->>S: reducer(currentState, action, participant)
    S->>DB: UPDATE Room SET state = nextState
    S-->>All: state_updated { state }
```

---

## Components and Interfaces

### packages/core

The core package is the shared contract. It has no runtime dependencies beyond TypeScript.

**Wire protocol types:**

```typescript
// ClientMessage — sent by browser to server
type ClientMessage =
  | { type: "create_room"; appType: string }
  | { type: "join_room"; roomId: string; displayName: string; participantId?: string }
  | { type: "dispatch_action"; roomId: string; action: unknown }

// ServerMessage — sent by server to browser
type ServerMessage =
  | { type: "room_created"; roomId: string; appType: string; joinLink: string }
  | { type: "room_joined"; roomId: string; appType: string; presenceList: Participant[]; state: unknown; participantId: string }
  | { type: "presence_updated"; presenceList: Participant[] }
  | { type: "state_updated"; state: unknown }
  | { type: "error"; message: string }
```

**Shared entity types:**

```typescript
interface Participant {
  participantId: string   // UUID v4
  displayName: string
  joinedAt: string        // ISO 8601
}

interface PluginDefinition<S, A> {
  appType: string
  initialState: S
  reducer: (state: S, action: A, participant: Participant) => S
}
```

**Parsing:**

```typescript
// Parses raw JSON string; throws ParseError on failure
function parseClientMessage(raw: string): ClientMessage

class ParseError extends Error {
  readonly raw: string
}
```

### packages/server

**Entry points:**

```typescript
// Register a plugin before calling startServer()
function registerPlugin<S, A>(definition: PluginDefinition<S, A>): void

// Start the WebSocket server
function startServer(options: { port: number; databaseUrl: string }): void
```

**Internal architecture — key classes/modules:**

| Module | Responsibility |
|---|---|
| `ConnectionRegistry` | Maps `WebSocket → { participantId, roomId }` and `roomId → Set<WebSocket>` |
| `RoomActionQueue` | Per-room FIFO async queue that serialises `dispatch_action` processing |
| `PresenceManager` | Maintains in-memory Presence_Lists; manages 10-second grace-period timers |
| `PluginRegistry` | Map of `appType → PluginDefinition`; queried by `registerPlugin` and the message handlers |
| `MessageHandler` | Dispatches incoming `ClientMessage` values to the appropriate handler function |
| `PrismaService` | Thin wrapper around Prisma Client; exposes `createRoom`, `getRoom`, `updateRoomState` |

**Message handling decision tree:**

```mermaid
flowchart TD
    Recv[Receive raw WS message] --> SizeCheck{"> 65536 bytes?"}
    SizeCheck -->|yes| ErrSize[error: Message too large]
    SizeCheck -->|no| Parse[parseClientMessage]
    Parse -->|ParseError| ErrFmt[error: Invalid message format]
    Parse -->|ok| Dispatch{type?}
    Dispatch -->|create_room| CR[createRoomHandler]
    Dispatch -->|join_room| JR[joinRoomHandler]
    Dispatch -->|dispatch_action| DA[dispatchActionHandler]
```

### packages/client

**Exported hooks:**

```typescript
// Room lifecycle
function useRoom(): {
  roomId: string | null
  joinLink: string | null
  createRoom: (appType: string) => void
  joinRoom: (roomId: string, displayName: string) => void
}

// Presence
function usePresence(): Participant[]

// Shared state — generic, Plugin-typed
function useSharedState<S, A>(): {
  state: S
  dispatch: (action: A) => void
}
```

**Exported UI components:**

```typescript
function ThemeProvider(props: { children: ReactNode }): JSX.Element
function RoomLobby(props: { roomId: string }): JSX.Element
function PresencePanel(): JSX.Element
```

**Plugin registration:**

```typescript
function registerClientPlugin(appType: string, Component: React.ComponentType): void
```

`registerClientPlugin` must be called inside a `"use client"` module in `apps/web`. Calling it from a React Server Component will throw at runtime because it references the browser-side plugin registry.

**WebSocket connection lifecycle:**

The client maintains a single `WebSocketManager` class (not exported) that:
1. Opens the connection once on mount.
2. Distributes incoming `ServerMessage` values to React state via a shared context (`SeanceContext`).
3. Implements exponential-backoff reconnection: initial delay 500 ms, factor 2×, cap 30 000 ms.
4. On reconnect, automatically re-sends `join_room` with the stored `participantId` from `localStorage`.

**localStorage key scheme:** `seance:participantId:{roomId}`

### apps/web

A minimal Next.js 14 (App Router) host:

| Route | Purpose |
|---|---|
| `/` | Landing page — lists registered `appType` values, "Create room" button per type |
| `/room/[id]` | Shows `RoomLobby` until joined, then renders the Plugin's React component |

The app imports `registerClientPlugin` from `packages/client` at the top level to wire up all Plugins before the Next.js app boots.

---

## Data Models

### Prisma Schema

```prisma
// packages/server/prisma/schema.prisma

generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

model Room {
  id        String   @id @default(uuid())   // UUID v4 — the Room_ID
  appType   String
  state     Json     @default("{}")          // Shared_State serialised as JSON
  createdAt DateTime @default(now())
}
```

**Notes:**
- No `Participant` table — presence is in-memory only. Participants are identified by their UUID stored in the browser's `localStorage`.
- The `state` column uses PostgreSQL's native `jsonb` type (Prisma maps `Json` → `jsonb`), which allows the Prisma Client to read and write the column as a plain JS object.
- There is no `updatedAt` column in the base schema; Plugins that need audit history can add their own models in `apps/`.

### In-Memory Data Structures (Server)

```typescript
// Active presence per room (PresenceManager)
Map<roomId: string, participants: Map<participantId: string, Participant>>

// Grace-period timers — keyed by "roomId:participantId"
Map<`${roomId}:${participantId}`: string, timer: NodeJS.Timeout>

// Connection registry
Map<WebSocket, { participantId: string; roomId: string }>
Map<roomId: string, Set<WebSocket>>

// Action queue per room (RoomActionQueue)
Map<roomId: string, Promise<void>>   // "mutex" via promise chaining
```

### Wire Protocol Message Shapes (TypeScript interfaces)

All messages are JSON strings. The discriminant field is `type`.

**Client → Server:**

| `type` | Additional fields |
|---|---|
| `create_room` | `appType: string` |
| `join_room` | `roomId: string`, `displayName: string`, `participantId?: string` |
| `dispatch_action` | `roomId: string`, `action: unknown` |

**Server → Client:**

| `type` | Additional fields |
|---|---|
| `room_created` | `roomId: string`, `appType: string`, `joinLink: string` |
| `room_joined` | `roomId: string`, `appType: string`, `presenceList: Participant[]`, `state: unknown`, `participantId: string` |
| `presence_updated` | `presenceList: Participant[]` |
| `state_updated` | `state: unknown` |
| `error` | `message: string` |

---

## Configuration

### Environment Variables

**packages/server** reads the following environment variables at startup:

| Variable | Description | Example |
|---|---|---|
| `PORT` | TCP port the WebSocket server binds to | `3001` |
| `DATABASE_URL` | PostgreSQL connection string used by Prisma | `postgresql://user:pass@localhost:5432/seance` |
| `PUBLIC_ORIGIN` | Public base URL used to build `joinLink` in `room_created` responses | `http://localhost:3000` |

**apps/web** reads:

| Variable | Description | Example |
|---|---|---|
| `NEXT_PUBLIC_WS_URL` | WebSocket server URL the browser connects to | `ws://localhost:3001` |

Each package ships a `.env.example` file at its own root documenting all required variables. Neither `.env` file is committed to version control.

---

## Local Development

### docker-compose.yml

A `docker-compose.yml` at the monorepo root provides a local PostgreSQL 16 instance:

```yaml
services:
  db:
    image: postgres:16-alpine
    environment:
      POSTGRES_USER: seance
      POSTGRES_PASSWORD: seance
      POSTGRES_DB: seance
    ports:
      - "5432:5432"
    volumes:
      - pgdata:/var/lib/postgresql/data

volumes:
  pgdata:
```

### Root-Level Scripts

The monorepo root `package.json` includes:

| Script | Command | Purpose |
|---|---|---|
| `pnpm dev` | Runs `packages/server` and `apps/web` concurrently | Single command to start full local stack |
| `pnpm db:migrate` | `prisma migrate dev` inside `packages/server` | Apply pending schema migrations |

---

## Deployment

| Service | Platform | Notes |
|---|---|---|
| `apps/web` (Next.js) | Vercel | Standard Next.js deployment; set `NEXT_PUBLIC_WS_URL` in Vercel environment settings |
| `packages/server` (WebSocket + Prisma) | Railway | Set `PORT`, `DATABASE_URL`, and `PUBLIC_ORIGIN` in Railway environment settings |
| PostgreSQL 16 | Railway (managed plugin) | Provisioned alongside the server service; Railway injects `DATABASE_URL` automatically |

The WebSocket server binds to `0.0.0.0` (not `127.0.0.1`) so Railway's reverse proxy can reach it. The server additionally exposes a plain HTTP `GET /health` endpoint that returns HTTP 200 with an empty body, used by Railway's health-check configuration.

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: ClientMessage round-trip

*For any* valid `ClientMessage` value (across all three variants: `create_room`, `join_room`, `dispatch_action`), encoding it to a JSON string and then parsing it with `parseClientMessage` SHALL return a structurally equivalent `ClientMessage`.

**Validates: Requirements 9.4, 9.5**

---

### Property 2: Blank display name rejection

*For any* string that is empty or composed entirely of whitespace characters (spaces, tabs, newlines), a `join_room` request using that string as the display name SHALL return an error response and SHALL NOT add any entry to the Room's Presence_List.

**Validates: Requirements 3.3**

---

### Property 3: Display name length enforcement

*For any* display name string whose character length exceeds 32, a `join_room` request SHALL return an error response and SHALL NOT add any entry to the Room's Presence_List.

**Validates: Requirements 3.5**

---

### Property 4: Reducer error isolation

*For any* current Shared_State and any Action where the Plugin Reducer throws, the Shared_State stored in PostgreSQL and held in-memory SHALL remain unchanged after the failed `dispatch_action`, and no `state_updated` broadcast SHALL be sent to any Participant.

**Validates: Requirements 6.3, 10.4**

---

### Property 5: State persistence before broadcast

*For any* valid Action that produces a next Shared_State different from the current state, the WebSocket_Server SHALL persist the next state to the database before broadcasting `state_updated`; if the database write fails, no `state_updated` message SHALL be broadcast and the in-memory state SHALL remain at the previous value.

**Validates: Requirements 6.2, 10.3, 10.4**

---

### Property 6: Presence list membership after join

*For any* existing Room and any `join_room` request with a valid display name (non-empty, ≤ 32 characters), the responding `room_joined` message SHALL include that Participant exactly once in the Presence_List, and the `presence_updated` broadcast sent to all previously connected Participants SHALL include that same Participant.

**Validates: Requirements 3.1, 4.1, 4.5**

---

### Property 7: Grace period presence invariant

*For any* Participant: if that Participant disconnects and reconnects with the same `participantId` within 10 seconds, they SHALL remain in the Presence_List without a new entry being added; conversely, if that Participant does not reconnect within 10 seconds, they SHALL NOT appear in the Presence_List included in the subsequent `presence_updated` broadcast.

**Validates: Requirements 4.2, 4.3**

---

### Property 8: participantId localStorage round-trip

*For any* Room_ID and `participantId` received in a `room_joined` response, the Client_Package SHALL store the value in `localStorage` under the key `seance:participantId:{roomId}` and SHALL include it verbatim in the next `join_room` message sent for that Room_ID.

**Validates: Requirements 3.6, 3.7, 3.8**

---

### Property 9: Room creation response invariants

*For any* registered `appType`, a successful `create_room` request SHALL produce a `room_created` response in which: the `roomId` matches the UUID v4 format, the `joinLink` equals `{origin}/room/{roomId}`, and the persisted initial state in the database equals the Plugin's declared `initialState`.

**Validates: Requirements 2.1, 2.2, 2.3, 2.5, 5.1**

---

### Property 10: Serial action processing

*For any* sequence of `dispatch_action` messages sent concurrently to a given Room, the final Shared_State in PostgreSQL SHALL equal the state produced by applying the same actions sequentially in the order they were enqueued by the server's per-room action queue.

**Validates: Requirements 6.5**

---

## Error Handling

### Server-side Error Strategy

All errors are surfaced as `{ type: "error", message: string }` Protocol_Messages sent only to the connection that triggered them, except where the error is a broadcast concern (e.g., nothing is broadcast on reducer failure).

| Error Scenario | Error Message | Side Effects Prevented |
|---|---|---|
| Unknown `appType` on `create_room` | `"Unknown app type"` | No Room row inserted |
| DB error on `create_room` | Human-readable DB message | No partial Room row |
| Room not found on `join_room` | `"Room not found"` | No Presence_List mutation |
| Empty display name | `"Display name is required"` | No Presence_List mutation |
| Display name > 32 chars | `"Display name must be 32 characters or fewer"` | No Presence_List mutation |
| Display name taken (different participantId) | `"Display name already taken"` | No Presence_List mutation |
| Reducer throws | `"Plugin error: <message>"` | State unchanged, no broadcast |
| DB error on state update | `"State persistence failed"` | No broadcast |
| Malformed JSON message | `"Invalid message format"` | No handler invoked |
| Message > 65 536 bytes | `"Message too large"` | Message discarded |
| No plugin for `appType` on `dispatch_action` | `"No plugin registered for this app type"` | State unchanged |

### Client-side Error Handling

- The `useRoom`, `usePresence`, and `useSharedState` hooks expose an `error: string | null` field on their return value.
- Reconnection failures increment the backoff counter but do not propagate uncaught exceptions; the UI can render an offline indicator.
- `localStorage` read failures (private browsing, storage quota) are caught; a missing `participantId` causes the server to issue a new one.

### Unhandled Exception Safety

The WebSocket `error` event on the server is handled per-connection. An unhandled rejection in an action queue task logs the error and resolves the queue entry so subsequent actions can still be processed.

---

## Testing Strategy

> **Scope note (3-day hackathon):** Only unit tests and property-based tests are in scope. Real-Postgres integration tests and Playwright end-to-end smoke tests are explicitly out of scope and will not be implemented.

### Test Runner and Libraries

All tests use [Vitest](https://vitest.dev/) as the test runner. Property-based tests use [fast-check](https://fast-check.dev/) (TypeScript-native PBT library). Database calls are replaced by an **in-memory Prisma fake** — a plain object implementing the same interface as `PrismaService` — so no real PostgreSQL instance is required during testing.

### Unit Tests

Unit tests cover pure logic that does not require a database or WebSocket connection:

- `parseClientMessage` — valid messages, malformed JSON, missing fields, oversized payloads
- Display name validation helpers (empty, whitespace-only, over 32 chars)
- `RoomActionQueue` — serial execution guarantee (interleaved async tasks resolve in order)
- `PresenceManager` — add, remove, reconnect-within-grace-period, reconnect-after-grace-period
- Exponential backoff calculator — verify delay sequence: 500 ms, 1 000 ms, 2 000 ms … cap at 30 000 ms
- `ThemeProvider` CSS custom properties are applied to the DOM

### Property-Based Tests

Each property test runs a minimum of **100 iterations**. Each test is tagged with a comment in the format:
`// Feature: seance-skeleton, Property N: <property_text>`

| Property | Generator strategy |
|---|---|
| **P1 — ClientMessage round-trip** | Arbitrary `ClientMessage` discriminated union values (all three variants, random strings/UUIDs for fields) |
| **P2 — Blank display name rejection** | `fc.string()` filtered to whitespace-only or `fc.constant("")` |
| **P3 — Display name length enforcement** | `fc.string({ minLength: 33 })` |
| **P4 — Reducer isolation** | Random state objects + actions that cause the reducer stub to throw; assert state is unchanged |
| **P5 — State persistence before broadcast** | Random state transitions; use the in-memory Prisma fake; verify persist-then-broadcast ordering |
| **P6 — Presence list membership after join** | Random rooms with random sets of participants joining in random order |
| **P7 — Presence list after grace period** | Random participant sets; simulate disconnect + 10 s passage with mocked timers |
| **P8 — participantId localStorage round-trip** | Random Room IDs + participantIds; verify localStorage key scheme and value |
| **P9 — Room creation response invariants** | Random registered `appType` values; verify UUID v4 format, `joinLink` shape, and persisted initial state |
| **P10 — Serial action processing** | Random sequences of concurrent `dispatch_action` messages; verify final state matches sequential application order |
