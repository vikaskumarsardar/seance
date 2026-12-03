import { describe, expect, it } from "vitest";
import { isEphemeralAction } from "@seance/core";
import { ouijaPlugin } from "./index.js";

describe("ouijaPlugin ephemeral declaration", () => {
  it("declares only move as ephemeral", () => {
    expect(ouijaPlugin.ephemeralActions).toEqual(["move"]);
  });

  it("classifies move as ephemeral", () => {
    expect(isEphemeralAction(ouijaPlugin, { type: "move" })).toBe(true);
  });

  it("persists ask, summon and leave", () => {
    for (const type of ["ask", "summon", "leave"]) {
      expect(isEphemeralAction(ouijaPlugin, { type })).toBe(false);
    }
  });
});
