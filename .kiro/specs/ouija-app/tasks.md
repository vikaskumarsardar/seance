# Implementation Plan: Ouija App Plugin

## Overview

Implement the Ouija collaborative spirit-board as a Séance plugin. The work splits into four sequential phases: shared board constants, server reducer registration, React client component, and wiring. Each phase builds directly on the previous one. No new platform packages are modified — only `packages/server/src/main.ts` and `apps/web/plugins/` are touched.

## Implementation notes (post-review changes)

Two changes were made to this plan during code review, before implementation:

1. **Package location.** The board and reducer live in a self-contained workspace package, `apps/ouija` (`@seance/ouija`), instead of `apps/web/plugins/ouija/`. The planned import from `packages/server` into `apps/web` would have failed the server's TypeScript build (file outside `rootDir`) and broken the layering rule in `structure.md`. The server imports `@seance/ouija` (framework-free) and the web app imports `@seance/ouija/client` (React).
2. **Planchette position.** The planchette is drawn at the centroid of all present hands (the same point `summon` uses), not at the last spelled letter, so the group has to cooperate to reach a target.

Also added: action validation and coordinate clamping in the reducer, word spacing for YES/NO/GOODBYE, hands kept across new questions, and 10 unit tests (`apps/ouija/src/reducer.test.ts`).

## Tasks

- [x] 1. Create `apps/web/plugins/ouija/board.ts` with `BoardTarget` interface and `BOARD_TARGETS` constant
  - Define and export the `BoardTarget` interface (`label: string`, `cx: number`, `cy: number`)
  - Define and export `BOARD_TARGETS: BoardTarget[]` with all 26 letters (A–Z), 10 digits (0–9), and three word targets (YES, NO, GOODBYE) using the normalised coordinates from the design
  - File has no imports and no runtime dependencies
  - _Requirements: 2.1, 2.2_

- [x] 2. Add ouija `registerPlugin` call to `packages/server/src/main.ts`
  - Import `BOARD_TARGETS` from `apps/web/plugins/ouija/board.js` using a relative path that resolves correctly within the monorepo
  - Define the `OuijaState` and `OuijaAction` types inline
  - Implement the pure reducer handling `ask`, `move`, `leave`, and `summon` with the euclidean proximity check (threshold 0.06) and centroid computation; include the `default: return state` branch
  - Call `registerPlugin({ appType: "ouija", initialState: { question: "", hands: {}, message: "", ended: false }, reducer })` before `startServer()`
  - _Requirements: 1.1, 1.2, 2.3, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10_

- [x] 3. Checkpoint — Confirm board.ts and server reducer compile
  - Ensure all tests pass, ask the user if questions arise.

- [x] 4. Create `apps/web/plugins/ouija/OuijaPlugin.tsx` — React component
  - [x] 4.1 Add file header, imports, type definitions, and colour palette constant
    - File starts with `"use client"`
    - Import `useSharedState`, `usePresence` from `@seance/client` and `BOARD_TARGETS`, `BoardTarget` from `./board.js`
    - Define `OuijaState`, `OuijaAction`, `HandEntry` types
    - Define `GHOST_PALETTE` constant (six colours from design)
    - Define `ghostColor(participantId, presenceList)` helper
    - Define `useThrottle` hook (`useRef` + `useCallback`, 100 ms default)
    - Define `normalise(e, svgEl)` coordinate helper
    - Define `planchetteTarget(message)` helper (longest-label-first search)
    - _Requirements: 4.3, 6.3, 8.1, 8.2, 7.1_

  - [x] 4.2 Implement `<SpiritBoard>` SVG shell with event handlers
    - SVG `viewBox="0 0 1000 600"`, fills container
    - Parchment background rectangle with aged-dark fill and subtle radial gradient
    - `onPointerMove` handler that calls `normalise`, throttle-dispatches `move` action
    - `onPointerLeave` handler that dispatches `leave` action
    - `onKeyDown` handler that dispatches `summon` on Space key (disabled when `state.ended`)
    - `tabIndex={0}` so the SVG can receive keyboard focus
    - Renders all `BOARD_TARGETS` as `<text>` or `<g>` elements using `cx * 1000` / `cy * 600` coordinates, in a serif/decorative font
    - _Requirements: 5.1, 5.2, 5.3, 8.1, 8.2, 8.3, 9.2, 9.3_

  - [x] 4.3 Implement `<GhostCursor>`, `<Planchette>`, and `<EndedOverlay>` sub-components
    - `<GhostCursor cx cy name color />`: `<circle r="8">` + `<text>` name label 14px above; uses SVG coordinates (cx * 1000, cy * 600)
    - `<Planchette cx cy />`: `<ellipse>` with semi-transparent fill; CSS `transition: "0.4s ease"` on position changes; rendered at board centre when message is empty
    - `<EndedOverlay />`: full-board semi-transparent overlay with "The spirit has left" in a large creepy font, visible only when `state.ended === true`
    - _Requirements: 5.4, 6.1, 6.2, 6.3, 6.4, 7.1, 7.2, 7.3_

  - [x] 4.4 Implement `<QuestionForm>` and `<MessageDisplay>` sub-components, and assemble `OuijaBoardPlugin`
    - `<QuestionForm>`: controlled `<input>` + submit button; dispatches `ask` with trimmed value on Enter or button click; submit disabled when input is empty after trim; displays `state.question` as the active question
    - `<MessageDisplay>`: renders `state.message` in large creepy font; shows `"…"` placeholder when empty; remains visible beneath `<EndedOverlay>` when ended
    - `<Summon>` button: calls `dispatch({ type: "summon" })`; disabled when `state.ended`
    - `OuijaBoardPlugin`: composes `<SpiritBoard>`, `<QuestionForm>`, `<MessageDisplay>`, `<EndedOverlay>`, and surfaces `useSharedState().error` in an accessible error banner
    - _Requirements: 9.1, 9.3, 10.1, 10.2, 10.3, 10.4, 11.1, 11.2, 11.3, 12.2_

- [x] 5. Create `apps/web/plugins/ouija/index.ts` re-export
  - Single line: `export { OuijaBoardPlugin } from "./OuijaPlugin.js";`
  - _Requirements: 4.1_

- [x] 6. Register the client plugin in `apps/web/plugins/register.tsx`
  - Add `import { OuijaBoardPlugin } from './ouija/index.js';`
  - Add `registerClientPlugin('ouija', OuijaBoardPlugin as React.ComponentType<unknown>);`
  - File must retain its `"use client"` directive at the top
  - _Requirements: 4.1, 4.2_

- [x] 7. Final checkpoint — Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- The `board.ts` file is imported by both the server (Node ESM) and the client (browser bundle); keep it free of runtime dependencies.
- The server reducer import path from `main.ts` crosses the `packages/server` → `apps/web` boundary; use a relative path like `../../apps/web/plugins/ouija/board.js` and confirm it resolves in the monorepo tsconfig setup.
- All `.ts`/`.tsx` cross-file imports use `.js` extensions per the ESM convention in this repo.
- Ghost cursor colours use the participant's index in the presence list (from `usePresence()`), not the `participantId` string, so colours stay stable while participants are connected.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2"] },
    { "id": 2, "tasks": ["3"] },
    { "id": 3, "tasks": ["4.1"] },
    { "id": 4, "tasks": ["4.2"] },
    { "id": 5, "tasks": ["4.3"] },
    { "id": 6, "tasks": ["4.4", "5"] },
    { "id": 7, "tasks": ["6"] },
    { "id": 8, "tasks": ["7"] }
  ]
}
```
