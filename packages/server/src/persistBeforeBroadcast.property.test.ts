// packages/server — MessageHandler property test
// Feature: seance-skeleton, Property 5: State persistence before broadcast

import fc from "fast-check";
import { describe, it, expect, vi, afterEach } from "vitest";
import { EventEmitter } from "events";
import type WebSocket from "ws";
import type { PluginDefinition } from "@seance/core";
import { MessageHandler } from "./messageHandler.js";
import { ConnectionRegistry } from "./connectionRegistry.js";
import { PresenceManager } from "./presenceManager.js";
import { RoomActionQueue } from "./roomActionQueue.js";
import type { PrismaService } from "./prismaService.js";
import * as pluginRegistry from "./pluginRegistry.js";

type State = { total: number };

const ADD_PLUGIN: PluginDefinition<State, { type: "add"; amount: number }> = {
  appType: "adder",
  initialState: { total: 0 },
  reducer(state, action) {
    if (action?.type === "add" && typeof action.amount === "number") {
      return { total: state.total + action.amount };
    }
    return state;
  },
};

type LogEntry =
  | { kind: "persist_ok"; total: number }
  | { kind: "persist_fail"; total: number }
  | { kind: "broadcast"; to: string; total: number }
  | { kind: "error"; to: string };

function setup(failures: boolean[]) {
  const log: LogEntry[] = [];
  const rooms = new Map<string, { id: string; appType: string; state: unknown }>();
  let writeIndex = 0;

  const prisma = {
    createRoom: async (id: string, appType: string, state: unknown) => {
      rooms.set(id, { id, appType, state });
    },
    getRoom: async (id: string) => rooms.get(id) ?? null,
    updateRoomState: async (id: string, state: unknown) => {
      // Yield so a handler that broadcasts without awaiting would be caught.
      await new Promise((r) => setTimeout(r, 0));
      const total = (state as State).total;
      if (failures[writeIndex++ % failures.length]) {
        log.push({ kind: "persist_fail", total });
        throw new Error("fake db failure");
      }
      rooms.get(id)!.state = state;
      log.push({ kind: "persist_ok", total });
    },
    disconnect: async () => {},
  } as unknown as PrismaService;

  const makeWs = (name: string) => {
    const ws = new EventEmitter() as unknown as WebSocket & { sent: unknown[] };
    ws.sent = [];
    (ws as unknown as { readyState: number }).readyState = 1;
    (ws as unknown as { send: (d: string) => void }).send = (d: string) => {
      const m = JSON.parse(d);
      ws.sent.push(m);
      if (m.type === "state_updated") {
        log.push({ kind: "broadcast", to: name, total: m.state.total });
      } else if (m.type === "error") {
        log.push({ kind: "error", to: name });
      }
    };
    return ws;
  };

  const queue = new RoomActionQueue();
  const handler = new MessageHandler({
    prisma,
    connections: new ConnectionRegistry(),
    presence: new PresenceManager(),
    queue,
  });
  return { log, rooms, prisma, handler, queue, makeWs };
}

async function until(cond: () => boolean) {
  for (let i = 0; i < 200 && !cond(); i++) await new Promise((r) => setTimeout(r, 1));
}

afterEach(() => vi.restoreAllMocks());

describe("MessageHandler properties", () => {
  /**
   * **Validates: Requirements 6.2, 10.3, 10.4**
   */
  it("Property 5: persist precedes broadcast; DB failure suppresses broadcast", async () => {
    vi.spyOn(pluginRegistry, "getPlugin").mockReturnValue(
      ADD_PLUGIN as PluginDefinition<unknown, unknown>
    );

    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({
            amount: fc.integer({ min: 1, max: 100 }),
            fail: fc.boolean(),
          }),
          { minLength: 1, maxLength: 10 }
        ),
        async (steps) => {
          const { log, rooms, handler, queue, makeWs } = setup(steps.map((s) => s.fail));
          const roomId = "room-1";
          await (
            (handler as unknown as { deps: { prisma: PrismaService } }).deps.prisma
          ).createRoom(roomId, "adder", ADD_PLUGIN.initialState);

          const dispatcher = makeWs("dispatcher");
          const observer = makeWs("observer");
          handler.handleMessage(
            dispatcher,
            JSON.stringify({ type: "join_room", roomId, displayName: "Alice" })
          );
          await until(() => dispatcher.sent.length >= 1);
          handler.handleMessage(
            observer,
            JSON.stringify({ type: "join_room", roomId, displayName: "Bob" })
          );
          await until(() => observer.sent.length >= 1);
          log.length = 0;
          dispatcher.sent.length = 0;
          observer.sent.length = 0;

          // Dispatch sequentially, awaiting the room queue between actions so
          // the expected state is deterministic.
          let expected = 0;
          for (const [i, step] of steps.entries()) {
            const before = log.length;
            handler.handleMessage(
              dispatcher,
              JSON.stringify({
                type: "dispatch_action",
                roomId,
                action: { type: "add", amount: step.amount },
              })
            );
            await new Promise<void>((resolve) => queue.enqueue(roomId, async () => resolve()));
            const entries = log.slice(before);
            const next = expected + step.amount;

            if (step.fail) {
              // Persist attempted, then error to dispatcher only; no broadcast.
              expect(entries).toEqual([
                { kind: "persist_fail", total: next },
                { kind: "error", to: "dispatcher" },
              ]);
              // State (DB and in-memory) stays at the previous value.
              expect((rooms.get(roomId)!.state as State).total).toBe(expected);
            } else {
              // Persist completes before every broadcast of that state.
              expect(entries[0]).toEqual({ kind: "persist_ok", total: next });
              const broadcasts = entries.slice(1);
              expect(broadcasts.map((e) => e.kind)).toEqual(["broadcast", "broadcast"]);
              expect(new Set(broadcasts.map((e) => (e as { to: string }).to))).toEqual(
                new Set(["dispatcher", "observer"])
              );
              expect(broadcasts.every((e) => (e as { total: number }).total === next)).toBe(true);
              expected = next;
            }
            void i;
          }

          // Observer never sees an error message.
          expect(observer.sent.some((m) => (m as { type: string }).type === "error")).toBe(false);

          // The next successful action builds on the last persisted state,
          // proving the in-memory state did not advance on failures.
          const final = log.filter((e) => e.kind === "broadcast");
          for (const b of final) {
            const idx = log.indexOf(b);
            const prior = log.slice(0, idx).filter((e) => e.kind === "persist_ok");
            expect(prior.length).toBeGreaterThan(0);
          }
        }
      ),
      { numRuns: 100 }
    );
  });
});
