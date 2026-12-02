"use client";
// The Ouija board UI. Everyone's hand is a coloured ghost; the planchette sits
// at the average of all hands, so the group has to cooperate to reach a letter.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, PointerEvent } from "react";
import { usePresence, useRoom, useSharedState } from "@seance/client";
import { BOARD_TARGETS, REST_POSITION, centroid, targetAt, type Point } from "../board.js";
import type { OuijaAction, OuijaState } from "../reducer.js";
import { MAX_QUESTION_LENGTH } from "../reducer.js";

const W = 1000;
const H = 600;
const MOVE_INTERVAL_MS = 100;
const GHOST_PALETTE = ["#4ade80", "#c084fc", "#f472b6", "#fbbf24", "#38bdf8", "#fb7185"];

const CSS = `
.ouija { display: flex; flex-direction: column; gap: 1rem; max-width: 1000px; margin: 0 auto; }
.ouija-ask { display: flex; gap: .5rem; }
.ouija-ask input { flex: 1; background: var(--bg-elevated); border: 1px solid var(--border); color: var(--text-primary);
  border-radius: var(--radius); padding: .65rem .9rem; font-size: 1rem; font-family: Georgia, serif; outline: none; }
.ouija-ask input:focus { border-color: var(--accent-purple); box-shadow: 0 0 0 3px var(--accent-purple-glow); }
.ouija-btn { background: var(--accent-purple); color: #fff; border: none; border-radius: var(--radius);
  padding: .65rem 1.2rem; font-weight: 700; cursor: pointer; font-family: var(--font-mono); transition: transform .1s, opacity .15s; }
.ouija-btn:active { transform: scale(.97); }
.ouija-btn:disabled { opacity: .45; cursor: not-allowed; }
.ouija-question { font-family: Georgia, serif; font-style: italic; color: var(--text-muted); text-align: center; min-height: 1.4em; }
.ouija-question b { color: var(--text-primary); font-weight: normal; }
.ouija-board-wrap { position: relative; border-radius: 18px; overflow: hidden;
  box-shadow: 0 0 60px rgba(124,58,237,.25), inset 0 0 0 1px #5b4426; }
.ouija-board { display: block; width: 100%; height: auto; touch-action: none; cursor: none; outline: none; }
.ouija-board:focus-visible { box-shadow: inset 0 0 0 3px var(--accent-purple); }
.ouija-target { font-family: 'Times New Roman', Georgia, serif; fill: #e8d5b0; transition: fill .2s; user-select: none; }
.ouija-target.lit { fill: #fff; filter: url(#ouija-glow); }
.ouija-planchette { transition: transform .15s linear; }
.ouija-message { text-align: center; font-family: 'Times New Roman', Georgia, serif; font-size: clamp(1.8rem, 5vw, 3rem);
  letter-spacing: .35em; color: var(--accent-green); text-shadow: 0 0 18px rgba(74,222,128,.55); min-height: 1.3em; word-break: break-word; }
.ouija-message span { display: inline-block; animation: ouija-appear .9s ease-out both; }
@keyframes ouija-appear { from { opacity: 0; filter: blur(6px); transform: translateY(-6px); } to { opacity: 1; filter: none; transform: none; } }
.ouija-controls { display: flex; flex-direction: column; align-items: center; gap: .5rem; }
.ouija-controls .ouija-btn { min-width: 240px; padding: .8rem 1.4rem; font-size: 1rem; }
.ouija-hint { font-family: var(--font-mono); font-size: .8rem; color: var(--text-muted); min-height: 1.2em; text-align: center; }
.ouija-ended { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: .5rem; background: rgba(5,3,10,.72); pointer-events: none; animation: ouija-fade 1.2s ease both; }
.ouija-ended h2 { margin: 0; font-family: 'Times New Roman', Georgia, serif; font-size: clamp(1.6rem, 4vw, 2.6rem);
  color: #e8d5b0; letter-spacing: .12em; text-shadow: 0 0 20px rgba(192,132,252,.6); }
.ouija-ended p { margin: 0; color: var(--text-muted); font-family: var(--font-mono); font-size: .85rem; }
@keyframes ouija-fade { from { opacity: 0; } to { opacity: 1; } }
.ouija-how { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: .5rem; }
.ouija-how li { background: var(--bg-elevated); border: 1px solid var(--border); border-radius: var(--radius); padding: .55rem .7rem;
  font-size: .82rem; color: var(--text-muted); line-height: 1.35; }
.ouija-how b { color: var(--accent-green); font-family: var(--font-mono); margin-right: .35rem; }
.ouija-how kbd { font-family: var(--font-mono); background: #2a2a3d; border-radius: 4px; padding: 0 .3rem; color: var(--text-primary); }
.ouija-lift { background: none; border: 1px solid var(--border); color: var(--text-muted); border-radius: 999px;
  padding: .25rem .8rem; font-family: var(--font-mono); font-size: .75rem; cursor: pointer; }
.ouija-lift:hover { color: var(--text-primary); border-color: var(--accent-purple); }
.ouija-error { color: #fb7185; font-family: var(--font-mono); font-size: .8rem; text-align: center; }
`;

