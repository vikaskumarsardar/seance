// packages/server — Property test: presence list membership after join
// Requirements: 3.1, 4.1, 4.5

import { describe, it, expect, vi, afterEach } from "vitest";
import { EventEmitter } from "events";
import type WebSocket from "ws";
import fc from "fast-check";
import type { Participant, PluginDefinition } from "@seance/core";
import { MessageHandler } from "./messageHandler.js";
import { ConnectionRegistry } from "./connectionRegistry.js";
import { PresenceManager } from "./presenceManager.js";
import { RoomActionQueue } from "./roomActionQueue.js";
import type { PrismaService } from "./prismaService.js";
import * as pluginRegistry from "./pluginRegistry.js";

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

type FakeWs = WebSocket & { sent: string[] };

function makeWs(): FakeWs {
  const ws = new EventEmitter() as unknown as FakeWs;
  ws.sent = [];
  (ws as unknown as { readyState: number }).readyState = 1; // WebSocket.OPEN
  (ws as unknown as { send: (data: string) => void }).send = (data: string) => {
    ws.sent.push(data);
  };
  return ws;
}

type Sent = { type: string; presenceList?: Participant[]; participantId?: string };

function parseSent(ws: FakeWs): Sent[] {
  return ws.sent.map((s) => JSON.parse(s) as Sent);
}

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

const COUNTER_PLUGIN: PluginDefinition<{ count: number }, { type: "increment" }> = {
  appType: "counter",
  initialState: { count: 0 },
  reducer: (state) => state,
};

const flush = () => new Promise((r) => setTimeout(r, 0));

/** Valid display name: non-blank, at most 32 characters. */
const validName = fc
  .string({ minLength: 1, maxLength: 32 })
  .filter((s) => s.trim().length > 0);

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("Presence membership (property)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // Feature: seance-skeleton, Property 6: Presence list membership after join
  it("Property 6: each joiner appears exactly once in room_joined and in the presence_updated broadcast", async () => {
    /**
     * **Validates: Requirements 3.1, 4.1, 4.5**
     */
    vi.spyOn(pluginRegistry, "getPlugin").mockReturnValue(
      COUNTER_PLUGIN as PluginDefinition<unknown, unknown>
    );

    await fc.assert(
      fc.asyncProperty(
        // Names are unique within a room (duplicates are rejected by Req 3.x).
        fc.uniqueArray(validName, { minLength: 1, maxLength: 6 }),
        async (names) => {
          const prisma = makePrismaFake();
          const connections = new ConnectionRegistry();
          const presence = new PresenceManager();
          const queue = new RoomActionQueue();
          const handler = new MessageHandler({ prisma, connections, presence, queue });

          const roomId = "room-1";
          await prisma.createRoom(roomId, "counter", COUNTER_PLUGIN.initialState);

          const joined: FakeWs[] = [];
          const ids: string[] = [];

          for (const name of names) {
            const ws = makeWs();
            const before = joined.map((s) => s.sent.length);

            handler.handleMessage(
              ws,
              JSON.stringify({ type: "join_room", roomId, displayName: name })
            );
            await flush();

            // Joiner receives exactly one room_joined.
            const roomJoined = parseSent(ws).filter((m) => m.type === "room_joined");
            expect(roomJoined).toHaveLength(1);
            const pid = roomJoined[0].participantId as string;
            expect(typeof pid).toBe("string");

            // The returned presence list contains the joiner exactly once,
            // and every earlier joiner exactly once.
            ids.push(pid);
            const list = roomJoined[0].presenceList as Participant[];
            expect(list.filter((p) => p.participantId === pid)).toHaveLength(1);
            expect(list.find((p) => p.participantId === pid)?.displayName).toBe(name);
            expect(list.map((p) => p.participantId).sort()).toEqual([...ids].sort());

            // Every previously connected participant got a presence_updated
            // that includes the joiner exactly once.
            joined.forEach((other, i) => {
              const fresh = parseSent(other).slice(before[i]);
              const updates = fresh.filter((m) => m.type === "presence_updated");
              expect(updates).toHaveLength(1);
              const bl = updates[0].presenceList as Participant[];
              expect(bl.filter((p) => p.participantId === pid)).toHaveLength(1);
              expect(bl.map((p) => p.participantId).sort()).toEqual([...ids].sort());
            });

            joined.push(ws);
          }

          // Final server-side list has each participant exactly once.
          const finalList = presence.getPresenceList(roomId);
          expect(finalList.map((p) => p.participantId).sort()).toEqual([...ids].sort());
        }
      ),
      { numRuns: 100 }
    );
  });
});
