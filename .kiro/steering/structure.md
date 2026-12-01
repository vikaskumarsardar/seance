# Séance — Project Structure

## Package layout

```
seance/
├── packages/
│   ├── core/     @seance/core    — shared types + wire protocol (no deps)
│   ├── client/   @seance/client  — React provider, hooks, UI kit, client plugin registry
│   └── server/   @seance/server  — WS server, DB, presence, action queue, server plugin registry
└── apps/
    └── web/      @seance/web     — Next.js 14 host (landing page + /room/[id])
```

**Dependency flow:** `core` → `client` and `server` → `web`. Lower layers never import from higher ones.

## Key files

| File | Role |
|---|---|
| `packages/core/src/index.ts` | `PluginDefinition`, `ClientMessage`, `ServerMessage`, `Participant`, `parseClientMessage` |
| `packages/server/src/main.ts` | Boot entry point — call `registerPlugin` here before `startServer()` |
| `packages/server/src/pluginRegistry.ts` | Server registry: `registerPlugin`, `getPlugin`, `lockRegistry` |
| `packages/server/src/messageHandler.ts` | Routes WS frames: create/join room, dispatch action, reducer execution |
| `packages/server/src/roomActionQueue.ts` | Per-room serial async queue |
| `packages/client/src/clientPluginRegistry.ts` | Client registry: `registerClientPlugin`, `getClientPlugin` |
| `packages/client/src/hooks.ts` | `useRoom`, `usePresence`, `useSharedState` |
| `apps/web/plugins/register.tsx` | Side-effect module that calls `registerClientPlugin` for every plugin |
| `apps/web/plugins/CounterPlugin.tsx` | Reference plugin implementation |

## Where new things go

**New app/plugin:** add a server `registerPlugin` call in `packages/server/src/main.ts`, create a React component under `apps/web/plugins/`, and register it in `apps/web/plugins/register.tsx`. Nothing else changes.

**New shared type or wire message:** edit `packages/core/src/index.ts` only. Rebuild core before client and server.

**New UI component for the platform (not a plugin):** add to `packages/client/src/` and export from `packages/client/src/index.ts`.

**New Next.js page or route:** add under `apps/web/app/`.

**Second frontend app:** create a new directory under `apps/` and add it to `pnpm-workspace.yaml`. It can import `@seance/core` and `@seance/client` directly.
