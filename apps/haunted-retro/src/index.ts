// @seance/haunted-retro — framework-free entry (safe to import on the server).
// The React component lives in "@seance/haunted-retro/client".

import type { AppMeta, PluginDefinition } from "@seance/core";
import { initialRetroState, retroReducer, type RetroAction, type RetroState } from "./reducer.js";

export * from "./reducer.js";

export const RETRO_APP_TYPE = "haunted-retro";

export const retroMeta: AppMeta = {
  appType: RETRO_APP_TYPE,
  title: "Haunted Retro",
  emoji: "🎃",
  tagline: "A team retrospective: write in secret, reveal together, vote with candles.",
};

/** Server plugin definition: listed in packages/server/src/apps.ts. */
export const retroPlugin: PluginDefinition<RetroState, RetroAction> = {
  appType: RETRO_APP_TYPE,
  initialState: initialRetroState,
  reducer: (state, action, participant) => retroReducer(state, action, participant),
};
