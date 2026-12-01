"use client";
// packages/host/app/page.tsx
// Landing page. One enabled app → that app's own front page.
// Several apps → a gallery to pick from. Either way, "Create room" starts a session.

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useRoom, getRegisteredClientApps } from '@seance/client';
import type { AppMeta } from '@seance/core';
import '../plugins/register';

const CSS = `
@keyframes seance-float { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-12px); } }
.home { min-height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center;
  padding: 2rem 1.5rem; gap: 1rem; text-align: center; }
.home-emoji { font-size: 4.5rem; animation: seance-float 3s ease-in-out infinite; display: inline-block; }
.home h1 { color: var(--accent-purple); font-size: clamp(2.4rem, 6vw, 3.4rem); letter-spacing: .06em; margin: 0; }
.home .lead { color: var(--text-muted); margin: 0 0 1.5rem; max-width: 34rem; line-height: 1.5; }
.home-btn { background: var(--accent-purple); color: #fff; border: none; border-radius: var(--radius); padding: .8rem 1.8rem;
  font-size: 1rem; font-weight: 700; cursor: pointer; transition: transform .1s, box-shadow .2s; }
.home-btn:hover { box-shadow: 0 0 24px var(--accent-purple-glow); }
.home-btn:active { transform: scale(.97); }
.home-btn:disabled { opacity: .6; cursor: not-allowed; }
.home-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 1.25rem; width: 100%; max-width: 760px; }
.home-card { background: var(--bg-elevated); border: 1px solid var(--border); border-radius: 14px; padding: 1.5rem;
  display: flex; flex-direction: column; align-items: center; gap: .6rem; transition: border-color .2s, transform .2s; }
.home-card:hover { border-color: var(--accent-purple); transform: translateY(-2px); }
.home-card .emoji { font-size: 2.6rem; }
.home-card h2 { margin: 0; font-size: 1.25rem; color: var(--text-primary); }
.home-card p { margin: 0 0 .5rem; color: var(--text-muted); font-size: .9rem; line-height: 1.45; flex: 1; }
.home-foot { margin-top: 2rem; color: var(--text-muted); font-family: var(--font-mono); font-size: .75rem; }
.home-error { color: #f87171; background: rgba(248,113,113,.1); border: 1px solid rgba(248,113,113,.3);
  border-radius: var(--radius); padding: .6rem 1rem; font-size: .875rem; }
`;

export default function HomePage() {
  const router = useRouter();
  const { createRoom, roomId, joinLink, error } = useRoom();
  const [creating, setCreating] = useState<string | null>(null);
  const apps = getRegisteredClientApps();

  useEffect(() => {
    if (roomId && joinLink) router.push(joinLink);
  }, [roomId, joinLink, router]);

  useEffect(() => {
    if (error) setCreating(null);
  }, [error]);

  function create(appType: string) {
    setCreating(appType);
    createRoom(appType);
  }

  const button = (app: AppMeta) => (
    <button className="home-btn" onClick={() => create(app.appType)} disabled={creating !== null}>
      {creating === app.appType ? 'Summoning a room…' : 'Create room'}
    </button>
  );

  const single = apps.length === 1 ? apps[0] : null;

  return (
    <main className="home">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />

      {single ? (
        <>
          <span className="home-emoji" aria-hidden="true">{single.emoji}</span>
          <h1>{single.title}</h1>
          <p className="lead">{single.tagline}</p>
          {button(single)}
        </>
      ) : (
        <>
          <span className="home-emoji" aria-hidden="true">👻</span>
          <h1>Séance</h1>
          <p className="lead">
            A skeleton for real-time multiplayer apps. Every app below is built on the same rooms, presence and
            shared-state core.
          </p>
          {apps.length === 0 ? (
            <p className="lead">No apps are enabled. Check SEANCE_APPS.</p>
          ) : (
            <div className="home-grid">
              {apps.map((app) => (
                <div key={app.appType} className="home-card">
                  <span className="emoji" aria-hidden="true">{app.emoji}</span>
                  <h2>{app.title}</h2>
                  <p>{app.tagline}</p>
                  {button(app)}
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {error && (
        <div className="home-error" role="alert">
          {error}
        </div>
      )}

      <div className="home-foot">{single ? 'built on Séance · a real-time multiplayer skeleton' : 'built with Kiro for Kiroween'}</div>
    </main>
  );
}
