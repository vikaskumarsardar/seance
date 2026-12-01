"use client";
// packages/client/src/clientPluginRegistry.ts
// Client-side plugin registry — maps appType strings to React components.
// Requirements: 7.6, 12.4

import type React from "react";

// Module-level client plugin registry
const registry = new Map<string, React.ComponentType<unknown>>();

/**
 * Register a React component for a given appType.
 * Must be called from a "use client" module in apps/web.
 * Requirements: 7.6, 12.4
 */
export function registerClientPlugin(
  appType: string,
  Component: React.ComponentType<unknown>
): void {
  registry.set(appType, Component);
}

/**
 * Look up the component registered for appType.
 * Returns undefined if no plugin is registered.
 */
export function getClientPlugin(
  appType: string
): React.ComponentType<unknown> | undefined {
  return registry.get(appType);
}

/**
 * Returns all registered appType strings.
 * Used by the landing page to list available apps.
 */
export function getRegisteredClientAppTypes(): string[] {
  return Array.from(registry.keys());
}
