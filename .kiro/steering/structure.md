# Séance — Project Structure

## Layout

```
seance/
├── packages/            THE SKELETON (reusable; apps never modify it)
│   ├── core/            @seance/core    shared types, wire protocol, AppMeta, parseEnabledApps
│   ├── server/          @seance/server  WS server, rooms, presence, action queue, Postgres; src/apps.ts lists installed apps
│   ├── client/          @seance/client  React provider, hooks, UI kit, client plugin registry
│   └── host/            @seance/host    Next.js 14 site: landing page (gallery or single app) + /room/[id]
├── apps/                APPS BUILT ON THE SKELETON (one folder each)
│   ├── ouija/           @seance/ouija          cooperative spirit board
│   └── haunted-retro/   @seance/haunted-retro  team retrospective board
├── templates/app/       starting point copied by `pnpm new-app`
└── scripts/new-app.mjs  the generator
```

**Dependency flow:** `core` → `client`, `server` → apps → `server` (composition) and `host` (composition). Apps depend only on `@seance/core` and `@seance/client`.

## Anatomy of an app (`apps/<name>`)

| File | Role |
|---|---|
| `src/reducer.ts` | State type, action type, pure reducer. Runs on the server. |
| `src/index.ts` | Framework-free entry: `<camel>Meta` (title, emoji, tagline) and `<camel>Plugin` (PluginDefinition). Safe to import on the server. |
| `src/client/App.tsx` (or named component) | `"use client"` React screen using `useSharedState` / `usePresence` / `useRoom`. |
| `src/client/index.ts` | Exports the component; imported as `@seance/<name>/client`. |
| `src/reducer.test.ts` | Vitest tests for the reducer. |

## Where new things go

- **New app:** `pnpm new-app <name> "Title"`. It copies `templates/app`, adds the app to `packages/server/src/apps.ts` and `packages/host/plugins/register.tsx` at the `// @seance:` markers, and adds the workspace dependencies. Never register apps anywhere else.
- **Choose which apps a deployment runs:** the `SEANCE_APPS` env var (server and host). One app per deployment is the normal setup.
- **New shared type or wire message:** `packages/core/src/index.ts` only.
- **New platform UI component:** `packages/client/src/`, exported from its `index.ts`.
- **New page or route:** `packages/host/app/`.
