// packages/server — PresenceManager property tests

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fc from "fast-check";
import type { Participant } from "@seance/core";
import { PresenceManager } from "./presenceManager.js";

const GRACE_MS = 10_000;

// Feature: seance-skeleton, Property 7: Grace period presence invariant
// **Validates: Requirements 4.2, 4.3**
describe("PresenceManager grace period invariant", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const participantsArb = fc
    .uniqueArray(
      fc.record({
        id: fc.uuid(),
        name: fc.string({ minLength: 1, maxLength: 32 }),
        // true: reconnects within the grace period; false: never reconnects
        reconnects: fc.boolean(),
        // delay (ms) after disconnect at which a reconnect happens
        delay: fc.integer({ min: 0, max: GRACE_MS - 1 }),
      }),
      { minLength: 1, maxLength: 10, selector: (p) => p.id },
    );

  it("keeps participants who reconnect within 10s (once) and removes the rest", () => {
    fc.assert(
      fc.property(fc.uuid(), participantsArb, (roomId, specs) => {
        const pm = new PresenceManager();
        const expired: string[] = [];
        const mk = (s: (typeof specs)[number]): Participant => ({
          participantId: s.id,
          displayName: s.name,
          joinedAt: "2026-01-01T00:00:00.000Z",
        });

        for (const s of specs) pm.addParticipant(roomId, mk(s));
        for (const s of specs) {
          pm.removeWithGrace(roomId, s.id, (_r, pid) => expired.push(pid));
        }

        // Reconnect in chronological order, all strictly before the 10s mark.
        const reconnecting = specs
          .filter((s) => s.reconnects)
          .sort((a, b) => a.delay - b.delay);
        let now = 0;
        for (const s of reconnecting) {
          vi.advanceTimersByTime(s.delay - now);
          now = s.delay;
          // Still listed during the grace period.
          expect(pm.getPresenceList(roomId).some((p) => p.participantId === s.id)).toBe(true);
          pm.addParticipant(roomId, mk(s));
        }

        // Just before the grace period ends everyone is still present.
        vi.advanceTimersByTime(GRACE_MS - 1 - now);
        expect(pm.getPresenceList(roomId)).toHaveLength(specs.length);

        // Grace period elapses for every disconnect.
        vi.advanceTimersByTime(1);

        const ids = pm.getPresenceList(roomId).map((p) => p.participantId);
        const expectedIds = specs.filter((s) => s.reconnects).map((s) => s.id);
        expect([...ids].sort()).toEqual([...expectedIds].sort());
        expect(new Set(ids).size).toBe(ids.length); // no duplicate entries
        expect([...expired].sort()).toEqual(
          specs.filter((s) => !s.reconnects).map((s) => s.id).sort(),
        );
      }),
      { numRuns: 100 },
    );
  });
});
