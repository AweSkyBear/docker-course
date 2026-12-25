# syntax=docker/dockerfile:1

# Shared starting point, so every stage uses the same Node version.
FROM node:24-alpine AS base
WORKDIR /app

# Production dependencies only. Changes when package*.json changes, not when your code does.
FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Compiler and type definitions live here and never reach the final image.
FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# The image you ship: Node, production node_modules, compiled JavaScript.
FROM base AS runtime
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY --from=build /app/dist ./dist
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --start-interval=1s --retries=3 \
  CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:3000/readyz"]
CMD ["node", "dist/server.js"]
