# syntax=docker/dockerfile:1
FROM node:24-alpine AS base
WORKDIR /app

FROM base AS deps
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev

# Unit tests run while this stage is built. Integration tests run in a container started from it.
FROM deps AS test
COPY migrations ./migrations
COPY src ./src
COPY test ./test
RUN npm run test:unit

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY migrations ./migrations
COPY src ./src
# Last, because they change with every commit.
ARG REVISION=dev
ARG SIMULATE_FAILURE=0
ENV REVISION=$REVISION SIMULATE_FAILURE=$SIMULATE_FAILURE
LABEL org.opencontainers.image.revision=$REVISION
USER node
EXPOSE 3000
HEALTHCHECK --interval=3s --timeout=2s --start-period=5s --start-interval=1s --retries=3 \
  CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:3000/readyz"]
CMD ["node", "src/server.mjs"]
