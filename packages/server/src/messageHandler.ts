// packages/server — MessageHandler
// Requirements: 2.1–2.6, 3.1–3.8, 4.1–4.5, 5.1–5.3, 6.1–6.5, 7.3, 9.3, 9.6, 10.1–10.4

import WebSocket from "ws";
import {
  parseClientMessage,
  ParseError,
  isEphemeralAction,
  type ServerMessage,
  type Participant,
} from "@seance/core";
import type { PrismaService } from "./prismaService.js";
import { getPlugin } from "./pluginRegistry.js";
import type { ConnectionRegistry } from "./connectionRegistry.js";
import type { PresenceManager } from "./presenceManager.js";
import type { RoomActionQueue } from "./roomActionQueue.js";
import { isBlank, isOverLength } from "./validation.js";

export interface MessageHandlerDeps {
  prisma: PrismaService;
  connections: ConnectionRegistry;
  presence: PresenceManager;
  queue: RoomActionQueue;
}

/** Maximum allowed byte length for an incoming WebSocket message. */
const MAX_MESSAGE_BYTES = 65_536;

function getOrigin(): string {
  // Optional. When unset, invite links are relative ("/room/<id>") and the
  // browser resolves them against the site it is on.
  return (process.env.PUBLIC_ORIGIN ?? "").replace(/\/+$/, "");
}

/** In-memory copy of a room's app type and current shared state. */
interface CachedRoom {
  appType: string;
  state: unknown;
}

export class MessageHandler {
  /** Room state cache, keyed by roomId. Process memory only. */
  private stateCache = new Map<string, CachedRoom>();

  constructor(private deps: MessageHandlerDeps) {}

  /**
   * Returns the cached room, or loads it from the database on a miss and
   * caches it. Returns null (and caches nothing) if the room is missing or
   * the read throws; the error message is reported via `onError`.
   */
  private async getCachedOrLoad(
    roomId: string,
    onError: (message: string) => void
  ): Promise<CachedRoom | null> {
    const cached = this.stateCache.get(roomId);
    if (cached) return cached;

    let room;
    try {
      room = await this.deps.prisma.getRoom(roomId);
    } catch (err) {
      onError(
        err instanceof Error ? err.message : "Database error while loading room"
      );
      return null;
    }
    if (!room) {
      onError("Room not found");
      return null;
    }

    // A queued action may have filled the cache while we awaited the read
    // (joins load outside the room queue). Never overwrite newer state.
    const filled = this.stateCache.get(roomId);
    if (filled) return filled;

    const entry: CachedRoom = { appType: room.appType, state: room.state };
    this.stateCache.set(roomId, entry);
    return entry;
  }

  // ---------------------------------------------------------------------------
  // Public interface
  // ---------------------------------------------------------------------------

  /**
   * Entry point for every incoming WebSocket text frame.
   * Performs a size guard, parses the message, then routes to the appropriate
   * handler function.
   */
  handleMessage(ws: WebSocket, raw: string): void {
    // 1. Size guard (Requirements: 9.6)
    if (Buffer.byteLength(raw, "utf8") > MAX_MESSAGE_BYTES) {
      this.send(ws, { type: "error", message: "Message too large" });
      return;
    }

    // 2. Parse (Requirements: 9.3, 9.4)
    let msg;
    try {
      msg = parseClientMessage(raw);
    } catch (err) {
      if (err instanceof ParseError) {
        this.send(ws, { type: "error", message: "Invalid message format" });
      } else {
        this.send(ws, { type: "error", message: "Invalid message format" });
      }
      return;
    }

    // 3. Route
    switch (msg.type) {
      case "create_room":
        this.createRoomHandler(ws, msg);
        break;
      case "join_room":
        this.joinRoomHandler(ws, msg);
        break;
      case "dispatch_action":
        this.dispatchActionHandler(ws, msg);
        break;
    }
  }

  /**
   * Called when a WebSocket connection closes.
   * Starts a grace-period timer only when the closing socket is still the
   * active socket for that participant (guards against stale close events
   * after a reconnect has already swapped the socket).
   */
  handleClose(ws: WebSocket): void {
    const { connections, presence } = this.deps;

    // 1. Retrieve metadata for this socket.
    const meta = connections.getParticipantMeta(ws);
    if (!meta) return; // Not registered or already cleaned up.

    // 2. Check whether another socket has since become the active socket for
    //    this participantId (i.e. a reconnect already happened).
    const roomSockets = connections.getRoomSockets(meta.roomId);
    const hasNewerSocket = Array.from(roomSockets).some(
      (s) =>
        s !== ws &&
        connections.getParticipantMeta(s)?.participantId === meta.participantId
    );

    if (hasNewerSocket) {
      // The participant reconnected; just clean up this stale socket entry.
      connections.unregister(ws);
      return;
    }

    // 3. This is the participant's current (and only) socket — start grace timer.
    connections.unregister(ws);
    presence.removeWithGrace(
      meta.roomId,
      meta.participantId,
      (roomId, _participantId) => {
        // Grace period expired — broadcast updated presence list.
        this.broadcast(roomId, {
          type: "presence_updated",
          presenceList: presence.getPresenceList(roomId),
        });

        // Room is empty: evict its cached state. Runs through the per-room
        // queue so it cannot interleave with an in-flight action, and
        // re-checks emptiness in case someone joined in the meantime.
        if (presence.getPresenceList(roomId).length === 0) {
          void this.deps.queue.enqueue(roomId, async () => {
            if (presence.getPresenceList(roomId).length === 0) {
              this.stateCache.delete(roomId);
            }
          });
        }
      }
    );
  }

