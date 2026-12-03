// @vitest-environment jsdom
// Feature: seance-skeleton, Property 8: participantId localStorage round-trip
// **Validates: Requirements 3.6, 3.7, 3.8**

import React from "react";
import { act, cleanup, render } from "@testing-library/react";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClientMessage } from "@seance/core";
import { SeanceProvider, useSeanceContext } from "./context.js";

type Listener = (event: unknown) => void;

class FakeWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static instances: FakeWebSocket[] = [];

  readyState = FakeWebSocket.CONNECTING;
  sent: ClientMessage[] = [];
  private listeners: Record<string, Listener[]> = {};

  constructor(public url: string) {
    FakeWebSocket.instances.push(this);
  }

  addEventListener(type: string, fn: Listener): void {
    (this.listeners[type] ??= []).push(fn);
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data) as ClientMessage);
  }

  close(): void {
    this.serverClose();
  }

  private emit(type: string, event: unknown = {}): void {
    for (const fn of this.listeners[type] ?? []) fn(event);
  }

  serverOpen(): void {
    this.readyState = FakeWebSocket.OPEN;
    this.emit("open");
  }

  serverSend(msg: unknown): void {
    this.emit("message", { data: JSON.stringify(msg) });
  }

  serverClose(): void {
    this.readyState = FakeWebSocket.CLOSED;
    this.emit("close");
  }
}

class FakeStorage {
  private map = new Map<string, string>();
  getItem(k: string): string | null {
    return this.map.has(k) ? this.map.get(k)! : null;
  }
  setItem(k: string, v: string): void {
    this.map.set(k, v);
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
  clear(): void {
    this.map.clear();
  }
}

let sendRef: ((msg: ClientMessage) => void) | null = null;

function Probe(): null {
  sendRef = useSeanceContext().send;
  return null;
}

describe("Property 8: participantId localStorage round-trip", () => {
  let storage: FakeStorage;

  beforeEach(() => {
    vi.useFakeTimers();
    FakeWebSocket.instances = [];
    storage = new FakeStorage();
    vi.stubGlobal("WebSocket", FakeWebSocket);
    vi.stubGlobal("localStorage", storage);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    sendRef = null;
  });

  it("stores participantId from room_joined and replays it verbatim in the next join_room", () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 40 }),
        fc.string({ minLength: 1, maxLength: 40 }),
        (roomId, participantId) => {
          FakeWebSocket.instances = [];
          storage.clear();

          const view = render(
            <SeanceProvider wsUrl="ws://fake">
              <Probe />
            </SeanceProvider>,
          );
          try {
            const first = FakeWebSocket.instances[0]!;
            act(() => first.serverOpen());

            act(() =>
              sendRef!({ type: "join_room", roomId, displayName: "Alice" }),
            );
            expect(first.sent.at(-1)).toMatchObject({ type: "join_room", roomId });

            act(() =>
              first.serverSend({
                type: "room_joined",
                roomId,
                joinLink: `/room/${roomId}`,
                appType: "test",
                participantId,
                presenceList: [],
                state: null,
              }),
            );

            // Stored under the documented key.
            expect(storage.getItem(`seance:participantId:${roomId}`)).toBe(participantId);

            // Connection drops; manager reconnects and re-joins.
            act(() => first.serverClose());
            act(() => {
              vi.advanceTimersByTime(600);
            });
            const second = FakeWebSocket.instances[1]!;
            expect(second).toBeDefined();
            act(() => second.serverOpen());

            const rejoin = second.sent.find((m) => m.type === "join_room");
            expect(rejoin).toMatchObject({
              type: "join_room",
              roomId,
              participantId,
            });
          } finally {
            view.unmount();
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});
