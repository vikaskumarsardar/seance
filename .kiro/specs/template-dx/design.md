# Design Document

## Overview

This feature touches two independent areas of the skeleton:

1. **Ephemeral actions** — `@seance/core`'s `PluginDefinition` gains an optional `ephemeralActions: string[]`. `MessageHandler` keeps an in-memory `Room_State_Cache` so it loads a room from Postgres at most once, and skips `updateRoomState` for actions whose `type` is in the plugin's `ephemeralActions` list. `@seance/ouija` declares `ephemeralActions: ["move", "leave"]`.
2. **`pnpm remove-app`** — a new `scripts/remove-app.mjs`, the exact inverse of `scripts/new-app.mjs`. Both scripts export their logic as functions and accept a repo-root override, and their tests live in `packages/server/src/scripts.test.ts` so they run under the existing `pnpm test`.

The cache is also used by `joinRoomHandler` (cache first, Prisma only on a miss) and is evicted when a room's presence list becomes empty after the grace period. Plus a CI workflow (`.github/workflows/ci.yml`) and README updates. Neither has testable logic of its own; they are configuration/documentation artifacts, and CI is verified by GitHub running it.

## Architecture

### Ephemeral actions — data flow

```
Client dispatch_action
        │
        ▼
MessageHandler.dispatchActionHandler
        │  enqueue (per-roomId serial queue, unchanged)
        ▼
RoomActionQueue task:
        │
        ▼
 1. getCachedOrLoad(roomId)  ──(cache miss)──► prisma.getRoom() ──► store in cache
        │ (cache hit: no Prisma call)
        ▼
 2. plugin.reducer(cachedState, action, participant) ──► newState
        │
        ▼
 3. isEphemeralAction(plugin, action)
        │
        ├─ Ephemeral ──► cache.set(roomId, newState) ──► broadcast state_updated
        │
        └─ Persisted ──► prisma.updateRoomState(roomId, newState)
                              │
                         success │ failure
                              ▼       ▼
                 cache.set + broadcast   error-to-dispatcher only, cache untouched
```

The cache (`Room_State_Cache`) is a `Map<string, CachedRoom>` owned by `MessageHandler` (or a small injected `RoomStateCache` class, to keep `MessageHandler` testable the same way it already injects `prisma`, `connections`, `presence`, `queue`). `createRoomHandler` does not need to populate the cache — the first `dispatch_action` for a room still does one `getRoom` load, satisfying Requirement 2.3's "exactly once" even for freshly created rooms, and keeping `create_room` unchanged.

### Join and eviction — data flow
```
joinRoomHandler(roomId)
        │
        ▼
 getCachedOrLoad(roomId)  ──(hit)───► { appType, state } from cache (no Prisma call)
        │ (miss)
        ▼
 prisma.getRoom(roomId) ──► not found / throws ──► error to joining socket, cache stays empty
        │ found
        ▼
 cache.set(roomId, { appType, state }) ──► continue join with room.appType / room.state
```
`joinRoomHandler` and the dispatch path share one helper, `getCachedOrLoad(roomId)`, so a miss populates the cache from the read the join already needed, and a hit skips Prisma entirely. A participant who joins or refreshes after ephemeral-only actions therefore receives `room_joined` with the cached state that includes those actions (Requirements 11.1–11.4). `createRoomHandler` is unchanged and does not populate the cache.

Eviction hooks into the grace-period expiry in `packages/server/src/messageHandler.ts`. `handleClose` calls `presence.removeWithGrace(roomId, participantId, onExpired)`. `PresenceManager` (`presenceManager.ts`) runs a `setTimeout` of `GRACE_PERIOD_MS` (10 s) per participant; when it fires it deletes the participant from the room map, deletes the room map entry if its size is 0, and then calls `onExpired`. `PresenceManager` stays unaware of the cache. The existing `onExpired` callback in `handleClose` is extended:
```ts
(roomId) => {
  this.broadcast(roomId, { type: "presence_updated", presenceList: presence.getPresenceList(roomId) });
  if (presence.getPresenceList(roomId).length === 0) {
    // run through the per-room queue so eviction cannot interleave with an in-flight action
    this.deps.queue.enqueue(roomId, async () => {
      if (presence.getPresenceList(roomId).length === 0) this.stateCache.delete(roomId);
    });
  }
}
```
The emptiness check is repeated inside the queued task, so a participant who joined between expiry and the task running keeps the entry. A participant who rejoins within the grace period cancels the timer through `presence.cancelGrace`, so `onExpired` never runs and the entry stays (Requirement 12.2). After eviction, the next join loads from Prisma and repopulates the cache (Requirement 12.3). Ephemeral changes since the last persisted action are lost on eviction (Requirement 12.4); the README Limitations section states this.

