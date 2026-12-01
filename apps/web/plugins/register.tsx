"use client";
// apps/web/plugins/register.tsx
// Side-effect module — registers all client plugins before the app boots.
// Must be imported from "use client" components only.
// Requirements: 7.6, 12.1

import React from 'react';
import { registerClientPlugin } from '@seance/client';
import { CounterPlugin } from './CounterPlugin.js';
import { OuijaBoard } from '@seance/ouija/client';

registerClientPlugin('counter', CounterPlugin as React.ComponentType<unknown>);
registerClientPlugin('ouija', OuijaBoard as React.ComponentType<unknown>);
