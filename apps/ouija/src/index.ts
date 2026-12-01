// @seance/ouija — framework-free entry (safe to import on the server).
// The React component lives in "@seance/ouija/client".

import type { PluginDefinition } from "@seance/core";
import { initialOuijaState, ouijaReducer, type OuijaAction, type OuijaState } from "./reducer.js";

export * from "./board.js";
export * from "./reducer.js";

export const OUIJA_APP_TYPE = "ouija";

/** Server plugin definition: pass to `registerPlugin` in packages/server/src/main.ts. */
export const ouijaPlugin: PluginDefinition<OuijaState, OuijaAction> = {
  appType: OUIJA_APP_TYPE,
  initialState: initialOuijaState,
  reducer: (state, action, participant) => ouijaReducer(state, action, participant),
};
