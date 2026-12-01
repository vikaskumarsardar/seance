// packages/server/src/server.ts
// Requirements: 7.2

import http from "http";
import { WebSocketServer } from "ws";
import { PrismaService } from "./prismaService.js";
import { ConnectionRegistry } from "./connectionRegistry.js";
import { PresenceManager } from "./presenceManager.js";
import { RoomActionQueue } from "./roomActionQueue.js";
import { MessageHandler } from "./messageHandler.js";
import { lockRegistry } from "./pluginRegistry.js";

export interface StartServerOptions {
  port: number;
  /** Passed for documentation purposes; Prisma reads DATABASE_URL from env directly. */
  databaseUrl?: string;
}

/**
 * Wires all server modules together and starts listening.
 *
 * Call order:
 *   1. `registerPlugin(...)` — before calling `startServer`
 *   2. `startServer(options)` — locks the plugin registry and starts the server
 *
 * Requirements: 7.2
 */
export function startServer(options: StartServerOptions): http.Server {
  // Prevent further plugin registrations once the server is starting.
  lockRegistry();

  const prisma = new PrismaService();
  const connections = new ConnectionRegistry();
  const presence = new PresenceManager();
  const queue = new RoomActionQueue();
  const handler = new MessageHandler({ prisma, connections, presence, queue });

  // HTTP server — handles both /health and WebSocket upgrades on the same port.
  const httpServer = http.createServer((req, res) => {
    if (req.method === "GET" && req.url === "/health") {
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("ok");
      return;
    }
    res.writeHead(404);
    res.end();
  });

  const wss = new WebSocketServer({ server: httpServer });

  wss.on("connection", (ws) => {
    ws.on("message", (data) => {
      handler.handleMessage(ws, data.toString());
    });

    ws.on("close", () => {
      handler.handleClose(ws);
    });

    ws.on("error", (err) => {
      console.error("[ws] socket error:", err);
    });
  });

  // Bind to 0.0.0.0 so Railway's reverse proxy can reach the server.
  httpServer.listen(options.port, "0.0.0.0", () => {
    console.log(`[seance] server listening on 0.0.0.0:${options.port}`);
  });

  return httpServer;
}
