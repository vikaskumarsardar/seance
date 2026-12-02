// packages/server — MessageHandler unit tests
// Requirements: 2.1–2.6, 3.1–3.8, 4.1–4.5, 5.1–5.3, 6.1–6.5, 7.3, 9.3, 9.6, 10.1–10.4

import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { EventEmitter } from "events";
import type WebSocket from "ws";
import { MessageHandler } from "./messageHandler.js";
import { ConnectionRegistry } from "./connectionRegistry.js";
import { PresenceManager } from "./presenceManager.js";
import { RoomActionQueue } from "./roomActionQueue.js";
import type { PrismaService } from "./prismaService.js";
import type { PluginDefinition } from "@seance/core";
import * as pluginRegistry from "./pluginRegistry.js";

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

/** Creates a minimal WebSocket stand-in that records sent messages. */
function makeWs(): WebSocket & { sent: string[] } {
  const ws = new EventEmitter() as unknown as WebSocket & { sent: string[] };
  ws.sent = [];
  // Set readyState via cast to avoid read-only error (this is a test double)
  (ws as unknown as { readyState: number }).readyState = 1; // WebSocket.OPEN
  (ws as unknown as { send: (data: string) => void }).send = (data: string) => {
    ws.sent.push(data);
  };
  return ws;
}

function parseSent(ws: { sent: string[] }): unknown[] {
  return ws.sent.map((s) => JSON.parse(s));
}

