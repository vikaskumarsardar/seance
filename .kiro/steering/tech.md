# Séance — Tech Stack & Conventions

## Stack

| Layer | Technology |
|---|---|
| Monorepo | pnpm 9 workspaces (`packages/*`, `apps/*`), `concurrently` for multi-process dev |
| Language | TypeScript 5.3 throughout |
| Module format | ESM everywhere — all packages set `"type": "module"` |
| Frontend | Next.js 14, React 18 |
| Server | Node.js 20, `ws` WebSocket library (no HTTP framework) |
| Database | PostgreSQL 16 (Docker on port 5433), Prisma 5 ORM |
| Testing | Vitest, `fast-check` for property tests |

## Key scripts

```bash
pnpm dev          # builds core + client first, then runs all four watchers
pnpm build        # production: core → server → client → web (in order)
pnpm test         # vitest across all packages
pnpm db:migrate   # applies Prisma migrations
pnpm new-app <name> "Title"   # scaffold a new app from templates/app
```

## Environment variables

| Variable | Package | Default |
|---|---|---|
| `DATABASE_URL` | server | `postgresql://seance:seance@localhost:5433/seance` |
| `PORT` | server | `3001` |
| `PUBLIC_ORIGIN` | server (optional) | unset → relative invite links |
| `NEXT_PUBLIC_WS_URL` | host | `ws://localhost:3001` |
| `SEANCE_APPS` | server + host | unset = every installed app; `ouija` = one-app deployment |

## Coding conventions

**ESM `.js` imports** — TypeScript source files import each other with `.js` extensions (e.g. `import { foo } from "./bar.js"`). This is required for Node ESM and must be followed in every package.

**`"use client"` directive** — Every file in `packages/client/src/`, `packages/host/plugins/` and `apps/*/src/client/` that uses React hooks or browser APIs must start with `"use client"`. This propagates to consumers in Next.js.

**Server-authoritative reducers** — Clients never send state. They send actions. The server loads current state from DB, calls the plugin's pure reducer, persists the new state, then broadcasts `state_updated`. Reducers must be pure functions with no side effects.

**No client-sent state** — `dispatch_action` carries only an `action: unknown` payload. Clients have no way to overwrite shared state directly.

**Per-room serial queue** — Actions for the same room are chained through `RoomActionQueue` (promise chaining per `roomId`). Do not introduce concurrency within a room.

**Persist before broadcast** — `updateRoomState` must succeed before `state_updated` is broadcast. If the DB write fails, send an error only to the dispatcher; do not broadcast.

**Plugin registration is boot-time only** — apps are listed in `packages/server/src/apps.ts` (added by `pnpm new-app`) and registered before `startServer()`; `SEANCE_APPS` selects which ones run. After start the registry is locked.

**Cross-package imports** — Always use package names (`@seance/core`, `@seance/client`), never relative paths that cross package boundaries.
