# Design Document

## Overview

The Ouija App is a Séance plugin with `appType: "ouija"`. It follows the platform's plugin authoring pattern exactly: a server-side `registerPlugin` call supplies the initial state and a pure reducer; a client-side React component renders the board and dispatches actions. No changes to `packages/core`, `packages/client`, or `packages/server` platform code are needed.

The board coordinates use a normalised [0, 1] × [0, 1] space. The single source of truth for all target positions is `apps/web/plugins/ouija/board.ts`, imported by both the server reducer and the client SVG renderer.

---

## Architecture

```
packages/server/src/main.ts
  └── registerPlugin("ouija", { initialState, reducer })
        └── reducer imports BOARD_TARGETS from apps/web/plugins/ouija/board.ts

apps/web/plugins/register.tsx
  └── registerClientPlugin("ouija", OuijaBoardPlugin)

apps/web/plugins/ouija/
  ├── board.ts            — BOARD_TARGETS constant (imported by server + client)
  ├── OuijaPlugin.tsx     — React component ("use client")
  └── index.ts            — re-export
```

**Data flow:**
1. Player's pointer moves → `move` action dispatched → server updates `hands[participantId]` → `state_updated` broadcast → all clients re-render ghost cursors.
2. Player clicks Summon → `summon` action dispatched → server computes centroid of `hands`, finds nearest target within 0.06 → appends label to `message` (and sets `ended=true` if GOODBYE) → `state_updated` broadcast → planchette animates.
3. Host types question + Enter → `ask` action → server resets `message`, `hands`, `ended` → board clears.
4. On reconnect, `room_joined` carries full `OuijaState` → client renders immediately.

---

## State Shape

```typescript
// Shared state — stored as Postgres JSON via Séance platform
interface OuijaState {
  question: string;           // current question posed to the board
  hands: Record<string, {     // keyed by participantId
    x: number;                // normalised [0, 1]
    y: number;                // normalised [0, 1]
    name: string;             // participant.displayName snapshot
  }>;
  message: string;            // cumulative spirit response (labels concatenated)
  ended: boolean;             // true once GOODBYE is resolved
}

const initialState: OuijaState = {
  question: "",
  hands: {},
  message: "",
  ended: false,
};
```

---

## Action Shape

```typescript
type OuijaAction =
  | { type: "ask";   text: string }   // pose a question; resets board
  | { type: "move";  x: number; y: number } // update this participant's hand
  | { type: "summon" }                // attempt to resolve planchette
  | { type: "leave" }                 // remove this participant's hand
```

---

## Board Target Module — `board.ts`

```typescript
export interface BoardTarget {
  label: string;   // "A"–"Z", "0"–"9", "YES", "NO", "GOODBYE"
  cx: number;      // normalised centre x ∈ [0, 1]
  cy: number;      // normalised centre y ∈ [0, 1]
}

export const BOARD_TARGETS: BoardTarget[] = [
  // A–M: upper arc (y ≈ 0.22–0.28, x spread left-to-right)
  { label: "A",       cx: 0.08, cy: 0.26 },
  { label: "B",       cx: 0.14, cy: 0.22 },
  { label: "C",       cx: 0.20, cy: 0.19 },
  { label: "D",       cx: 0.26, cy: 0.17 },
  { label: "E",       cx: 0.32, cy: 0.16 },
  { label: "F",       cx: 0.38, cy: 0.15 },
  { label: "G",       cx: 0.44, cy: 0.15 },
  { label: "H",       cx: 0.50, cy: 0.15 },
  { label: "I",       cx: 0.56, cy: 0.15 },
  { label: "J",       cx: 0.62, cy: 0.15 },
  { label: "K",       cx: 0.68, cy: 0.16 },
  { label: "L",       cx: 0.74, cy: 0.17 },
  { label: "M",       cx: 0.80, cy: 0.19 },
  // N–Z: lower arc (y ≈ 0.32–0.42)
  { label: "N",       cx: 0.14, cy: 0.38 },
  { label: "O",       cx: 0.20, cy: 0.34 },
  { label: "P",       cx: 0.26, cy: 0.31 },
  { label: "Q",       cx: 0.32, cy: 0.30 },
  { label: "R",       cx: 0.38, cy: 0.29 },
  { label: "S",       cx: 0.44, cy: 0.29 },
  { label: "T",       cx: 0.50, cy: 0.29 },
  { label: "U",       cx: 0.56, cy: 0.29 },
  { label: "V",       cx: 0.62, cy: 0.30 },
  { label: "W",       cx: 0.68, cy: 0.31 },
  { label: "X",       cx: 0.74, cy: 0.34 },
  { label: "Y",       cx: 0.80, cy: 0.37 },
  { label: "Z",       cx: 0.86, cy: 0.40 },
  // 0–9: horizontal row (y ≈ 0.54)
  { label: "1",       cx: 0.14, cy: 0.54 },
  { label: "2",       cx: 0.22, cy: 0.54 },
  { label: "3",       cx: 0.30, cy: 0.54 },
  { label: "4",       cx: 0.38, cy: 0.54 },
  { label: "5",       cx: 0.46, cy: 0.54 },
  { label: "6",       cx: 0.54, cy: 0.54 },
  { label: "7",       cx: 0.62, cy: 0.54 },
  { label: "8",       cx: 0.70, cy: 0.54 },
  { label: "9",       cx: 0.78, cy: 0.54 },
  { label: "0",       cx: 0.86, cy: 0.54 },
  // Words: lower portion (y ≈ 0.70–0.80)
  { label: "YES",     cx: 0.25, cy: 0.74 },
  { label: "NO",      cx: 0.50, cy: 0.74 },
  { label: "GOODBYE", cx: 0.75, cy: 0.74 },
];
```

