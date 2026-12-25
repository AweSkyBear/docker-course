# syntax=docker/dockerfile:1

# The build tools run on YOUR platform, whatever platform the image is for: the bundle is plain JavaScript.
FROM --platform=$BUILDPLATFORM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

# Proof that the cache mount works: the same install without any network. Only builds with --target offline-proof.
FROM --platform=$BUILDPLATFORM node:24-alpine AS offline-proof
WORKDIR /app
COPY package.json package-lock.json ./
# A new value repeats the step below. --no-cache would not do: it also starts cache mounts empty.
ARG ATTEMPT=1
RUN --network=none --mount=type=cache,target=/root/.npm sh -c 'echo "attempt $ATTEMPT" && npm ci --offline'

FROM deps AS build
COPY src ./src
RUN npm run build

# Just the files, no operating system. Meant for --output, not for running.
FROM scratch AS artifact
COPY --from=build /app/dist /

FROM node:24-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
USER node

FROM runtime AS api
COPY --from=build /app/dist/api.mjs ./
EXPOSE 3000
CMD ["node", "api.mjs"]

FROM runtime AS worker
COPY --from=build /app/dist/worker.mjs ./
CMD ["node", "worker.mjs"]
