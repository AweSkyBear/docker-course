FROM node:24-alpine
WORKDIR /app
COPY app/ ./
EXPOSE 3000
# Numeric, so that tools can verify it is not root without reading /etc/passwd
USER 1000:1000
CMD ["node", "server.mjs"]
