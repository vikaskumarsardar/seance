"use client";
// apps/web/plugins/register.tsx
// Side-effect module — registers all client plugins before the app boots.
// Must be imported from "use client" components only.
// Requirements: 7.6, 12.1

import React from 'react';
import { registerClientPlugin } from '@seance/client';
import { CounterPlugin } from './CounterPlugin.js';

registerClientPlugin('counter', CounterPlugin as React.ComponentType<unknown>);