---

## Server Reducer

```typescript
import { BOARD_TARGETS } from "../../apps/web/plugins/ouija/board.js";
// (import path resolved correctly within monorepo; actual path may use
//  a relative path or workspace alias depending on tsconfig setup)

function euclidean(ax: number, ay: number, bx: number, by: number): number {
  return Math.sqrt((ax - bx) ** 2 + (ay - by) ** 2);
}

const PROXIMITY = 0.06;

function reducer(
  state: OuijaState,
  action: OuijaAction,
  participant: Participant
): OuijaState {
  switch (action.type) {
    case "ask": {
      if (!action.text || action.text.trim() === "") return state;
      return { question: action.text, hands: {}, message: "", ended: false };
    }
    case "move": {
      return {
        ...state,
        hands: {
          ...state.hands,
          [participant.participantId]: {
            x: action.x,
            y: action.y,
            name: participant.displayName,
          },
        },
      };
    }
    case "leave": {
      const { [participant.participantId]: _removed, ...rest } = state.hands;
      return { ...state, hands: rest };
    }
    case "summon": {
      if (state.ended) return state;
      const entries = Object.values(state.hands);
      if (entries.length === 0) return state;

      const cx = entries.reduce((s, h) => s + h.x, 0) / entries.length;
      const cy = entries.reduce((s, h) => s + h.y, 0) / entries.length;

      let best: (typeof BOARD_TARGETS)[0] | null = null;
      let bestDist = Infinity;
      for (const t of BOARD_TARGETS) {
        const d = euclidean(cx, cy, t.cx, t.cy);
        if (d < bestDist) { bestDist = d; best = t; }
      }

      if (best === null || bestDist > PROXIMITY) return state;

      return {
        ...state,
        message: state.message + best.label,
        ended: best.label === "GOODBYE",
      };
    }
    default:
      return state;
  }
}
```

---

## Client Component — `OuijaPlugin.tsx`

### Key responsibilities

| Concern | Implementation |
|---|---|
| Shared state | `useSharedState<OuijaState, OuijaAction>()` |
| Presence list | `usePresence()` for ghost cursor colour indexing |
| Pointer tracking | `onPointerMove` on the SVG, throttled to 100 ms, dispatches `move` |
| Pointer leave | `onPointerLeave` dispatches `leave` |
| Summon | Button + `keydown` Space (when board has focus) |
| Question input | Controlled `<input>`, submits on Enter / button click |

### Ghost cursor colour palette

```typescript
const GHOST_PALETTE = [
  "#a78bfa", // violet
  "#34d399", // emerald
  "#fb923c", // orange
  "#f472b6", // pink
  "#60a5fa", // blue
  "#facc15", // yellow
];

function ghostColor(participantId: string, presenceList: Participant[]): string {
  const idx = presenceList.findIndex(p => p.participantId === participantId);
  if (idx === -1) return GHOST_PALETTE[0];
  return GHOST_PALETTE[idx % GHOST_PALETTE.length];
}
```

### Throttle helper

```typescript
function useThrottle<T extends (...args: Parameters<T>) => void>(
  fn: T,
  limitMs: number
): T {
  const lastRef = useRef(0);
  return useCallback((...args: Parameters<T>) => {
    const now = Date.now();
    if (now - lastRef.current >= limitMs) {
      lastRef.current = now;
      fn(...args);
    }
  }, [fn, limitMs]) as T;
}
```

### Planchette position

After each `state_updated`, derive the planchette's SVG position:

