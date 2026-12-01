"use client";
// packages/client/src/hooks.ts
// React hooks for room lifecycle, presence, and shared state.
// Requirements: 8.1, 8.2, 8.3, 8.6

import { useCallback } from "react";
import type { Participant } from "@seance/core";
import { useSeanceContext } from "./context.js";

// ---------------------------------------------------------------------------
// useRoom
// ---------------------------------------------------------------------------

export interface UseRoomResult {
  roomId: string | null;
  joinLink: string | null;
  appType: string | null;
  participantId: string | null;
  joined: boolean;
  error: string | null;
  createRoom: (appType: string) => void;
  joinRoom: (roomId: string, displayName: string) => void;
}

/**
 * Hook for room lifecycle — create, join, and inspect the current room.
 * Requirements: 8.1
 */
export function useRoom(): UseRoomResult {
  const ctx = useSeanceContext();

  const createRoom = useCallback(
    (appType: string) => {
      ctx.send({ type: "create_room", appType });
    },
    [ctx.send]
  );

  const joinRoom = useCallback(
    (roomId: string, displayName: string) => {
      let participantId: string | undefined;
      try {
        participantId =
          localStorage.getItem(`seance:participantId:${roomId}`) ?? undefined;
      } catch {
        // localStorage unavailable (private browsing, SSR, quota) — proceed without it.
      }

      ctx.send({
        type: "join_room",
        roomId,
        displayName,
        ...(participantId !== undefined ? { participantId } : {}),
      });
    },
    [ctx.send]
  );

  return {
    roomId: ctx.roomId,
    joinLink: ctx.joinLink,
    appType: ctx.appType,
    participantId: ctx.participantId,
    joined: ctx.joined,
    error: ctx.error,
    createRoom,
    joinRoom,
  };
}

// ---------------------------------------------------------------------------
// usePresence
// ---------------------------------------------------------------------------

export interface UsePresenceResult {
  presenceList: Participant[];
}

/**
 * Hook for the live presence list.
 * Re-renders automatically when the list changes via SeanceContext.
 * Requirements: 8.2
 */
export function usePresence(): UsePresenceResult {
  const ctx = useSeanceContext();
  return { presenceList: ctx.presenceList };
}

// ---------------------------------------------------------------------------
// useSharedState
// ---------------------------------------------------------------------------

export interface UseSharedStateResult<S, A> {
  state: S;
  dispatch: (action: A) => void;
  error: string | null;
}

/**
 * Hook for typed shared state and action dispatch.
 * S — shape of the shared state (Plugin-defined).
 * A — discriminated union of actions the Plugin accepts.
 * Requirements: 8.3, 8.6
 */
export function useSharedState<S = unknown, A = unknown>(): UseSharedStateResult<S, A> {
  const ctx = useSeanceContext();

  const dispatch = useCallback(
    (action: A) => {
      if (ctx.roomId === null) return;
      ctx.send({ type: "dispatch_action", roomId: ctx.roomId, action });
    },
    [ctx.send, ctx.roomId]
  );

  return {
    state: ctx.sharedState as S,
    dispatch,
    error: ctx.error,
  };
}