### Remove-app — mechanics

`scripts/remove-app.mjs` mirrors `new-app.mjs`'s structure:

```
pnpm remove-app <name>
        │
        ▼
1. Validate argv: name present, matches ^[a-z][a-z0-9]*(-[a-z0-9]+)*$, length <= 40
        │ (fail → usage/invalid message, exit 1, no file touched)
        ▼
2. Check apps/<name> exists
        │ (fail → unknown-app message, exit 1, no file touched)
        ▼
3. Derive <camel>/<pascal> (shared helper with new-app.mjs)
        │
        ▼
4. Remove marker lines from each wiring file (apps.ts, register.tsx)
   — missing line ⇒ print warning, continue
        ▼
5. Remove dependency keys from server/host package.json
        ▼
6. Remove tsconfig reference entries from server + root tsconfig.json
        ▼
7. rmSync(apps/<name>, { recursive: true })
        ▼
8. Print next steps (pnpm install)
```

To guarantee Requirement 6.10 (byte-for-byte round trip) and avoid drift between the two scripts, `deriveNames(name)`, the name validation and the exact marker-line templates are extracted into a small shared module, `scripts/appNames.mjs`, imported by both `new-app.mjs` and `remove-app.mjs`. This extracts existing pure logic from `new-app.mjs` with no behavior change.

**Repo-root override.** Both scripts resolve the repository root as `process.env.SEANCE_ROOT ?? <scripts dir>/..`. This lets tests run the scripts against a temporary directory. Each script also exports its core function (`addApp(root, name, title)` and `removeApp(root, name)`) and only runs its CLI body when executed directly, so `scripts.test.ts` can import the helpers by relative path without side effects.

No new workspace package is added. `scripts/` stays a plain folder of Node scripts, `pnpm-workspace.yaml` is unchanged, and the tests live in `packages/server/src/scripts.test.ts`, which `pnpm test` already runs through `@seance/server`:
```
scripts/
├── appNames.mjs           (new, shared helpers)
├── new-app.mjs            (imports appNames.mjs; exports addApp; honors SEANCE_ROOT)
└── remove-app.mjs         (new; exports removeApp; honors SEANCE_ROOT)
```
## Components and Interfaces

### `@seance/core` — `PluginDefinition`

```ts
export interface PluginDefinition<S, A> {
  appType: string;
  initialState: S;
  reducer: (state: S, action: A, participant: Participant) => S;
  /** Action `type` values that update shared state live without a database write. */
  ephemeralActions?: string[];
}

/**
 * Classifies an action as "ephemeral" (true) or "persisted" (false) for a plugin.
 * Pure function — exported so it can be unit/property tested directly.
 */
export function isEphemeralAction(
  plugin: Pick<PluginDefinition<unknown, unknown>, "ephemeralActions">,
  action: unknown,
): boolean {
  if (!plugin.ephemeralActions || plugin.ephemeralActions.length === 0) return false;
  if (typeof action !== "object" || action === null) return false;
  const type = (action as Record<string, unknown>).type;
  return typeof type === "string" && plugin.ephemeralActions.includes(type);
}
```

Exporting `isEphemeralAction` from `@seance/core` gives `MessageHandler` a single, directly-testable classification function and keeps Requirement 1's rules (1.2–1.4) in one place instead of inlined in the handler.

### `@seance/server` — `MessageHandler`

