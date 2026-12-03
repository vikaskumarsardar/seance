// Feature: seance-skeleton, Property 4: Reducer error isolation
// For any current Shared_State and any Action where the Plugin Reducer throws,
// the stored and in-memory state remain unchanged, no state_updated is sent to
// anyone, and only the dispatcher receives an error.
// **Validates: Requirements 6.3, 10.4**

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { EventEmitter } from "events";
import type WebSocket from "ws";
import fc from "fast-check";
import type { PluginDefinition } from "@seance/core";
import { MessageHandler } from "./messageHandler.js";
import { ConnectionRegistry } from "./connectionRegistry.js";
import { PresenceManager } from "./presenceManager.js";
import { RoomActionQueue } from "./roomActionQueue.js";
import type { PrismaService } from "./prismaService.js";
import * as pluginRegistry from "./pluginRegistry.js";

type FakeWs = WebSocket & { sent: string[] };

function makeWs(): FakeWs {
  const ws = new EventEmitter() as unknown as FakeWs;
  ws.sent = [];
  (ws as unknown as { readyState: number }).readyState = 1; // OPEN
  (ws as unknown as { send: (d: string) => void }).send = (d: string) => {
    ws.sent.push(d);
  };
  return ws;
}

const parseSent = (ws: { sent: string[] }) =>
  ws.sent.map((s) => JSON.parse(s) as { type: string; message?: string; state?: unknown });

function makePrismaFake() {
  const rooms = new Map<string, { id: string; appType: string; state: unknown }>();
  const writes: unknown[] = [];
  const fake = {
    rooms,
    writes,
    createRoom: async (id: string, appType: string, state: unknown) => {
      rooms.set(id, { id, appType, state });
    },
    getRoom: async (id: string) => rooms.get(id) ?? null,
    updateRoomState: async (id: string, state: unknown) => {
      writes.push(state);
      const room = rooms.get(id);
      if (room) room.state = state;
    },
    disconnect: async () => {},
  };
  return fake as typeof fake & PrismaService;
}

async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
}

const throwingPlugin: PluginDefinition<unknown, unknown> = {
  appType: "thrower",
  initialState: {},
  reducer() {
    throw new Error("boom");
  },
};

const jsonLeaf = fc.oneof(
  fc.integer(),
  fc.string(),
  fc.boolean(),
  fc.constant(null)
);
const stateArb = fc.dictionary(fc.stringMatching(/^[a-z]{1,8}$/), jsonLeaf, { maxKeys: 6 });
const actionArb = fc.oneof(
  jsonLeaf,
  fc.dictionary(fc.stringMatching(/^[a-z]{1,8}$/), jsonLeaf, { maxKeys: 4 })
);

describe("Property 4: Reducer error isolation", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("leaves state untouched, broadcasts nothing, and errors only the dispatcher", async () => {
    await fc.assert(
      fc.asyncProperty(
        stateArb,
        actionArb,
        fc.integer({ min: 1, max: 4 }), // participants
        fc.nat({ max: 3 }), // dispatcher index seed
        async (initialState, action, participants, seed) => {
          vi.spyOn(pluginRegistry, "getPlugin").mockReturnValue(throwingPlugin);
          const prisma = makePrismaFake();
          const handler = new MessageHandler({
            prisma,
            connections: new ConnectionRegistry(),
            presence: new PresenceManager(),
            queue: new RoomActionQueue(),
          });

          const roomId = "room-1";
          await prisma.createRoom(roomId, throwingPlugin.appType, initialState);
          const snapshot = structuredClone(initialState);

          const sockets: FakeWs[] = [];
          for (let i = 0; i < participants; i++) {
            const ws = makeWs();
            handler.handleMessage(
              ws,
              JSON.stringify({ type: "join_room", roomId, displayName: `P${i}` })
            );
            await flush();
            sockets.push(ws);
          }
          sockets.forEach((s) => (s.sent = []));

          const dispatcher = sockets[seed % participants];
          handler.handleMessage(
            dispatcher,
            JSON.stringify({ type: "dispatch_action", roomId, action })
          );
          await flush();

          // Persisted state unchanged and never written.
          expect(prisma.rooms.get(roomId)?.state).toEqual(snapshot);
          expect(prisma.writes).toHaveLength(0);

          for (const ws of sockets) {
            const msgs = parseSent(ws);
            expect(msgs.some((m) => m.type === "state_updated")).toBe(false);
            if (ws === dispatcher) {
              expect(msgs).toHaveLength(1);
              expect(msgs[0].type).toBe("error");
              expect(msgs[0].message).toBe("Plugin error: boom");
            } else {
              expect(msgs).toHaveLength(0);
            }
          }

          // In-memory (cached) state unchanged: a new joiner sees the original.
          const late = makeWs();
          handler.handleMessage(
            late,
            JSON.stringify({ type: "join_room", roomId, displayName: "Late" })
          );
          await flush();
          const joined = parseSent(late).find((m) => m.type === "room_joined");
          expect(joined?.state).toEqual(snapshot);
        }
      ),
      { numRuns: 100 }
    );
  });
});
