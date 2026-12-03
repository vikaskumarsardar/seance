// packages/server — blank display name property test
// Feature: seance-skeleton, Property 2: Blank display name rejection

import fc from "fast-check";
import { describe, it, expect } from "vitest";
import { EventEmitter } from "events";
import type WebSocket from "ws";
import { MessageHandler } from "./messageHandler.js";
import { ConnectionRegistry } from "./connectionRegistry.js";
import { PresenceManager } from "./presenceManager.js";
import { RoomActionQueue } from "./roomActionQueue.js";
import type { PrismaService } from "./prismaService.js";
import { isBlank, isOverLength } from "./validation.js";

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

const WHITESPACE_CHARS = [
  " ", "\t", "\n", "\r", "\v", "\f", "\u00a0", "\u2003", "\u2028", "\u3000", "\ufeff",
];

/** Empty string or any string made only of whitespace characters. */
const blankName = fc.array(fc.constantFrom(...WHITESPACE_CHARS), { maxLength: 40 }).map((c) => c.join(""));

describe("display name properties", () => {
  /**
   * **Validates: Requirements 3.3**
   */
  it("Property 2: blank display names are rejected with no presence mutation", async () => {
    await fc.assert(
      fc.asyncProperty(
        blankName,
        fc.option(fc.uuid(), { nil: undefined }),
        async (displayName, participantId) => {
          expect(isBlank(displayName)).toBe(true);

          const prisma = makePrismaFake();
          const connections = new ConnectionRegistry();
          const presence = new PresenceManager();
          const handler = new MessageHandler({
            prisma,
            connections,
            presence,
            queue: new RoomActionQueue(),
          });

          const roomId = crypto.randomUUID();
          await prisma.createRoom(roomId, "counter", {});

          const ws = makeWs();
          handler.handleMessage(
            ws,
            JSON.stringify({ type: "join_room", roomId, displayName, participantId }),
          );
          await new Promise((r) => setTimeout(r, 0));

          const msgs = ws.sent.map((s) => JSON.parse(s) as { type: string });
          expect(msgs).toHaveLength(1);
          expect(msgs[0].type).toBe("error");
          expect(presence.getPresenceList(roomId)).toEqual([]);
          expect(connections.getParticipantMeta(ws)).toBeUndefined();
          expect(connections.getRoomSockets(roomId).size).toBe(0);
        },
      ),
      { numRuns: 100 },
    );
  });
});

// Feature: seance-skeleton, Property 3: Display name length enforcement
describe("display name length properties", () => {
  /**
   * **Validates: Requirements 3.5**
   */
  it("Property 3: display names over 32 characters are rejected with no presence mutation", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.string({ minLength: 33, maxLength: 200 }),
        fc.option(fc.uuid(), { nil: undefined }),
        async (displayName, participantId) => {
          expect(isOverLength(displayName)).toBe(true);

          const prisma = makePrismaFake();
          const connections = new ConnectionRegistry();
          const presence = new PresenceManager();
          const handler = new MessageHandler({
            prisma,
            connections,
            presence,
            queue: new RoomActionQueue(),
          });

          const roomId = crypto.randomUUID();
          await prisma.createRoom(roomId, "counter", {});

          const ws = makeWs();
          handler.handleMessage(
            ws,
            JSON.stringify({ type: "join_room", roomId, displayName, participantId }),
          );
          await new Promise((r) => setTimeout(r, 0));

          const msgs = ws.sent.map((s) => JSON.parse(s) as { type: string });
          expect(msgs).toHaveLength(1);
          expect(msgs[0].type).toBe("error");
          expect(presence.getPresenceList(roomId)).toEqual([]);
          expect(connections.getParticipantMeta(ws)).toBeUndefined();
          expect(connections.getRoomSockets(roomId).size).toBe(0);
        },
      ),
      { numRuns: 100 },
    );
  });
});
