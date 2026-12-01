"use client";
// packages/host/plugins/register.tsx
// Registers the browser side of every installed app. `pnpm new-app <name>`
// adds entries at the @seance markers below, so keep them in place.
// NEXT_PUBLIC_SEANCE_APPS (set from SEANCE_APPS in next.config.js) limits
// which apps this deployment shows.

import type React from 'react';
import { registerClientPlugin } from '@seance/client';
import { parseEnabledApps, type AppMeta } from '@seance/core';
import { ouijaMeta } from '@seance/ouija';
import { OuijaBoard } from '@seance/ouija/client';
import { retroMeta } from '@seance/haunted-retro';
import { HauntedRetro } from '@seance/haunted-retro/client';
// @seance:imports

const INSTALLED_APPS: Array<{ meta: AppMeta; Component: React.ComponentType<unknown> }> = [
  { meta: ouijaMeta, Component: OuijaBoard as React.ComponentType<unknown> },
  { meta: retroMeta, Component: HauntedRetro as React.ComponentType<unknown> },
  // @seance:apps
];

const enabled = parseEnabledApps(process.env.NEXT_PUBLIC_SEANCE_APPS);

for (const { meta, Component } of INSTALLED_APPS) {
  if (enabled === null || enabled.includes(meta.appType)) {
    registerClientPlugin(meta.appType, Component, meta);
  }
}