- New private field: `private stateCache = new Map<string, CachedRoom>();` (or a tiny `RoomStateCache` helper class with `get`, `set`, `delete`; the behavior is what's specified).
- New private method `getCachedOrLoad(roomId): Promise<CachedRoom | null>`: returns the cache entry when present; otherwise calls `prisma.getRoom(roomId)`, stores `{ appType, state }` on success, and returns `null` (without caching) when the room is missing or the read throws. Callers send the error to their own socket.
- `appType` is cached with the state because after the first load nothing else supplies it for plugin lookup.
- `joinRoomHandler` replaces its direct `prisma.getRoom` call with `getCachedOrLoad`, and uses `room.appType` / `room.state` from the result for both the reconnect and new-join `room_joined` messages. Its other logic (name validation, collision check, presence) is unchanged.
- `handleClose`'s `onExpired` callback additionally evicts the cache entry for an empty room (see "Join and eviction" above).
- `dispatchActionHandler`'s queued task changes from "always `getRoom` then always `updateRoomState`" to:
  1. `const cached = await this.getCachedOrLoad(roomId)`; send an error to the dispatcher and return on `null`. Then `appType = cached.appType`, `state = cached.state`.
  2. Resolve `plugin = getPlugin(appType)` as today.
  3. Run reducer → `newState`.
  4. `if (isEphemeralAction(plugin, msg.action)) { this.stateCache.set(roomId, { appType, state: newState }); broadcast; return; }`
  5. Else: `await prisma.updateRoomState(roomId, newState)`; on failure, send error to dispatcher only, leave cache entry unchanged, return; on success, `this.stateCache.set(roomId, { appType, state: newState })`, broadcast.

No other `MessageHandler` method changes. `createRoomHandler` is untouched.

### `@seance/ouija`

`apps/ouija/src/index.ts`, `ouijaPlugin` gains one field:

```ts
export const ouijaPlugin: PluginDefinition<OuijaState, OuijaAction> = {
  appType: OUIJA_APP_TYPE,
  initialState: initialOuijaState,
  reducer: (state, action, participant) => ouijaReducer(state, action, participant),
  ephemeralActions: ["move", "leave"],
};
```

This matches the existing `OuijaAction` union (`"ask" | "move" | "summon" | "leave"` from `apps/ouija/src/reducer.ts`) — `"move"` and `"leave"` become ephemeral, `"ask"` and `"summon"` stay persisted, satisfying Requirement 4 exactly.

### `scripts/appNames.mjs`
```js
export function deriveNames(name) {
  const words = name.split("-");
  const pascal = words.map((w) => w[0].toUpperCase() + w.slice(1)).join("");
  const camel = pascal[0].toLowerCase() + pascal.slice(1);
  return { camel, pascal };
}
export const APP_NAME_PATTERN = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
export const MAX_APP_NAME_LENGTH = 40;
export function validateAppName(name) {
  if (!name) return "usage";
  if (!APP_NAME_PATTERN.test(name) || name.length > MAX_APP_NAME_LENGTH) return "invalid";
  return null;
}
// Marker-line templates, used by new-app.mjs to insert and remove-app.mjs to match.
export function wiringLines(name) { /* returns the exact lines new-app inserts, per file */ }
```
`new-app.mjs` imports `deriveNames`, `validateAppName` and `wiringLines`, so inserted and removed text cannot diverge.

### `scripts/remove-app.mjs`
```js
#!/usr/bin/env node
// pnpm remove-app <name>  — exact inverse of pnpm new-app <name>
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { deriveNames, validateAppName, wiringLines } from "./appNames.mjs";

export const defaultRoot = () =>
  process.env.SEANCE_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), "..");

/** Returns { ok: true, warnings } or { ok: false, message }. Writes nothing when ok is false. */
export function removeApp(root, name) {
  const problem = validateAppName(name);
  if (problem === "usage") return { ok: false, message: "usage: pnpm remove-app <name>   e.g. pnpm remove-app haunted-chess" };
  if (problem === "invalid") return { ok: false, message: `"${name}" is not a valid app name.` };
  const appDir = join(root, "apps", name);
  if (!existsSync(appDir)) return { ok: false, message: `apps/${name} does not exist.` };
  const warnings = [];
  const { camel, pascal } = deriveNames(name);
  const pkgName = `@seance/${name}`;
  // removeLines(rel, wiringLines(name)[rel]) pushes a warning naming rel when a line is missing
  // editJson(...) deletes dependencies[pkgName] and filters tsconfig references
  // ... server apps.ts, host register.tsx, both package.json, both tsconfig.json
  rmSync(appDir, { recursive: true, force: true });
  return { ok: true, warnings };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = removeApp(defaultRoot(), process.argv[2]);
  if (!result.ok) { console.error(`✖ ${result.message}`); process.exit(1); }
  result.warnings.forEach((w) => console.warn(`⚠ ${w}`));
  console.log(`\n✔ Removed apps/${process.argv[2]} and its wiring.\nNext:\n  pnpm install   # update the lockfile\n`);
}
```
`new-app.mjs` gets the same two changes: its root comes from `SEANCE_ROOT` or the repo, and its body is wrapped in an exported `addApp(root, name, title)` run only under the same direct-execution guard. CLI output for existing use is unchanged. Validation runs before any write, so rejected input leaves every file untouched (Requirements 7.1–7.3). A missing marker line adds a warning and removal continues (Requirement 7.4).

### `.github/workflows/ci.yml`

```yaml
name: CI
on:
  push:
    branches: [main]
  pull_request:
    branches: [main]
