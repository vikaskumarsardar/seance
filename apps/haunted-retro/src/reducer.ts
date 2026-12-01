// Pure, server-authoritative reducer for Haunted Retro.
// Actions arrive from the network as `unknown` and are validated here;
// anything malformed or not allowed in the current phase leaves state unchanged.

import type { Participant } from "@seance/core";

export type ColumnId = "treats" | "tricks" | "potions";

export interface ColumnInfo {
  id: ColumnId;
  emoji: string;
  title: string;
  hint: string;
}

export const COLUMNS: readonly ColumnInfo[] = [
  { id: "treats", emoji: "🍬", title: "Treats", hint: "What went well" },
  { id: "tricks", emoji: "💀", title: "Tricks", hint: "What haunted us" },
  { id: "potions", emoji: "🧪", title: "Potions", hint: "What we'll brew next" },
];

/** write → reveal → vote → discuss. Cards stay hidden from others until reveal. */
export type Phase = "write" | "reveal" | "vote" | "discuss";
export const PHASES: readonly Phase[] = ["write", "reveal", "vote", "discuss"];

export interface RetroCard {
  /** `${authorId}:${n}` — deterministic, so the reducer stays pure. */
  id: string;
  column: ColumnId;
  text: string;
  authorId: string;
  authorName: string;
  /** participantIds that voted for this card. */
  voters: string[];
}

export interface RetroState {
  phase: Phase;
  cards: RetroCard[];
  /** Cards created per author, used to mint the next card id. */
  counters: Record<string, number>;
}

export type RetroAction =
  | { type: "add"; column: ColumnId; text: string }
  | { type: "edit"; cardId: string; text: string }
  | { type: "delete"; cardId: string }
  | { type: "vote"; cardId: string }
  | { type: "unvote"; cardId: string }
  | { type: "setPhase"; phase: Phase };

export const MAX_TEXT_LENGTH = 200;
export const MAX_VOTES = 3;
export const MAX_CARDS = 300;

export const initialRetroState: RetroState = { phase: "write", cards: [], counters: {} };

const isColumn = (v: unknown): v is ColumnId => COLUMNS.some((c) => c.id === v);
const isPhase = (v: unknown): v is Phase => PHASES.includes(v as Phase);

function cleanText(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t === "" || t.length > MAX_TEXT_LENGTH ? null : t;
}

/** How many votes `participantId` has cast. */
export function votesUsed(state: RetroState, participantId: string): number {
  let n = 0;
  for (const c of state.cards) if (c.voters.includes(participantId)) n++;
  return n;
}

function updateCard(state: RetroState, cardId: string, fn: (c: RetroCard) => RetroCard | null): RetroState {
  const i = state.cards.findIndex((c) => c.id === cardId);
  if (i === -1) return state;
  const next = fn(state.cards[i]);
  if (next === state.cards[i]) return state;
  const cards = state.cards.slice();
  if (next === null) cards.splice(i, 1);
  else cards[i] = next;
  return { ...state, cards };
}

export function retroReducer(state: RetroState, action: unknown, participant: Participant): RetroState {
  if (typeof action !== "object" || action === null) return state;
  const a = action as Record<string, unknown>;
  const me = participant.participantId;

  switch (a.type) {
    case "add": {
      if (state.phase !== "write" || !isColumn(a.column)) return state;
      const text = cleanText(a.text);
      if (text === null || state.cards.length >= MAX_CARDS) return state;
      const n = (state.counters[me] ?? 0) + 1;
      const card: RetroCard = {
        id: `${me}:${n}`,
        column: a.column,
        text,
        authorId: me,
        authorName: participant.displayName,
        voters: [],
      };
      return { ...state, cards: [...state.cards, card], counters: { ...state.counters, [me]: n } };
    }

    case "edit": {
      if (state.phase !== "write" || typeof a.cardId !== "string") return state;
      const text = cleanText(a.text);
      if (text === null) return state;
      return updateCard(state, a.cardId, (c) => (c.authorId === me && c.text !== text ? { ...c, text } : c));
    }

    case "delete": {
      if (state.phase !== "write" || typeof a.cardId !== "string") return state;
      return updateCard(state, a.cardId, (c) => (c.authorId === me ? null : c));
    }

    case "vote": {
      if (state.phase !== "vote" || typeof a.cardId !== "string") return state;
      if (votesUsed(state, me) >= MAX_VOTES) return state;
      return updateCard(state, a.cardId, (c) => (c.voters.includes(me) ? c : { ...c, voters: [...c.voters, me] }));
    }

    case "unvote": {
      if (state.phase !== "vote" || typeof a.cardId !== "string") return state;
      return updateCard(state, a.cardId, (c) =>
        c.voters.includes(me) ? { ...c, voters: c.voters.filter((v) => v !== me) } : c,
      );
    }

    case "setPhase": {
      // Anyone can move the retro along, so it never gets stuck if someone leaves.
      if (!isPhase(a.phase) || a.phase === state.phase) return state;
      return { ...state, phase: a.phase };
    }

    default:
      return state;
  }
}
