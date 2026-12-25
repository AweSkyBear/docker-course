FROM node:24-alpine
WORKDIR /app

# 1. Only what the slow step needs. It is repeated only when one of these files changes.
COPY package.json ./
COPY tools/install.mjs ./tools/
RUN node tools/install.mjs

# 2. Everything else changes often, so it comes last.
COPY . .

# 3. Build-time value (ARG), kept for the running program (ENV).
ARG APP_VERSION=dev
ENV APP_VERSION=$APP_VERSION

EXPOSE 3000
CMD ["node", "server.mjs"]