jobs:
  build-and-test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: corepack enable
      - run: pnpm install --frozen-lockfile
      - run: pnpm build
      - run: pnpm test
```

### README

Add a "Start your own app" section (`pnpm new-app`, `pnpm install`, `SEANCE_APPS`, `ephemeralActions`, `pnpm remove-app`) and a "Limitations" section (≤ 10 lines: single-process ephemeral cache, lost on restart until next persisted action, no horizontal scaling), plus a CI badge:

```markdown
[![CI](https://github.com/vikaskumarsardar/seance/actions/workflows/ci.yml/badge.svg)](https://github.com/vikaskumarsardar/seance/actions/workflows/ci.yml)
```

## Data Models

No persisted schema changes. The only new in-memory shape is the `MessageHandler` cache entry:

```ts
interface CachedRoom {
  appType: string;
  state: unknown;
}
// Map<roomId, CachedRoom>
```

This is process memory only, never serialized, consistent with the Limitations section. An entry is created on the first dispatch or join for a room and removed when the room's presence list is empty after the grace period.

## Error Handling

| Scenario | Handling |
|---|---|
| Room not found on a cache-miss load (dispatch or join) | Send `error` to the dispatcher or joining socket only; no cache entry created; the next action or join for the room retries the load. |
| Prisma throws on a cache-miss load | Same as above. |
| Grace period expires but the room is non-empty again when the eviction task runs | The emptiness check inside the queued task fails, so the entry is kept. |
| Reducer throws | Unchanged existing behavior: error to dispatcher, no state change, nothing broadcast (classification/caching never runs for a throwing reducer). |
| `updateRoomState` throws for a Persisted_Action | Error to dispatcher only; cache entry for the room is left exactly as it was before this action (i.e., still holding the result of any prior ephemeral actions, not the failed action's result); no broadcast. |
| Remove-app: missing argument | Usage message to stderr, exit 1, zero filesystem writes. |
| Remove-app: invalid name (regex/length) | Invalid-name message to stderr, exit 1, zero filesystem writes. |
| Remove-app: `apps/<name>` missing | Unknown-app message to stderr, exit 1, zero filesystem writes. |
| Remove-app: unknown name | Covered by the CLI test: non-zero exit, no file changed. |
| Remove-app: a wiring file is missing an expected marker line | Warning to stderr naming the file; script continues removing whatever else it can find, then proceeds through the remaining steps. |

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Action classification follows the plugin's ephemeralActions list

For any plugin (with or without an `ephemeralActions` list) and for any action value — including non-objects, objects without a `type`, and objects whose `type` is not a string — the action is classified as ephemeral if and only if the plugin declares a non-empty `ephemeralActions` array containing exactly that string `type`; every other action is classified as persisted.

**Validates: Requirements 1.1, 1.2, 1.3, 1.4**

### Property 2: Room state is read from the database exactly once per room
For any room and for any sequence of one or more joins and dispatched actions (any mix of ephemeral and persisted types) sent to that room while its cache entry exists, the Prisma room-read method is called exactly one time across the whole sequence.

**Validates: Requirements 2.1, 2.2, 2.3, 11.1, 11.2**

### Property 3: A failed initial load leaves no cache entry and errors only the dispatcher

For any room whose backing-store load fails (room not found, or the read throws), dispatching an action or joining sends an error to that socket only, no other participant's socket receives any message, and the room's cache remains empty, such that a subsequent action or join for the same room still performs a load attempt.

**Validates: Requirements 2.4, 2.5, 11.4**

### Property 4: Ephemeral actions broadcast the reducer result without persisting

For any room with one or more participants and for any action whose type is in the plugin's `ephemeralActions`, after dispatch every participant currently in the room receives a `state_updated` message carrying the reducer's output, and the Prisma update method is not called.

**Validates: Requirements 3.3, 3.4**

### Property 5: Persisted actions persist the cumulative state and broadcast on success

For any room and for any sequence of zero or more ephemeral actions followed by one persisted action, the Prisma update method is called exactly once, with the full state reflecting the effects of every action in the sequence (including the preceding ephemeral ones), the call happens before any broadcast, and on success every participant receives `state_updated` with that same state.

**Validates: Requirements 3.5, 3.6, 3.7**

### Property 6: A failed persistence call errors only the dispatcher and leaves the cache unchanged

For any room and any persisted action whose Prisma update call fails, only the dispatching socket receives an error, no `state_updated` is broadcast to anyone, and the room's cached state afterward is identical to what it was immediately before the failed action (i.e., a following action still reduces from the pre-failure state).

**Validates: Requirements 3.8**

### Property 7: A new join sees the cached state after ephemeral actions
For any room and for any sequence of N ≥ 0 ephemeral actions dispatched to it, a participant who then joins causes no extra Prisma read, and the `state` in that participant's `room_joined` message equals the room's cached state (the reducer result of applying all N actions to the initial state).

**Validates: Requirements 11.1, 11.3**

### Property 8: Removing an app undoes adding it
For any syntactically valid app name that does not already exist under `apps/`, running `addApp` followed by `removeApp` with that name against a temporary repo root leaves `packages/server/src/apps.ts`, `packages/host/plugins/register.tsx`, `packages/server/package.json`, `packages/host/package.json`, `packages/server/tsconfig.json`, and the root `tsconfig.json` byte-for-byte identical to their content before `addApp` ran, and leaves no `apps/<name>` directory.

**Validates: Requirements 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.10, 8.1**

## Testing Strategy
**Unit/example tests**
- `isEphemeralAction` basic true/false examples (sanity check next to Property 1).
- Ouija plugin declares `ephemeralActions: ["move", "leave"]` and classifies `"ask"`/`"summon"` as persisted (Requirements 4.1, 4.2), in `apps/ouija/src/index.test.ts`.
- **Eviction unit test** in `packages/server/src/messageHandler.test.ts`, using fake timers: join one participant, dispatch an ephemeral action, close the socket, advance 10 s, and assert the cache entry is gone and a following join calls `getRoom` again (Requirements 12.1, 12.3, 12.4). Companion cases: a rejoin before the 10 s mark keeps the entry and makes no extra `getRoom` call (12.2), and a room with another participant still present is not evicted.
- **CLI test** in `packages/server/src/scripts.test.ts`: run `node scripts/remove-app.mjs <unknown-name>` with `SEANCE_ROOT` set to a temp copy of the wiring files, and assert a non-zero exit status and that every file equals its snapshot (Requirements 7.3, 8.2).

**Property tests** (`fast-check`, ≥ 100 runs each, tagged `Feature: template-dx, Property N: ...`)
- Property 1 in `packages/core/src/index.test.ts`, next to `isEphemeralAction`.
- Properties 2–7 in `packages/server/src/messageHandler.test.ts`.
- Property 8 (round trip) in `packages/server/src/scripts.test.ts`: seed a temp directory with copies of the wiring files and `templates/app`, generate valid app names, then call `addApp` and `removeApp` (imported from the `.mjs` files in `scripts/` by relative path, with the temp directory as root) and compare files. It never touches the real `apps/`, `packages/` or root `tsconfig.json`.

`deriveNames` and `validateAppName` get example tests in `packages/server/src/scripts.test.ts`. CI structure and YAML parsing are not tested. CI is verified by GitHub running the workflow.

**Test location summary**
| Area | File |
|---|---|
| `isEphemeralAction` + Property 1 | `packages/core/src/index.test.ts` |
| Cache load-once, cache-first join, ephemeral/persisted dispatch, failure handling (Properties 2–7) | `packages/server/src/messageHandler.test.ts` |
| Cache eviction after grace period (unit test) | `packages/server/src/messageHandler.test.ts` |
| Ouija `ephemeralActions` declaration (examples) | `apps/ouija/src/index.test.ts` (new) |
| Helper examples, add/remove round trip (Property 8), and remove-app CLI/example tests | `packages/server/src/scripts.test.ts` (new) |
