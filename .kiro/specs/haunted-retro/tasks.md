# Implementation Plan: Haunted Retro

## Overview

Build the `haunted-retro` Séance plugin: scaffold the package, implement the pure reducer with all guards, wire up the server registration, build the React UI, and register the client plugin.

## Implementation notes (post-review changes)

Built by hand on branch `retro-manual` after the Kiro credits ran out. Changes from this plan, made during review:

1. **Pure reducer.** Card ids are deterministic (`${authorId}:${n}` from a per-author counter in state) instead of `crypto.randomUUID()` inside the reducer, which broke the "pure reducer" steering rule and this spec's own Property 12.
2. **No single facilitator.** Anyone can change phase, so the retro can't get stuck if the first participant leaves.
3. **Themed flow, as originally requested.** Columns are 🍬 Treats / 💀 Tricks / 🧪 Potions, and the phases are write → reveal → vote → discuss. Other people's cards show as ghosts until the reveal, each participant gets 3 votes ("candles"), and discuss sorts by votes with a Markdown summary export.
4. Package name `@seance/haunted-retro` and layout `apps/haunted-retro` are kept from this plan. 6 reducer unit tests are in `src/reducer.test.ts`.

## Tasks

- [x] 1. Scaffold `apps/haunted-retro` package
  - Create `apps/haunted-retro/package.json` with `name: "@seance/haunted-retro"`, `"type": "module"`, exports mapping `"."` to `"./dist/index.js"` and `"./client"` to `"./dist/client/index.js"`, `@seance/core` and `@seance/client` as dependencies, `react` as a peer dependency.
  - Create `apps/haunted-retro/tsconfig.json` extending the workspace root tsconfig, `outDir: "./dist"`, `rootDir: "./src"`, `composite: true`.
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5_

- [x] 2. Implement types and reducer
  - [x] 2.1 Create `apps/haunted-retro/src/reducer.ts` with `ColumnId`, `COLUMN_IDS`, `COLUMN_LABELS`, `RetroCard`, `RetroState`, `RetroAction`, `initialRetroState`, and `retroReducer`.
    - Implement all five action branches (`add_card`, `edit_card`, `delete_card`, `vote_card`, `set_phase`) with the guard chains from the design.
    - Apply facilitator assignment (`facilitatorId === null` → set to current participant) at the top of every branch before the action's own logic.
    - Generate card IDs with `crypto.randomUUID()`.
    - Always return `state` (same reference) for unrecognised action types.
    - _Requirements: 2.2, 3.1–3.6, 4.1–4.4, 5.1–5.4, 6.1–6.3_
  - [x] 2.2 Create `apps/haunted-retro/src/index.ts` exporting `retroPlugin: PluginDefinition` (`appType: "haunted-retro"`, `initialState: initialRetroState`, `reducer`) and re-exporting everything from `./reducer.js`.
    - _Requirements: 1.2, 2.1_

- [x] 3. Register on the server
  - In `packages/server/src/main.ts`, add `import { retroPlugin } from "@seance/haunted-retro";` and call `registerPlugin(retroPlugin)` before `startServer()`.
  - _Requirements: 2.1, 2.2_

- [x] 4. Build the React plugin component
  - [x] 4.1 Create `apps/haunted-retro/src/client/HauntedRetroPlugin.tsx` (`"use client"` directive required).
    - Call `useSharedState<RetroState, RetroAction>()` and `useRoom()`.
    - Render all four columns (`COLUMN_IDS` order) in a grid, with column headers from `COLUMN_LABELS`.
    - During `writing` phase: show an add-card textarea + submit button per column; show edit and delete controls only on cards where `card.authorId === participantId`.
    - During `voting` phase: show a vote button and vote count on each card; disable the vote button when `card.voters.includes(participantId ?? "")`.
    - Show the phase-toggle (`set_phase`) button only when `state.facilitatorId === participantId`.
    - Display `error` from `useSharedState` when present.
    - Use Séance Halloween palette for inline styles (`#1a0a2e` background, `#39ff14` accent, `#2d1b4e` card surface).
    - _Requirements: 7.2, 7.3, 8.1, 8.2, 9.1–9.5_
  - [x] 4.2 Create `apps/haunted-retro/src/client/index.ts` exporting `HauntedRetroPlugin`.
    - _Requirements: 1.3_

- [x] 5. Register the client plugin
  - In `apps/web/plugins/register.tsx`, add `import { HauntedRetroPlugin } from "@seance/haunted-retro/client";` and `registerClientPlugin("haunted-retro", HauntedRetroPlugin as React.ComponentType<unknown>);`.
  - _Requirements: 7.1_

- [x] 6. Checkpoint — Ensure all tests pass, ask the user if questions arise.

## Notes

- No optional test tasks per the user's request; keep implementation minimal.
- All imports crossing package boundaries use package names (`@seance/core`, `@seance/client`, `@seance/haunted-retro`), never relative paths.
- Every `.ts`/`.tsx` file that imports sibling files must use `.js` extensions on the import path.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2.1"] },
    { "id": 2, "tasks": ["2.2"] },
    { "id": 3, "tasks": ["3", "4.1"] },
    { "id": 4, "tasks": ["4.2"] },
    { "id": 5, "tasks": ["5"] },
    { "id": 6, "tasks": ["6"] }
  ]
}
```
