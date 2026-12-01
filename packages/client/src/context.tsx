"use client";
// packages/client/src/context.tsx
// SeanceContext and SeanceProvider — React context holding all connection/room state.
// Requirements: 8.4, 8.5

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { ClientMessage, Participant, ServerMessage } from "@seance/core";
import { WebSocketManager } from "./wsManager.js";

// ---------------------------------------------------------------------------
// Context shape
// ---------------------------------------------------------------------------

export interface SeanceState {
  // Connection
  wsUrl: string;

  // Room
  roomId: string | null;
  joinLink: string | null;
  appType: string | null;
  participantId: string | null;
  joined: boolean;

  // Presence
  presenceList: Participant[];

  // Shared state
  sharedState: unknown;

  // Last error message
  error: string | null;

  // Send a message to the server
  send: (msg: ClientMessage) => void;
}

export const SeanceContext = createContext<SeanceState | null>(null);

// ---------------------------------------------------------------------------
// localStorage helpers
// ---------------------------------------------------------------------------

function participantIdKey(roomId: string): string {
  return `seance:participantId:${roomId}`;
}

function storeParticipantId(roomId: string, participantId: string): void {
  try {
    localStorage.setItem(participantIdKey(roomId), participantId);
  } catch {
    // localStorage unavailable (private browsing, quota exceeded, SSR) — ignore.
  }
}

function displayNameKey(roomId: string): string {
  return `seance:displayName:${roomId}`;
}

function storeDisplayName(roomId: string, name: string): void {
  try {
    localStorage.setItem(displayNameKey(roomId), name);
  } catch {
    // ignore
  }
}

/** Returns the display name this browser last joined `roomId` with, if any. */
export function getSavedDisplayName(roomId: string): string | undefined {
  try {
    return localStorage.getItem(displayNameKey(roomId)) ?? undefined;
  } catch {
    return undefined;
  }
}

function loadParticipantId(roomId: string): string | undefined {
  try {
    return localStorage.getItem(participantIdKey(roomId)) ?? undefined;
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------------------
// SeanceProvider
// ---------------------------------------------------------------------------

export function SeanceProvider({
  wsUrl,
  children,
}: {
  wsUrl: string;
  children: React.ReactNode;
}): JSX.Element {
  const [state, setState] = useState<Omit<SeanceState, "send" | "wsUrl">>({
    roomId: null,
    joinLink: null,
    appType: null,
    participantId: null,
    joined: false,
    presenceList: [],
    sharedState: undefined,
    error: null,
  });

  // Stable ref to the manager so it's accessible inside callbacks without
  // causing effect re-runs.
  const managerRef = useRef<WebSocketManager | null>(null);
  /** Messages sent before the manager was created (see effect below). */
  const earlySendsRef = useRef<ClientMessage[]>([]);

  // We also need a stable ref to the latest roomId so the pending-join
  // closure can read it after state updates.
  const roomIdRef = useRef<string | null>(null);
  const displayNameRef = useRef<string | null>(null);

  useEffect(() => {
    const manager = new WebSocketManager({
      url: wsUrl,
      onOpen: () => {
        // onOpen is called by the manager itself; pendingJoin handling is
        // done inside WebSocketManager after onOpen fires.
      },
      onClose: () => {
        setState((prev) => ({ ...prev, joined: false }));
      },
      onMessage: (msg: ServerMessage) => {
        switch (msg.type) {
          case "room_created": {
            setState((prev) => ({
              ...prev,
              roomId: msg.roomId,
              joinLink: msg.joinLink,
              appType: msg.appType,
              joined: false,
              error: null,
            }));
            roomIdRef.current = msg.roomId;
            break;
          }

          case "room_joined": {
            const { roomId, joinLink, appType, participantId, presenceList, state: sharedState } = msg;

            // Persist participantId for reconnect re-join.
            storeParticipantId(roomId, participantId);
            if (displayNameRef.current) {
              storeDisplayName(roomId, displayNameRef.current);
            }
            roomIdRef.current = roomId;

            setState((prev) => ({
              ...prev,
              roomId,
              joinLink,
              appType,
              participantId,
              joined: true,
              presenceList,
              sharedState,
              error: null,
            }));

            // Register pending-join so every future reconnect automatically
            // re-sends join_room with the stored participantId.
            manager.setPendingJoin(() => {
              const storedParticipantId = loadParticipantId(roomId);
              const displayName = displayNameRef.current ?? "";
              manager.send({
                type: "join_room",
                roomId,
                displayName,
                participantId: storedParticipantId,
              });
            });
            break;
          }

          case "presence_updated": {
            setState((prev) => ({ ...prev, presenceList: msg.presenceList }));
            break;
          }

          case "state_updated": {
            setState((prev) => ({ ...prev, sharedState: msg.state }));
            break;
          }

          case "error": {
            setState((prev) => ({ ...prev, error: msg.message }));
            break;
          }
        }
      },
    });

    managerRef.current = manager;
    manager.connect();

    // Child components' effects run before this provider's effect, so a
    // child may have called send() (e.g. auto-rejoin on refresh) before the
    // manager existed. Hand those messages to the manager now; it queues them
    // until the socket is open.
    const early = earlySendsRef.current;
    earlySendsRef.current = [];
    for (const m of early) manager.send(m);

    return () => {
      // Keep unsent messages for the next manager (React StrictMode mounts
      // effects twice in development, destroying the first manager at once).
      earlySendsRef.current.push(...manager.drainOutbox());
      manager.destroy();
      managerRef.current = null;
    };
    // wsUrl is intentionally the only dependency — we recreate the manager
    // only if the server URL changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wsUrl]);

  // Stable identity: everything it touches is a ref, so consumers' effects and
  // callbacks that depend on `send` (or on `dispatch` built from it) don't re-run
  // on every render.
  const send = useCallback((msg: ClientMessage): void => {
    // Track displayName for reconnect re-join.
    if (msg.type === "join_room") {
      displayNameRef.current = msg.displayName;
    }
    if (managerRef.current) {
      managerRef.current.send(msg);
    } else {
      earlySendsRef.current.push(msg);
    }
  }, []);

  const contextValue: SeanceState = {
    wsUrl,
    ...state,
    send,
  };

  return (
    <SeanceContext.Provider value={contextValue}>
      {children}
    </SeanceContext.Provider>
  );
}

// ---------------------------------------------------------------------------
// Convenience hook — throws if used outside a SeanceProvider
// ---------------------------------------------------------------------------

export function useSeanceContext(): SeanceState {
  const ctx = useContext(SeanceContext);
  if (ctx === null) {
    throw new Error("useSeanceContext must be used inside a <SeanceProvider>.");
  }
  return ctx;
}
