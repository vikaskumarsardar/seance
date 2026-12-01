# Requirements Document

## Introduction

Haunted Retro is a team retrospective board application built on the Séance multiplayer skeleton, packaged as `apps/haunted-retro` following the same structure as `apps/ouija`. It provides four fixed retrospective columns (Went Well, Could Improve, Action Items, Kudos), lets any participant add, edit, and delete cards within those columns, and supports a live voting phase where participants upvote cards. All shared state is server-authoritative and persisted in Postgres. The app is registered as a Séance plugin with `appType: "haunted-retro"`.

## Glossary

- **RetroBoard**: The Haunted Retro application; the top-level Séance plugin.
- **Column**: One of four fixed categories that organise retro cards: `went-well`, `could-improve`, `action-items`, `kudos`.
- **Card**: A text note added to a Column by a Participant.
- **Vote**: A single upvote cast by a Participant on a Card. Each Participant may cast at most one Vote per Card.
- **Phase**: The current mode of the board — `writing` (adding/editing cards) or `voting` (upvoting cards). Only the facilitator may change the Phase.
- **Facilitator**: The first Participant to join a room; identified by `participantId` stored in the board state.
- **RetroState**: The full shared state object persisted as Postgres JSON.
- **RetroAction**: A discriminated union of all actions the RetroBoard reducer accepts.
- **Participant**: A connected user as defined by `@seance/core`.

## Requirements

### Requirement 1: Package structure

**User Story:** As a developer, I want `haunted-retro` packaged like `apps/ouija`, so that it integrates cleanly with the monorepo build and plugin system.

#### Acceptance Criteria

1. THE RetroBoard package SHALL be located at `apps/haunted-retro/` with `"name": "@seance/haunted-retro"` and `"type": "module"` in `package.json`.
2. THE RetroBoard package SHALL export a framework-free entry point at `./dist/index.js` (types at `./dist/index.d.ts`) containing the plugin definition and reducer.
3. THE RetroBoard package SHALL export a client entry point at `./client` (`./dist/client/index.js`) containing the React component.
4. THE RetroBoard package SHALL declare `@seance/core` and `@seance/client` as dependencies and `react` as a peer dependency, with no other runtime dependencies outside the workspace.
5. THE RetroBoard package's `tsconfig.json` SHALL extend the workspace TypeScript config and emit to `dist/` with `composite: true` to support project references.

### Requirement 2: Server plugin registration

**User Story:** As a developer, I want the RetroBoard registered as a Séance server plugin, so that the platform creates rooms, persists state, and routes actions automatically.

#### Acceptance Criteria

1. THE RetroBoard SHALL be registered via `registerPlugin` in `packages/server/src/main.ts` before `startServer()` is called, using `appType: "haunted-retro"`.
2. THE RetroBoard's `initialState` SHALL create an empty board with four Columns (`went-well`, `could-improve`, `action-items`, `kudos`), zero Cards, Phase set to `writing`, and `facilitatorId` set to `null`.
3. WHEN `registerPlugin` is called after `startServer()`, THE Server SHALL throw an error and refuse the registration.

### Requirement 3: Card management (writing phase)

**User Story:** As a participant, I want to add, edit, and delete cards during the writing phase, so that the team can capture retrospective notes collaboratively.

#### Acceptance Criteria

1. WHEN a participant dispatches `add_card` with a `columnId` and non-empty `text` (≤ 280 characters), WHILE the Phase is `writing`, THE RetroBoard SHALL append a new Card to the specified Column with a unique `cardId` (UUID v4), the participant's `participantId` as `authorId`, the trimmed `text`, and zero votes.
2. WHEN a participant dispatches `edit_card` with a `cardId` and non-empty `text` (≤ 280 characters), WHILE the Phase is `writing` and the participant is the Card's `authorId`, THE RetroBoard SHALL replace the Card's text with the trimmed input.
3. WHEN a participant dispatches `delete_card` with a `cardId`, WHILE the Phase is `writing` and the participant is the Card's `authorId`, THE RetroBoard SHALL remove the Card from its Column.
4. IF a participant dispatches `add_card` with an unrecognised `columnId` or blank `text`, THEN THE RetroBoard SHALL return the state unchanged.
5. IF a participant dispatches `edit_card` or `delete_card` for a Card whose `authorId` does not match the participant's `participantId`, THEN THE RetroBoard SHALL return the state unchanged.
6. IF a participant dispatches `add_card`, `edit_card`, or `delete_card` WHILE the Phase is not `writing`, THEN THE RetroBoard SHALL return the state unchanged.

