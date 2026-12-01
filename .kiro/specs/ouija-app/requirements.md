# Requirements Document

## Introduction

The Ouija App is a collaborative, real-time spirit-board experience built as a plugin on the Séance skeleton. Multiple participants share a single SVG spirit board; each one controls a ghost cursor. When a majority of players hover near the same board target, a centroid planchette snaps to that target and appends its label to the shared message. A host can pose a question, any player can summon the planchette, and the board locks permanently when GOODBYE is selected.

## Glossary

- **Ouija Plugin**: The appType `"ouija"` registered on the Séance server and its matching React component in `apps/web/plugins/ouija/`.
- **Spirit Board**: The SVG board rendered in the browser, containing letter targets (A–Z), digit targets (0–9), and word targets YES, NO, and GOODBYE.
- **Board Target**: A single interactive region on the Spirit Board, identified by a label string (e.g. `"A"`, `"7"`, `"YES"`, `"GOODBYE"`). Defined in `apps/web/plugins/ouija/board.ts`.
- **Ghost Cursor**: A per-participant colored marker at that participant's last reported `{x, y}` position, labelled with the participant's display name.
- **Planchette**: The centroid marker computed from all active Ghost Cursors. Rendered as a smooth-animated SVG element.
- **Centroid**: The arithmetic mean of all `{x, y}` values in `hands`, computed on the server during a `summon` action.
- **Hand**: A participant's current pointer position on the board, stored in the shared `hands` map keyed by `participantId`.
- **OuijaState**: The shared state shape `{ question: string; hands: Record<participantId, {x: number; y: number; name: string}>; message: string; ended: boolean }`.
- **OuijaAction**: The discriminated union `{ type: "ask"; text: string } | { type: "move"; x: number; y: number } | { type: "summon" } | { type: "leave" }`.
- **Proximity Threshold**: The maximum Euclidean distance (0.06 in normalised board coordinates, where the board spans [0, 1] × [0, 1]) between the Centroid and a Board Target centre for a `summon` to resolve.
- **Ended State**: The board condition when `ended === true`, reached after the planchette resolves to GOODBYE.
- **Colour Palette**: A fixed ordered list of six distinct colours used to assign Ghost Cursor colours deterministically by `participantId` index in the presence list.

## Requirements

### Requirement 1: Server Plugin Registration

**User Story:** As a developer, I want the Ouija plugin registered on the server at boot time, so that rooms with `appType: "ouija"` can be created and their state persisted.

#### Acceptance Criteria

1. THE Ouija Plugin SHALL be registered via `registerPlugin` in `packages/server/src/main.ts` before `startServer()` is called, with `appType` set to `"ouija"`.
2. THE Ouija Plugin SHALL declare `initialState` as `{ question: "", hands: {}, message: "", ended: false }`.
3. WHEN `startServer()` has been called, THE Séance Server SHALL reject any subsequent call to `registerPlugin` for the `"ouija"` appType by throwing an error.

---

### Requirement 2: Board Target Definitions

**User Story:** As a developer, I want all Board Targets defined in a single shared module, so that the server reducer and the client SVG both use an identical layout without duplication.

#### Acceptance Criteria

1. THE Board Target module at `apps/web/plugins/ouija/board.ts` SHALL export an array named `BOARD_TARGETS`, where each element contains a `label` string and a normalised `cx` and `cy` coordinate pair in the range [0, 1].
2. THE Board Target module SHALL include exactly one target for each of the letters A through Z, one target for each of the digits 0 through 9, and one target each for the labels `"YES"`, `"NO"`, and `"GOODBYE"`.
3. THE Ouija Plugin server reducer SHALL import `BOARD_TARGETS` from the Board Target module to perform proximity resolution without duplicating coordinate data.

---

### Requirement 3: Shared State Reducer

**User Story:** As a player, I want my actions to update shared state atomically and deterministically, so that every participant sees the same board at the same time.