```typescript
function planchetteTarget(message: string): BoardTarget | null {
  if (!message) return null;
  // Walk backwards through BOARD_TARGETS labels (longest first to handle
  // multi-char labels like GOODBYE/YES/NO before single chars)
  const sorted = [...BOARD_TARGETS].sort((a, b) => b.label.length - a.label.length);
  for (const t of sorted) {
    if (message.endsWith(t.label)) return t;
  }
  return null;
}
```

The planchette SVG element uses `style={{ transition: "cx 0.4s ease, cy 0.4s ease" }}` (or equivalent CSS transform animation) to animate between positions.

### Coordinate normalisation

```typescript
function normalise(
  e: React.PointerEvent<SVGSVGElement>,
  svgEl: SVGSVGElement
): { x: number; y: number } {
  const rect = svgEl.getBoundingClientRect();
  return {
    x: (e.clientX - rect.left) / rect.width,
    y: (e.clientY - rect.top) / rect.height,
  };
}
```

---

## Components and Interfaces

### Server: `registerPlugin` call (`packages/server/src/main.ts`)

Adds the `"ouija"` plugin registration before `startServer()`. Imports `BOARD_TARGETS` and the reducer inline. No new exported symbols.

### `board.ts` — `BoardTarget` + `BOARD_TARGETS`

```typescript
export interface BoardTarget {
  label: string;
  cx: number;   // ∈ [0, 1]
  cy: number;   // ∈ [0, 1]
}
export const BOARD_TARGETS: BoardTarget[];
```

Imported by both the server reducer and the client SVG component. No runtime dependencies.

### `OuijaPlugin.tsx` — React component

```typescript
export function OuijaBoardPlugin(): JSX.Element
```

Internal sub-components (not exported):
- `<SpiritBoard>` — SVG shell with event handlers
- `<GhostCursor cx cy name color />` — per-hand marker
- `<Planchette cx cy />` — animated centroid indicator
- `<QuestionForm />` — controlled input + submit
- `<MessageDisplay />` — creepy-font message readout
- `<EndedOverlay />` — full-board overlay when `ended === true`

### `index.ts` — re-export

```typescript
export { OuijaBoardPlugin } from "./OuijaPlugin.js";
```

### `register.tsx` — client plugin registration

Adds one `registerClientPlugin` call. Imports `OuijaBoardPlugin` from `./ouija/index.js`.

---

## Data Models

### `OuijaState` (shared Postgres-persisted state)

| Field | Type | Description |
|---|---|---|
| `question` | `string` | Active question posed to the board |
| `hands` | `Record<string, HandEntry>` | Live pointer positions keyed by `participantId` |
| `message` | `string` | Cumulative spirit response (concatenated target labels) |
| `ended` | `boolean` | `true` once GOODBYE is resolved; board is locked |

**`HandEntry`**

| Field | Type | Description |
|---|---|---|
| `x` | `number` | Normalised x coordinate ∈ [0, 1] |
| `y` | `number` | Normalised y coordinate ∈ [0, 1] |
| `name` | `string` | Snapshot of `participant.displayName` at time of last `move` |

### `OuijaAction` (wire action union)

| `type` | Extra fields | Effect |
|---|---|---|
| `"ask"` | `text: string` | Reset board; set new question |
| `"move"` | `x: number, y: number` | Update caller's hand position |
| `"summon"` | — | Attempt proximity resolution |
| `"leave"` | — | Remove caller's hand |

### `BoardTarget` (compile-time constant, not persisted)

| Field | Type | Description |
|---|---|---|
| `label` | `string` | Display text and message token (e.g. `"A"`, `"GOODBYE"`) |
| `cx` | `number` | Normalised centre x ∈ [0, 1] |
| `cy` | `number` | Normalised centre y ∈ [0, 1] |

---

## File Layout

| File | Content |
|---|---|
| `apps/web/plugins/ouija/board.ts` | `BoardTarget` interface + `BOARD_TARGETS` constant |
| `apps/web/plugins/ouija/OuijaPlugin.tsx` | `"use client"` React component |
| `apps/web/plugins/ouija/index.ts` | `export { OuijaBoardPlugin } from "./OuijaPlugin.js"` |
| `packages/server/src/main.ts` | Add `registerPlugin` call for `"ouija"` |
| `apps/web/plugins/register.tsx` | Add `registerClientPlugin("ouija", OuijaBoardPlugin)` |

---

## SVG Layout Decisions

- The SVG uses a fixed `viewBox="0 0 1000 600"` and fills its container. All `BOARD_TARGETS` `cx`/`cy` values are multiplied by 1000/600 respectively when rendering in this coordinate system, keeping the board.ts coordinates normalised.
- An aged-parchment rectangle (fill `#2a1f0e`, subtle radial gradient) sits behind all targets. Letter/word labels use a serif or decorative font (`Georgia, serif`) for atmosphere.
- Ghost cursors are `<circle r="8">` + `<text>` name label rendered 14px above the circle.
- The planchette is an `<ellipse>` with a semi-transparent fill, animating with `transition`.

