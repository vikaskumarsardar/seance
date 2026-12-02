"use client";
// packages/host/app/room/[id]/page.tsx
// Room page — shows RoomLobby until joined, then renders the plugin UI.
// Requirements: 12.3, 12.4

import React, { useState } from 'react';
import {
  useRoom,
  usePresence,
  RoomLobby,
  PresencePanel,
  getClientPlugin,
  getClientPluginMeta,
  getSavedDisplayName,
} from '@seance/client';
import '../../../plugins/register';

const COPY_BTN_CSS = `
.seance-copy-btn {
  background: transparent;
  border: 1px solid var(--accent-green);
  color: var(--accent-green);
  border-radius: var(--radius);
  padding: 0.3rem 0.75rem;
  font-family: var(--font-mono);
  font-size: 0.75rem;
  cursor: pointer;
  transition: background 0.15s;
}
.seance-copy-btn:hover {
  background: var(--accent-green-dim);
}
`.trim();

export default function RoomPage({ params }: { params: { id: string } }) {
  const { joined, appType, joinLink, error, joinRoom } = useRoom();
  const { presenceList } = usePresence();
  const [isJoining, setIsJoining] = useState(false);
  const [copied, setCopied] = useState(false);
  // null = not checked yet (SSR / first paint); string = rejoining with this name
  const [rejoinName, setRejoinName] = useState<string | null | undefined>(undefined);

  function handleJoin(displayName: string) {
    setIsJoining(true);
    joinRoom(params.id, displayName);
  }

  function handleCopy() {
    // joinLink may be relative ("/room/<id>"); resolve it against this site.
    const link = joinLink ? new URL(joinLink, window.location.origin).href : window.location.href;
    navigator.clipboard.writeText(link).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  // Auto-rejoin after a refresh if this browser already joined this room.
  React.useEffect(() => {
    const saved = getSavedDisplayName(params.id);
    setRejoinName(saved ?? null);
    if (saved) {
      setIsJoining(true);
      joinRoom(params.id, saved);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.id]);

  // Reset joining spinner when an error comes back
  React.useEffect(() => {
    if (error) {
      setIsJoining(false);
      setRejoinName(null); // fall back to the join form
    }
  }, [error]);

  // Avoid flashing the join form while we check for / perform an auto-rejoin.
  if (!joined && (rejoinName === undefined || (rejoinName && !error))) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '0.75rem',
          color: 'var(--text-muted)',
          fontFamily: 'var(--font-mono)',
        }}
      >
        <div style={{ fontSize: '3rem' }}>👻</div>
        {rejoinName ? <div>Rejoining as {rejoinName}…</div> : null}
      </div>
    );
  }

  if (!joined) {
    return (
      <RoomLobby
        roomId={params.id}
        onJoin={handleJoin}
        error={error}
        isJoining={isJoining}
      />
    );
  }

  const PluginComponent = appType ? getClientPlugin(appType) : undefined;
  const appMeta = appType ? getClientPluginMeta(appType) : undefined;

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: COPY_BTN_CSS }} />
      {/* Top bar */}
      <div
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 100,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-end',
          gap: '0.75rem',
          padding: '0.5rem 1rem',
          background: 'var(--bg-surface)',
          borderBottom: '1px solid var(--border)',
        }}
      >
        <span
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: '0.75rem',
            color: 'var(--text-muted)',
            flexGrow: 1,
          }}
        >
          {appMeta ? `${appMeta.emoji} ${appMeta.title} · ` : ''}room ·{' '}
          <span style={{ color: 'var(--accent-green)' }}>{params.id}</span>
        </span>
        <button className="seance-copy-btn" onClick={handleCopy}>
          {copied ? '✓ Copied!' : 'Copy invite link'}
        </button>
      </div>

      {/* Main layout: plugin (3fr) + presence (1fr) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 3fr) minmax(220px, 1fr)',
          gap: '1rem',
          padding: '1rem',
          alignItems: 'start',
          minHeight: 'calc(100vh - 48px)',
        }}
        className="seance-room-grid"
      >
        <style>{`
          @media (max-width: 640px) {
            .seance-room-grid {
              grid-template-columns: 1fr !important;
            }
          }
        `}</style>

        {/* Plugin area */}
        <div>
          {PluginComponent ? (
            <PluginComponent />
          ) : (
            <div
              style={{
                padding: '2rem',
                color: 'var(--text-muted)',
                textAlign: 'center',
                fontStyle: 'italic',
              }}
            >
              No plugin registered for app type &quot;{appType}&quot;.
            </div>
          )}
        </div>

        {/* Presence sidebar */}
        <div>
          <PresencePanel presenceList={presenceList} />
        </div>
      </div>
    </>
  );
}
