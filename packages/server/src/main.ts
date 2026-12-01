// packages/server/src/main.ts
// Runnable entry point — loads .env, registers built-in plugins, starts server.

import "dotenv/config";
import { registerPlugin } from "./pluginRegistry.js";
import { startServer } from "./server.js";
import { ouijaPlugin } from "@seance/ouija";
import { retroPlugin } from "@seance/haunted-retro";

// ---------------------------------------------------------------------------
// Built-in demo plugin: "counter"
// State:  { count: number }
// Action: { type: 'inc' } | { type: 'dec' }
// ---------------------------------------------------------------------------
registerPlugin({
  appType: "counter",
  initialState: { count: 0 },
  reducer(state: { count: number }, action: { type: string }) {
    switch (action.type) {
      case "inc":
        return { count: state.count + 1 };
      case "dec":
        return { count: state.count - 1 };
      default:
        return state;
    }
  },
});

// App: collaborative Ouija board (apps/ouija)
registerPlugin(ouijaPlugin);

// App: haunted team retrospective board (apps/haunted-retro)
registerPlugin(retroPlugin);

const port = parseInt(process.env.PORT ?? "3001", 10);
startServer({ port });

console.log(`[seance] main started, port=${port}`);
