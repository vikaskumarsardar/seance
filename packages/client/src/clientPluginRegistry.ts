"use client";
// packages/client/src/clientPluginRegistry.ts
// Client-side plugin registry: maps appType strings to React components and
// the metadata the host shows on its landing page.

import type React from "react";
import type { AppMeta } from "@seance/core";

export interface ClientApp {
  meta: AppMeta;
  Component: React.ComponentType<unknown>;
}

const registry = new Map<string, ClientApp>();

/**
 * Register a React component for an appType. Call from a "use client" module
 * in the host (packages/host/plugins/register.tsx).
 */
export function registerClientPlugin(
  appType: string,
  Component: React.ComponentType<unknown>,
  meta?: Partial<Omit<AppMeta, "appType">>,
): void {
  registry.set(appType, {
    Component,
    meta: { appType, title: meta?.title ?? appType, emoji: meta?.emoji ?? "👻", tagline: meta?.tagline ?? "" },
  });
}

/** The component registered for appType, or undefined. */
export function getClientPlugin(appType: string): React.ComponentType<unknown> | undefined {
  return registry.get(appType)?.Component;
}

/** The metadata registered for appType, or undefined. */
export function getClientPluginMeta(appType: string): AppMeta | undefined {
  return registry.get(appType)?.meta;
}

/** Every registered app's metadata, in registration order. */
export function getRegisteredClientApps(): AppMeta[] {
  return Array.from(registry.values(), (a) => a.meta);
}

/** All registered appType strings. */
export function getRegisteredClientAppTypes(): string[] {
  return Array.from(registry.keys());
}
