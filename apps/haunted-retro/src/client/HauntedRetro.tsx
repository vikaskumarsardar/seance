"use client";
// Haunted Retro board: write in secret, reveal together, vote with candles, discuss.

import { useMemo, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { useRoom, useSharedState } from "@seance/client";
import {
  COLUMNS,
  MAX_TEXT_LENGTH,
  MAX_VOTES,
  PHASES,
  votesUsed,
  type ColumnId,
  type Phase,
  type RetroAction,
  type RetroCard,
  type RetroState,
} from "../reducer.js";

const PHASE_INFO: Record<Phase, { label: string; help: string }> = {
  write: { label: "Write", help: "Add cards in secret — everyone else sees them as 👻 hidden cards until the reveal." },
  reveal: { label: "Reveal", help: "Every card is unmasked. Read them together." },
  vote: { label: "Vote", help: `Light up to ${MAX_VOTES} candles on the cards that matter most.` },
  discuss: { label: "Discuss", help: "Talk through the most-voted cards first." },
};

const CSS = `
.retro { display: flex; flex-direction: column; gap: 1rem; }
.retro-phases { display: flex; align-items: center; gap: .75rem; flex-wrap: wrap; }
.retro-steps { display: flex; gap: .35rem; flex: 1 1 340px; }
.retro-step { flex: 1; text-align: center; white-space: nowrap; padding: .45rem .4rem; border-radius: var(--radius); font-family: var(--font-mono);
  font-size: .72rem; letter-spacing: .06em; text-transform: uppercase; background: var(--bg-elevated); color: var(--text-muted);
  border: 1px solid var(--border); }
.retro-step.done { color: var(--accent-green); }
.retro-step.now { color: #fff; background: var(--accent-purple); border-color: var(--accent-purple); box-shadow: 0 0 18px var(--accent-purple-glow); }
.retro-btn { background: var(--accent-purple); color: #fff; border: none; border-radius: var(--radius); padding: .5rem 1rem;
  font-weight: 700; cursor: pointer; font-family: var(--font-mono); font-size: .85rem; transition: transform .1s, opacity .15s; }
.retro-btn:active { transform: scale(.97); }
.retro-btn:disabled { opacity: .4; cursor: not-allowed; }
.retro-btn.ghost { background: transparent; border: 1px solid var(--border); color: var(--text-muted); }
.retro-help { display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap;
  color: var(--text-muted); font-size: .9rem; }
.retro-candles { font-family: var(--font-mono); color: #fbbf24; }
.retro-cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 1rem; align-items: start; }
.retro-col { background: var(--bg-surface); border: 1px solid var(--border); border-radius: 14px; padding: .85rem; display: flex;
  flex-direction: column; gap: .6rem; min-height: 220px; }
.retro-col h3 { margin: 0; font-size: 1.05rem; display: flex; justify-content: space-between; align-items: baseline; }
.retro-col h3 small { font-family: var(--font-mono); font-size: .75rem; color: var(--text-muted); font-weight: normal; }
.retro-col .sub { margin: -.35rem 0 .15rem; font-size: .8rem; color: var(--text-muted); }
.retro-add textarea, .retro-card textarea { width: 100%; box-sizing: border-box; resize: vertical; min-height: 56px;
  background: var(--bg-elevated); color: var(--text-primary); border: 1px solid var(--border); border-radius: var(--radius);
  padding: .5rem .6rem; font: inherit; font-size: .9rem; outline: none; }
.retro-add textarea:focus, .retro-card textarea:focus { border-color: var(--accent-purple); box-shadow: 0 0 0 3px var(--accent-purple-glow); }
.retro-add { display: flex; flex-direction: column; gap: .35rem; }
.retro-add .row { display: flex; justify-content: space-between; align-items: center; font-size: .72rem; color: var(--text-muted);
  font-family: var(--font-mono); }
.retro-card { position: relative; background: var(--bg-elevated); border: 1px solid var(--border); border-radius: 10px;
  padding: .65rem .7rem; font-size: .92rem; line-height: 1.4; word-break: break-word; animation: retro-in .5s ease both; }
.retro-card.mine { border-color: rgba(124,58,237,.55); }
.retro-card.top { border-color: #fbbf24; box-shadow: 0 0 22px rgba(251,191,36,.25); }
.retro-card .meta { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: .4rem .5rem;
  margin-top: .5rem; font-size: .72rem; color: var(--text-muted); font-family: var(--font-mono); }
.retro-card .meta > span:first-child { white-space: nowrap; }
.retro-card .actions { display: flex; gap: .35rem; }
.retro-link { background: var(--bg-surface); border: 1px solid var(--border); color: var(--text-primary); cursor: pointer;
  font: inherit; font-size: .72rem; padding: .2rem .55rem; border-radius: 999px; transition: border-color .15s, color .15s; }
.retro-link:hover { border-color: var(--accent-purple); color: #fff; }
.retro-link.danger:hover { border-color: #fb7185; color: #fb7185; }
.retro-vote { border: 1px solid var(--border); background: transparent; color: var(--text-muted); border-radius: 999px;
  padding: .2rem .65rem; cursor: pointer; font-family: var(--font-mono); font-size: .75rem; }
.retro-vote.on { border-color: #fbbf24; color: #fbbf24; background: rgba(251,191,36,.08); }
.retro-vote:disabled { opacity: .35; cursor: not-allowed; }
.retro-ghost { background: repeating-linear-gradient(135deg, var(--bg-elevated), var(--bg-elevated) 8px, #1a1a28 8px, #1a1a28 16px);
  border: 1px dashed var(--border); border-radius: 10px; padding: .65rem .7rem; color: var(--text-muted); font-size: .8rem;
  font-family: var(--font-mono); animation: retro-float 3.2s ease-in-out infinite; }
.retro-ghost .bar { height: .55rem; border-radius: 4px; background: #2a2a3d; margin: .3rem 0; filter: blur(1px); }
.retro-empty { color: var(--text-muted); font-size: .82rem; font-style: italic; text-align: center; padding: 1rem 0; }
.retro-error { color: #fb7185; font-family: var(--font-mono); font-size: .8rem; }
@keyframes retro-in { from { opacity: 0; transform: rotateX(70deg) translateY(-6px); } to { opacity: 1; transform: none; } }
@keyframes retro-float { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-3px); } }
`;

function CardView({
  card,
  me,
  phase,
  canVote,
  top,
  onVote,
  onEdit,
  onDelete,
}: {
  card: RetroCard;
  me: string;
  phase: Phase;
  canVote: boolean;
  top: boolean;
  onVote: (on: boolean) => void;
  onEdit: (text: string) => void;
  onDelete: () => void;
}) {
  const mine = card.authorId === me;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(card.text);

  if (phase === "write" && !mine) {
    return (
      <div className="retro-ghost" aria-label={`Hidden card by ${card.authorName}`}>
        👻 hidden card from {card.authorName}
        <div className="bar" style={{ width: "90%" }} />
        <div className="bar" style={{ width: "60%" }} />
      </div>
    );
  }

  const voted = card.voters.includes(me);
  const save = () => {
    const t = draft.trim();
    if (t && t !== card.text) onEdit(t);
    setEditing(false);
  };

  return (
    <div className={`retro-card${mine ? " mine" : ""}${top ? " top" : ""}`}>
      {editing ? (
        <textarea
          autoFocus
          value={draft}
          maxLength={MAX_TEXT_LENGTH}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              save();
            }
            if (e.key === "Escape") {
              setDraft(card.text);
              setEditing(false);
            }
          }}
          aria-label="Edit card"
        />
      ) : (
        card.text
      )}
      <div className="meta">
        <span>{mine ? "you" : card.authorName}</span>
        {phase === "write" && mine && !editing && (
          <span className="actions">
            <button className="retro-link" onClick={() => setEditing(true)} aria-label="Edit card">✏️ Edit</button>
            <button className="retro-link danger" onClick={onDelete} aria-label="Delete card">🗑 Delete</button>
          </span>
        )}
        {phase === "vote" && (
          <button
            className={`retro-vote${voted ? " on" : ""}`}
            disabled={!voted && !canVote}
            onClick={() => onVote(!voted)}
            aria-pressed={voted}
          >
            🕯️ {voted ? "lit" : "vote"}
          </button>
        )}
        {phase === "discuss" && <span style={{ color: card.voters.length ? "#fbbf24" : undefined }}>🕯️ × {card.voters.length}</span>}
      </div>
    </div>
  );
}

