# syntax=docker/dockerfile:1

# The Express server of club-socios, as its own container.
# Build it from the repository root: the pnpm workspace files live there.
#   docker build -f backend/Dockerfile .

# ---- build: install the workspace dependencies and compile TypeScript into backend/dist
FROM node:22-bookworm-slim AS build
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable
WORKDIR /repo

# The manifests first, so editing a source file does not reinstall every dependency.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN pnpm install --frozen-lockfile --filter @club-socios/backend

COPY backend/ backend/
RUN pnpm --filter @club-socios/backend build

# ---- runtime: production dependencies plus the compiled output
FROM node:22-bookworm-slim AS runtime
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable
WORKDIR /repo

# pg_dump, for the daily database backup (backend/src/modules/backup/backup.dump.ts). Inside the container the other
# two candidates of that module cannot work -- there is no Docker client and no compose file -- so the backup depends
# on this binary being on the PATH. It has to match the server's major version (PostgreSQL 17, see docker-compose.yml):
# pg_dump refuses a server newer than itself, and bookworm only ships 15, so it comes from the PostgreSQL apt repository.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl \
 && install -d /usr/share/postgresql-common/pgdg \
 && curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc \
 && echo 'deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main' > /etc/apt/sources.list.d/pgdg.list \
 && apt-get update \
 && apt-get install -y --no-install-recommends postgresql-client-17 \
 && apt-get purge -y curl && apt-get autoremove -y \
 && rm -rf /var/lib/apt/lists/*

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN pnpm install --frozen-lockfile --prod --filter @club-socios/backend

COPY --from=build /repo/backend/dist backend/dist
# The seeds the import and seed scripts read; the server itself does not need them.
COPY backend/data backend/data

# tsc only emits the .ts files, so these two resources have to be copied as they are:
#   - the migration runner resolves the SQL files back to src (backend/src/database/migrate.ts);
#   - the receipt PDF draws the club crest (backend/src/config/paths.ts).
COPY backend/src/database/migrations backend/src/database/migrations
COPY backend/assets backend/assets

# The daily backup writes here (BACKUP_DIR overrides it); compose mounts it.
RUN mkdir -p /repo/backend/backups && chown -R node:node /repo
USER node

WORKDIR /repo/backend
EXPOSE 3001

# The server applies the pending migrations before it listens. DATABASE_URL comes from the environment:
# without it the server refuses to start and says so.
CMD ["node", "dist/server.js"]
