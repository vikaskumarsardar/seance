// @seance/haunted-retro — framework-free entry (safe to import on the server).
// The React component lives in "@seance/haunted-retro/client".

import type { PluginDefinition } from "@seance/core";
import { initialRetroState, retroReducer, type RetroAction, type RetroState } from "./reducer.js";

export * from "./reducer.js";

export const RETRO_APP_TYPE = "haunted-retro";

/** Server plugin definition: pass to `registerPlugin` in packages/server/src/main.ts. */
export const retroPlugin: PluginDefinition<RetroState, RetroAction> = {
  appType: RETRO_APP_TYPE,
  initialState: initialRetroState,
  reducer: (state, action, participant) => retroReducer(state, action, participant),
};
