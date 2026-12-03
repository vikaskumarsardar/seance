// @seance/ouija — framework-free entry (safe to import on the server).
// The React component lives in "@seance/ouija/client".

import type { AppMeta, PluginDefinition } from "@seance/core";
import { initialOuijaState, ouijaReducer, type OuijaAction, type OuijaState } from "./reducer.js";

export * from "./board.js";
export * from "./reducer.js";

export const OUIJA_APP_TYPE = "ouija";

export const ouijaMeta: AppMeta = {
  appType: OUIJA_APP_TYPE,
  title: "Ouija",
  emoji: "🔮",
  tagline: "Steer the planchette together and let the spirits spell their answer.",
};

/** Server plugin definition: listed in packages/server/src/apps.ts. */
export const ouijaPlugin: PluginDefinition<OuijaState, OuijaAction> = {
  appType: OUIJA_APP_TYPE,
  initialState: initialOuijaState,
  reducer: (state, action, participant) => ouijaReducer(state, action, participant),
  // Cursor moves are high-frequency and need no durability. "leave" stays
  // persisted so departed players' hands never come back from the database.
  ephemeralActions: ["move"],
};
