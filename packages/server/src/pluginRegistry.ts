// packages/server — Plugin registry
// Requirements: 7.1, 7.2, 7.3

import type { PluginDefinition } from "@seance/core";

/** Module-level registry mapping appType → PluginDefinition. */
const registry = new Map<string, PluginDefinition<unknown, unknown>>();

/** Set to true when startServer() calls lockRegistry(); prevents further registrations. */
let serverStarted = false;

/**
 * Called by `startServer` to lock the registry.
 * After this point, `registerPlugin` will throw.
 */
export function lockRegistry(): void {
  serverStarted = true;
}

/**
 * Register a Plugin before the WebSocket server starts.
 *
 * Requirements: 7.1, 7.2
 *
 * @throws {Error} If called after `lockRegistry()` (i.e., after `startServer()`).
 */
export function registerPlugin<S, A>(
  definition: PluginDefinition<S, A>
): void {
  if (serverStarted) {
    throw new Error("Cannot register plugins after server has started");
  }
  registry.set(
    definition.appType,
    definition as PluginDefinition<unknown, unknown>
  );
}

/**
 * Look up a plugin by appType.
 * Returns `undefined` when no plugin is registered for the given appType.
 *
 * Requirements: 7.3
 */
export function getPlugin(
  appType: string
): PluginDefinition<unknown, unknown> | undefined {
  return registry.get(appType);
}

/**
 * Returns all registered appType strings.
 * Used by the landing page to list available app types.
 */
export function getRegisteredAppTypes(): string[] {
  return Array.from(registry.keys());
}