  // ---------------------------------------------------------------------------
  // Message handlers
  // ---------------------------------------------------------------------------

  /**
   * Handles `create_room` messages.
   * Requirements: 2.1–2.6, 5.1
   */
  private async createRoomHandler(
    ws: WebSocket,
    msg: { type: "create_room"; appType: string }
  ): Promise<void> {
    const { prisma } = this.deps;

    // 1. Plugin must be registered.
    const plugin = getPlugin(msg.appType);
    if (!plugin) {
      this.send(ws, { type: "error", message: "Unknown app type" });
      return;
    }

    // 2. Generate a new room ID.
    const roomId = crypto.randomUUID();
    const joinLink = `${getOrigin()}/room/${roomId}`;

    // 3. Persist the new room with the plugin's initial state.
    try {
      await prisma.createRoom(roomId, msg.appType, plugin.initialState);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Database error during room creation";
      this.send(ws, { type: "error", message });
      return;
    }

    // 4. Confirm to the requesting client.
    this.send(ws, {
      type: "room_created",
      roomId,
      appType: msg.appType,
      joinLink,
    });
  }

  /**
   * Handles `join_room` messages.
   * Requirements: 3.1–3.8, 4.1, 4.5, 5.2
   */
  private async joinRoomHandler(
    ws: WebSocket,
    msg: {
      type: "join_room";
      roomId: string;
      displayName: string;
      participantId?: string;
    }
  ): Promise<void> {
    const { connections, presence } = this.deps;

    // 1. Room must exist (cache first, DB only on a miss).
    const room = await this.getCachedOrLoad(msg.roomId, (message) =>
      this.send(ws, { type: "error", message })
    );
    if (!room) return;

    // 2. Display name validation.
    if (isBlank(msg.displayName)) {
      this.send(ws, { type: "error", message: "Display name is required" });
      return;
    }
    if (isOverLength(msg.displayName)) {
      this.send(ws, {
        type: "error",
        message: "Display name must be 32 characters or fewer",
      });
      return;
    }

    const joinLink = `${getOrigin()}/room/${msg.roomId}`;
    let participantId: string;

    // 3. Reconnect path — participantId was supplied.
    if (msg.participantId) {
      const updatedParticipant: Participant = {
        participantId: msg.participantId,
        displayName: msg.displayName,
        joinedAt: new Date().toISOString(),
      };

      const existing = presence.replaceConnection(
        msg.roomId,
        msg.participantId,
        updatedParticipant
      );

      if (existing) {
        participantId = msg.participantId;

        // a. Find and evict the old socket for this participant (if different).
        for (const sock of connections.getRoomSockets(msg.roomId)) {
          const sockMeta = connections.getParticipantMeta(sock);
          if (sockMeta?.participantId === participantId && sock !== ws) {
            connections.unregister(sock);
            // terminate() may not exist on all WebSocket implementations (e.g. test fakes).
            if (typeof (sock as unknown as { terminate?: () => void }).terminate === "function") {
              (sock as unknown as { terminate: () => void }).terminate();
            }
          }
        }

        // b. Cancel any pending grace timer.
        presence.cancelGrace(msg.roomId, participantId);

        // c. Register the new socket.
        connections.register(ws, participantId, msg.roomId);

        // d. Send room_joined and broadcast presence_updated.
        this.send(ws, {
          type: "room_joined",
          roomId: msg.roomId,
          appType: room.appType,
          joinLink,
          participantId,
          presenceList: presence.getPresenceList(msg.roomId),
          state: room.state,
        });

        this.broadcastExcept(msg.roomId, ws, {
          type: "presence_updated",
          presenceList: presence.getPresenceList(msg.roomId),
        });

        return;
      }
      // participantId supplied but not found in presence — fall through to new join.
    }

    // 4. Name collision check (only for brand-new joins).
    const existingParticipants = presence.getPresenceList(msg.roomId);
    const nameTaken = existingParticipants.some(
      (p) =>
        p.displayName === msg.displayName &&
        p.participantId !== msg.participantId
    );
    if (nameTaken) {
      this.send(ws, { type: "error", message: "Display name already taken" });
      return;
    }

    // 5. New join — issue a fresh participantId.
    participantId = crypto.randomUUID();
    const participant: Participant = {
      participantId,
      displayName: msg.displayName,
      joinedAt: new Date().toISOString(),
    };
    presence.addParticipant(msg.roomId, participant);
    connections.register(ws, participantId, msg.roomId);

    // 6. Send room_joined to the new participant.
    this.send(ws, {
      type: "room_joined",
      roomId: msg.roomId,
      appType: room.appType,
      joinLink,
      participantId,
      presenceList: presence.getPresenceList(msg.roomId),
      state: room.state,
    });

    // 7. Broadcast presence_updated to everyone else in the room.
    this.broadcastExcept(msg.roomId, ws, {
      type: "presence_updated",
      presenceList: presence.getPresenceList(msg.roomId),
    });
  }

