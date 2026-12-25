#!/bin/sh
# A container runtime in a few lines: minibox.sh COMMAND [ARGS...]
set -eu
/lab/01-rootfs.sh >/dev/null
/lab/02-cgroup.sh >/dev/null
/lab/03-network.sh >/dev/null
[ "$#" -gt 0 ] || set -- /bin/sh

# 1. Join the cgroup first, so every child is born inside it.
echo $$ >/sys/fs/cgroup/minibox/cgroup.procs

# 2. Join the prepared network namespace, create the others, become PID 1 in init.sh.
exec nsenter --net=/run/netns/minibox \
  unshare --mount --uts --ipc --cgroup --pid --fork --kill-child \
  /lab/init.sh "$@"
