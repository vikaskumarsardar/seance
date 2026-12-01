// packages/server/src/apps.ts
// Every app installed in this repo. `pnpm new-app <name>` adds entries at the
// @seance markers below, so keep them in place.
//
// SEANCE_APPS chooses which of these a deployment actually runs, e.g.
//   SEANCE_APPS=ouija        → a server for the Ouija app only
//   SEANCE_APPS=ouija,haunted-retro or unset → every installed app

import { parseEnabledApps, type PluginDefinition } from "@seance/core";
import { ouijaPlugin } from "@seance/ouija";
import { retroPlugin } from "@seance/haunted-retro";
// @seance:imports

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const INSTALLED_APPS: PluginDefinition<any, any>[] = [
  ouijaPlugin,
  retroPlugin,
  // @seance:apps
];

/** The installed apps selected by SEANCE_APPS. Throws on an unknown app name. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function selectApps(setting: string | undefined): PluginDefinition<any, any>[] {
  const wanted = parseEnabledApps(setting);
  if (wanted === null) return INSTALLED_APPS;
  const installed = new Set(INSTALLED_APPS.map((a) => a.appType));
  const unknown = wanted.filter((w) => !installed.has(w));
  if (unknown.length > 0) {
    throw new Error(
      `SEANCE_APPS names unknown app(s): ${unknown.join(", ")}. Installed: ${[...installed].join(", ")}`,
    );
  }
  return INSTALLED_APPS.filter((a) => wanted.includes(a.appType));
}
