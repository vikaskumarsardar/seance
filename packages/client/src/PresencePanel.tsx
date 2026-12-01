"use client";
// packages/client/src/PresencePanel.tsx
// PresencePanel — renders the live presence list with Halloween styling.
// Requirements: 11.3, 11.5

import React from "react";
import type { Participant } from "@seance/core";

export interface PresencePanelProps {
  presenceList: Participant[];
  currentParticipantId?: string | null;
}

/** Format an ISO 8601 timestamp as "HH:MM" in local time. */
function formatTime(isoString: string): string {
  try {
    const d = new Date(isoString);
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${hh}:${mm}`;
  } catch {
    return "??:??";
  }
}

export function PresencePanel({
  presenceList,
  currentParticipantId,
}: PresencePanelProps): JSX.Element {
  return (
    <div
      style={{
        background: "var(--bg-elevated)",
        border: "1px solid var(--border)",
        borderRadius: "var(--radius)",
        padding: "1rem",
      }}
    >
      {/* Header */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "0.4rem",
          marginBottom: "0.75rem",
          fontFamily: "var(--font-mono)",
          color: "var(--text-muted)",
          fontSize: "0.8rem",
          textTransform: "uppercase",
          letterSpacing: "0.08em",
        }}
      >
        <span aria-hidden="true">🕯️</span>
        <span>In the room</span>
      </div>

      {/* Participant list or empty state */}
      {presenceList.length === 0 ? (
        <p
          style={{
            color: "var(--text-muted)",
            textAlign: "center",
            fontStyle: "italic",
            margin: 0,
            fontSize: "0.9rem",
          }}
        >
          No souls present
        </p>
      ) : (
        <ul
          style={{
            listStyle: "none",
            margin: 0,
            padding: 0,
            display: "flex",
            flexDirection: "column",
            gap: "0.5rem",
          }}
        >
          {presenceList.map((p) => {
            const isMe = p.participantId === currentParticipantId;
            return (
              <li
                key={p.participantId}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.5rem",
                }}
              >
                {/* Presence dot */}
                <span
                  aria-hidden="true"
                  style={{
                    display: "inline-block",
                    width: "8px",
                    height: "8px",
                    borderRadius: "50%",
                    background: "var(--accent-green)",
                    boxShadow: "0 0 6px var(--accent-green)",
                    flexShrink: 0,
                  }}
                />

                {/* Display name + "(you)" label */}
                <span
                  style={{
                    color: "var(--text-primary)",
                    fontWeight: isMe ? 700 : 400,
                    flexGrow: 1,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {p.displayName}
                  {isMe && (
                    <span
                      style={{
                        marginLeft: "0.35rem",
                        color: "var(--accent-green)",
                        fontSize: "0.75rem",
                        fontWeight: 400,
                      }}
                    >
                      (you)
                    </span>
                  )}
                </span>

                {/* Join time */}
                <span
                  style={{
                    color: "var(--text-muted)",
                    fontFamily: "var(--font-mono)",
                    fontSize: "0.75rem",
                    flexShrink: 0,
                  }}
                >
                  {formatTime(p.joinedAt)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
