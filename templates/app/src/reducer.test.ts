import { describe, expect, it } from "vitest";
import type { Participant } from "@seance/core";
import { initialState, reducer } from "./reducer.js";

const ghost: Participant = { participantId: "g", displayName: "Ghost", joinedAt: "" };

describe("__APP_TITLE__ reducer", () => {
  it("counts up and down and remembers who did it", () => {
    let s = reducer(initialState, { type: "inc" }, ghost);
    s = reducer(s, { type: "inc" }, ghost);
    s = reducer(s, { type: "dec" }, ghost);
    expect(s).toEqual({ count: 1, lastBy: "Ghost" });
    expect(reducer(s, { type: "reset" }, ghost)).toEqual(initialState);
  });

  it("ignores anything it does not understand", () => {
    for (const bad of [null, "inc", { type: "explode" }]) {
      expect(reducer(initialState, bad, ghost)).toBe(initialState);
    }
  });
});
