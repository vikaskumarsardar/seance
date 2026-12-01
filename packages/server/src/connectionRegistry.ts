// packages/server — Connection registry
// Requirements: 4.1, 4.2, 4.3

import type WebSocket from "ws";

export interface ConnectionMeta {
  participantId: string;
  roomId: string;
}

/**
 * Tracks WebSocket connections and their room/participant associations.
 *
 * Two indexes are maintained in sync:
 *   socketToMeta: WebSocket → { participantId, roomId }
 *   roomToSockets: roomId → Set<WebSocket>
 */
export class ConnectionRegistry {
  private socketToMeta = new Map<WebSocket, ConnectionMeta>();
  private roomToSockets = new Map<string, Set<WebSocket>>();

  /**
   * Associates `ws` with `participantId` + `roomId` in both indexes.
   * If the socket was previously registered, the old entry is replaced.
   */
  register(ws: WebSocket, participantId: string, roomId: string): void {
    // Clean up any stale entry for this socket before re-registering.
    this.unregister(ws);

    this.socketToMeta.set(ws, { participantId, roomId });

    let sockets = this.roomToSockets.get(roomId);
    if (!sockets) {
      sockets = new Set();
      this.roomToSockets.set(roomId, sockets);
    }
    sockets.add(ws);
  }

  /**
   * Removes `ws` from both indexes.
   * Cleans up the room set when it becomes empty.
   */
  unregister(ws: WebSocket): void {
    const meta = this.socketToMeta.get(ws);
    if (!meta) return;

    this.socketToMeta.delete(ws);

    const sockets = this.roomToSockets.get(meta.roomId);
    if (sockets) {
      sockets.delete(ws);
      if (sockets.size === 0) {
        this.roomToSockets.delete(meta.roomId);
      }
    }
  }

  /**
   * Returns the metadata for `ws`, or `undefined` if the socket is not registered.
   */
  getParticipantMeta(ws: WebSocket): ConnectionMeta | undefined {
    return this.socketToMeta.get(ws);
  }

  /**
   * Returns the set of sockets currently in `roomId`.
   * Returns an empty `Set` when no sockets are registered for that room.
   */
  getRoomSockets(roomId: string): Set<WebSocket> {
    return this.roomToSockets.get(roomId) ?? new Set();
  }
}
