import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { isEphemeralAction, parseClientMessage, type ClientMessage } from "./index.js";

// Feature: template-dx, Property 1: Action classification follows the plugin's ephemeralActions list
describe("isEphemeralAction", () => {
  it("examples", () => {
    const plugin = { ephemeralActions: ["move"] };
    expect(isEphemeralAction(plugin, { type: "move" })).toBe(true);
    expect(isEphemeralAction(plugin, { type: "ask" })).toBe(false);
    expect(isEphemeralAction({}, { type: "move" })).toBe(false);
    expect(isEphemeralAction(plugin, null)).toBe(false);
  });

  const typeNames = fc.string({ maxLength: 8 });
  const arbAction = fc.oneof(
    fc.anything(),
    fc.constant(null),
    fc.constant(undefined),
    fc.record({ type: typeNames }),
    fc.record({ type: fc.oneof(fc.integer(), fc.boolean(), fc.constant(null), fc.array(fc.string())) }),
    fc.record({ other: fc.string() }),
  );
  const arbPlugin = fc.oneof(
    fc.constant({} as { ephemeralActions?: string[] }),
    fc.constant({ ephemeralActions: undefined } as { ephemeralActions?: string[] }),
    fc.record({ ephemeralActions: fc.array(typeNames, { maxLength: 5 }) }),
  );

  /** Independent oracle for the expected classification. */
  const expected = (plugin: { ephemeralActions?: string[] }, action: unknown): boolean => {
    const list = plugin.ephemeralActions;
    if (!Array.isArray(list)) return false;
    if (typeof action !== "object" || action === null) return false;
    const t = (action as Record<string, unknown>).type;
    return typeof t === "string" && list.includes(t);
  };

  it("classifies arbitrary actions against arbitrary plugins", () => {
    fc.assert(
      fc.property(arbPlugin, arbAction, (plugin, action) => {
        expect(isEphemeralAction(plugin, action)).toBe(expected(plugin, action));
      }),
      { numRuns: 200 },
    );
  });

  it("is ephemeral when the type is drawn from the plugin's list", () => {
    fc.assert(
      fc.property(
        fc.array(typeNames, { minLength: 1, maxLength: 5 }),
        fc.nat(),
        fc.dictionary(fc.string({ maxLength: 4 }).filter((k) => k !== "type"), fc.anything()),
        (list, i, extra) => {
          const action = { ...extra, type: list[i % list.length] };
          expect(isEphemeralAction({ ephemeralActions: list }, action)).toBe(true);
          expect(isEphemeralAction({}, action)).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });
});

// Feature: seance-skeleton, Property 1: ClientMessage round-trip
// **Validates: Requirements 9.4, 9.5**
describe("parseClientMessage round-trip", () => {
  const arbId = fc.oneof(fc.uuid(), fc.string({ maxLength: 20 }));
  // JSON-safe action payloads; normalised so -0 (serialised as 0) compares equal.
  const arbAction = fc.jsonValue().map((v) => JSON.parse(JSON.stringify(v)) as unknown);

  const arbMessage: fc.Arbitrary<ClientMessage> = fc.oneof(
    fc.record({ type: fc.constant("create_room" as const), appType: arbId }),
    fc.record({
      type: fc.constant("join_room" as const),
      roomId: arbId,
      displayName: fc.string({ maxLength: 30 }),
      participantId: fc.option(arbId, { nil: undefined }),
    }),
    fc.record({
      type: fc.constant("dispatch_action" as const),
      roomId: arbId,
      action: arbAction,
    }),
  );

  it("parses an encoded ClientMessage back to an equivalent value", () => {
    fc.assert(
      fc.property(arbMessage, (msg) => {
        expect(parseClientMessage(JSON.stringify(msg))).toEqual(msg);
      }),
      { numRuns: 100 },
    );
  });
});