function AddCard({ onAdd }: { onAdd: (text: string) => void }) {
  const [text, setText] = useState("");
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    const t = text.trim();
    if (!t) return;
    onAdd(t);
    setText("");
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };
  return (
    <form className="retro-add" onSubmit={submit}>
      <textarea
        value={text}
        maxLength={MAX_TEXT_LENGTH}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKey}
        placeholder="Add a card… (Enter to add)"
        aria-label="New card"
      />
      <div className="row">
        <span>{text.length}/{MAX_TEXT_LENGTH}</span>
        <button className="retro-btn" type="submit" disabled={!text.trim()}>Add</button>
      </div>
    </form>
  );
}

function summary(state: RetroState): string {
  const lines = ["# Haunted Retro", ""];
  for (const col of COLUMNS) {
    lines.push(`## ${col.emoji} ${col.title} — ${col.hint}`);
    const cards = state.cards.filter((c) => c.column === col.id).sort((a, b) => b.voters.length - a.voters.length);
    if (cards.length === 0) lines.push("- _(none)_");
    for (const c of cards) lines.push(`- ${c.text} (🕯️ ${c.voters.length}, ${c.authorName})`);
    lines.push("");
  }
  return lines.join("\n");
}

export function HauntedRetro(): JSX.Element {
  const { state, dispatch, error } = useSharedState<RetroState, RetroAction>();
  const { participantId } = useRoom();
  const me = participantId ?? "";
  const phase: Phase = state?.phase ?? "write";
  const cards = state?.cards ?? [];
  const [copied, setCopied] = useState(false);

  const used = state ? votesUsed(state, me) : 0;
  const phaseIndex = PHASES.indexOf(phase);
  const topVotes = useMemo(() => Math.max(0, ...cards.map((c) => c.voters.length)), [cards]);

  const byColumn = (col: ColumnId) => {
    const list = cards.filter((c) => c.column === col);
    if (phase === "discuss") return list.slice().sort((a, b) => b.voters.length - a.voters.length);
    if (phase === "write") return list.slice().sort((a, b) => Number(b.authorId === me) - Number(a.authorId === me));
    return list;
  };

  const go = (p: Phase) => dispatch({ type: "setPhase", phase: p });

  return (
    <div className="retro">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />

      <div className="retro-phases">
        <div className="retro-steps" role="list" aria-label="Retro phases">
          {PHASES.map((p, i) => (
            <div key={p} role="listitem" className={`retro-step${i < phaseIndex ? " done" : ""}${p === phase ? " now" : ""}`}>
              {i + 1}. {PHASE_INFO[p].label}
            </div>
          ))}
        </div>
        <button className="retro-btn ghost" disabled={phaseIndex === 0} onClick={() => go(PHASES[phaseIndex - 1])}>
          ← Back
        </button>
        <button className="retro-btn" disabled={phaseIndex === PHASES.length - 1} onClick={() => go(PHASES[phaseIndex + 1])}>
          {phaseIndex < PHASES.length - 1 ? `Next: ${PHASE_INFO[PHASES[phaseIndex + 1]].label} →` : "Done"}
        </button>
      </div>

      <div className="retro-help">
        <span>{PHASE_INFO[phase].help}</span>
        {phase === "vote" && (
          <span className="retro-candles" aria-live="polite">
            {"🕯️".repeat(MAX_VOTES - used)}
            {"·".repeat(used)} {MAX_VOTES - used} candle{MAX_VOTES - used === 1 ? "" : "s"} left
          </span>
        )}
        {phase === "discuss" && (
          <button
            className="retro-btn ghost"
            onClick={() => {
              if (!state) return;
              navigator.clipboard.writeText(summary(state)).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              });
            }}
          >
            {copied ? "✓ Copied" : "Copy summary (Markdown)"}
          </button>
        )}
      </div>

      <div className="retro-cols">
        {COLUMNS.map((col) => {
          const list = byColumn(col.id);
          return (
            <section key={col.id} className="retro-col" aria-label={col.title}>
              <h3>
                <span>
                  {col.emoji} {col.title}
                </span>
                <small>{list.length}</small>
              </h3>
              <p className="sub">{col.hint}</p>
              {phase === "write" && <AddCard onAdd={(text) => dispatch({ type: "add", column: col.id, text })} />}
              {list.length === 0 && phase !== "write" && <div className="retro-empty">Nothing lurking here.</div>}
              {list.map((card) => (
                <CardView
                  key={phase === "write" ? card.id : `${card.id}:shown`}
                  card={card}
                  me={me}
                  phase={phase}
                  canVote={used < MAX_VOTES}
                  top={phase === "discuss" && topVotes > 0 && card.voters.length === topVotes}
                  onVote={(on) => dispatch({ type: on ? "vote" : "unvote", cardId: card.id })}
                  onEdit={(text) => dispatch({ type: "edit", cardId: card.id, text })}
                  onDelete={() => dispatch({ type: "delete", cardId: card.id })}
                />
              ))}
            </section>
          );
        })}
      </div>

      {error && (
        <div className="retro-error" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}
