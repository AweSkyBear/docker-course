# The "workshop": a small Linux machine with the tools a container runtime needs.
# BusyBox has tiny versions of unshare/nsenter/mount; util-linux has the full ones.
FROM alpine:3.22
RUN apk add --no-cache util-linux iproute2 jq
COPY --chmod=755 scripts/ /lab/
WORKDIR /lab
CMD ["sleep", "infinity"]
