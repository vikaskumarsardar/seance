# 👻 Séance

**A starter template for real-time multiplayer web apps.** Rooms, invite links, live presence and server-authoritative shared state are already built. You write only your app's **rules** (a pure reducer) and its **screen** (a React component).

Built for **Kiroween 2026**, Skeleton Crew category, with [Kiro](https://kiro.dev). Two very different apps prove the skeleton:

| App | What it is | Folder |
|---|---|---|
| 🔮 **Ouija** | A party game. Everyone's cursor is a ghost hand, and the planchette sits in the middle of all hands, so the group has to steer together to spell the spirit's answer. | [`apps/ouija`](apps/ouija) |
| 🎃 **Haunted Retro** | A team tool. Write retro cards in secret, reveal them together, vote with candles, discuss the top items and export a summary. | [`apps/haunted-retro`](apps/haunted-retro) |

**Try them live** (one app per deployment, as the template intends):
- 🔮 **Ouija:** https://seance-mu.vercel.app
- 🎃 **Haunted Retro:** https://seance-zed3.vercel.app

> The game servers run on Render's free tier and sleep when idle, so the **first "Create room" can take 30–60 seconds** while the server wakes up. After that everything is instant. Open the invite link in a second window (or send it to a friend) to see the real-time sync.

Each app is about 500–600 lines, mostly its UI and styling, and contains **no networking, persistence or presence code**. Adding an app to the skeleton is one generated folder plus one registry entry on the server and one in the site.

## Use this template

Requirements: Node 20+, pnpm 9+, Docker.

```bash
git clone <this repo> my-game && cd my-game
pnpm install
docker compose up -d                                  # Postgres 16 on localhost:5433
cp packages/server/.env.example packages/server/.env
cp packages/host/.env.example packages/host/.env.local
pnpm db:migrate

pnpm new-app haunted-chess "Haunted Chess"            # scaffold your app
pnpm install
SEANCE_APPS=haunted-chess pnpm dev                    # run just your app
```

Open http://localhost:3000, click **Create room**, and open the invite link in a second window. Then make it yours:

| File | What you change |
|---|---|
| `apps/haunted-chess/src/reducer.ts` | State, actions and rules. Runs on the server for every action. |
| `apps/haunted-chess/src/client/App.tsx` | The screen. Read `state`, call `dispatch(action)`. |
| `apps/haunted-chess/src/index.ts` | Title, emoji and tagline. |

Delete `apps/ouija` and `apps/haunted-retro` (and their lines in `packages/server/src/apps.ts` and `packages/host/plugins/register.tsx`) if you don't want the demos.

### Try the demo apps

```bash
pnpm dev                       # every app, as a gallery
SEANCE_APPS=ouija pnpm dev     # just Ouija
```

## What the skeleton gives every app

| | |
|---|---|
| **Rooms** | "Create room" gives a `/room/<id>` link. Joining needs a display name only, no accounts. |
| **Presence** | A live "who's here" list. A 10-second grace period means a refresh doesn't drop you, and you rejoin automatically. |
| **Shared state** | Clients send actions; the server runs the app's reducer, saves the result to Postgres, then broadcasts it. Rooms survive refreshes and restarts. |
| **Safety** | Clients can't send state, only actions. Actions in a room run one at a time. A socket can only act in the room it joined. Messages over 64 KB and malformed JSON are rejected. |
| **One app per deployment** | `SEANCE_APPS` picks which installed apps a server and site run. With one app, the site opens straight on that app's front page. |
| **Halloween UI kit** | `ThemeProvider`, `RoomLobby`, `PresencePanel` and CSS variables in a dark purple and green theme. |

## How it fits together

```
packages/            THE SKELETON — reusable, apps never modify it
  core/              types + wire protocol (ClientMessage / ServerMessage, PluginDefinition, AppMeta)
  server/            Node + ws + Prisma: rooms, presence, per-room action queue; src/apps.ts lists apps
  client/            React: SeanceProvider, useRoom / usePresence / useSharedState, UI kit
  host/              Next.js 14 site: landing page + /room/[id], loads the enabled apps
apps/                APPS BUILT ON IT — one self-contained package each
  ouija/
  haunted-retro/
templates/app/       what `pnpm new-app` copies
```

One server hosts every enabled app. Each room remembers its app type, so an action in a room is routed to that app's reducer:

```
browser ──dispatch(action)──► server: room → appType → app.reducer(state, action, participant)
                                      → save to Postgres → broadcast state to everyone in the room
```

## Deploy (one app per deployment)

The repo ships ready-to-use configs: a root `Dockerfile` (with `render.yaml` for Render or `railway.json` for Railway) for the servers and `packages/host/vercel.json` for the site. Any Postgres works, e.g. Neon's free tier.

| Part | Where | Settings |
|---|---|---|
| Server | Render (`render.yaml` blueprint) or Railway, from this repo (root `Dockerfile`; runs migrations on start; health check `/health`) | `DATABASE_URL`, `SEANCE_APPS=ouija` |
| Site | Vercel project from this repo, **Root Directory `packages/host`** | `NEXT_PUBLIC_WS_URL` = `wss://<server domain>`, `SEANCE_APPS=ouija` |

Repeat with `SEANCE_APPS=haunted-retro` for the second app: a second Railway service (it can share the same Postgres) and a second Vercel project.

## Scripts

| Command | What it does |
|---|---|
| `pnpm dev` | Builds the shared packages, then runs every watcher, the server and the site |
| `pnpm new-app <name> "Title"` | Scaffolds `apps/<name>` from the template and wires it in |
| `pnpm test` | Unit tests (Vitest): protocol, presence, queue, app selection, and each app's reducer |
| `pnpm build` | Production build of every package |
| `pnpm build:server` / `pnpm build:host` | Build just what the server or the site needs (used by Docker / Vercel) |
| `pnpm db:migrate` | Applies Prisma migrations locally |

## Built with Kiro

Everything Kiro produced is in [`.kiro/`](.kiro):

- **Specs** ([`.kiro/specs/`](.kiro/specs)): requirements → design → tasks for the skeleton, Ouija and Haunted Retro. The skeleton's requirements were revised after review to fix a refresh-identity bug before any code existed. Each app's `tasks.md` records what changed between Kiro's plan and the final code, and why.
- **Steering** ([`.kiro/steering/`](.kiro/steering)): product, tech, structure and an app-authoring guide. Kiro loaded these automatically when it planned the apps.
- **Hooks** ([`.kiro/hooks/`](.kiro/hooks)): runs the server test suite whenever a server source file is saved.

## License

[MIT](LICENSE)
