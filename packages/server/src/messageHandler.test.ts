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
import fc from "fast-check";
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

// ---------------------------------------------------------------------------
// Shared property-test harness (reused by the template-dx property tests)
// ---------------------------------------------------------------------------

type CounterState = { count: number };
type CounterAction = { type: "inc" } | { type: "tick" };

/** "tick" is ephemeral, "inc" is persisted. */
const EPHEMERAL_COUNTER_PLUGIN: PluginDefinition<CounterState, CounterAction> = {
  appType: "ephemeral-counter",
  initialState: { count: 0 },
  reducer(state, action) {
    return action.type === "inc" || action.type === "tick"
      ? { count: state.count + 1 }
      : state;
  },
  ephemeralActions: ["tick"],
};

/** Lets all pending promise continuations and queued room tasks settle. */
async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
}

/**
 * Builds a fresh handler with a Prisma fake whose `getRoom` / `updateRoomState`
 * calls are counted per room, and the ephemeral counter plugin registered.
 * Call once per property run so no state leaks between runs.
 */
function makeHarness() {
  vi.spyOn(pluginRegistry, "getPlugin").mockReturnValue(
    EPHEMERAL_COUNTER_PLUGIN as PluginDefinition<unknown, unknown>
  );
  const prisma = makePrismaFake();
  const connections = new ConnectionRegistry();
  const presence = new PresenceManager();
  const queue = new RoomActionQueue();
  const handler = new MessageHandler({ prisma, connections, presence, queue });

  const getRoomCalls = new Map<string, number>();
  const updateCalls: Array<{ roomId: string; state: unknown }> = [];
  const origGet = prisma.getRoom.bind(prisma);
  const origUpdate = prisma.updateRoomState.bind(prisma);
  prisma.getRoom = async (id: string) => {
    getRoomCalls.set(id, (getRoomCalls.get(id) ?? 0) + 1);
    return origGet(id);
  };
  prisma.updateRoomState = async (id: string, state: unknown) => {
    updateCalls.push({ roomId: id, state });
    return origUpdate(id, state);
  };

  let roomSeq = 0;
  let nameSeq = 0;
  const harness = {
    prisma,
    handler,
    presence,
    connections,
    getRoomCalls,
    updateCalls,
    /** Seeds a room directly in the fake DB (no `create_room` round trip). */
    async createRoom(): Promise<string> {
      const roomId = `room-${roomSeq++}`;
      await prisma.createRoom(roomId, EPHEMERAL_COUNTER_PLUGIN.appType, { count: 0 });
      return roomId;
    },
    /** Joins a new participant with a unique name; sent messages are cleared. */
    async join(roomId: string) {
      const ws = makeWs();
      handler.handleMessage(
        ws,
        JSON.stringify({ type: "join_room", roomId, displayName: `P${nameSeq++}` })
      );
      await flush();
      const joined = parseSent(ws).find(
        (m) => (m as { type: string }).type === "room_joined"
      ) as { participantId: string; state: unknown } | undefined;
      const sentOnJoin = parseSent(ws);
      ws.sent = [];
      return { ws, participantId: joined?.participantId, joined, sentOnJoin };
    },
    async dispatch(ws: ReturnType<typeof makeWs>, roomId: string, action: CounterAction) {
      handler.handleMessage(ws, JSON.stringify({ type: "dispatch_action", roomId, action }));
      await flush();
    },
  };
  return harness;
}

