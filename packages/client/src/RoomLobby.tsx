"use client";
// packages/client/src/RoomLobby.tsx
// RoomLobby — polished join form with Halloween theme.
// Requirements: 11.2, 11.5

import React, { useState } from "react";

export interface RoomLobbyProps {
  roomId: string;
  onJoin: (displayName: string) => void;
  error?: string | null;
  isJoining?: boolean;
}

const LOBBY_CSS = `
@keyframes float {
  0%, 100% { transform: translateY(0); }
  50%       { transform: translateY(-12px); }
}

.seance-ghost {
  font-size: 3rem;
  animation: float 3s ease-in-out infinite;
  display: inline-block;
  margin-bottom: 0.5rem;
}

.seance-lobby-input {
  width: 100%;
  background: var(--bg-elevated);
  border: 1px solid var(--border);
  color: var(--text-primary);
  border-radius: var(--radius);
  padding: 0.75rem 1rem;
  font-family: var(--font-mono);
  font-size: 1rem;
  outline: none;
  transition: border-color 0.15s, box-shadow 0.15s;
}

.seance-lobby-input:focus {
  border-color: var(--accent-purple);
  box-shadow: 0 0 0 3px var(--accent-purple-glow);
}

.seance-lobby-input::placeholder {
  color: var(--text-muted);
}

.seance-lobby-btn {
  width: 100%;
  background: var(--accent-purple);
  color: #fff;
  border: none;
  border-radius: var(--radius);
  padding: 0.75rem 1rem;
  font-size: 1rem;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s, transform 0.1s;
}

.seance-lobby-btn:hover:not(:disabled) {
  background: #8b46ff;
}

.seance-lobby-btn:active:not(:disabled) {
  transform: scale(0.98);
}

.seance-lobby-btn:disabled {
  opacity: 0.65;
  cursor: not-allowed;
}

.seance-lobby-error {
  color: #f87171;
  background: rgba(248, 113, 113, 0.1);
  border: 1px solid rgba(248, 113, 113, 0.3);
  border-radius: var(--radius);
  padding: 0.6rem 0.9rem;
  font-size: 0.875rem;
}
`.trim();

export function RoomLobby({
  roomId,
  onJoin,
  error,
  isJoining = false,
}: RoomLobbyProps): JSX.Element {
  const [displayName, setDisplayName] = useState("");

  function handleSubmit(e: React.FormEvent<HTMLFormElement>): void {
    e.preventDefault();
    const trimmed = displayName.trim();
    if (trimmed) onJoin(trimmed);
  }

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: LOBBY_CSS }} />
      <div
        style={{
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: "var(--bg)",
          padding: "1.5rem",
        }}
      >
        <span className="seance-ghost" aria-hidden="true">👻</span>

        <h1
          style={{
            color: "var(--accent-purple)",
            fontSize: "2.5rem",
            letterSpacing: "0.08em",
            margin: "0 0 0.25rem",
            fontWeight: 700,
          }}
        >
          Séance
        </h1>

        <p
          style={{
            color: "var(--text-muted)",
            fontSize: "0.85rem",
            margin: "0 0 2rem",
          }}
        >
          {"Room · "}
          <span
            style={{
              fontFamily: "var(--font-mono)",
              color: "var(--accent-green)",
            }}
          >
            {roomId}
          </span>
        </p>

        <form
          onSubmit={handleSubmit}
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "0.75rem",
            width: "100%",
            maxWidth: "380px",
          }}
        >
          <input
            className="seance-lobby-input"
            type="text"
            placeholder="Enter your name to join..."
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            maxLength={32}
            disabled={isJoining}
            autoFocus
          />

          {error && (
            <div className="seance-lobby-error" role="alert">
              {error}
            </div>
          )}

          <button
            className="seance-lobby-btn"
            type="submit"
            disabled={isJoining || displayName.trim().length === 0}
          >
            {isJoining ? "Joining…" : "Join the séance →"}
          </button>
        </form>
      </div>
    </>
  );
}