---

## Error Handling

- **ask with empty text**: the reducer's guard (`text.trim() === ""`) returns state unchanged; the client additionally disables the submit button when the input is empty after trim.
- **summon with no hands or ended**: reducer returns state unchanged silently.
- **summon with no matching target**: reducer returns state unchanged (centroid falls outside 0.06 of every target).
- **WebSocket errors**: surfaced via `useSharedState().error`; the component renders a dismissible error banner.

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — a formal statement about what the system should do.*

### Property 1: BOARD_TARGETS coordinate invariant

*For any* element in `BOARD_TARGETS`, its `cx` and `cy` values are both in the range [0, 1] and its `label` is a non-empty string.

**Validates: Requirements 2.1**

### Property 2: ask action resets board state

*For any* non-empty text string and any prior `OuijaState`, after the reducer processes an `ask` action carrying that text, the returned state has `question` equal to the text, `message` equal to `""`, `hands` equal to `{}`, and `ended` equal to `false`.

**Validates: Requirements 3.1**

### Property 3: move action updates the dispatching participant's hand

*For any* `Participant` and any normalised coordinates `(x, y)` in [0, 1]², after the reducer processes a `move` action, `state.hands[participantId]` equals `{ x, y, name: participant.displayName }`.

**Validates: Requirements 3.2**

### Property 4: leave action removes the dispatching participant from hands

*For any* `OuijaState` and any `Participant`, after the reducer processes a `leave` action, `state.hands` does not contain an entry for that `participantId`.

**Validates: Requirements 3.3**

### Property 5: summon is a no-op when the board has ended

*For any* `OuijaState` where `ended === true`, the reducer returns the identical state object (or a deeply equal copy) when it processes a `summon` action.

**Validates: Requirements 3.4**

### Property 6: summon is a no-op when hands is empty

*For any* `OuijaState` where `hands` contains no entries (and `ended === false`), the reducer returns the state unchanged when it processes a `summon` action.

**Validates: Requirements 3.5**

### Property 7: summon appends the nearest target label when centroid is within proximity

*For any* non-empty `hands` map whose arithmetic-mean centroid lies within Euclidean distance 0.06 of a `BoardTarget` T, after the reducer processes a `summon` action, `state.message` ends with `T.label`; additionally, if `T.label === "GOODBYE"`, then `state.ended === true`.

**Validates: Requirements 3.6, 3.7**

### Property 8: summon is a no-op when centroid is outside proximity of all targets

*For any* `hands` map whose arithmetic-mean centroid is more than 0.06 away from every element of `BOARD_TARGETS`, the reducer returns the state unchanged when it processes a `summon` action.

**Validates: Requirements 3.8**

### Property 9: reducer never mutates its input state

*For any* `OuijaState` and any `OuijaAction`, calling the reducer does not modify any property of the original state object (verified by deep-freezing the input before the call).

**Validates: Requirements 3.9**

### Property 10: reducer returns state unchanged for unrecognised action types

*For any* action whose `type` is not one of `"ask"`, `"move"`, `"summon"`, or `"leave"`, the reducer returns the state argument unchanged.

**Validates: Requirements 3.10**

### Property 11: ghost cursors match hands entries in count and content

*For any* `OuijaState` with any `hands` map, the rendered `OuijaPlugin` component produces exactly one ghost cursor per entry in `hands`, each positioned at the entry's `{x, y}` and labelled with the entry's `name`.

**Validates: Requirements 6.1, 6.2**

### Property 12: ghost cursor colour assignment is deterministic

*For any* participant index `i`, the colour returned by the palette lookup equals `GHOST_PALETTE[i % GHOST_PALETTE.length]`, and calling the lookup twice with the same index returns the same colour.

**Validates: Requirements 6.3**

### Property 13: coordinate normalisation produces values in [0, 1]

*For any* pointer position `(px, py)` with `0 ≤ px ≤ width` and `0 ≤ py ≤ height` (where `width > 0` and `height > 0`), the normalised coordinates `(px / width, py / height)` are both in the range [0, 1].

**Validates: Requirements 8.1, 8.2**

### Property 14: planchette position matches the last resolved target

*For any* non-empty `state.message` whose suffix matches a `BoardTarget` label `L`, the `planchetteTarget` function returns the `BoardTarget` whose label is `L`, and the planchette is rendered at that target's `(cx, cy)`.

**Validates: Requirements 7.1**
