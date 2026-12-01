// packages/server/src/prismaService.ts
// Requirements: 10.1, 10.2, 10.3

import { PrismaClient } from "@prisma/client";

export class PrismaService {
  private client: PrismaClient;

  constructor(client?: PrismaClient) {
    this.client = client ?? new PrismaClient();
  }

  /**
   * Inserts a new Room row with the given id, appType, and initial state.
   * Requirements: 10.1, 5.1
   */
  async createRoom(
    id: string,
    appType: string,
    state: unknown
  ): Promise<void> {
    await this.client.room.create({
      data: {
        id,
        appType,
        // Prisma's Json column accepts any JSON-serialisable value
        state: state as never,
      },
    });
  }

  /**
   * Returns the Room record for the given id, or null if not found.
   * Requirements: 10.2
   */
  async getRoom(
    id: string
  ): Promise<{ id: string; appType: string; state: unknown } | null> {
    const room = await this.client.room.findUnique({
      where: { id },
      select: { id: true, appType: true, state: true },
    });
    return room;
  }

  /**
   * Updates the state column for the given room id.
   * Requirements: 10.3
   */
  async updateRoomState(id: string, state: unknown): Promise<void> {
    await this.client.room.update({
      where: { id },
      data: { state: state as never },
    });
  }

  /** Disconnects the underlying Prisma Client. */
  async disconnect(): Promise<void> {
    await this.client.$disconnect();
  }
}
