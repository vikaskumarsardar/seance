// packages/server — WebSocket server entry point

export { PrismaService } from "./prismaService.js";
export {
  registerPlugin,
  getPlugin,
  getRegisteredAppTypes,
  lockRegistry,
} from "./pluginRegistry.js";
export { ConnectionRegistry } from "./connectionRegistry.js";
export type { ConnectionMeta } from "./connectionRegistry.js";
export { PresenceManager } from "./presenceManager.js";
export { RoomActionQueue } from "./roomActionQueue.js";
export { isBlank, isOverLength } from "./validation.js";
export { MessageHandler } from "./messageHandler.js";
export type { MessageHandlerDeps } from "./messageHandler.js";
export { startServer } from "./server.js";
export type { StartServerOptions } from "./server.js";