describe("MessageHandler properties (template-dx)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // Feature: template-dx, Property 2: Room state is read from the database exactly once per room
  it("Property 2: reads each room from the database exactly once", async () => {
    /**
     * **Validates: Requirements 2.1, 2.2, 2.3, 5.3, 11.1, 11.2**
     */
    const opArb = fc.record({
      room: fc.integer({ min: 0, max: 1 }),
      kind: fc.constantFrom("join", "tick", "inc"),
    });
    await fc.assert(
      fc.asyncProperty(fc.array(opArb, { minLength: 1, maxLength: 12 }), async (ops) => {
        const h = makeHarness();
        const roomIds = [await h.createRoom(), await h.createRoom()];
        const members = new Map<number, ReturnType<typeof makeWs>>();
        const touched = new Set<string>();

        for (const op of ops) {
          const roomId = roomIds[op.room];
          let ws = members.get(op.room);
          if (op.kind === "join" || !ws) {
            const { ws: joinedWs } = await h.join(roomId);
            members.set(op.room, joinedWs);
            ws = joinedWs;
            touched.add(roomId);
            if (op.kind === "join") continue;
          }
          await h.dispatch(ws, roomId, { type: op.kind as "tick" | "inc" });
        }

        for (const roomId of touched) {
          expect(h.getRoomCalls.get(roomId)).toBe(1);
        }
        for (const roomId of roomIds) {
          if (!touched.has(roomId)) expect(h.getRoomCalls.get(roomId)).toBeUndefined();
        }
      }),
      { numRuns: 100 }
    );
  });
  // Feature: template-dx, Property 3: A failed initial load leaves no cache entry and errors only the dispatcher
  it("Property 3: a failed initial load leaves no cache entry and errors only the requester", async () => {
    /**
     * **Validates: Requirements 2.4, 2.5, 11.4**
     */
    const cacheOf = (h: ReturnType<typeof makeHarness>) =>
      (h.handler as unknown as { stateCache: Map<string, unknown> }).stateCache;
    const errorsOf = (msgs: unknown[]) =>
      msgs.filter((m) => (m as { type: string }).type === "error");

    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom("notFound", "throws"),
        fc.constantFrom("join", "dispatch"),
        fc.constantFrom("tick", "inc"),
        fc.integer({ min: 1, max: 3 }),
        async (failure, via, actionType, retries) => {
          const h = makeHarness();
          const roomId = await h.createRoom();
          const origGet = h.prisma.getRoom.bind(h.prisma);
          const breakLoad = () => {
            h.prisma.getRoom = async (id: string) => {
              h.getRoomCalls.set(id, (h.getRoomCalls.get(id) ?? 0) + 1);
              if (failure === "throws") throw new Error("db down");
              return null;
            };
          };

          if (via === "join") {
            breakLoad();
            for (let i = 1; i <= retries; i++) {
              const { sentOnJoin } = await h.join(roomId);
              expect(errorsOf(sentOnJoin)).toHaveLength(1);
              expect(sentOnJoin).toHaveLength(1);
              expect(cacheOf(h).has(roomId)).toBe(false);
              // every attempt retries the load
              expect(h.getRoomCalls.get(roomId)).toBe(i);
            }
            expect(h.updateCalls).toHaveLength(0);
            return;
          }

          // dispatch: two members joined, then the cache entry disappears
          const a = await h.join(roomId);
          const b = await h.join(roomId);
          a.ws.sent = [];
          b.ws.sent = [];
          cacheOf(h).delete(roomId);
          breakLoad();
          const before = h.getRoomCalls.get(roomId) ?? 0;

          for (let i = 1; i <= retries; i++) {
            await h.dispatch(a.ws, roomId, { type: actionType as "tick" | "inc" });
            expect(cacheOf(h).has(roomId)).toBe(false);
            expect(h.getRoomCalls.get(roomId)).toBe(before + i);
          }
          const aMsgs = parseSent(a.ws);
          expect(aMsgs).toHaveLength(retries);
          expect(errorsOf(aMsgs)).toHaveLength(retries);
          expect(b.ws.sent).toHaveLength(0);
          expect(h.updateCalls).toHaveLength(0);

          // once the store recovers, the next action loads again and succeeds
          h.prisma.getRoom = origGet; // already counts calls
          a.ws.sent = [];
          await h.dispatch(a.ws, roomId, { type: actionType as "tick" | "inc" });
          expect(h.getRoomCalls.get(roomId)).toBe(before + retries + 1);
          expect(
            parseSent(b.ws).filter((m) => (m as { type: string }).type === "state_updated")
          ).toHaveLength(1);
        }
      ),
      { numRuns: 100 }
    );
  });

  // Feature: template-dx, Property 4: Ephemeral actions broadcast the reducer result without persisting
  it("Property 4: ephemeral actions broadcast the reducer result without persisting", async () => {
    /**
     * **Validates: Requirements 3.3, 3.4, 5.1**
     */
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 4 }), // participants
        fc.integer({ min: 1, max: 6 }), // ephemeral actions
        fc.nat({ max: 3 }), // dispatcher index seed
        async (participants, actions, seed) => {
          const h = makeHarness();
          const roomId = await h.createRoom();
          const members = [];
          for (let i = 0; i < participants; i++) members.push(await h.join(roomId));
          for (const m of members) m.ws.sent = [];
          const dispatcher = members[seed % participants];

          for (let n = 1; n <= actions; n++) {
            await h.dispatch(dispatcher.ws, roomId, { type: "tick" });
            for (const m of members) {
              const updates = parseSent(m.ws).filter(
                (x) => (x as { type: string }).type === "state_updated"
              ) as Array<{ state: CounterState }>;
              expect(updates).toHaveLength(n);
              // reducer result: initial count 0 plus n ticks
              expect(updates[n - 1].state).toEqual({ count: n });
            }
          }
          expect(h.updateCalls).toHaveLength(0);
          // nothing was written to the fake database either
          expect((await h.prisma.getRoom(roomId))?.state).toEqual({ count: 0 });
        }
      ),
      { numRuns: 100 }
    );
  });

  // Feature: template-dx, Property 5: Persisted actions persist the cumulative state and broadcast on success
  it("Property 5: a persisted action persists the cumulative state before broadcasting", async () => {
    /**
     * **Validates: Requirements 3.5, 3.6, 3.7, 5.2**
     */
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 3 }), // participants
        fc.integer({ min: 0, max: 6 }), // preceding ephemeral actions
        async (participants, ephemeralCount) => {
          const h = makeHarness();
          const roomId = await h.createRoom();
          const members = [];
          for (let i = 0; i < participants; i++) members.push(await h.join(roomId));

          for (let i = 0; i < ephemeralCount; i++) {
            await h.dispatch(members[0].ws, roomId, { type: "tick" });
          }
          expect(h.updateCalls).toHaveLength(0);

          // Count state_updated messages already received, then observe the
          // sockets at the moment the persist call happens.
          const countUpdates = (ws: { sent: string[] }) =>
            parseSent(ws).filter((x) => (x as { type: string }).type === "state_updated")
              .length;
          const before = members.map((m) => countUpdates(m.ws));
          const seenAtPersist: number[][] = [];
          const origUpdate = h.prisma.updateRoomState.bind(h.prisma);
          h.prisma.updateRoomState = async (id: string, state: unknown) => {
            seenAtPersist.push(members.map((m) => countUpdates(m.ws)));
            return origUpdate(id, state);
          };

          await h.dispatch(members[0].ws, roomId, { type: "inc" });

          const expected = { count: ephemeralCount + 1 };
          expect(seenAtPersist).toHaveLength(1);
          // no broadcast had reached anyone when the DB write started
          expect(seenAtPersist[0]).toEqual(before);
          expect((await h.prisma.getRoom(roomId))?.state).toEqual(expected);
          for (let i = 0; i < members.length; i++) {
            const updates = parseSent(members[i].ws).filter(
              (x) => (x as { type: string }).type === "state_updated"
            ) as Array<{ state: CounterState }>;
            expect(updates).toHaveLength(before[i] + 1);
            expect(updates[updates.length - 1].state).toEqual(expected);
          }
        }
      ),
      { numRuns: 100 }
    );
  });

  // Feature: template-dx, Property 6: A failed persistence call errors only the dispatcher and leaves the cache unchanged
  it("Property 6: a failed persistence call errors only the dispatcher and leaves the cache unchanged", async () => {
    /**
     * **Validates: Requirements 3.8, 5.4**
     */
    const cacheOf = (h: ReturnType<typeof makeHarness>) =>
      (h.handler as unknown as { stateCache: Map<string, { state: unknown }> }).stateCache;
    const typeOf = (m: unknown) => (m as { type: string }).type;

    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 4 }), // participants
        fc.integer({ min: 0, max: 5 }), // preceding ephemeral actions
        fc.integer({ min: 1, max: 3 }), // consecutive failed persisted actions
        fc.nat({ max: 3 }), // dispatcher index seed
        async (participants, ephemeralCount, failures, seed) => {
          const h = makeHarness();
          const roomId = await h.createRoom();
          const members = [];
          for (let i = 0; i < participants; i++) members.push(await h.join(roomId));
          const dispatcher = members[seed % participants];

          for (let i = 0; i < ephemeralCount; i++) {
            await h.dispatch(dispatcher.ws, roomId, { type: "tick" });
          }
          for (const m of members) m.ws.sent = [];
          const cachedBefore = structuredClone(cacheOf(h).get(roomId));
          expect(cachedBefore?.state).toEqual({ count: ephemeralCount });

          const origUpdate = h.prisma.updateRoomState.bind(h.prisma);
          h.prisma.updateRoomState = async () => {
            throw new Error("disk full");
          };

          for (let i = 1; i <= failures; i++) {
            await h.dispatch(dispatcher.ws, roomId, { type: "inc" });
            // cache is exactly what it was before the failed action
            expect(cacheOf(h).get(roomId)).toEqual(cachedBefore);
          }

          for (const m of members) {
            const msgs = parseSent(m.ws);
            expect(msgs.filter((x) => typeOf(x) === "state_updated")).toHaveLength(0);
            if (m === dispatcher) {
              expect(msgs).toHaveLength(failures);
              expect(msgs.every((x) => typeOf(x) === "error")).toBe(true);
            } else {
              expect(msgs).toHaveLength(0);
            }
          }
          expect(h.updateCalls).toHaveLength(0);
          expect((await h.prisma.getRoom(roomId))?.state).toEqual({ count: 0 });

          // storage recovers: the next action reduces from the pre-failure state
          h.prisma.updateRoomState = origUpdate;
          dispatcher.ws.sent = [];
          await h.dispatch(dispatcher.ws, roomId, { type: "inc" });
          const updates = parseSent(dispatcher.ws).filter(
            (x) => typeOf(x) === "state_updated"
          ) as Array<{ state: CounterState }>;
          expect(updates).toHaveLength(1);
          expect(updates[0].state).toEqual({ count: ephemeralCount + 1 });
          expect(h.updateCalls).toHaveLength(1);
          expect(h.updateCalls[0].state).toEqual({ count: ephemeralCount + 1 });
        }
      ),
      { numRuns: 100 }
    );
  });

  // Feature: template-dx, Property 7: A new join sees the cached state after ephemeral actions
  it("Property 7: a new join sees the cached state after ephemeral actions", async () => {
    /**
     * **Validates: Requirements 11.1, 11.3**
     */
    const cacheOf = (h: ReturnType<typeof makeHarness>) =>
      (h.handler as unknown as { stateCache: Map<string, { state: unknown }> }).stateCache;

    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 8 }), // ephemeral actions before the join
        fc.boolean(), // also test a refresh (rejoin with same participantId)
        async (ephemeralCount, refresh) => {
          const h = makeHarness();
          const roomId = await h.createRoom();
          const first = await h.join(roomId); // the only DB read
          for (let i = 0; i < ephemeralCount; i++) {
            await h.dispatch(first.ws, roomId, { type: "tick" });
          }
          const expected = { count: ephemeralCount };
          expect(cacheOf(h).get(roomId)?.state).toEqual(expected);

          const second = await h.join(roomId);
          expect(second.joined?.state).toEqual(expected);
          expect(second.joined?.state).toEqual(cacheOf(h).get(roomId)?.state);

          if (refresh) {
            const ws = makeWs();
            h.handler.handleMessage(
              ws,
              JSON.stringify({
                type: "join_room",
                roomId,
                displayName: "P0",
                participantId: first.participantId,
              })
            );
            await flush();
            const rejoined = parseSent(ws).find(
              (m) => (m as { type: string }).type === "room_joined"
            ) as { state: unknown } | undefined;
            expect(rejoined?.state).toEqual(expected);
          }

          // no extra Prisma read, and the database never saw the ephemeral changes
          expect(h.getRoomCalls.get(roomId)).toBe(1);
          expect(h.updateCalls).toHaveLength(0);
          expect((await h.prisma.getRoom(roomId))?.state).toEqual({ count: 0 });
        }
      ),
      { numRuns: 100 }
    );
  });
});

