"use client";
// The screen of __APP_TITLE__. Read shared state with useSharedState and change
// it only by dispatching actions — the server runs the reducer and every
// participant re-renders with the result.

import type { CSSProperties } from "react";
import { usePresence, useSharedState } from "@seance/client";
import type { Action, State } from "../reducer.js";

const button: CSSProperties = {
  background: "var(--accent-purple)",
  color: "#fff",
  border: "none",
  borderRadius: "var(--radius)",
  padding: ".75rem 1.6rem",
  fontSize: "1.3rem",
  fontWeight: 700,
  cursor: "pointer",
  fontFamily: "var(--font-mono)",
};

export function __PASCAL__(): JSX.Element {
  const { state, dispatch, error } = useSharedState<State, Action>();
  const { presenceList } = usePresence();

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "1.25rem", padding: "3rem 1rem" }}>
      <div style={{ fontFamily: "var(--font-mono)", color: "var(--text-muted)", letterSpacing: ".15em" }}>
        __APP_TITLE__ · {presenceList.length} in the room
      </div>
      <div
        style={{
          fontSize: "5rem",
          fontWeight: 800,
          color: "var(--accent-green)",
          fontFamily: "var(--font-mono)",
          textShadow: "0 0 24px rgba(74,222,128,.45)",
        }}
      >
        {state?.count ?? 0}
      </div>
      <div style={{ display: "flex", gap: ".75rem" }}>
        <button style={button} onClick={() => dispatch({ type: "dec" })}>−1</button>
        <button style={button} onClick={() => dispatch({ type: "inc" })}>+1</button>
        <button style={{ ...button, background: "transparent", border: "1px solid var(--border)" }} onClick={() => dispatch({ type: "reset" })}>
          reset
        </button>
      </div>
      <div style={{ color: "var(--text-muted)", minHeight: "1.2em" }}>{state?.lastBy ? `last touched by ${state.lastBy}` : ""}</div>
      {error && <div role="alert" style={{ color: "#fb7185", fontFamily: "var(--font-mono)" }}>{error}</div>}
    </div>
  );
}
