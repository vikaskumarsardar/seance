import { describe, expect, it } from "vitest";
import type { Participant } from "@seance/core";
import { BOARD_TARGETS, centroid, targetAt } from "./board.js";
import { initialOuijaState, ouijaReducer, type OuijaState } from "./reducer.js";

const alice: Participant = { participantId: "a", displayName: "Alice", joinedAt: "" };
const bob: Participant = { participantId: "b", displayName: "Bob", joinedAt: "" };
const target = (label: string) => BOARD_TARGETS.find((t) => t.label === label)!;

function run(state: OuijaState, steps: Array<[Participant, unknown]>): OuijaState {
  return steps.reduce((s, [p, a]) => ouijaReducer(s, a, p), state);
}

describe("board geometry", () => {
  it("finds the target under a point and nothing between targets", () => {
    expect(targetAt({ x: target("H").cx, y: target("H").cy })?.label).toBe("H");
    expect(targetAt({ x: 0.5, y: 0.95 })).toBeNull();
  });

  it("averages points", () => {
    expect(centroid([{ x: 0, y: 0 }, { x: 1, y: 0.5 }])).toEqual({ x: 0.5, y: 0.25 });
    expect(centroid([])).toBeNull();
  });

  it("keeps every target label unique", () => {
    const labels = BOARD_TARGETS.map((t) => t.label);
    expect(new Set(labels).size).toBe(labels.length);
  });
});

describe("ouijaReducer", () => {
  it("summons the letter under the centroid of everyone's hands", () => {
    const h = target("H");
    // Alice and Bob hold the planchette from either side of H.
    const s = run(initialOuijaState, [
      [alice, { type: "move", x: h.cx - 0.02, y: h.cy }],
      [bob, { type: "move", x: h.cx + 0.02, y: h.cy }],
      [alice, { type: "summon" }],
    ]);
    expect(s.message).toBe("H");
    expect(s.hands.a.name).toBe("Alice");
  });

  it("does nothing when the planchette is between targets or nobody touches it", () => {
    expect(run(initialOuijaState, [[alice, { type: "summon" }]])).toBe(initialOuijaState);
    const s = run(initialOuijaState, [
      [alice, { type: "move", x: 0.5, y: 0.95 }],
      [alice, { type: "summon" }],
    ]);
    expect(s.message).toBe("");
  });

  it("spaces out word targets and ends on GOODBYE", () => {
    const at = (label: string): Array<[Participant, unknown]> => [
      [alice, { type: "move", x: target(label).cx, y: target(label).cy }],
      [alice, { type: "summon" }],
    ];
    const s = run(initialOuijaState, [...at("H"), ...at("I"), ...at("YES"), ...at("GOODBYE")]);
    expect(s.message).toBe("HI YES GOODBYE ");
    expect(s.ended).toBe(true);

    // After GOODBYE hands still move but summoning is locked.
    const after = run(s, [...at("A")]);
    expect(after.message).toBe(s.message);
    expect(after.hands.a.x).toBe(target("A").cx);
  });

  it("a new question resets the message and the spirit, but keeps hands", () => {
    const s: OuijaState = { question: "old", hands: { a: { x: 0.1, y: 0.1, name: "Alice" } }, message: "HI", ended: true };
    const next = ouijaReducer(s, { type: "ask", text: "  Are you there?  " }, alice);
    expect(next).toEqual({ question: "Are you there?", hands: s.hands, message: "", ended: false });
  });

  it("removes only the leaving participant's hand", () => {
    const s = run(initialOuijaState, [
      [alice, { type: "move", x: 0.2, y: 0.2 }],
      [bob, { type: "move", x: 0.3, y: 0.3 }],
      [bob, { type: "leave" }],
    ]);
    expect(Object.keys(s.hands)).toEqual(["a"]);
  });

  it("ignores malformed actions and clamps coordinates", () => {
    for (const bad of [null, 42, "move", { type: "move", x: "1", y: 0 }, { type: "move", x: NaN, y: 0 }, { type: "ask", text: "   " }, { type: "nope" }]) {
      expect(ouijaReducer(initialOuijaState, bad, alice)).toBe(initialOuijaState);
    }
    const s = ouijaReducer(initialOuijaState, { type: "move", x: 7, y: -3 }, alice);
    expect(s.hands.a).toMatchObject({ x: 1, y: 0 });
  });

  it("caps question and message length", () => {
    const s = ouijaReducer(initialOuijaState, { type: "ask", text: "x".repeat(500) }, alice);
    expect(s.question.length).toBe(140);
  });
});
