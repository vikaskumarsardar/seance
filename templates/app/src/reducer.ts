// The rules of __APP_TITLE__. This is the only place shared state changes.
// It runs on the server for every action, so it must be pure: no I/O, no
// randomness, no clocks. Actions arrive as `unknown` — validate them.

import type { Participant } from "@seance/core";

export interface State {
  count: number;
  /** Display name of whoever changed the count last. */
  lastBy: string;
}

export type Action = { type: "inc" } | { type: "dec" } | { type: "reset" };

export const initialState: State = { count: 0, lastBy: "" };

export function reducer(state: State, action: unknown, participant: Participant): State {
  if (typeof action !== "object" || action === null) return state;
  switch ((action as { type?: unknown }).type) {
    case "inc":
      return { count: state.count + 1, lastBy: participant.displayName };
    case "dec":
      return { count: state.count - 1, lastBy: participant.displayName };
    case "reset":
      return { ...initialState };
    default:
      return state; // unknown actions change nothing
  }
}
