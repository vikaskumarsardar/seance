// packages/server/src/main.ts
// Runnable entry point: loads .env, registers the selected apps, starts the server.

import "dotenv/config";
import { registerPlugin } from "./pluginRegistry.js";
import { startServer } from "./server.js";
import { selectApps } from "./apps.js";

const apps = selectApps(process.env.SEANCE_APPS);
for (const app of apps) registerPlugin(app);

const port = parseInt(process.env.PORT ?? "3001", 10);
startServer({ port });

console.log(`[seance] serving apps: ${apps.map((a) => a.appType).join(", ")} on port ${port}`);
