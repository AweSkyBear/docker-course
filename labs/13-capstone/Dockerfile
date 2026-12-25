# syntax=docker/dockerfile:1
# One image for api, worker and migrate. Compose picks the command.
# Build context: this folder. See .dockerignore for what is left out.

# --- base: shared settings -------------------------------------------------
FROM node:24-alpine AS base
WORKDIR /app
ENV NODE_ENV=production

# --- deps: production dependencies -----------------------------------------
# The dependencies are pure JavaScript, so this stage can run on the build machine's own platform
# even when the image is built for another one. No emulation, no slow npm ci under QEMU.
FROM --platform=$BUILDPLATFORM node:24-alpine AS deps
WORKDIR /app
COPY app/package.json app/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --no-audit --no-fund

# --- test: fails the build when a test fails -------------------------------
FROM base AS test
COPY --from=deps /app/node_modules ./node_modules
COPY app/ ./
RUN node --test

# --- dev: writable source for `docker compose watch` -----------------------
FROM base AS dev
ENV NODE_ENV=development
COPY --from=deps /app/node_modules ./node_modules
COPY --chown=node:node app/ ./
USER node
EXPOSE 3000
CMD ["node", "src/api.mjs"]

# --- runtime: what ships. No RUN here, so any platform builds without emulation.
FROM base AS runtime
COPY --from=deps /app/node_modules ./node_modules
COPY app/package.json ./
COPY app/migrations ./migrations
COPY app/src ./src
# Changes on every commit, so it comes last.
ARG APP_VERSION=dev
ENV APP_VERSION=$APP_VERSION
USER node
EXPOSE 3000
CMD ["node", "src/api.mjs"]