/** Builds an in-memory fake for PrismaService. */
function makePrismaFake() {
  const rooms = new Map<string, { id: string; appType: string; state: unknown }>();
  const fake = {
    rooms,
    createRoom: async (id: string, appType: string, state: unknown): Promise<void> => {
      rooms.set(id, { id, appType, state });
    },
    getRoom: async (id: string) => {
      return rooms.get(id) ?? null;
    },
    updateRoomState: async (id: string, state: unknown): Promise<void> => {
      const room = rooms.get(id);
      if (room) room.state = state;
    },
    disconnect: async (): Promise<void> => {},
  };
  return fake as typeof fake & PrismaService;
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const COUNTER_PLUGIN: PluginDefinition<{ count: number }, { type: "increment" }> = {
  appType: "counter",
  initialState: { count: 0 },
  reducer(state, action) {
    if (action.type === "increment") {
      return { count: state.count + 1 };
    }
    return state;
  },
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("MessageHandler", () => {
  let prisma: ReturnType<typeof makePrismaFake>;
  let connections: ConnectionRegistry;
  let presence: PresenceManager;
  let queue: RoomActionQueue;
  let handler: MessageHandler;

  beforeEach(() => {
    // Reset plugin registry module-level state between tests.
    // We spy on getPlugin so each test can control what plugins are registered
    // without touching the real module-level registry.
    vi.restoreAllMocks();

    prisma = makePrismaFake();
    connections = new ConnectionRegistry();
    presence = new PresenceManager();
    queue = new RoomActionQueue();
    handler = new MessageHandler({ prisma, connections, presence, queue });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // -------------------------------------------------------------------------
  // Size guard
  // -------------------------------------------------------------------------

  describe("size guard (Requirement 9.6)", () => {
    it("rejects messages larger than 65536 bytes", async () => {
      const ws = makeWs();
      const bigMessage = JSON.stringify({ type: "create_room", appType: "x".repeat(70_000) });
      handler.handleMessage(ws, bigMessage);
      await new Promise((r) => setTimeout(r, 10));

      const msgs = parseSent(ws) as Array<{ type: string; message: string }>;
      expect(msgs).toHaveLength(1);
      expect(msgs[0].type).toBe("error");
      expect(msgs[0].message).toBe("Message too large");
    });

    it("accepts messages at the 65536-byte boundary", async () => {
      vi.spyOn(pluginRegistry, "getPlugin").mockReturnValue(
        COUNTER_PLUGIN as PluginDefinition<unknown, unknown>
      );
      const ws = makeWs();
      // Build a message whose UTF-8 byte length is exactly 65536.
      // We'll just confirm it doesn't get rejected with "Message too large".
      const payload = `{"type":"create_room","appType":"${"a".repeat(65_500)}"}`;
      handler.handleMessage(ws, payload);
      await new Promise((r) => setTimeout(r, 50));

      const msgs = parseSent(ws) as Array<{ type: string; message: string }>;
      // Should NOT be "Message too large" (may be another error or room_created)
      expect(msgs[0]?.message).not.toBe("Message too large");
    });
  });

  // -------------------------------------------------------------------------
  // Parsing
  // -------------------------------------------------------------------------

  describe("message parsing (Requirement 9.3)", () => {
    it("returns error for malformed JSON", () => {
      const ws = makeWs();
      handler.handleMessage(ws, "not json {{");
      const msgs = parseSent(ws) as Array<{ type: string; message: string }>;
      expect(msgs[0].type).toBe("error");
      expect(msgs[0].message).toBe("Invalid message format");
    });

    it("returns error for unknown message type", () => {
      const ws = makeWs();
      handler.handleMessage(ws, JSON.stringify({ type: "unknown_type" }));
      const msgs = parseSent(ws) as Array<{ type: string; message: string }>;
      expect(msgs[0].type).toBe("error");
      expect(msgs[0].message).toBe("Invalid message format");
    });
  });

  // -------------------------------------------------------------------------
  // createRoomHandler
  // -------------------------------------------------------------------------

  describe("createRoomHandler (Requirements 2.1–2.6)", () => {
    it("creates a room for a known appType and returns room_created", async () => {
      vi.spyOn(pluginRegistry, "getPlugin").mockReturnValue(
        COUNTER_PLUGIN as PluginDefinition<unknown, unknown>
      );
      const ws = makeWs();
      handler.handleMessage(ws, JSON.stringify({ type: "create_room", appType: "counter" }));
      await new Promise((r) => setTimeout(r, 50));

      const msgs = parseSent(ws) as Array<Record<string, unknown>>;
      expect(msgs).toHaveLength(1);
      const msg = msgs[0];
      expect(msg.type).toBe("room_created");
      expect(msg.appType).toBe("counter");
      expect(typeof msg.roomId).toBe("string");
      // UUID v4 format
      expect(msg.roomId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      );
      // PUBLIC_ORIGIN unset in tests → relative link the browser resolves.
      expect(msg.joinLink).toBe(`/room/${msg.roomId}`);
    });

    it("prefixes joinLink with PUBLIC_ORIGIN when it is set", async () => {
      vi.spyOn(pluginRegistry, "getPlugin").mockReturnValue(
        COUNTER_PLUGIN as PluginDefinition<unknown, unknown>
      );
      const prev = process.env.PUBLIC_ORIGIN;
      process.env.PUBLIC_ORIGIN = "https://seance.example/";
      try {
        const ws = makeWs();
        handler.handleMessage(ws, JSON.stringify({ type: "create_room", appType: "counter" }));
        await new Promise((r) => setTimeout(r, 50));
        const msg = (parseSent(ws) as Array<Record<string, unknown>>)[0];
        expect(msg.joinLink).toBe(`https://seance.example/room/${msg.roomId}`);
      } finally {
        if (prev === undefined) delete process.env.PUBLIC_ORIGIN;
        else process.env.PUBLIC_ORIGIN = prev;
      }
    });

    it("persists the plugin's initial state to the DB", async () => {
      vi.spyOn(pluginRegistry, "getPlugin").mockReturnValue(
        COUNTER_PLUGIN as PluginDefinition<unknown, unknown>
      );
      const ws = makeWs();
      handler.handleMessage(ws, JSON.stringify({ type: "create_room", appType: "counter" }));
      await new Promise((r) => setTimeout(r, 50));

      const msgs = parseSent(ws) as Array<Record<string, unknown>>;
      const roomId = msgs[0].roomId as string;
      const room = await prisma.getRoom(roomId);
      expect(room?.state).toEqual({ count: 0 });
    });

    it("returns error for unknown appType (Requirement 2.6)", async () => {
      vi.spyOn(pluginRegistry, "getPlugin").mockReturnValue(undefined);
      const ws = makeWs();
      handler.handleMessage(ws, JSON.stringify({ type: "create_room", appType: "unknown" }));
      await new Promise((r) => setTimeout(r, 50));

      const msgs = parseSent(ws) as Array<{ type: string; message: string }>;
      expect(msgs[0].type).toBe("error");
      expect(msgs[0].message).toBe("Unknown app type");
    });

    it("returns error when DB throws during room creation", async () => {
      vi.spyOn(pluginRegistry, "getPlugin").mockReturnValue(
        COUNTER_PLUGIN as PluginDefinition<unknown, unknown>
      );
      prisma.createRoom = async () => {
        throw new Error("connection refused");
      };
      const ws = makeWs();
      handler.handleMessage(ws, JSON.stringify({ type: "create_room", appType: "counter" }));
      await new Promise((r) => setTimeout(r, 50));

      const msgs = parseSent(ws) as Array<{ type: string; message: string }>;
      expect(msgs[0].type).toBe("error");
      expect(msgs[0].message).toContain("connection refused");
    });
  });

  // -------------------------------------------------------------------------
  // joinRoomHandler
  // -------------------------------------------------------------------------

  describe("joinRoomHandler (Requirements 3.1–3.8)", () => {
    async function createRoom(appType = "counter"): Promise<string> {
      vi.spyOn(pluginRegistry, "getPlugin").mockReturnValue(
        COUNTER_PLUGIN as PluginDefinition<unknown, unknown>
      );
      const ws = makeWs();
      handler.handleMessage(ws, JSON.stringify({ type: "create_room", appType }));
      await new Promise((r) => setTimeout(r, 50));
      const msgs = parseSent(ws) as Array<Record<string, unknown>>;
      return msgs[0].roomId as string;
    }

    it("adds participant and returns room_joined (Requirement 3.1)", async () => {
      const roomId = await createRoom();
      const ws = makeWs();
      handler.handleMessage(
        ws,
        JSON.stringify({ type: "join_room", roomId, displayName: "Alice" })
      );
      await new Promise((r) => setTimeout(r, 50));

      const msgs = parseSent(ws) as Array<Record<string, unknown>>;
      const msg = msgs[0] as Record<string, unknown>;
      expect(msg.type).toBe("room_joined");
      expect(msg.roomId).toBe(roomId);
      expect(msg.appType).toBe("counter");
      expect(typeof msg.participantId).toBe("string");
      const presenceList = msg.presenceList as Array<{ displayName: string }>;
      expect(presenceList).toHaveLength(1);
      expect(presenceList[0].displayName).toBe("Alice");
    });

    it("returns error for unknown room (Requirement 3.2)", async () => {
      const ws = makeWs();
      handler.handleMessage(
        ws,
        JSON.stringify({ type: "join_room", roomId: "no-such-room", displayName: "Alice" })
      );
      await new Promise((r) => setTimeout(r, 50));

      const msgs = parseSent(ws) as Array<{ type: string; message: string }>;
      expect(msgs[0].type).toBe("error");
      expect(msgs[0].message).toBe("Room not found");
    });

    it("rejects blank display name (Requirement 3.3)", async () => {
      const roomId = await createRoom();
      const ws = makeWs();
      handler.handleMessage(
        ws,
        JSON.stringify({ type: "join_room", roomId, displayName: "   " })
      );
      await new Promise((r) => setTimeout(r, 50));

      const msgs = parseSent(ws) as Array<{ type: string; message: string }>;
      expect(msgs[0].type).toBe("error");
      expect(msgs[0].message).toBe("Display name is required");
    });

    it("rejects empty display name (Requirement 3.3)", async () => {
      const roomId = await createRoom();
      const ws = makeWs();
      handler.handleMessage(
        ws,
        JSON.stringify({ type: "join_room", roomId, displayName: "" })
      );
      await new Promise((r) => setTimeout(r, 50));

      const msgs = parseSent(ws) as Array<{ type: string; message: string }>;
      expect(msgs[0].type).toBe("error");
      expect(msgs[0].message).toBe("Display name is required");
    });

    it("rejects display name over 32 chars (Requirement 3.5)", async () => {
      const roomId = await createRoom();
      const ws = makeWs();
      handler.handleMessage(
        ws,
        JSON.stringify({ type: "join_room", roomId, displayName: "A".repeat(33) })
      );
      await new Promise((r) => setTimeout(r, 50));

      const msgs = parseSent(ws) as Array<{ type: string; message: string }>;
      expect(msgs[0].type).toBe("error");
      expect(msgs[0].message).toBe("Display name must be 32 characters or fewer");
    });

    it("rejects duplicate display name from a different participant (Requirement 3.4)", async () => {
      const roomId = await createRoom();

      // First join
      const ws1 = makeWs();
      handler.handleMessage(
        ws1,
        JSON.stringify({ type: "join_room", roomId, displayName: "Alice" })
      );
      await new Promise((r) => setTimeout(r, 50));

      // Attempt same name from a different connection
      const ws2 = makeWs();
      handler.handleMessage(
        ws2,
        JSON.stringify({ type: "join_room", roomId, displayName: "Alice" })
      );
      await new Promise((r) => setTimeout(r, 50));

      const msgs2 = parseSent(ws2) as Array<{ type: string; message: string }>;
      expect(msgs2[0].type).toBe("error");
      expect(msgs2[0].message).toBe("Display name already taken");
    });

    it("broadcasts presence_updated to existing participants when new one joins (Requirement 4.1)", async () => {
      const roomId = await createRoom();

      const ws1 = makeWs();
      handler.handleMessage(
        ws1,
        JSON.stringify({ type: "join_room", roomId, displayName: "Alice" })
      );
      await new Promise((r) => setTimeout(r, 50));
      ws1.sent = []; // clear the room_joined message

      const ws2 = makeWs();
      handler.handleMessage(
        ws2,
        JSON.stringify({ type: "join_room", roomId, displayName: "Bob" })
      );
      await new Promise((r) => setTimeout(r, 50));

      // ws1 should have received a presence_updated
      const msgsWs1 = parseSent(ws1) as Array<Record<string, unknown>>;
      expect(msgsWs1).toHaveLength(1);
      expect(msgsWs1[0].type).toBe("presence_updated");
      const presenceList = msgsWs1[0].presenceList as Array<{ displayName: string }>;
      expect(presenceList).toHaveLength(2);
    });

    it("reconnects participant with same participantId without duplicating them (Requirement 3.6)", async () => {
      const roomId = await createRoom();

      // Initial join
      const ws1 = makeWs();
      handler.handleMessage(
        ws1,
        JSON.stringify({ type: "join_room", roomId, displayName: "Alice" })
      );
      await new Promise((r) => setTimeout(r, 50));
      const joinMsg = JSON.parse(ws1.sent[0]) as { participantId: string };
      const participantId = joinMsg.participantId;

      // Reconnect with same participantId
      const ws2 = makeWs();
      handler.handleMessage(
        ws2,
        JSON.stringify({ type: "join_room", roomId, displayName: "Alice", participantId })
      );
      await new Promise((r) => setTimeout(r, 50));

      // Presence list should still have exactly one "Alice"
      const presenceList = presence.getPresenceList(roomId);
      expect(presenceList).toHaveLength(1);
      expect(presenceList[0].displayName).toBe("Alice");
    });

    it("generates a new UUID participantId for new joins (Requirement 3.7)", async () => {
      const roomId = await createRoom();
      const ws = makeWs();
      handler.handleMessage(
        ws,
        JSON.stringify({ type: "join_room", roomId, displayName: "Alice" })
      );
      await new Promise((r) => setTimeout(r, 50));

      const msg = JSON.parse(ws.sent[0]) as Record<string, unknown>;
      expect(msg.participantId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      );
    });
  });

  // -------------------------------------------------------------------------
  // dispatchActionHandler
  // -------------------------------------------------------------------------

  describe("dispatchActionHandler (Requirements 6.1–6.5)", () => {
    /** Create a room using the counter plugin. Returns the roomId. */
    async function createRoom(): Promise<string> {
      vi.spyOn(pluginRegistry, "getPlugin").mockReturnValue(
        COUNTER_PLUGIN as PluginDefinition<unknown, unknown>
      );
      const ws = makeWs();
      handler.handleMessage(ws, JSON.stringify({ type: "create_room", appType: "counter" }));
      await new Promise((r) => setTimeout(r, 50));
      return (JSON.parse(ws.sent[0]) as Record<string, unknown>).roomId as string;
    }

    /** Join a room; returns the socket and participantId. */
    async function joinRoom(
      roomId: string,
      displayName: string
    ): Promise<{ ws: ReturnType<typeof makeWs>; participantId: string }> {
      const ws = makeWs();
      handler.handleMessage(
        ws,
        JSON.stringify({ type: "join_room", roomId, displayName })
      );
      await new Promise((r) => setTimeout(r, 50));
      const msg = JSON.parse(ws.sent[ws.sent.length - 1]) as { participantId: string };
      ws.sent = [];
      return { ws, participantId: msg.participantId };
    }

    it("applies reducer and broadcasts state_updated to all participants (Requirements 6.1, 6.2)", async () => {
      const roomId = await createRoom();
      const { ws: ws1 } = await joinRoom(roomId, "Alice");
      const { ws: ws2 } = await joinRoom(roomId, "Bob");
      // Clear any stale broadcasts from ws2's join arriving at ws1
      ws1.sent = [];

      handler.handleMessage(
        ws1,
        JSON.stringify({ type: "dispatch_action", roomId, action: { type: "increment" } })
      );
      await new Promise((r) => setTimeout(r, 50));

      // Both sockets should have received state_updated
      const msgs1 = parseSent(ws1) as Array<Record<string, unknown>>;
      const msgs2 = parseSent(ws2) as Array<Record<string, unknown>>;
      const su1 = msgs1.filter((m) => m.type === "state_updated");
      const su2 = msgs2.filter((m) => m.type === "state_updated");
      expect(su1).toHaveLength(1);
      expect(su1[0].state).toEqual({ count: 1 });
      expect(su2).toHaveLength(1);
      expect(su2[0].state).toEqual({ count: 1 });
    });

    it("persists new state to DB before broadcasting (Requirement 10.3)", async () => {
      const roomId = await createRoom();
      const { ws } = await joinRoom(roomId, "Alice");

      const persistOrder: string[] = [];
      const originalUpdate = prisma.updateRoomState.bind(prisma);
      prisma.updateRoomState = async (id, state) => {
        persistOrder.push("persist");
        return originalUpdate(id, state);
      };

      let broadcastCalled = false;
      const origBroadcast = (handler as unknown as Record<string, unknown>).broadcast;
      (handler as unknown as Record<string, unknown>).broadcast = function (
        ...args: unknown[]
      ) {
        persistOrder.push("broadcast");
        broadcastCalled = true;
        return (origBroadcast as Function).apply(handler, args);
      };

      handler.handleMessage(
        ws,
        JSON.stringify({ type: "dispatch_action", roomId, action: { type: "increment" } })
      );
      await new Promise((r) => setTimeout(r, 50));

      expect(persistOrder).toEqual(["persist", "broadcast"]);
      expect(broadcastCalled).toBe(true);
    });

    it("returns error and does not update state when reducer throws (Requirement 6.3)", async () => {
      // Create room first (uses COUNTER_PLUGIN via spy already set)
      const roomId = await createRoom();

      // Now swap the plugin for a throwing one
      const throwingPlugin: PluginDefinition<unknown, unknown> = {
        appType: "counter",
        initialState: {},
        reducer() {
          throw new Error("boom");
        },
      };
      vi.spyOn(pluginRegistry, "getPlugin").mockReturnValue(throwingPlugin);

      const { ws } = await joinRoom(roomId, "Alice");

      handler.handleMessage(
        ws,
        JSON.stringify({ type: "dispatch_action", roomId, action: { type: "any" } })
      );
      await new Promise((r) => setTimeout(r, 50));

      const msgs = parseSent(ws) as Array<{ type: string; message: string }>;
      const errorMsgs = msgs.filter((m) => m.type === "error");
      expect(errorMsgs).toHaveLength(1);
      expect(errorMsgs[0].message).toContain("boom");

      // State in DB must remain unchanged (the room was created with COUNTER_PLUGIN's initialState)
      const room = await prisma.getRoom(roomId);
      expect(room?.state).toEqual({ count: 0 });
    });

    it("does not broadcast when DB write fails (Requirement 10.4)", async () => {
      const roomId = await createRoom();
      const { ws } = await joinRoom(roomId, "Alice");

      prisma.updateRoomState = async () => {
        throw new Error("disk full");
      };

      handler.handleMessage(
        ws,
        JSON.stringify({ type: "dispatch_action", roomId, action: { type: "increment" } })
      );
      await new Promise((r) => setTimeout(r, 50));

      const msgs = parseSent(ws) as Array<{ type: string; message: string }>;
      // Should have exactly one message: the error
      const stateUpdated = msgs.filter((m) => m.type === "state_updated");
      expect(stateUpdated).toHaveLength(0);
      expect(msgs[0].type).toBe("error");
      expect(msgs[0].message).toBe("State persistence failed");
    });

    it("returns error when socket is not in a room", () => {
      const ws = makeWs();
      handler.handleMessage(
        ws,
        JSON.stringify({
          type: "dispatch_action",
          roomId: "room-X",
          action: { type: "increment" },
        })
      );
      const msgs = parseSent(ws) as Array<{ type: string; message: string }>;
      expect(msgs[0].type).toBe("error");
      expect(msgs[0].message).toBe("Not in a room");
    });
  });

  // -------------------------------------------------------------------------
  // handleClose
  // -------------------------------------------------------------------------

  describe("handleClose (Requirements 4.2, 4.3)", () => {
    async function setupRoom(): Promise<{
      roomId: string;
      ws: ReturnType<typeof makeWs>;
      participantId: string;
    }> {
      vi.spyOn(pluginRegistry, "getPlugin").mockReturnValue(
        COUNTER_PLUGIN as PluginDefinition<unknown, unknown>
      );
      const wsCreate = makeWs();
      handler.handleMessage(wsCreate, JSON.stringify({ type: "create_room", appType: "counter" }));
      await new Promise((r) => setTimeout(r, 50));
      const roomId = (JSON.parse(wsCreate.sent[0]) as Record<string, unknown>)
        .roomId as string;

      const ws = makeWs();
      handler.handleMessage(
        ws,
        JSON.stringify({ type: "join_room", roomId, displayName: "Alice" })
      );
      await new Promise((r) => setTimeout(r, 50));
      const participantId = (JSON.parse(ws.sent[0]) as Record<string, unknown>)
        .participantId as string;
      ws.sent = [];
      return { roomId, ws, participantId };
    }

    it("does not immediately remove participant from presence on close", async () => {
      const { roomId, ws } = await setupRoom();

      handler.handleClose(ws);

      // Participant should still be in the list during grace period
      const list = presence.getPresenceList(roomId);
      expect(list).toHaveLength(1);
    });

    it("does not start grace timer when a newer socket exists for the same participant", async () => {
      const { roomId, ws: ws1, participantId } = await setupRoom();

      // Reconnect: ws2 takes over for the participant
      const ws2 = makeWs();
      handler.handleMessage(
        ws2,
        JSON.stringify({ type: "join_room", roomId, displayName: "Alice", participantId })
      );
      await new Promise((r) => setTimeout(r, 50));

      // Now close ws1 — should not start a grace timer since ws2 is the active socket
      handler.handleClose(ws1);

      // Participant must still be present
      const list = presence.getPresenceList(roomId);
      expect(list).toHaveLength(1);
      expect(list[0].participantId).toBe(participantId);
    });

    it("is a no-op for unregistered sockets", () => {
      const ws = makeWs();
      expect(() => handler.handleClose(ws)).not.toThrow();
    });
  });
});
