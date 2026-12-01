"use client";
// apps/web/app/page.tsx
// Landing page — lists registered app types and lets users create rooms.
// Requirements: 12.1, 12.2

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useRoom, getRegisteredClientAppTypes } from '@seance/client';
import '../plugins/register';

const FLOAT_CSS = `
@keyframes float {
  0%, 100% { transform: translateY(0); }
  50%       { transform: translateY(-12px); }
}
.seance-ghost-home {
  font-size: 4rem;
  animation: float 3s ease-in-out infinite;
  display: inline-block;
  margin-bottom: 0.5rem;
}
`.trim();

export default function HomePage() {
  const router = useRouter();
  const { createRoom, roomId, joinLink, error } = useRoom();
  const [creating, setCreating] = useState<string | null>(null);
  const appTypes = getRegisteredClientAppTypes();

  // Navigate as soon as a room is created (roomId becomes non-null)
  useEffect(() => {
    if (roomId && joinLink) {
      router.push(joinLink);
    }
  }, [roomId, joinLink, router]);

  function handleCreate(appType: string) {
    setCreating(appType);
    createRoom(appType);
  }

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: FLOAT_CSS }} />
      <main
        style={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'var(--bg)',
          padding: '2rem 1.5rem',
          gap: '1rem',
        }}
      >
        <span className="seance-ghost-home" aria-hidden="true">👻</span>

        <h1
          style={{
            color: 'var(--accent-purple)',
            fontSize: '3rem',
            letterSpacing: '0.08em',
            margin: 0,
            fontWeight: 700,
          }}
        >
          Séance
        </h1>

        <p
          style={{
            color: 'var(--text-muted)',
            fontSize: '1rem',
            margin: '0 0 2rem',
          }}
        >
          A real-time multiplayer skeleton
        </p>

        {error && (
          <div
            style={{
              color: '#f87171',
              background: 'rgba(248,113,113,0.1)',
              border: '1px solid rgba(248,113,113,0.3)',
              borderRadius: 'var(--radius)',
              padding: '0.6rem 1rem',
              fontSize: '0.875rem',
              maxWidth: '480px',
              width: '100%',
              textAlign: 'center',
            }}
            role="alert"
          >
            {error}
          </div>
        )}

        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '1.5rem',
            justifyContent: 'center',
            maxWidth: '640px',
            width: '100%',
          }}
        >
          {appTypes.length === 0 ? (
            <p style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>
              No plugins registered.
            </p>
          ) : (
            appTypes.map((appType) => (
              <div
                key={appType}
                style={{
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius)',
                  padding: '1.5rem 2rem',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '1rem',
                  minWidth: '200px',
                }}
              >
                <span
                  style={{
                    fontFamily: 'var(--font-mono)',
                    color: 'var(--accent-green)',
                    fontSize: '1rem',
                    textTransform: 'uppercase',
                    letterSpacing: '0.1em',
                  }}
                >
                  {appType}
                </span>
                <button
                  onClick={() => handleCreate(appType)}
                  disabled={creating !== null}
                  style={{
                    background: 'var(--accent-purple)',
                    color: '#fff',
                    border: 'none',
                    borderRadius: 'var(--radius)',
                    padding: '0.6rem 1.4rem',
                    fontSize: '0.95rem',
                    fontWeight: 600,
                    cursor: creating !== null ? 'not-allowed' : 'pointer',
                    opacity: creating !== null ? 0.65 : 1,
                    transition: 'background 0.15s',
                  }}
                >
                  {creating === appType ? 'Creating room…' : 'Create room'}
                </button>
              </div>
            ))
          )}
        </div>
      </main>
    </>
  );
}
