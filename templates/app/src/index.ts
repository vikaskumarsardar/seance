// @seance/__APP_NAME__ — framework-free entry (safe to import on the server).
// The React component lives in "@seance/__APP_NAME__/client".

import type { AppMeta, PluginDefinition } from "@seance/core";
import { initialState, reducer, type Action, type State } from "./reducer.js";

export * from "./reducer.js";

export const __CAMEL__Meta: AppMeta = {
  appType: "__APP_NAME__",
  title: "__APP_TITLE__",
  emoji: "🕯️",
  tagline: "A brand-new app on Séance. Edit src/reducer.ts and src/client/App.tsx to make it yours.",
};

/** Server plugin definition, listed in packages/server/src/apps.ts. */
export const __CAMEL__Plugin: PluginDefinition<State, Action> = {
  appType: __CAMEL__Meta.appType,
  initialState,
  reducer: (state, action, participant) => reducer(state, action, participant),
};
