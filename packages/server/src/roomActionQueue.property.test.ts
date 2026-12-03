// packages/server — RoomActionQueue property test
// Feature: seance-skeleton, Property 10: Serial action processing

import fc from "fast-check";
import { describe, it, expect } from "vitest";
import { RoomActionQueue } from "./roomActionQueue.js";

type State = { log: number[]; sum: number };

// Order-sensitive pure reducer: result depends on the order actions are applied.
function reduce(state: State, n: number): State {
  return { log: [...state.log, n], sum: state.sum * 31 + n };
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

describe("RoomActionQueue properties", () => {
  /**
   * **Validates: Requirements 6.5**
   */
  it("Property 10: final state equals sequential application in enqueue order", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({
            action: fc.integer({ min: 0, max: 1000 }),
            readDelay: fc.integer({ min: 0, max: 3 }),
            writeDelay: fc.integer({ min: 0, max: 3 }),
          }),
          { minLength: 1, maxLength: 15 },
        ),
        async (items) => {
          const queue = new RoomActionQueue();
          const initial: State = { log: [], sum: 0 };
          // Stands in for the persisted room state (load → reduce → persist).
          let stored: State = initial;

          // Enqueue all tasks without awaiting (concurrent dispatch).
          for (const item of items) {
            queue.enqueue("room", async () => {
              const loaded = stored;
              await sleep(item.readDelay);
              const next = reduce(loaded, item.action);
              await sleep(item.writeDelay);
              stored = next;
            });
          }

          // Sentinel enqueued last resolves once all earlier tasks finished.
          await new Promise<void>((resolve) => queue.enqueue("room", async () => resolve()));

          const expected = items.reduce((s, i) => reduce(s, i.action), initial);
          expect(stored).toEqual(expected);
        },
      ),
      { numRuns: 100 },
    );
  });
});
