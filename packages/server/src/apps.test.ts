import { describe, expect, it } from "vitest";
import { INSTALLED_APPS, selectApps } from "./apps.js";

// Written against whatever apps are installed, so the suite still passes after
// `pnpm remove-app` / `pnpm new-app` change the list.
const installed = INSTALLED_APPS.map((a) => a.appType);

describe("selectApps", () => {
  it("runs every installed app when SEANCE_APPS is unset, empty or 'all'", () => {
    for (const v of [undefined, "", "all", " all "]) expect(selectApps(v)).toEqual(INSTALLED_APPS);
  });

  it.skipIf(installed.length === 0)("runs only the named apps", () => {
    const [first] = installed;
    expect(selectApps(` ${first} `).map((a) => a.appType)).toEqual([first]);
    expect(selectApps(installed.join(",")).map((a) => a.appType).sort()).toEqual([...installed].sort());
  });

  it("refuses to start with an unknown app name", () => {
    expect(() => selectApps("definitely-not-an-installed-app")).toThrow(/unknown app\(s\): definitely-not-an-installed-app/);
  });
});
