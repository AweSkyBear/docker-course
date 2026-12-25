FROM node:24-alpine
WORKDIR /app
COPY server.mjs .
COPY entrypoint.sh /usr/local/bin/entrypoint.sh
# SPOILER BELOW. Diagnose from the running image first, then come back.
#
#
#
# This line replays what a Windows checkout with core.autocrlf=true does to the file. It is here
# because this repository's .gitattributes keeps your copy clean on every operating system.
RUN awk '{ printf "%s\r\n", $0 }' /usr/local/bin/entrypoint.sh > /tmp/e \
 && cat /tmp/e > /usr/local/bin/entrypoint.sh && rm /tmp/e \
 && chmod 755 /usr/local/bin/entrypoint.sh
USER node
ENTRYPOINT ["entrypoint.sh"]
CMD ["node", "server.mjs"]