#### Acceptance Criteria

1. WHEN the reducer receives an `ask` action with a non-empty `text` string, THE Ouija Plugin reducer SHALL return a new state with `question` set to `text`, `message` set to `""`, `hands` set to `{}`, and `ended` set to `false`.
2. WHEN the reducer receives a `move` action, THE Ouija Plugin reducer SHALL return a new state with the dispatching participant's entry in `hands` updated to `{ x, y, name: participant.displayName }`.
3. WHEN the reducer receives a `leave` action, THE Ouija Plugin reducer SHALL return a new state with the dispatching participant's entry removed from `hands`.
4. WHEN the reducer receives a `summon` action and `ended` is `true`, THE Ouija Plugin reducer SHALL return the state unchanged.
5. WHEN the reducer receives a `summon` action and `hands` contains no entries, THE Ouija Plugin reducer SHALL return the state unchanged.
6. WHEN the reducer receives a `summon` action, `ended` is `false`, and `hands` contains at least one entry, THE Ouija Plugin reducer SHALL compute the Centroid of all entries in `hands`.
7. WHEN the Centroid is within the Proximity Threshold of a Board Target, THE Ouija Plugin reducer SHALL return a new state with `message` appended with that target's `label` and, if the target label is `"GOODBYE"`, with `ended` set to `true`.
8. WHEN the Centroid is not within the Proximity Threshold of any Board Target, THE Ouija Plugin reducer SHALL return the state unchanged.
9. THE Ouija Plugin reducer SHALL be a pure function with no I/O, no mutation of its `state` argument, and no use of `Math.random` or `Date`.
10. THE Ouija Plugin reducer SHALL return the `state` argument unchanged for any action whose `type` is not one of `"ask"`, `"move"`, `"summon"`, or `"leave"`.

---

### Requirement 4: Client Plugin Registration

**User Story:** As a developer, I want the Ouija client plugin registered alongside existing plugins, so that the room page renders the Ouija board automatically.

#### Acceptance Criteria

1. THE Ouija Plugin client component SHALL be registered in `apps/web/plugins/register.tsx` by calling `registerClientPlugin("ouija", OuijaBoardPlugin)`.
2. THE `register.tsx` file SHALL start with the `"use client"` directive.
3. THE Ouija Plugin client component file SHALL start with the `"use client"` directive.

---

### Requirement 5: Spirit Board SVG Layout

**User Story:** As a player, I want to see a visually distinct Halloween-themed spirit board, so that the experience feels atmospheric and I can clearly identify all targets.

#### Acceptance Criteria

1. THE Spirit Board SHALL render as an SVG element using an aged-parchment-on-dark visual style consistent with the Séance Halloween UI theme.
2. THE Spirit Board SHALL display all Board Targets from `BOARD_TARGETS`, each rendered as a labelled, interactive region within the SVG.
3. THE Spirit Board SHALL lay out the letters A–Z in two arcs across the upper portion of the board, the digits 0–9 in a horizontal row across the middle, and YES, NO, and GOODBYE in the lower portion.
4. WHEN the board is in the Ended State, THE Spirit Board SHALL display a full-board overlay reading "The spirit has left" in a large creepy font, over the board content.

---

### Requirement 6: Ghost Cursors

**User Story:** As a player, I want to see where every other participant's hand is on the board, so that we can coordinate to summon the planchette together.

#### Acceptance Criteria

1. THE Spirit Board SHALL render one Ghost Cursor per entry in `state.hands`, positioned at the entry's `{x, y}` board coordinates.
2. THE Ghost Cursor SHALL display the participant's `name` as a visible label at all times, without requiring hover.
3. THE Spirit Board SHALL assign each Ghost Cursor a colour from the Colour Palette, using the participant's index in the presence list modulo the palette length to select the colour deterministically.
4. WHILE the board is not in the Ended State, THE Spirit Board SHALL continue to render Ghost Cursors for all current `hands` entries.

