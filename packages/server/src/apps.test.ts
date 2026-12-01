import { describe, expect, it } from "vitest";
import { INSTALLED_APPS, selectApps } from "./apps.js";

describe("selectApps", () => {
  it("runs every installed app when SEANCE_APPS is unset, empty or 'all'", () => {
    for (const v of [undefined, "", "all", " all "]) expect(selectApps(v)).toEqual(INSTALLED_APPS);
  });

  it("runs only the named apps", () => {
    expect(selectApps("ouija").map((a) => a.appType)).toEqual(["ouija"]);
    expect(selectApps(" haunted-retro , ouija ").map((a) => a.appType).sort()).toEqual(["haunted-retro", "ouija"]);
  });

  it("refuses to start with an unknown app name", () => {
    expect(() => selectApps("ouija,chess")).toThrow(/unknown app\(s\): chess/);
  });
});
