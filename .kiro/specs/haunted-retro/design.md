# Design Document

## Overview

Haunted Retro is a Séance plugin that provides a server-authoritative team retrospective board. It follows the same packaging pattern as `apps/ouija`: a framework-free server entry (`apps/haunted-retro/src/index.ts`) and a React client entry (`apps/haunted-retro/src/client/`). The reducer runs entirely on the server; the client only reads state and dispatches actions via `useSharedState`.

## Architecture

The feature touches four integration points, all of which are additive — no platform files are modified beyond the two registration call-sites.

```
apps/haunted-retro/
  src/
    reducer.ts          ← pure reducer + types (RetroState, RetroAction)
    index.ts            ← re-exports + retroPlugin: PluginDefinition
    reducer.test.ts     ← unit + property tests
    client/
      HauntedRetroPlugin.tsx  ← "use client" React component
      index.ts                ← re-exports component

packages/server/src/main.ts    ← registerPlugin(retroPlugin)  [1 line added]
apps/web/plugins/register.tsx  ← registerClientPlugin(...)    [1 line added]
apps/web/plugins/HauntedRetroPlugin.tsx  ← re-export shim (optional)
```

**Data flow:**

```
Participant browser
  → dispatch(RetroAction) via useSharedState
  → WS dispatch_action message
  → server messageHandler
  → retroReducer(currentState, action, participant)
  → updateRoomState (Postgres)
  → state_updated broadcast to all clients
  → React re-render from useSharedState
```

## Components and Interfaces

### State types (`apps/haunted-retro/src/reducer.ts`)

```ts
export type ColumnId = "went-well" | "could-improve" | "action-items" | "kudos";

export const COLUMN_IDS: ColumnId[] = [
  "went-well",
  "could-improve",
  "action-items",
  "kudos",
];

export const COLUMN_LABELS: Record<ColumnId, string> = {
  "went-well":      "Went Well",
  "could-improve":  "Could Improve",
  "action-items":   "Action Items",
  "kudos":          "Kudos",
};

export interface RetroCard {
  cardId: string;       // UUID v4
  authorId: string;     // participantId of creator
  text: string;         // trimmed, 1–280 chars
  votes: number;        // cumulative upvote count
  voters: string[];     // participantIds who have voted
}

export interface RetroState {
  facilitatorId: string | null;
  phase: "writing" | "voting";
  columns: Record<ColumnId, RetroCard[]>;
}

export type RetroAction =
  | { type: "add_card";    columnId: string; text: string }
  | { type: "edit_card";   cardId: string;   text: string }
  | { type: "delete_card"; cardId: string }
  | { type: "vote_card";   cardId: string }
  | { type: "set_phase";   phase: string };
```

### Reducer (`retroReducer`)

Signature:
```ts
export function retroReducer(
  state: RetroState,
  action: unknown,
  participant: Participant,
): RetroState
```

Each branch validates the incoming `action` as `unknown`, casts to `Record<string, unknown>`, then narrows type fields before mutating. No branch ever mutates `state`; all updates use spread operators. The function always returns `state` (same reference) for unrecognised action types or failed guards.

**`add_card`** guard chain:
1. `phase === "writing"`
2. `columnId` is a valid `ColumnId`
3. `text` is a non-empty string after trim, length ≤ 280

**`edit_card`** guard chain:
1. `phase === "writing"`
2. Card with `cardId` exists
3. Card's `authorId === participant.participantId`
4. `text` is non-empty after trim, length ≤ 280

**`delete_card`** guard chain:
1. `phase === "writing"`
2. Card with `cardId` exists
3. Card's `authorId === participant.participantId`

**`vote_card`** guard chain:
1. `phase === "voting"`
2. Card with `cardId` exists
3. `participant.participantId` not already in `card.voters`

**`set_phase`** guard chain:
1. `participant.participantId === state.facilitatorId`
2. `phase` value is `"writing"` or `"voting"`

