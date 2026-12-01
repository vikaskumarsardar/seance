// packages/client — React hooks and UI components

// Context and provider (Requirements: 8.4, 8.5)
export {
  SeanceContext,
  SeanceProvider,
  useSeanceContext,
  getSavedDisplayName,
} from "./context.js";
export type { SeanceState } from "./context.js";

// Hooks (Requirements: 8.1, 8.2, 8.3, 8.6)
export { useRoom, usePresence, useSharedState } from "./hooks.js";
export type {
  UseRoomResult,
  UsePresenceResult,
  UseSharedStateResult,
} from "./hooks.js";

// UI components (Requirements: 11.1, 11.2, 11.3, 11.4, 11.5)
export { ThemeProvider } from "./theme.js";
export { RoomLobby } from "./RoomLobby.js";
export type { RoomLobbyProps } from "./RoomLobby.js";
export { PresencePanel } from "./PresencePanel.js";
export type { PresencePanelProps } from "./PresencePanel.js";

// Client plugin registry (Requirements: 7.6, 12.4)
export {
  registerClientPlugin,
  getClientPlugin,
  getClientPluginMeta,
  getRegisteredClientApps,
  getRegisteredClientAppTypes,
} from "./clientPluginRegistry.js";
export type { ClientApp } from "./clientPluginRegistry.js";
