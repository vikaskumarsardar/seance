# Séance game server (WebSocket + Prisma). Build from the repo root:
#   docker build -t seance-server .
#   docker run -e DATABASE_URL=... -e PUBLIC_ORIGIN=... -e SEANCE_APPS=ouija -p 3001:3001 seance-server
FROM node:20-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/* && corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile && pnpm build:server
ENV NODE_ENV=production PORT=3001
EXPOSE 3001
# Apply pending migrations, then start the server.
CMD ["sh", "-c", "pnpm --filter @seance/server db:deploy && pnpm --filter @seance/server start"]
