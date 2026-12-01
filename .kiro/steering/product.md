# Séance — Product

Séance is a **skeleton for real-time multiplayer web apps**. It provides rooms, shareable invite links, live presence, and server-authoritative shared state so an app author can focus only on their game or tool logic.

**Core loop**
```
create room → share link → friends join by name → everyone sees the same state, live
```

**Built-in platform features**
- **Rooms** — create a room, get a `/room/<id>` link; joining requires a display name only, no accounts.
- **Presence** — a live "who's here" list with a 10-second grace period so a page refresh doesn't drop you.
- **Shared state** — any client dispatches actions; the server runs the reducer and every client re-renders. State is persisted in Postgres across refreshes and restarts.
- **App model** — `pnpm new-app <name>` scaffolds an app (pure reducer + React screen) in `apps/<name>`; the skeleton packages are never modified. `SEANCE_APPS` picks which apps a deployment runs, normally one.
- **Halloween UI kit** — `ThemeProvider`, `RoomLobby`, and `PresencePanel` in a dark purple-and-green theme.

**Target audience:** developers building small multiplayer experiences (games, collaborative tools, live widgets) who want the networking and presence infrastructure already solved.

Built for the **Kiroween 2026** hackathon (Skeleton Crew category) with [Kiro](https://kiro.dev).
