"use client";
// apps/web/plugins/CounterPlugin.tsx
// Counter plugin — demonstrates shared state via increment/decrement.

import React from 'react';
import { useSharedState } from '@seance/client';

type CounterState = { count: number };
type CounterAction = { type: 'inc' } | { type: 'dec' };

const BTN_STYLE: React.CSSProperties = {
  background: 'var(--accent-purple)',
  color: '#fff',
  border: 'none',
  borderRadius: 'var(--radius)',
  padding: '0.75rem 2rem',
  fontSize: '1.5rem',
  fontWeight: 700,
  cursor: 'pointer',
  transition: 'background 0.15s, transform 0.1s',
  fontFamily: 'var(--font-mono)',
};

export function CounterPlugin(): JSX.Element {
  const { state, dispatch, error } = useSharedState<CounterState, CounterAction>();
  const count = state?.count ?? 0;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '1.5rem',
        padding: '2rem',
        minHeight: '60vh',
      }}
    >
      {/* Label */}
      <span
        style={{
          fontFamily: 'var(--font-mono)',
          fontSize: '0.8rem',
          color: 'var(--text-muted)',
          textTransform: 'uppercase',
          letterSpacing: '0.12em',
        }}
      >
        counter
      </span>

      {/* Count display */}
      <span
        style={{
          fontFamily: 'var(--font-mono)',
          fontSize: '4rem',
          fontWeight: 700,
          color: 'var(--accent-green)',
          textShadow: '0 0 20px rgba(74,222,128,0.4)',
          lineHeight: 1,
        }}
      >
        {count}
      </span>

      {/* Error */}
      {error && (
        <div
          style={{
            color: '#f87171',
            background: 'rgba(248,113,113,0.1)',
            border: '1px solid rgba(248,113,113,0.3)',
            borderRadius: 'var(--radius)',
            padding: '0.5rem 1rem',
            fontSize: '0.875rem',
          }}
          role="alert"
        >
          {error}
        </div>
      )}

      {/* Controls */}
      <div style={{ display: 'flex', gap: '1.5rem' }}>
        <button
          style={BTN_STYLE}
          onClick={() => dispatch({ type: 'dec' })}
          aria-label="Decrement"
        >
          −1
        </button>
        <button
          style={BTN_STYLE}
          onClick={() => dispatch({ type: 'inc' })}
          aria-label="Increment"
        >
          +1
        </button>
      </div>
    </div>
  );
}
