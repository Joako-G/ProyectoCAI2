# syntax=docker/dockerfile:1

# The React/Vite screens of club-socios, built once and served by nginx in their own container.
# Build it from the repository root: the pnpm workspace files live there.
#   docker build -f frontend/Dockerfile .

# ---- build: install, copy the face-api models and produce frontend/dist
FROM node:22-bookworm-slim AS build
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable
WORKDIR /repo

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
# The postinstall copies the face models out of node_modules, so it needs this script present.
COPY frontend/scripts/ frontend/scripts/
RUN pnpm install --frozen-lockfile --filter @club-socios/frontend

COPY frontend/ frontend/
# The models are git-ignored, so they are copied again here before the build bundles them (RNF-01: the club needs no internet).
RUN pnpm --filter @club-socios/frontend copy-face-models \
 && pnpm --filter @club-socios/frontend build

# ---- runtime: the static files behind nginx, which also forwards the API to the backend container
FROM nginx:1.27-alpine AS runtime
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/frontend/dist /usr/share/nginx/html
EXPOSE 80
