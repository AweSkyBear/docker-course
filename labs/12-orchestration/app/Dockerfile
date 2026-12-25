FROM node:24-alpine
WORKDIR /app
COPY server.mjs .
ARG VERSION=dev
ARG BROKEN=0
ENV VERSION=$VERSION BROKEN=$BROKEN
USER node
CMD ["node", "server.mjs"]