---

### Requirement 7: Planchette

**User Story:** As a player, I want to see a shared planchette move smoothly to reflect the group's current focus, so that the summoning feels collaborative and responsive.

#### Acceptance Criteria

1. WHEN `state.message` is non-empty, THE Spirit Board SHALL render a Planchette positioned at the Board Target whose label matches the last character (or last GOODBYE/YES/NO token) appended to `message`.
2. THE Planchette SHALL animate to its new position using a CSS transition or SVG animation, so that position changes appear smooth rather than instant.
3. WHILE the board has no message, THE Planchette SHALL be rendered at a neutral centre position on the board.

---

### Requirement 8: Pointer Tracking

**User Story:** As a player, I want my pointer position on the board to be shared with other participants in real time, so that my Ghost Cursor reflects where I am pointing.

#### Acceptance Criteria

1. WHEN the player's pointer moves over the Spirit Board, THE Ouija Plugin client component SHALL dispatch a `move` action with normalised `{x, y}` coordinates at a rate not exceeding 10 dispatches per second.
2. THE normalised coordinates SHALL be computed by dividing the pointer's SVG-local `x` and `y` offsets by the SVG viewport width and height respectively, yielding values in the range [0, 1].
3. WHEN the player's pointer leaves the Spirit Board, THE Ouija Plugin client component SHALL dispatch a `leave` action.
4. WHILE the board is in the Ended State, THE Ouija Plugin client component SHALL dispatch `move` and `leave` actions normally so that Ghost Cursors remain visible.

---

### Requirement 9: Summon Interaction

**User Story:** As a player, I want to trigger the planchette summon with a button or keyboard shortcut, so that summoning is easy and accessible.

#### Acceptance Criteria

1. THE Spirit Board SHALL display a "Summon" button that, when clicked, dispatches a `summon` action.
2. WHEN the player presses the Space key while the Spirit Board has focus, THE Ouija Plugin client component SHALL dispatch a `summon` action.
3. WHILE the board is in the Ended State, THE Spirit Board SHALL disable the Summon button and SHALL NOT dispatch a `summon` action in response to the Space key.

---

### Requirement 10: Question Input

**User Story:** As a player, I want to pose a question to the spirit, so that the board session has a clear focus.

#### Acceptance Criteria

1. THE Spirit Board SHALL display a text input field for entering a question.
2. WHEN the player submits the question input (by pressing Enter or activating a submit control), THE Ouija Plugin client component SHALL dispatch an `ask` action with the input's current value, provided the value is not empty after trimming whitespace.
3. WHEN an `ask` action is dispatched, THE Spirit Board SHALL display the current `state.question` value as the active question.
4. WHEN an `ask` action resets the board, THE Spirit Board SHALL clear the displayed message and restore the Planchette to its neutral centre position.

---

### Requirement 11: Message Display

**User Story:** As a player, I want to see the message the spirit spells out in a prominent, atmospheric style, so that the response is immediately readable.

#### Acceptance Criteria

1. THE Spirit Board SHALL render `state.message` in a large, creepy display font visible to all participants.
2. WHEN `state.message` is empty, THE Spirit Board SHALL display a placeholder such as `"…"` in place of the message.
3. WHILE the board is in the Ended State, THE Spirit Board SHALL continue to display the final `state.message` beneath the "The spirit has left" overlay.

---

### Requirement 12: Persistence and Reconnection

**User Story:** As a player, I want the board state to survive page refreshes, so that I do not lose the message or question if I briefly disconnect.

#### Acceptance Criteria

1. WHEN a participant rejoins a room, THE Séance Server SHALL send the current `OuijaState` (including `question`, `message`, and `ended`) in the `room_joined` message's `state` field.
2. WHEN a participant reconnects within the presence grace period, THE Ouija Plugin client component SHALL restore the displayed question, message, and ended overlay from `state` without requiring any additional action.
