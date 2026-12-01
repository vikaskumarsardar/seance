// packages/server — RoomActionQueue unit tests

import { describe, it, expect } from "vitest";
import { RoomActionQueue } from "./roomActionQueue.js";

/** Returns a task that records execution order and resolves after `delayMs`. */
function makeOrderedTask(
  order: number[],
  value: number,
  delayMs = 0
): () => Promise<void> {
  return () =>
    new Promise<void>((resolve) => {
      setTimeout(() => {
        order.push(value);
        resolve();
      }, delayMs);
    });
}

/** Waits for all currently-queued microtasks and timers to settle. */
async function flushPromises(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 50));
}

describe("RoomActionQueue", () => {
  it("runs a single task for a room", async () => {
    const queue = new RoomActionQueue();
    const order: number[] = [];

    queue.enqueue("room-1", makeOrderedTask(order, 1));
    await flushPromises();

    expect(order).toEqual([1]);
  });

  it("runs tasks for the same room serially in enqueue order", async () => {
    const queue = new RoomActionQueue();
    const order: number[] = [];

    // Enqueue three tasks; the second one has a small delay to increase
    // the chance of revealing out-of-order execution.
    queue.enqueue("room-1", makeOrderedTask(order, 1, 10));
    queue.enqueue("room-1", makeOrderedTask(order, 2, 0));
    queue.enqueue("room-1", makeOrderedTask(order, 3, 0));

    await flushPromises();

    expect(order).toEqual([1, 2, 3]);
  });

  it("runs tasks for different rooms independently (not blocked by each other)", async () => {
    const queue = new RoomActionQueue();
    const order: number[] = [];

    // room-A has a slow first task; room-B should not be blocked by it.
    queue.enqueue("room-A", makeOrderedTask(order, 10, 20));
    queue.enqueue("room-B", makeOrderedTask(order, 1, 0));

    await flushPromises();

    // room-B task finishes before room-A task because room-B isn't blocked
    expect(order[0]).toBe(1);
    expect(order).toContain(10);
  });

  it("continues processing subsequent tasks after a task throws", async () => {
    const queue = new RoomActionQueue();
    const order: number[] = [];

    queue.enqueue("room-1", async () => {
      throw new Error("task failure");
    });
    queue.enqueue("room-1", makeOrderedTask(order, 2));

    await flushPromises();

    expect(order).toEqual([2]);
  });

  it("maintains separate queues for each room", async () => {
    const queue = new RoomActionQueue();
    const orderA: number[] = [];
    const orderB: number[] = [];

    queue.enqueue("room-A", makeOrderedTask(orderA, 1, 5));
    queue.enqueue("room-A", makeOrderedTask(orderA, 2, 0));
    queue.enqueue("room-B", makeOrderedTask(orderB, 3, 5));
    queue.enqueue("room-B", makeOrderedTask(orderB, 4, 0));

    await flushPromises();

    expect(orderA).toEqual([1, 2]);
    expect(orderB).toEqual([3, 4]);
  });
});
