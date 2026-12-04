# 👻 Séance

[![CI](https://github.com/vikaskumarsardar/seance/actions/workflows/ci.yml/badge.svg)](https://github.com/vikaskumarsardar/seance/actions/workflows/ci.yml)

**A starter template for real-time multiplayer web apps.** Rooms, invite links, live presence and server-authoritative shared state are already built. You write only your app's **rules** (a pure reducer) and its **screen** (a React component).

Built for **Kiroween 2026**, Skeleton Crew category, with [Kiro](https://kiro.dev). Two very different apps prove the skeleton:

| App | What it is | Folder |
|---|---|---|
| 🔮 **Ouija** | A party game. Everyone's cursor is a ghost hand, and the planchette sits in the middle of all hands, so the group has to steer together to spell the spirit's answer. | [`apps/ouija`](apps/ouija) |
| 🎃 **Haunted Retro** | A team tool. Write retro cards in secret, reveal them together, vote with candles, discuss the top items and export a summary. | [`apps/haunted-retro`](apps/haunted-retro) |

🎬 **Demo video (2½ min):** https://www.youtube.com/watch?v=iDlwXGMAAGk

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

Don't want the demos? `pnpm remove-app ouija` and `pnpm remove-app haunted-retro` remove them and all their wiring (see [Start your own app](#start-your-own-app)).

### Try the demo apps

```bash
pnpm dev                       # every app, as a gallery
SEANCE_APPS=ouija pnpm dev     # just Ouija
```

## Start your own app

1. Click **Use this template** on GitHub to create your own repository, then clone it.
2. Remove the example apps: `pnpm remove-app ouija` and `pnpm remove-app haunted-retro`.
3. Scaffold your app: `pnpm new-app haunted-chess "Haunted Chess"`. This copies `templates/app` to `apps/haunted-chess` and wires it into the server and the site. Run `pnpm install` afterwards so the workspace links the new package.
4. Start it: `pnpm dev`.

Optional:

- Choose which apps run with `SEANCE_APPS` (server and site), for example `SEANCE_APPS=haunted-chess pnpm dev`. Leave it unset to run every installed app.
- Mark high-frequency actions as ephemeral with `ephemeralActions` in your plugin. Ephemeral actions run through your reducer and are broadcast to the room, but are not written to Postgres. The state is saved with the next persisted action.

   ```ts
   export const hauntedChessPlugin: PluginDefinition<State, Action> = {
     appType: "haunted-chess",
     initialState,
     reducer,
     ephemeralActions: ["pointer-move"], // action `type` values; Ouija uses ["move"]
   };
   ```

- Discard the app with `pnpm remove-app haunted-chess`. It deletes `apps/haunted-chess` and removes the lines, dependencies and tsconfig references that `new-app` added. Run `pnpm install` afterwards to update the lockfile.

## Limitations

- Room state is cached in the memory of a single server process.
- Ephemeral changes are not saved to Postgres until the next persisted action in that room.
- They are lost if the server restarts, or when the room's cache entry is evicted (10 seconds after the last participant leaves).
- Run one server instance per app. Several instances serving the **same** app against one database would each keep their own cache and presence. Different apps can share a database (the live demos do), because each room belongs to one app.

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
- **Hooks** ([`.kiro/hooks/`](.kiro/hooks)): whenever Kiro saves a server source file, the server test suite runs automatically; the result is written to `.kiro/hooks/last-test-run.log` (gitignored).

## License

[MIT](LICENSE)
