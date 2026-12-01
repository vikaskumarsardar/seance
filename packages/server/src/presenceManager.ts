// packages/server — Presence manager
// Requirements: 3.1, 3.4, 3.6, 4.1, 4.2, 4.3, 4.5

import type { Participant } from "@seance/core";

const GRACE_PERIOD_MS = 10_000;

/**
 * Manages the live presence list per room, plus 10-second grace-period timers
 * for disconnected participants so a page refresh doesn't immediately evict them.
 *
 * Data structures (mirroring design.md):
 *   presence:    Map<roomId, Map<participantId, Participant>>
 *   graceTimers: Map<`${roomId}:${participantId}`, NodeJS.Timeout>
 */
export class PresenceManager {
  private presence = new Map<string, Map<string, Participant>>();
  private graceTimers = new Map<string, NodeJS.Timeout>();

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  private timerKey(roomId: string, participantId: string): string {
    return `${roomId}:${participantId}`;
  }

  private clearTimer(roomId: string, participantId: string): void {
    const key = this.timerKey(roomId, participantId);
    const existing = this.graceTimers.get(key);
    if (existing !== undefined) {
      clearTimeout(existing);
      this.graceTimers.delete(key);
    }
  }

  private getRoomMap(roomId: string): Map<string, Participant> {
    let room = this.presence.get(roomId);
    if (!room) {
      room = new Map();
      this.presence.set(roomId, room);
    }
    return room;
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /**
   * Add a participant to a room, or update their record if already present.
   * Cancels any pending grace timer for this participant.
   *
   * Requirements: 3.1, 4.1
   */
  addParticipant(roomId: string, participant: Participant): void {
    // Cancel any outstanding grace timer for this participant first.
    this.clearTimer(roomId, participant.participantId);

    const room = this.getRoomMap(roomId);
    room.set(participant.participantId, participant);
  }

  /**
   * Start a 10-second grace timer for a disconnecting participant.
   * The participant stays in the presence map until the timer fires.
   * If a timer is already running for this key it is replaced.
   *
   * When the timer fires:
   *   1. The participant is removed from the presence map.
   *   2. `onExpired(roomId, participantId)` is called so the caller can
   *      broadcast `presence_updated`.
   *
   * Requirements: 4.2, 4.3
   */
  removeWithGrace(
    roomId: string,
    participantId: string,
    onExpired: (roomId: string, participantId: string) => void
  ): void {
    // Replace any existing timer.
    this.clearTimer(roomId, participantId);

    const key = this.timerKey(roomId, participantId);
    const timer = setTimeout(() => {
      this.graceTimers.delete(key);

      // Remove the participant from the room map.
      const room = this.presence.get(roomId);
      if (room) {
        room.delete(participantId);
        if (room.size === 0) {
          this.presence.delete(roomId);
        }
      }

      onExpired(roomId, participantId);
    }, GRACE_PERIOD_MS);

    this.graceTimers.set(key, timer);
  }

  /**
   * Cancel a pending grace timer (called when the participant reconnects).
   * Does NOT modify the presence map.
   *
   * Requirements: 4.2
   */
  cancelGrace(roomId: string, participantId: string): void {
    this.clearTimer(roomId, participantId);
  }

  /**
   * Return a snapshot of the current presence list for a room.
   * Returns an empty array when no room entry exists.
   *
   * Requirements: 4.5
   */
  getPresenceList(roomId: string): Participant[] {
    const room = this.presence.get(roomId);
    if (!room) return [];
    return Array.from(room.values());
  }

  /**
   * Replace the participant record for a reconnecting participant.
   * Cancels any pending grace timer and updates the participant in-place.
   * Returns the updated Participant, or `undefined` if the participantId is
   * not found in the room.
   *
   * Requirements: 3.6, 4.2
   */
  replaceConnection(
    roomId: string,
    participantId: string,
    updatedParticipant: Participant
  ): Participant | undefined {
    const room = this.presence.get(roomId);
    if (!room || !room.has(participantId)) return undefined;

    this.clearTimer(roomId, participantId);
    room.set(participantId, updatedParticipant);
    return updatedParticipant;
  }
}
