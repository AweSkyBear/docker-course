# Fixed: /data exists in the image and belongs to node.
# Docker copies that ownership into an empty volume on first use.
FROM node:24-alpine
WORKDIR /app
COPY write.mjs .
RUN mkdir /data && chown node:node /data
USER node
CMD ["node", "write.mjs"]
