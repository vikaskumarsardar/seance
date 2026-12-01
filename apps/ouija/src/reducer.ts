// Pure, server-authoritative reducer for the Ouija app.
// Every action arrives from the network as `unknown`, so each one is validated
// here; anything malformed leaves the state unchanged.

import type { Participant } from "@seance/core";
import { centroid, targetAt } from "./board.js";

export interface Hand {
  x: number;
  y: number;
  name: string;
}

export interface OuijaState {
  /** The question the room is asking the spirit. */
  question: string;
  /** Each participant's hand on the board, keyed by participantId. */
  hands: Record<string, Hand>;
  /** What the spirit has spelled so far. */
  message: string;
  /** True once the planchette was summoned onto GOODBYE. */
  ended: boolean;
}

export type OuijaAction =
  | { type: "ask"; text: string }
  | { type: "move"; x: number; y: number }
  | { type: "summon" }
  | { type: "leave" };

export const MAX_QUESTION_LENGTH = 140;
export const MAX_MESSAGE_LENGTH = 200;

export const initialOuijaState: OuijaState = {
  question: "",
  hands: {},
  message: "",
  ended: false,
};

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

export function ouijaReducer(
  state: OuijaState,
  action: unknown,
  participant: Participant,
): OuijaState {
  if (typeof action !== "object" || action === null) return state;
  const a = action as Record<string, unknown>;

  switch (a.type) {
    case "ask": {
      if (typeof a.text !== "string") return state;
      const question = a.text.trim().slice(0, MAX_QUESTION_LENGTH);
      if (question === "") return state;
      // Hands stay where they are so nobody has to "re-touch" the board.
      return { ...state, question, message: "", ended: false };
    }

    case "move": {
      if (!isFiniteNumber(a.x) || !isFiniteNumber(a.y)) return state;
      return {
        ...state,
        hands: {
          ...state.hands,
          [participant.participantId]: {
            x: clamp01(a.x),
            y: clamp01(a.y),
            name: participant.displayName,
          },
        },
      };
    }

    case "leave": {
      if (!(participant.participantId in state.hands)) return state;
      const { [participant.participantId]: _removed, ...rest } = state.hands;
      return { ...state, hands: rest };
    }

    case "summon": {
      // After GOODBYE hands may still move, but the spirit is silent until a new question.
      if (state.ended) return state;
      const center = centroid(Object.values(state.hands));
      if (center === null) return state;
      const target = targetAt(center);
      if (target === null) return state;

      const isWord = target.label.length > 1;
      let message = state.message;
      if (isWord) {
        if (message !== "" && !message.endsWith(" ")) message += " ";
        message += `${target.label} `;
      } else {
        message += target.label;
      }
      if (message.length > MAX_MESSAGE_LENGTH) {
        message = message.slice(message.length - MAX_MESSAGE_LENGTH);
      }
      return { ...state, message, ended: target.label === "GOODBYE" };
    }

    default:
      return state;
  }
}
