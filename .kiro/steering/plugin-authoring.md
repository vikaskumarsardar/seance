# Séance — Building an App

An app is three things: a state shape, a pure reducer, and a React screen. The skeleton handles rooms, invite links, presence, persistence and broadcasting.

## 1. Generate it

```bash
pnpm new-app haunted-chess "Haunted Chess"
pnpm install
SEANCE_APPS=haunted-chess pnpm dev     # or plain `pnpm dev` for every app
```

This creates `apps/haunted-chess/` from `templates/app` and wires it into the server and host. Do not register apps by hand.

## 2. Write the rules — `src/reducer.ts`

```ts
export function reducer(state: State, action: unknown, participant: Participant): State {
  if (typeof action !== "object" || action === null) return state;
  const a = action as Record<string, unknown>;
  switch (a.type) {
    case "move":
      if (typeof a.x !== "number") return state;   // validate every field
      return { ...state, last: participant.displayName };
    default:
      return state;                                  // unknown actions change nothing
  }
}
```

Rules for reducers:
- **Pure.** No I/O, no `Math.random()`, no `Date.now()`, no `crypto.randomUUID()`. Derive ids from state (e.g. `${participantId}:${counter}`).
- **Validate.** Actions arrive from the network as `unknown`. Return `state` unchanged for anything malformed or not allowed right now.
- **Serialisable state.** Plain objects, arrays, strings, numbers, booleans. It is stored in Postgres as JSON.
- **`participant` is trusted** (set by the server): use `participant.participantId` for ownership checks.

## 3. Draw the screen — `src/client/App.tsx`

```tsx
"use client";
import { useSharedState, usePresence, useRoom } from "@seance/client";

export function HauntedChess() {
  const { state, dispatch, error } = useSharedState<State, Action>();
  const { presenceList } = usePresence();   // who is in the room
  const { participantId } = useRoom();       // which participant I am
  return <button onClick={() => dispatch({ type: "move", x: 1 })}>{state?.last}</button>;
}
```

Never hold the shared value in local component state; always render from `state`. Local state is fine for drafts and UI-only things (input text, hover).

## 4. Describe it — `src/index.ts`

Set `title`, `emoji` and `tagline` in `<camel>Meta`. The host uses them for the gallery card, the single-app front page and the room header.

## Available from the skeleton

| From | Use |
|---|---|
| `@seance/core` | `Participant`, `PluginDefinition`, `AppMeta` types |
| `@seance/client` hooks | `useSharedState<S, A>()`, `usePresence()`, `useRoom()` |
| `@seance/client` UI | `ThemeProvider`, `RoomLobby`, `PresencePanel`, CSS variables (`--accent-purple`, `--accent-green`, `--bg-elevated`, `--border`, `--font-mono`, `--radius`) |

Reference apps: `apps/ouija` (pointer-driven game, shared geometry) and `apps/haunted-retro` (phased workflow, voting, ownership).
