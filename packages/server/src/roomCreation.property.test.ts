// packages/server — room creation response invariants property test
// Feature: seance-skeleton, Property 9: Room creation response invariants
// Validates: Requirements 2.1, 2.2, 2.3, 2.5, 5.1

import fc from "fast-check";
import { describe, it, expect } from "vitest";
import { EventEmitter } from "events";
import type WebSocket from "ws";
import { MessageHandler } from "./messageHandler.js";
import { ConnectionRegistry } from "./connectionRegistry.js";
import { PresenceManager } from "./presenceManager.js";
import { RoomActionQueue } from "./roomActionQueue.js";
import { registerPlugin } from "./pluginRegistry.js";
import type { PrismaService } from "./prismaService.js";

function makeWs(): WebSocket & { sent: string[] } {
  const ws = new EventEmitter() as unknown as WebSocket & { sent: string[] };
  ws.sent = [];
  (ws as unknown as { readyState: number }).readyState = 1; // OPEN
  (ws as unknown as { send: (data: string) => void }).send = (data: string) => {
    ws.sent.push(data);
  };
  return ws;
}

/** In-memory fake for PrismaService. */
function makePrismaFake() {
  const rooms = new Map<string, { id: string; appType: string; state: unknown }>();
  const fake = {
    rooms,
    createRoom: async (id: string, appType: string, state: unknown): Promise<void> => {
      rooms.set(id, { id, appType, state });
    },
    getRoom: async (id: string) => rooms.get(id) ?? null,
    updateRoomState: async (id: string, state: unknown): Promise<void> => {
      const room = rooms.get(id);
      if (room) room.state = state;
    },
    disconnect: async (): Promise<void> => {},
  };
  return fake as typeof fake & PrismaService;
}

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Waits until the socket has received at least one message. */
async function waitForMessage(ws: { sent: string[] }): Promise<void> {
  for (let i = 0; i < 200 && ws.sent.length === 0; i++) {
    await new Promise((r) => setTimeout(r, 1));
  }
}

describe("Property 9: Room creation response invariants", () => {
  it("roomId is UUID v4, joinLink is {origin}/room/{roomId}, persisted state equals plugin initialState", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.uniqueArray(fc.stringMatching(/^[a-z][a-z0-9-]{0,15}$/), {
          minLength: 1,
          maxLength: 5,
        }),
        fc.jsonValue(),
        fc.constantFrom("", "https://seance.example", "http://localhost:3000"),
        fc.nat(),
        async (appTypes, rawInitial, origin, pick) => {
          // JSON round-trip so the expected value is what a JSON store would hold.
          const initialState = JSON.parse(JSON.stringify(rawInitial ?? null));
          const appType = appTypes[pick % appTypes.length];
          for (const t of appTypes) {
            registerPlugin({
              appType: t,
              initialState: t === appType ? initialState : { other: t },
              reducer: (s: unknown) => s,
            });
          }

          const prisma = makePrismaFake();
          const handler = new MessageHandler({
            prisma,
            connections: new ConnectionRegistry(),
            presence: new PresenceManager(),
            queue: new RoomActionQueue(),
          });

          const prev = process.env.PUBLIC_ORIGIN;
          if (origin === "") delete process.env.PUBLIC_ORIGIN;
          else process.env.PUBLIC_ORIGIN = origin;
          try {
            const ws = makeWs();
            handler.handleMessage(ws, JSON.stringify({ type: "create_room", appType }));
            await waitForMessage(ws);

            expect(ws.sent).toHaveLength(1);
            const msg = JSON.parse(ws.sent[0]) as Record<string, unknown>;
            expect(msg.type).toBe("room_created");
            expect(msg.appType).toBe(appType);
            expect(typeof msg.roomId).toBe("string");
            const roomId = msg.roomId as string;
            expect(roomId).toMatch(UUID_V4);
            expect(msg.joinLink).toBe(`${origin}/room/${roomId}`);

            const room = await prisma.getRoom(roomId);
            expect(room?.appType).toBe(appType);
            expect(room?.state).toEqual(initialState);
          } finally {
            if (prev === undefined) delete process.env.PUBLIC_ORIGIN;
            else process.env.PUBLIC_ORIGIN = prev;
          }
        }
      ),
      { numRuns: 100 }
    );
  });
});
