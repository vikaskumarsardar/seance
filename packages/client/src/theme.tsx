"use client";
// packages/client/src/theme.tsx
// ThemeProvider — injects CSS custom properties and global base styles.
// Requirements: 11.1, 11.4

import React from "react";

const THEME_CSS = `
:root {
  --bg: #0d0d0d;
  --bg-surface: #161616;
  --bg-elevated: #1f1f2e;
  --accent-purple: #7c3aed;
  --accent-purple-glow: rgba(124, 58, 237, 0.4);
  --accent-green: #4ade80;
  --accent-green-dim: rgba(74, 222, 128, 0.15);
  --text-primary: #f0e6ff;
  --text-muted: #6b7280;
  --border: #2a2a3d;
  --font-mono: 'Courier New', Courier, monospace;
  --radius: 8px;
}

*, *::before, *::after { box-sizing: border-box; }

body {
  background: var(--bg);
  color: var(--text-primary);
  font-family: system-ui, -apple-system, sans-serif;
  margin: 0;
}
`.trim();

export function ThemeProvider({
  children,
}: {
  children: React.ReactNode;
}): JSX.Element {
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: THEME_CSS }} />
      {children}
    </>
  );
}
