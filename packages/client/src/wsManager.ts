// packages/client/src/wsManager.ts
// Internal WebSocket connection manager — not exported from index.
// Requirements: 8.4, 8.5

import type { ClientMessage, ServerMessage } from "@seance/core";

export interface WsManagerOptions {
  url: string;
  onMessage: (msg: ServerMessage) => void;
  onOpen: () => void;
  onClose: () => void;
}

const MIN_DELAY = 500;
const MAX_DELAY = 30_000;

/**
 * Manages a single WebSocket connection with exponential-backoff reconnect.
 *
 * Reconnect behaviour:
 *  - On `close` (and not destroyed): schedule a reconnect after `reconnectDelay` ms,
 *    then double the delay (capped at 30 000 ms).
 *  - On `open`: reset delay to 500 ms. If `pendingJoin` is set, call and clear it.
 *  - On `message`: parse JSON → cast to ServerMessage → call options.onMessage.
 */
export class WebSocketManager {
  private ws: WebSocket | null = null;
  private reconnectDelay = MIN_DELAY;
  private destroyed = false;
  private pendingJoin: (() => void) | null = null;
  /** Messages sent while the socket was not yet OPEN; flushed on open. */
  private outbox: ClientMessage[] = [];

  constructor(private options: WsManagerOptions) {}

  /** Open the WebSocket. Call once on mount. */
  connect(): void {
    if (this.destroyed) return;
    this.ws = new WebSocket(this.options.url);

    this.ws.addEventListener("open", () => {
      this.reconnectDelay = MIN_DELAY;
      this.options.onOpen();
      if (this.pendingJoin) {
        const fn = this.pendingJoin;
        this.pendingJoin = null;
        fn();
      }
      // Flush anything queued while connecting (e.g. a click right after page load).
      const queued = this.outbox;
      this.outbox = [];
      for (const m of queued) this.ws?.send(JSON.stringify(m));
    });

    this.ws.addEventListener("message", (event: MessageEvent<string>) => {
      try {
        const msg = JSON.parse(event.data) as ServerMessage;
        this.options.onMessage(msg);
      } catch {
        // Silently ignore malformed server messages on the client side.
      }
    });

    this.ws.addEventListener("close", () => {
      this.options.onClose();
      if (!this.destroyed) {
        setTimeout(() => {
          if (!this.destroyed) {
            this.connect();
          }
        }, this.reconnectDelay);
        this.reconnectDelay = Math.min(this.reconnectDelay * 2, MAX_DELAY);
      }
    });

    this.ws.addEventListener("error", () => {
      // The close event fires immediately after any error, so reconnect
      // is handled there. We suppress unhandled error events here.
    });
  }

  /**
   * JSON-serialise `msg` and send it over the socket.
   * If the socket is not OPEN yet, the message is queued and sent on the next open.
   */
  send(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    } else if (!this.destroyed) {
      this.outbox.push(msg);
    }
  }

  /** Remove and return messages that were queued but never sent. */
  drainOutbox(): ClientMessage[] {
    const queued = this.outbox;
    this.outbox = [];
    return queued;
  }

  /** Stop reconnecting and close the socket. */
  destroy(): void {
    this.destroyed = true;
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  /**
   * Store a callback that will be invoked on the next successful `open` event.
   * Used to automatically re-join a room after reconnection.
   */
  setPendingJoin(fn: () => void): void {
    this.pendingJoin = fn;
  }
}
