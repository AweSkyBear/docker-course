FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
# Owned by node, so `docker compose watch` can write synced files as that user.
COPY --chown=node:node . .
USER node
EXPOSE 3000
CMD ["node", "src/server.mjs"]
