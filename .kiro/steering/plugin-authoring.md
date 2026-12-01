# Séance — Plugin Authoring Guide

A plugin is three things: a state shape, a pure reducer, and a React component. The platform handles rooms, persistence, presence, and broadcasting.

## 1. Register on the server

In `packages/server/src/main.ts`, call `registerPlugin` before `startServer()`:

```ts
import { registerPlugin } from "./pluginRegistry.js";

registerPlugin({
  appType: "my-app",          // unique string key — used in URLs and wire protocol
  initialState: { score: 0 }, // serialised to Postgres as JSON on room creation
  reducer(state, action, participant) {
    // Must be pure. participant is { participantId, displayName, joinedAt }.
    if (action.type === "add") return { score: state.score + action.amount };
    return state;             // always return state for unrecognised actions
  },
});
```

`registerPlugin` throws after `startServer()` is called, so all plugins must be registered at boot time.

## 2. Build the React component

Create `apps/web/plugins/MyAppPlugin.tsx`. The file must start with `"use client"`.

```tsx
"use client";
import { useSharedState } from "@seance/client";

type MyState  = { score: number };
type MyAction = { type: "add"; amount: number };

export function MyAppPlugin() {
  const { state, dispatch, error } = useSharedState<MyState, MyAction>();

  return (
    <div>
      <p>Score: {state?.score ?? 0}</p>
      {error && <p role="alert">{error}</p>}
      <button onClick={() => dispatch({ type: "add", amount: 1 })}>+1</button>
    </div>
  );
}
```

`useSharedState` returns the current shared state (always the server's version) and a `dispatch` function that sends a `dispatch_action` message. Never read from local component state to derive the shared value — always read from `state`.

## 3. Register the client plugin

Add one line to `apps/web/plugins/register.tsx`:

```ts
import { MyAppPlugin } from "./MyAppPlugin.js";
registerClientPlugin("my-app", MyAppPlugin as React.ComponentType<unknown>);
```

The `appType` string must match exactly what was passed to `registerPlugin` on the server.

## That's it

The landing page automatically shows a "Create room" card for `"my-app"`. The room page renders `MyAppPlugin` inside the standard layout (plugin area + presence sidebar). No changes to `packages/core`, `packages/client`, or any platform file are needed.

## Rules for reducers

- **Pure** — no I/O, no random values, no mutation of `state`.
- **Total** — always return a value for every action, including unknown ones (return `state` as the default).
- **Serialisable state** — the return value is stored as Postgres JSON; use plain objects, arrays, strings, and numbers only.
- **`participant` is informational** — it identifies who dispatched the action. Treat it as read-only context, never store the entire object in state.

## Available hooks

| Hook | Returns |
|---|---|
| `useSharedState<S, A>()` | `state: S`, `dispatch(action: A) => void`, `error: string \| null` |
| `useRoom()` | `roomId`, `appType`, `participantId`, `joined`, `joinLink`, `error`, `createRoom`, `joinRoom` |
| `usePresence()` | `presenceList: Participant[]` |

## Available UI components

`ThemeProvider`, `RoomLobby`, and `PresencePanel` are exported from `@seance/client` and can be reused or composed inside a plugin.