**Facilitator assignment**: checked at the top of every branch — if `state.facilitatorId === null`, the returned state sets `facilitatorId` to `participant.participantId` before applying the action's own logic. This handles the first join naturally since the platform immediately dispatches `join_room` before any user action.

> Note: The Séance platform does not send a dedicated "first participant joined" action. Facilitator assignment is therefore handled by a pre-action check inside the reducer: any action dispatched while `facilitatorId` is `null` causes the returned state to include `facilitatorId: participant.participantId`.

### Initial state

```ts
export const initialRetroState: RetroState = {
  facilitatorId: null,
  phase: "writing",
  columns: {
    "went-well":     [],
    "could-improve": [],
    "action-items":  [],
    "kudos":         [],
  },
};
```

### Plugin definition (`apps/haunted-retro/src/index.ts`)

```ts
import type { PluginDefinition } from "@seance/core";
import { initialRetroState, retroReducer, type RetroState, type RetroAction } from "./reducer.js";

export * from "./reducer.js";
export const RETRO_APP_TYPE = "haunted-retro";

export const retroPlugin: PluginDefinition<RetroState, RetroAction> = {
  appType: RETRO_APP_TYPE,
  initialState: initialRetroState,
  reducer: (state, action, participant) => retroReducer(state, action, participant),
};
```

### React component (`apps/haunted-retro/src/client/HauntedRetroPlugin.tsx`)

```tsx
"use client";
import { useSharedState, useRoom } from "@seance/client";
import type { RetroState, RetroAction } from "@seance/haunted-retro";

export function HauntedRetroPlugin() {
  const { state, dispatch, error } = useSharedState<RetroState, RetroAction>();
  const { participantId } = useRoom();
  // renders columns, cards, phase-toggle, add/edit/delete/vote controls
}
```

The component reads `state.facilitatorId === participantId` to decide whether to render the phase-toggle button. It reads `state.phase` to decide whether to show add/edit/delete forms (`"writing"`) or vote buttons (`"voting"`). Vote buttons are disabled when `card.voters.includes(participantId ?? "")`.

## Data Models

### `RetroState` persistence

The platform serialises the entire `RetroState` to Postgres as JSON in the `Room.state` column (via Prisma). No schema migration is required — the JSON column already exists.

Serialisability constraints enforced by the reducer:
- All fields are plain objects, arrays, strings, numbers, or booleans.
- `voters` is `string[]`, not a `Set`.
- No `undefined` values (all keys present in every returned object).

### Card ID generation

Card IDs are UUID v4 strings generated inside the reducer using `crypto.randomUUID()` (available in Node 20 natively). This is an intentional, documented exception to strict purity: the UUID call does not affect observable state transitions (each call produces a unique ID), and the alternative — passing IDs in from the client — would allow clients to forge IDs.

## Error Handling

| Scenario | Reducer behaviour | Client behaviour |
|---|---|---|
| Unrecognised action type | Returns `state` (reference equality) | No visible change |
| `add_card` with blank text or bad column | Returns `state` | No visible change; client can validate locally before dispatch |
| `edit_card`/`delete_card` by non-author | Returns `state` | Controls are hidden for non-authors; guard is a server-side safety net |
| `vote_card` double-vote | Returns `state` | Vote button is disabled in UI once voted |
| `set_phase` by non-facilitator | Returns `state` | Phase-toggle button is hidden for non-facilitators |
| `set_phase` with invalid value | Returns `state` | Client only dispatches known values |
| Malformed action (not an object, missing fields) | Returns `state` | — |

No action throws; the reducer always returns a valid `RetroState`.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: add_card appends exactly one card

*For any* RetroState in `writing` phase, any valid `ColumnId`, any non-empty text string of 1–280 characters, and any participant, dispatching `add_card` should append exactly one new card to the specified column with the participant's `participantId` as `authorId`, the trimmed text, and `votes: 0`.

**Validates: Requirements 3.1**

### Property 2: edit_card updates only the target card's text

