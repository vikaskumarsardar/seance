// packages/server — ConnectionRegistry unit tests

import { describe, it, expect, beforeEach } from "vitest";
import { EventEmitter } from "events";
import type WebSocket from "ws";
import { ConnectionRegistry } from "./connectionRegistry.js";

/** Minimal WebSocket stand-in for testing. */
function makeWs(): WebSocket {
  return new EventEmitter() as unknown as WebSocket;
}

describe("ConnectionRegistry", () => {
  let registry: ConnectionRegistry;

  beforeEach(() => {
    registry = new ConnectionRegistry();
  });

  it("registers a socket and retrieves meta by socket", () => {
    const ws = makeWs();
    registry.register(ws, "pid-1", "room-A");

    expect(registry.getParticipantMeta(ws)).toEqual({
      participantId: "pid-1",
      roomId: "room-A",
    });
  });

  it("includes the socket in the room set after registration", () => {
    const ws = makeWs();
    registry.register(ws, "pid-1", "room-A");

    const sockets = registry.getRoomSockets("room-A");
    expect(sockets.has(ws)).toBe(true);
    expect(sockets.size).toBe(1);
  });

  it("returns an empty Set for an unknown room", () => {
    const sockets = registry.getRoomSockets("nonexistent");
    expect(sockets).toBeInstanceOf(Set);
    expect(sockets.size).toBe(0);
  });

  it("returns undefined for an unregistered socket", () => {
    const ws = makeWs();
    expect(registry.getParticipantMeta(ws)).toBeUndefined();
  });

  it("unregisters a socket and cleans up both maps", () => {
    const ws = makeWs();
    registry.register(ws, "pid-1", "room-A");
    registry.unregister(ws);

    expect(registry.getParticipantMeta(ws)).toBeUndefined();
    expect(registry.getRoomSockets("room-A").size).toBe(0);
  });

  it("removes the room set entry when the last socket leaves", () => {
    const ws = makeWs();
    registry.register(ws, "pid-1", "room-A");
    registry.unregister(ws);

    // getRoomSockets returns an ad-hoc empty Set, not the stored one
    // but the stored entry must be gone — registering another socket
    // should create a fresh set.
    const ws2 = makeWs();
    registry.register(ws2, "pid-2", "room-A");
    expect(registry.getRoomSockets("room-A").size).toBe(1);
  });

  it("tracks multiple sockets in the same room", () => {
    const ws1 = makeWs();
    const ws2 = makeWs();
    registry.register(ws1, "pid-1", "room-A");
    registry.register(ws2, "pid-2", "room-A");

    const sockets = registry.getRoomSockets("room-A");
    expect(sockets.size).toBe(2);
    expect(sockets.has(ws1)).toBe(true);
    expect(sockets.has(ws2)).toBe(true);
  });

  it("removing one socket does not affect others in the same room", () => {
    const ws1 = makeWs();
    const ws2 = makeWs();
    registry.register(ws1, "pid-1", "room-A");
    registry.register(ws2, "pid-2", "room-A");

    registry.unregister(ws1);

    expect(registry.getParticipantMeta(ws1)).toBeUndefined();
    expect(registry.getRoomSockets("room-A").has(ws2)).toBe(true);
    expect(registry.getRoomSockets("room-A").size).toBe(1);
  });

  it("re-registering a socket replaces the old entry", () => {
    const ws = makeWs();
    registry.register(ws, "pid-1", "room-A");
    registry.register(ws, "pid-2", "room-B");

    // Old room must be cleaned up
    expect(registry.getRoomSockets("room-A").has(ws)).toBe(false);
    // New room must contain the socket
    expect(registry.getRoomSockets("room-B").has(ws)).toBe(true);
    expect(registry.getParticipantMeta(ws)).toEqual({
      participantId: "pid-2",
      roomId: "room-B",
    });
  });

  it("unregistering a non-registered socket is a no-op", () => {
    const ws = makeWs();
    expect(() => registry.unregister(ws)).not.toThrow();
  });
});