function Ghost({ x, y, color, label }: { x: number; y: number; color: string; label: string }) {
  return (
    <g transform={`translate(${x * W} ${y * H})`} style={{ pointerEvents: "none" }}>
      {/* Hand position is the small dot; the ghost hangs below-right of it like a
          cursor, so it never hides the letter in the planchette's window. */}
      <circle r={3} fill={color} />
      <g transform="translate(24 30)">
      <path
        d="M0 -16 C -11 -16 -13 -6 -13 0 L -13 13 L -8 9 L -4 13 L 0 9 L 4 13 L 8 9 L 13 13 L 13 0 C 13 -6 11 -16 0 -16 Z"
        fill={color}
        opacity={0.85}
      />
      <circle cx={-4.5} cy={-4} r={2.2} fill="#0d0d0d" />
      <circle cx={4.5} cy={-4} r={2.2} fill="#0d0d0d" />
      <text y={30} textAnchor="middle" fontSize={15} fill={color} fontFamily="var(--font-mono)">
        {label}
      </text>
      </g>
    </g>
  );
}

function Planchette({ at, lit }: { at: Point; lit: boolean }) {
  return (
    <g className="ouija-planchette" transform={`translate(${at.x * W} ${at.y * H})`} style={{ pointerEvents: "none" }}>
      <path
        d="M0 -58 C 38 -58 52 -20 46 8 C 40 34 14 50 0 56 C -14 50 -40 34 -46 8 C -52 -20 -38 -58 0 -58 Z"
        fill="rgba(58, 38, 20, 0.88)"
        stroke={lit ? "#c084fc" : "#8a6a3a"}
        strokeWidth={lit ? 4 : 3}
        filter={lit ? "url(#ouija-glow)" : undefined}
      />
      <circle r={21} fill="rgba(232, 213, 176, 0.12)" stroke="#e8d5b0" strokeWidth={2.5} />
    </g>
  );
}