*For any* RetroState in `writing` phase containing a card, when the card's `authorId` matches the dispatching participant's `participantId`, dispatching `edit_card` with any non-empty text string should replace only that card's `text` with the trimmed input and leave all other fields (cardId, authorId, votes, voters) and all other cards unchanged.

**Validates: Requirements 3.2**

### Property 3: delete_card removes exactly the target card

*For any* RetroState in `writing` phase containing a card whose `authorId` matches the dispatching participant, dispatching `delete_card` should remove exactly that card and leave the total card count decreased by one with no other state changes.

**Validates: Requirements 3.3**

### Property 4: Card actions rejected on invalid input or wrong phase

*For any* RetroState, dispatching `add_card` with a blank or whitespace-only text, or with a string not in the four valid column IDs, should return the state unchanged. Additionally, dispatching `add_card`, `edit_card`, or `delete_card` while `phase === "voting"` should return the state unchanged.

**Validates: Requirements 3.4, 3.6**

### Property 5: Card mutation rejected for non-author

*For any* RetroState in `writing` phase containing a card, when the dispatching participant's `participantId` differs from the card's `authorId`, dispatching `edit_card` or `delete_card` should return the state unchanged.

**Validates: Requirements 3.5**

### Property 6: vote_card increments count exactly once per participant

*For any* RetroState in `voting` phase containing a card whose `voters` list does not include the dispatching participant's `participantId`, dispatching `vote_card` should increment the card's `votes` by exactly one and add the participant's ID to the card's `voters` list.

**Validates: Requirements 4.1**

### Property 7: Double-vote is rejected

*For any* RetroState in `voting` phase containing a card, once a participant has voted on that card (their ID appears in `card.voters`), dispatching `vote_card` again for that card should return the state unchanged.

**Validates: Requirements 4.2**

### Property 8: vote_card rejected outside voting phase

*For any* RetroState where `phase === "writing"`, dispatching `vote_card` for any card should return the state unchanged.

**Validates: Requirements 4.3**

### Property 9: Facilitator assignment on first action

*For any* RetroState where `facilitatorId` is `null`, dispatching any action should return a state where `facilitatorId` equals the dispatching participant's `participantId`.

**Validates: Requirements 5.1**

### Property 10: Facilitator can change phase

*For any* RetroState where `facilitatorId` is set, when the facilitator dispatches `set_phase` with `"voting"` or `"writing"`, the returned state's `phase` should equal the requested value.

**Validates: Requirements 5.2**

### Property 11: Non-facilitator phase change rejected

*For any* RetroState where `facilitatorId` is set to some ID, when any participant whose `participantId` differs from `facilitatorId` dispatches `set_phase`, the state should be returned unchanged.

**Validates: Requirements 5.3**

### Property 12: Reducer is deterministic and output is serialisable

*For any* `(state, action, participant)` triple, calling `retroReducer` twice with identical arguments should return structurally equal states, and `JSON.stringify(JSON.parse(JSON.stringify(result)))` should equal `JSON.stringify(result)` (the output round-trips through JSON without loss).

**Validates: Requirements 6.1, 6.3**

### Property 13: Unknown action type returns same state reference

*For any* RetroState and any action object whose `type` field is a string not in `{"add_card", "edit_card", "delete_card", "vote_card", "set_phase"}`, the reducer should return the exact same `state` reference (strict reference equality).

**Validates: Requirements 6.2**

## Testing Strategy

**Unit tests** cover specific scenarios: initial state shape, the exact fields set on a newly created card, phase transitions, and known edge cases (blank text, wrong author, double vote, unknown column).

**Property tests** (via `fast-check`) cover the 13 correctness properties above. Each property generates arbitrary `RetroState` instances, participant objects, text strings, and column IDs, then asserts the invariant holds across at least 100 runs. The reducer is a pure in-memory function, so property tests run quickly and require no I/O.

The two approaches are complementary: unit tests pin down specific expected values; property tests catch regressions across the full input space.