### Requirement 4: Voting phase

**User Story:** As a participant, I want to upvote cards during the voting phase, so that the team can prioritise the most important topics.

#### Acceptance Criteria

1. WHEN a participant dispatches `vote_card` with a `cardId`, WHILE the Phase is `voting` and the participant has not already voted on that Card, THE RetroBoard SHALL increment the Card's vote count by one and record the participant's `participantId` in the Card's voter list.
2. IF a participant dispatches `vote_card` for a Card they have already voted on, THEN THE RetroBoard SHALL return the state unchanged.
3. IF a participant dispatches `vote_card` WHILE the Phase is not `voting`, THEN THE RetroBoard SHALL return the state unchanged.
4. IF a participant dispatches `vote_card` with a `cardId` that does not exist, THEN THE RetroBoard SHALL return the state unchanged.

### Requirement 5: Phase control

**User Story:** As the facilitator, I want to switch the board between writing and voting phases, so that I can guide the team through the retrospective flow.

#### Acceptance Criteria

1. WHEN the first participant joins a room, THE RetroBoard's reducer SHALL set `facilitatorId` to that participant's `participantId` if `facilitatorId` is currently `null`.
2. WHEN the facilitator dispatches `set_phase` with `phase: "voting"` or `phase: "writing"`, THE RetroBoard SHALL update the Phase to the requested value.
3. IF a non-facilitator participant dispatches `set_phase`, THEN THE RetroBoard SHALL return the state unchanged.
4. IF `set_phase` is dispatched with an unrecognised phase value, THEN THE RetroBoard SHALL return the state unchanged.

### Requirement 6: Reducer purity and serialisability

**User Story:** As a platform developer, I want the RetroBoard reducer to be pure and produce serialisable state, so that the platform can persist and broadcast state reliably.

#### Acceptance Criteria

1. THE RetroBoard reducer SHALL be a pure function: given the same `state` and `action`, it SHALL always return the same new state without mutating the input or producing side effects.
2. THE RetroBoard reducer SHALL return the existing `state` object unchanged (reference equality) for any unrecognised action type.
3. THE RetroBoard reducer's return value SHALL contain only plain objects, arrays, strings, numbers, and booleans, with no class instances, functions, or `undefined` values.

### Requirement 7: Client plugin registration

**User Story:** As a developer, I want the RetroBoard registered as a client plugin, so that the web app renders the board inside the standard room layout.

#### Acceptance Criteria

1. THE RetroBoard React component SHALL be registered in `apps/web/plugins/register.tsx` via `registerClientPlugin("haunted-retro", HauntedRetroPlugin)`.
2. THE RetroBoard React component file SHALL begin with `"use client"` and SHALL import state and dispatch exclusively via `useSharedState` from `@seance/client`.
3. THE RetroBoard React component SHALL render all four Columns with their Cards, each Card's text and vote count, and controls appropriate to the current Phase and the viewing participant's identity.

### Requirement 8: Facilitator indicator

**User Story:** As a participant, I want to know who the facilitator is, so that I understand who controls the phase transitions.

#### Acceptance Criteria

1. WHILE `facilitatorId` matches the viewing participant's `participantId`, THE RetroBoard UI SHALL display a phase-toggle control that dispatches `set_phase`.
2. WHILE `facilitatorId` does not match the viewing participant's `participantId`, THE RetroBoard UI SHALL hide the phase-toggle control.

### Requirement 9: Column and card display

**User Story:** As a participant, I want to see all columns and cards with clear authorship and voting information, so that I can engage with the retrospective effectively.

#### Acceptance Criteria

1. THE RetroBoard UI SHALL render the four Columns in a consistent order: Went Well, Could Improve, Action Items, Kudos.
2. WHILE the Phase is `writing`, THE RetroBoard UI SHALL display an add-card form in each Column.
3. WHILE the Phase is `writing` and a Card's `authorId` matches the viewing participant's `participantId`, THE RetroBoard UI SHALL display edit and delete controls for that Card.
4. WHILE the Phase is `voting`, THE RetroBoard UI SHALL display a vote button on each Card and the Card's current vote count.
5. WHILE the Phase is `voting` and the viewing participant has already voted on a Card, THE RetroBoard UI SHALL disable the vote button for that Card.
