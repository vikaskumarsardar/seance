# 👻 Séance

**A skeleton for real-time multiplayer web apps.** Rooms, invite links, live presence and server-authoritative shared state are already wired up. An app only supplies a state type, a reducer and a React component.

Built for the **Kiroween 2026** hackathon (Skeleton Crew category) with [Kiro](https://kiro.dev).

```
create room ──► share link ──► friends join by name ──► everyone sees the same state, live
```

## What the skeleton gives you

| | |
|---|---|
| **Rooms** | Create a room and get a shareable `/room/<id>` link. Joining needs a display name only, no accounts. |
| **Presence** | A live "who's here" list. A 10-second grace period means a page refresh doesn't drop you. |
| **Shared state** | Any client dispatches actions, the server runs your reducer and every client re-renders. State is saved in Postgres, so rooms survive refreshes and restarts. |
| **Plugin model** | An app plugs in with `registerPlugin` (server) and `registerClientPlugin` (browser). The core packages are never edited. |
| **Halloween UI kit** | `ThemeProvider`, `RoomLobby` and `PresencePanel` in a dark purple and green theme. |

## Quick start

Requirements: Node 20+, pnpm 9+, Docker.

```bash
pnpm install
docker compose up -d                                   # Postgres 16 on localhost:5433
cp packages/server/.env.example packages/server/.env
cp apps/web/.env.example apps/web/.env.local
pnpm db:migrate                                        # create the Room table
pnpm dev                                               # server :3001 + web :3000
```

Open http://localhost:3000, create a **counter** room and open the invite link in a second window.

## Build your own app on it

**1. Server: define the state and the rules** (`packages/server/src/main.ts`)

```ts
registerPlugin({
  appType: "counter",
  initialState: { count: 0 },
  reducer(state, action, participant) {
    if (action.type === "inc") return { count: state.count + 1 };
    return state;
  },
});
```

**2. Browser: draw it** (`apps/web/plugins/`)

```tsx
"use client";
function Counter() {
  const { state, dispatch } = useSharedState<{ count: number }, { type: "inc" }>();
  return <button onClick={() => dispatch({ type: "inc" })}>{state.count}</button>;
}
registerClientPlugin("counter", Counter);
```

Your app now appears on the landing page with its own rooms, presence and persistence.

## Architecture

```
apps/web          Next.js 14 host: landing page + /room/[id]
packages/client   React: SeanceProvider, useRoom / usePresence / useSharedState, UI kit
packages/core     Shared types + wire protocol (ClientMessage / ServerMessage, parseClientMessage)
packages/server   Node + ws + Prisma: rooms, presence, per-room action queue, plugin registry
```

- **Server-authoritative.** Clients send actions, never state. Each room processes actions one at a time through a queue, so concurrent clicks can't conflict.
- **Persist, then broadcast.** New state is written to Postgres before anyone sees it. If the write fails, nothing is broadcast.
- **Safety.** Messages over 64 KB are rejected, malformed JSON gets an error instead of crashing the server, and a socket can only dispatch into the room it joined.

## Scripts

| Command | What it does |
|---|---|
| `pnpm dev` | Builds the shared packages, then runs core and client watchers, the server and Next.js together |
| `pnpm test` | Runs the unit tests (Vitest) |
| `pnpm build` | Production build of every package |
| `pnpm db:migrate` | Applies Prisma migrations locally |

## Configuration

| Variable | Where | Default |
|---|---|---|
| `DATABASE_URL` | server | `postgresql://seance:seance@localhost:5433/seance` |
| `PORT` | server | `3001` |
| `PUBLIC_ORIGIN` | server, used to build invite links | `http://localhost:3000` |
| `NEXT_PUBLIC_WS_URL` | web | `ws://localhost:3001` |

## Built with Kiro

The skeleton was built spec-first in Kiro. See [`.kiro/specs/seance-skeleton/`](.kiro/specs/seance-skeleton/):

- `requirements.md`: 12 requirements in EARS format, revised after review to fix a refresh-identity bug before any code existed.
- `design.md`: architecture, protocol, data model and 10 correctness properties.
- `tasks.md`: an ordered implementation plan, each task linked to its requirements.

## License

[MIT](LICENSE)