// ---------------------------------------------------------------------------
// Cache eviction (unit tests, fake timers)
// Requirements: 12.1, 12.2, 12.3, 12.4
// ---------------------------------------------------------------------------

describe("MessageHandler cache eviction (template-dx)", () => {
  const GRACE_MS = 10_000;
  const cacheOf = (h: ReturnType<typeof makeHarness>) =>
    (h.handler as unknown as { stateCache: Map<string, { state: unknown }> }).stateCache;

  beforeEach(() => {
    vi.restoreAllMocks();
    // Only fake the timers the grace period uses; `flush` relies on setImmediate.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function advance(ms: number): Promise<void> {
    vi.advanceTimersByTime(ms);
    await flush();
  }

  it("evicts an empty room after the grace period and reloads persisted state on the next join (12.1, 12.3, 12.4)", async () => {
    const h = makeHarness();
    const roomId = await h.createRoom();
    const alice = await h.join(roomId);
    await h.dispatch(alice.ws, roomId, { type: "tick" }); // ephemeral, never persisted
    expect(cacheOf(h).get(roomId)?.state).toEqual({ count: 1 });
    expect(h.getRoomCalls.get(roomId)).toBe(1);

    h.handler.handleClose(alice.ws);
    await advance(GRACE_MS);

    expect(h.presence.getPresenceList(roomId)).toHaveLength(0);
    expect(cacheOf(h).has(roomId)).toBe(false);

    const bob = await h.join(roomId);
    expect(h.getRoomCalls.get(roomId)).toBe(2);
    // ephemeral change was discarded; state comes from the database
    expect(bob.joined?.state).toEqual({ count: 0 });
    expect(cacheOf(h).get(roomId)?.state).toEqual({ count: 0 });
  });

  it("keeps the entry when the participant rejoins within the grace period (12.2)", async () => {
    const h = makeHarness();
    const roomId = await h.createRoom();
    const alice = await h.join(roomId);
    await h.dispatch(alice.ws, roomId, { type: "tick" });

    h.handler.handleClose(alice.ws);
    await advance(GRACE_MS - 1_000);

    const ws = makeWs();
    h.handler.handleMessage(
      ws,
      JSON.stringify({
        type: "join_room",
        roomId,
        displayName: "P0",
        participantId: alice.participantId,
      })
    );
    await flush();
    const rejoined = parseSent(ws).find(
      (m) => (m as { type: string }).type === "room_joined"
    ) as { state: unknown } | undefined;

    // pass the original expiry point; the cancelled timer must not evict
    await advance(GRACE_MS);

    expect(rejoined?.state).toEqual({ count: 1 });
    expect(h.presence.getPresenceList(roomId)).toHaveLength(1);
    expect(cacheOf(h).get(roomId)?.state).toEqual({ count: 1 });
    expect(h.getRoomCalls.get(roomId)).toBe(1);
  });

  it("keeps the entry while another participant is still in the room (12.1)", async () => {
    const h = makeHarness();
    const roomId = await h.createRoom();
    const alice = await h.join(roomId);
    await h.join(roomId); // second participant stays connected
    await h.dispatch(alice.ws, roomId, { type: "tick" });

    h.handler.handleClose(alice.ws);
    await advance(GRACE_MS);

    expect(h.presence.getPresenceList(roomId)).toHaveLength(1);
    expect(cacheOf(h).get(roomId)?.state).toEqual({ count: 1 });

    const carol = await h.join(roomId);
    expect(carol.joined?.state).toEqual({ count: 1 });
    expect(h.getRoomCalls.get(roomId)).toBe(1);
  });
});
