// packages/core — shared types and wire protocol
// Requirements: 7.5, 9.1, 9.2

// ---------------------------------------------------------------------------
// Shared entity types
// ---------------------------------------------------------------------------

/** A human user connected to a Room. */
export interface Participant {
  /** UUID v4 issued by the server on first join. */
  participantId: string;
  displayName: string;
  /** ISO 8601 timestamp of when the participant joined. */
  joinedAt: string;
}

/**
 * Plugin definition supplied by app authors.
 * S — shape of the shared state.
 * A — discriminated union of actions the plugin accepts.
 */
export interface PluginDefinition<S, A> {
  appType: string;
  initialState: S;
  reducer: (state: S, action: A, participant: Participant) => S;
  /** Action `type` values that update shared state live without a database write. */
  ephemeralActions?: string[];
}

/**
 * Classifies an action as ephemeral (true) or persisted (false) for a plugin.
 * Pure function.
 */
export function isEphemeralAction(
  plugin: Pick<PluginDefinition<unknown, unknown>, "ephemeralActions">,
  action: unknown,
): boolean {
  if (!plugin.ephemeralActions || plugin.ephemeralActions.length === 0) return false;
  if (typeof action !== "object" || action === null) return false;
  const type = (action as Record<string, unknown>).type;
  return typeof type === "string" && plugin.ephemeralActions.includes(type);
}

/** How an app presents itself on the landing page. */
export interface AppMeta {
  appType: string;
  title: string;
  emoji: string;
  tagline: string;
}

/**
 * Parses the SEANCE_APPS setting ("ouija,haunted-retro"). Returns null when
 * unset, empty or "all", meaning every installed app is enabled.
 */
export function parseEnabledApps(value: string | undefined | null): string[] | null {
  if (!value) return null;
  const list = value.split(",").map((s) => s.trim()).filter(Boolean);
  if (list.length === 0 || list.includes("all")) return null;
  return list;
}

// ---------------------------------------------------------------------------
// Wire protocol — Client → Server
// ---------------------------------------------------------------------------

export type ClientMessage =
  | { type: "create_room"; appType: string }
  | {
      type: "join_room";
      roomId: string;
      displayName: string;
      participantId?: string;
    }
  | { type: "dispatch_action"; roomId: string; action: unknown };

// ---------------------------------------------------------------------------
// Wire protocol — Server → Client
// ---------------------------------------------------------------------------

export type ServerMessage =
  | {
      type: "room_created";
      roomId: string;
      appType: string;
      joinLink: string;
    }
  | {
      type: "room_joined";
      roomId: string;
      appType: string;
      joinLink: string;
      participantId: string;
      presenceList: Participant[];
      state: unknown;
    }
  | {
      type: "presence_updated";
      presenceList: Participant[];
    }
  | {
      type: "state_updated";
      state: unknown;
    }
  | {
      type: "error";
      message: string;
    };

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

/** Thrown by parseClientMessage when the input is not a valid ClientMessage. */
export class ParseError extends Error {
  readonly raw: string;

  constructor(message: string, raw: string) {
    super(message);
    this.name = "ParseError";
    this.raw = raw;
  }
}

// ---------------------------------------------------------------------------
// parseClientMessage
// ---------------------------------------------------------------------------

function isString(v: unknown): v is string {
  return typeof v === "string";
}

/**
 * Parses a raw JSON string into a typed `ClientMessage`.
 * Throws `ParseError` for malformed JSON, missing/wrong fields, or unknown type.
 *
 * Requirements: 9.4
 */
export function parseClientMessage(raw: string): ClientMessage {
  let parsed: unknown;

  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ParseError("Malformed JSON", raw);
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new ParseError("Message must be a JSON object", raw);
  }

  const msg = parsed as Record<string, unknown>;

  if (!isString(msg.type)) {
    throw new ParseError("Missing or invalid 'type' field", raw);
  }

  switch (msg.type) {
    case "create_room": {
      if (!isString(msg.appType)) {
        throw new ParseError("create_room requires 'appType' (string)", raw);
      }
      return { type: "create_room", appType: msg.appType };
    }

    case "join_room": {
      if (!isString(msg.roomId)) {
        throw new ParseError("join_room requires 'roomId' (string)", raw);
      }
      if (!isString(msg.displayName)) {
        throw new ParseError("join_room requires 'displayName' (string)", raw);
      }
      if (
        "participantId" in msg &&
        msg.participantId !== undefined &&
        !isString(msg.participantId)
      ) {
        throw new ParseError(
          "join_room 'participantId' must be a string when present",
          raw
        );
      }
      return {
        type: "join_room",
        roomId: msg.roomId,
        displayName: msg.displayName,
        participantId: isString(msg.participantId)
          ? msg.participantId
          : undefined,
      };
    }

    case "dispatch_action": {
      if (!isString(msg.roomId)) {
        throw new ParseError("dispatch_action requires 'roomId' (string)", raw);
      }
      if (!("action" in msg)) {
        throw new ParseError("dispatch_action requires 'action' field", raw);
      }
      return { type: "dispatch_action", roomId: msg.roomId, action: msg.action };
    }

    default:
      throw new ParseError(`Unrecognized message type: "${msg.type}"`, raw);
  }
}