  /**
   * Handles `dispatch_action` messages.
   * Requirements: 6.1–6.5, 7.3, 10.3–10.4
   */
  private dispatchActionHandler(
    ws: WebSocket,
    msg: { type: "dispatch_action"; roomId: string; action: unknown }
  ): void {
    const { prisma, connections, presence, queue } = this.deps;

    // 1. The sender must be registered in a room.
    const participantMeta = connections.getParticipantMeta(ws);
    if (!participantMeta) {
      this.send(ws, { type: "error", message: "Not in a room" });
      return;
    }

    // Only allow dispatching into the room this socket actually joined.
    if (participantMeta.roomId !== msg.roomId) {
      this.send(ws, { type: "error", message: "Not in this room" });
      return;
    }

    // Capture the participant snapshot for use inside the queue task.
    const presenceList = presence.getPresenceList(msg.roomId);
    const participant = presenceList.find(
      (p) => p.participantId === participantMeta.participantId
    );

    // 2. Enqueue the task so actions for this room run serially.
    queue.enqueue(msg.roomId, async () => {
      // a. Load the current room state (cache first, DB only on a miss).
      const room = await this.getCachedOrLoad(msg.roomId, (message) =>
        this.send(ws, { type: "error", message })
      );
      if (!room) return;

      // b. Plugin must be registered.
      const plugin = getPlugin(room.appType);
      if (!plugin) {
        this.send(ws, {
          type: "error",
          message: "No plugin registered for this app type",
        });
        return;
      }

      // Build a Participant object — fall back to a minimal record if not found
      // in the current presence list (e.g. very rapid disconnect).
      const dispatchingParticipant: Participant = participant ?? {
        participantId: participantMeta.participantId,
        displayName: "",
        joinedAt: new Date().toISOString(),
      };

      // c. Run the reducer; isolate errors (Requirements: 6.3, 10.4).
      let newState: unknown;
      try {
        newState = plugin.reducer(room.state, msg.action, dispatchingParticipant);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Unknown reducer error";
        this.send(ws, { type: "error", message: `Plugin error: ${message}` });
        return; // State unchanged, nothing broadcast.
      }

      // d. Ephemeral actions: update the cache and broadcast, no DB write.
      if (isEphemeralAction(plugin, msg.action)) {
        this.stateCache.set(msg.roomId, { appType: room.appType, state: newState });
        this.broadcast(msg.roomId, { type: "state_updated", state: newState });
        return;
      }

      // e. Persist before broadcast (Requirements: 6.2, 10.3).
      try {
        await prisma.updateRoomState(msg.roomId, newState);
      } catch {
        this.send(ws, { type: "error", message: "State persistence failed" });
        return; // No broadcast on DB failure; cache keeps the previous state.
      }
      this.stateCache.set(msg.roomId, { appType: room.appType, state: newState });

      // f. Broadcast state_updated to ALL participants in the room.
      this.broadcast(msg.roomId, {
        type: "state_updated",
        state: newState,
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  /** Serialises and sends a ServerMessage to a single socket.
   *  Silently drops the send if the socket is in CLOSING or CLOSED state. */
  private send(ws: WebSocket, msg: ServerMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  /** Sends a ServerMessage to every socket currently in a room. */
  private broadcast(roomId: string, msg: ServerMessage): void {
    for (const sock of this.deps.connections.getRoomSockets(roomId)) {
      this.send(sock, msg);
    }
  }

  /** Sends a ServerMessage to every socket in a room except the excluded one. */
  private broadcastExcept(
    roomId: string,
    exclude: WebSocket,
    msg: ServerMessage
  ): void {
    for (const sock of this.deps.connections.getRoomSockets(roomId)) {
      if (sock !== exclude) {
        this.send(sock, msg);
      }
    }
  }
}