export function OuijaBoard(): JSX.Element {
  const { state, dispatch, error } = useSharedState<OuijaState, OuijaAction>();
  const { presenceList } = usePresence();
  const { participantId } = useRoom();
  const svgRef = useRef<SVGSVGElement>(null);
  const [myHand, setMyHand] = useState<Point | null>(null);
  const [question, setQuestion] = useState("");

  const hands = state?.hands ?? {};
  const ended = state?.ended ?? false;
  const message = state?.message ?? "";

  // Only people currently in the room count; my own hand uses the local
  // position so it feels instant instead of waiting for the server echo.
  const present = useMemo(() => {
    const out: Array<{ id: string; x: number; y: number; name: string; color: string }> = [];
    presenceList.forEach((p, i) => {
      const color = GHOST_PALETTE[i % GHOST_PALETTE.length];
      if (p.participantId === participantId) {
        if (myHand) out.push({ id: p.participantId, ...myHand, name: "you", color });
      } else if (hands[p.participantId]) {
        out.push({ id: p.participantId, ...hands[p.participantId], color });
      }
    });
    return out;
  }, [presenceList, participantId, myHand, hands]);

  const planchette = centroid(present) ?? REST_POSITION;
  const lit = present.length > 0 ? targetAt(planchette) : null;

  // Throttled move dispatch with a trailing send so the final position always arrives.
  const lastSent = useRef(0);
  const pending = useRef<Point | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sendMove = useCallback(
    (p: Point) => {
      pending.current = p;
      const flush = () => {
        timer.current = null;
        if (!pending.current) return;
        lastSent.current = Date.now();
        dispatch({ type: "move", x: pending.current.x, y: pending.current.y });
        pending.current = null;
      };
      const wait = MOVE_INTERVAL_MS - (Date.now() - lastSent.current);
      if (wait <= 0) flush();
      else if (!timer.current) timer.current = setTimeout(flush, wait);
    },
    [dispatch],
  );

  // Take my hand off the board only when I close the tab or leave the room.
  // Uses a ref so this effect runs once, not on every render.
  const dispatchRef = useRef(dispatch);
  dispatchRef.current = dispatch;
  useEffect(() => {
    const leave = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      pending.current = null;
      dispatchRef.current({ type: "leave" });
    };
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, []);

  /** Pointer position in normalised board coordinates, or null. */
  function toBoardPoint(e: PointerEvent<SVGSVGElement>): Point | null {
    const svg = svgRef.current;
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return null;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const local = pt.matrixTransform(ctm.inverse());
    return { x: Math.min(1, Math.max(0, local.x / W)), y: Math.min(1, Math.max(0, local.y / H)) };
  }

  function onPointerMove(e: PointerEvent<SVGSVGElement>) {
    const p = toBoardPoint(e);
    if (!p) return;
    setMyHand(p);
    sendMove(p);
  }

  /** Send my latest position now instead of waiting for the throttle. */
  function flushMove(p: Point) {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    pending.current = null;
    lastSent.current = Date.now();
    dispatch({ type: "move", x: p.x, y: p.y });
  }

  function summon() {
    if (!ended && lit) dispatch({ type: "summon" });
  }

  // A mouse leaving the board lifts my hand, so an idle hand never anchors the
  // planchette. On touch screens the finger always "leaves" when lifted, so the
  // hand stays where it was placed until the player lifts it explicitly.
  function onPointerLeave(e: PointerEvent<SVGSVGElement>) {
    if (e.pointerType === "mouse") liftHand();
  }

  function liftHand() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    pending.current = null;
    setMyHand(null);
    dispatch({ type: "leave" });
  }

  // Space summons from anywhere on the page, except while typing a question.
  const summonRef = useRef(summon);
  summonRef.current = summon;
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.code !== "Space") return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      e.preventDefault();
      summonRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Mouse: a click places my hand exactly there and summons in one go.
  // Touch: a tap or drag only places my hand; the Summon button summons.
  // The move is sent before the summon, and the server processes a room's
  // actions in order, so the summon sees the updated hand.
  function onBoardPointerDown(e: PointerEvent<SVGSVGElement>) {
    const p = toBoardPoint(e);
    if (!p) return;
    setMyHand(p);
    flushMove(p);
    if (e.pointerType !== "mouse" || ended) return;
    // Decide with the new position, not the one from the last render.
    const others = present.filter((h) => h.id !== participantId);
    const target = targetAt(centroid([...others, p]) ?? REST_POSITION);
    if (target) dispatch({ type: "summon" });
  }

  function ask(e: FormEvent) {
    e.preventDefault();
    const text = question.trim();
    if (!text) return;
    dispatch({ type: "ask", text });
    setQuestion("");
  }

  return (
    <div className="ouija">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />

      <ol className="ouija-how" aria-label="How to play">
        <li><b>1</b> Ask the spirits a question</li>
        <li><b>2</b> Hover over the board (or drag your finger on a phone) to place your hand. The <i>planchette</i> — the heart-shaped pointer — sits in the middle of everyone's hands</li>
        <li><b>3</b> When a letter glows, <em>click</em> the board, press <kbd>Space</kbd> or tap <em>Summon</em></li>
        <li><b>4</b> Spell the answer… until the spirit says GOODBYE</li>
      </ol>

      <form className="ouija-ask" onSubmit={ask}>
        <input
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          maxLength={MAX_QUESTION_LENGTH}
          placeholder="Ask the spirits a question…"
          aria-label="Question for the spirits"
        />
        <button className="ouija-btn" type="submit" disabled={!question.trim()}>
          Ask
        </button>
      </form>

      <div className="ouija-question" aria-live="polite">
        {state?.question ? (
          <>
            The circle asks: <b>“{state.question}”</b>
          </>
        ) : (
          "Gather your friends, place your hands on the board…"
        )}
      </div>

      <div className="ouija-board-wrap">
        <svg
          ref={svgRef}
          className="ouija-board"
          viewBox={`0 0 ${W} ${H}`}
          role="application"
          aria-label="Spirit board. Move your pointer to guide the planchette, click or press Space to summon."
          tabIndex={0}
          onPointerMove={onPointerMove}
          onPointerDown={onBoardPointerDown}
          onPointerLeave={onPointerLeave}
        >
          <defs>
            <radialGradient id="ouija-wood" cx="50%" cy="45%" r="75%">
              <stop offset="0%" stopColor="#3b2a17" />
              <stop offset="60%" stopColor="#24180d" />
              <stop offset="100%" stopColor="#0f0a05" />
            </radialGradient>
            <filter id="ouija-glow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="4" result="b" />
              <feMerge>
                <feMergeNode in="b" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          <rect width={W} height={H} fill="url(#ouija-wood)" />
          <rect x={14} y={14} width={W - 28} height={H - 28} rx={16} fill="none" stroke="#8a6a3a" strokeWidth={2} opacity={0.7} />
          <text x={60} y={70} fontSize={42} fill="#e8d5b0" opacity={0.75}>☀</text>
          <text x={W - 100} y={70} fontSize={42} fill="#e8d5b0" opacity={0.75}>☾</text>
          <text x={W / 2} y={H - 30} textAnchor="middle" fontSize={16} fill="#8a6a3a" fontFamily="var(--font-mono)" letterSpacing={6}>
            SÉANCE
          </text>

          {BOARD_TARGETS.map((t) => (
            <text
              key={t.label}
              className={`ouija-target${lit?.label === t.label ? " lit" : ""}`}
              x={t.cx * W}
              y={t.cy * H}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={t.label.length > 1 ? 34 : 46}
              letterSpacing={t.label.length > 1 ? 4 : 0}
            >
              {t.label}
            </text>
          ))}

          <Planchette at={planchette} lit={lit !== null && !ended} />
          {present.map((h) => (
            <Ghost key={h.id} x={h.x} y={h.y} color={h.color} label={h.name} />
          ))}
        </svg>

        {ended && (
          <div className="ouija-ended" role="status">
            <h2>The spirit has left</h2>
            <p>Ask a new question to summon it again</p>
          </div>
        )}
      </div>

      <div className="ouija-message" aria-live="polite" aria-label="Spirit message">
        {message
          ? Array.from(message).map((ch, i) => <span key={i}>{ch === " " ? " " : ch}</span>)
          : "…"}
      </div>

      <div className="ouija-controls">
        <button className="ouija-btn" type="button" onClick={summon} disabled={ended || !lit}>
          {ended ? "The spirit is silent" : lit ? `Summon “${lit.label}”` : "Summon"}
        </button>
        <span className="ouija-hint">
          {ended
            ? ""
            : lit
              ? "click the board, press Space or tap Summon"
              : present.length === 0
                ? "hover over the board (or drag your finger) to place your hand"
                : present.length === 1
                  ? "one hand on the planchette — steer it onto a letter"
                  : `${present.length} hands on the planchette — steer it onto a letter together`}
        </span>
        {myHand && (
          <button className="ouija-lift" type="button" onClick={liftHand}>
            ✋ lift my hand
          </button>
        )}
      </div>

      {error && (
        <div className="ouija-error" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}
