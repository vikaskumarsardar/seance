import { describe, expect, it } from "vitest";
import type { Participant } from "@seance/core";
import { initialRetroState, MAX_VOTES, retroReducer, votesUsed, type RetroState } from "./reducer.js";

const alice: Participant = { participantId: "a", displayName: "Alice", joinedAt: "" };
const bob: Participant = { participantId: "b", displayName: "Bob", joinedAt: "" };

function run(state: RetroState, steps: Array<[Participant, unknown]>): RetroState {
  return steps.reduce((s, [p, a]) => retroReducer(s, a, p), state);
}

const withCards = run(initialRetroState, [
  [alice, { type: "add", column: "treats", text: "  Shipped the skeleton  " }],
  [alice, { type: "add", column: "tricks", text: "Flaky reconnects" }],
  [bob, { type: "add", column: "potions", text: "Write more tests" }],
]);

describe("retroReducer", () => {
  it("adds trimmed cards with deterministic per-author ids", () => {
    expect(withCards.cards.map((c) => c.id)).toEqual(["a:1", "a:2", "b:1"]);
    expect(withCards.cards[0]).toMatchObject({ text: "Shipped the skeleton", authorName: "Alice", column: "treats" });
    // Same inputs → same output: the reducer is pure.
    expect(run(initialRetroState, [[alice, { type: "add", column: "treats", text: "x" }]])).toEqual(
      run(initialRetroState, [[alice, { type: "add", column: "treats", text: "x" }]]),
    );
  });

  it("ids are never reused after a delete", () => {
    const s = run(withCards, [
      [alice, { type: "delete", cardId: "a:2" }],
      [alice, { type: "add", column: "tricks", text: "Late deploy" }],
    ]);
    expect(s.cards.map((c) => c.id)).toEqual(["a:1", "b:1", "a:3"]);
  });

  it("only the author can edit or delete, and only while writing", () => {
    expect(retroReducer(withCards, { type: "edit", cardId: "a:1", text: "hacked" }, bob)).toBe(withCards);
    expect(retroReducer(withCards, { type: "delete", cardId: "a:1" }, bob)).toBe(withCards);
    const edited = retroReducer(withCards, { type: "edit", cardId: "a:1", text: "Shipped it!" }, alice);
    expect(edited.cards[0].text).toBe("Shipped it!");

    const voting = retroReducer(withCards, { type: "setPhase", phase: "vote" }, bob);
    expect(retroReducer(voting, { type: "add", column: "treats", text: "late" }, alice)).toBe(voting);
    expect(retroReducer(voting, { type: "delete", cardId: "a:1" }, alice)).toBe(voting);
  });

  it("limits each participant to MAX_VOTES, one per card, during the vote phase", () => {
    const writing = retroReducer(withCards, { type: "vote", cardId: "a:1" }, bob);
    expect(writing).toBe(withCards); // not in vote phase yet

    let s = retroReducer(withCards, { type: "setPhase", phase: "vote" }, alice);
    s = run(s, [
      [bob, { type: "vote", cardId: "a:1" }],
      [bob, { type: "vote", cardId: "a:1" }], // duplicate ignored
      [bob, { type: "vote", cardId: "a:2" }],
      [bob, { type: "vote", cardId: "b:1" }],
    ]);
    expect(votesUsed(s, "b")).toBe(MAX_VOTES);
    expect(s.cards[0].voters).toEqual(["b"]);

    const extra = run(s, [[bob, { type: "add", column: "treats", text: "x" }]]);
    expect(extra).toBe(s);

    s = run(s, [[bob, { type: "unvote", cardId: "a:2" }]]);
    expect(votesUsed(s, "b")).toBe(MAX_VOTES - 1);
  });

  it("anyone can move between phases; invalid phases are ignored", () => {
    const s = retroReducer(withCards, { type: "setPhase", phase: "reveal" }, bob);
    expect(s.phase).toBe("reveal");
    expect(retroReducer(s, { type: "setPhase", phase: "party" }, alice)).toBe(s);
    expect(retroReducer(s, { type: "setPhase", phase: "write" }, alice).cards).toBe(s.cards);
  });

  it("ignores malformed actions and bad text", () => {
    for (const bad of [
      null,
      "add",
      { type: "add", column: "kudos", text: "x" },
      { type: "add", column: "treats", text: "   " },
      { type: "add", column: "treats", text: "x".repeat(201) },
      { type: "edit", cardId: 5, text: "x" },
      { type: "nope" },
    ]) {
      expect(retroReducer(withCards, bad, alice)).toBe(withCards);
    }
  });
});
