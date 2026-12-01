// packages/server — per-room FIFO async action queue

export class RoomActionQueue {
  private queues: Map<string, Promise<void>>;

  constructor() {
    this.queues = new Map();
  }

  /**
   * Enqueue an async task for a room. Tasks for the same roomId run serially
   * in enqueue order. Tasks for different rooms run independently.
   */
  enqueue(roomId: string, task: () => Promise<void>): void {
    const current = this.queues.get(roomId) ?? Promise.resolve();
    // Chain the new task; swallow errors so the queue never stalls on a failure
    const next = current.then(task).catch(() => {});
    this.queues.set(roomId, next);
  }
}
