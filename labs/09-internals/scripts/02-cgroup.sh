#!/bin/sh
# Step 2: create a cgroup with limits. Everything stays below this container's own cgroup.
set -eu
CG=/sys/fs/cgroup
MEMORY=${MEMORY:-64M}
PIDS=${PIDS:-32}
CPU=${CPU:-"50000 100000"} # 50 ms per 100 ms = half a CPU

[ -f "$CG/cgroup.controllers" ] || { echo "this lab needs cgroup v2" >&2; exit 1; }
[ "$(cat /proc/self/cgroup | cut -d/ -f2)" != ".." ] || { echo "run with --cgroupns=private" >&2; exit 1; }

# "No internal processes": a cgroup that hands controllers to its children may not
# hold processes itself. So move everything into a leaf before enabling controllers.
mkdir -p "$CG/init"
tries=0
until
  while read -r pid; do
    echo "$pid" >"$CG/init/cgroup.procs" 2>/dev/null || true # it may have exited already
  done <"$CG/cgroup.procs"
  echo "+memory +pids +cpu" 2>/dev/null >"$CG/cgroup.subtree_control"
do
  tries=$((tries + 1)) # a new `docker exec` can race with us: try again
  [ "$tries" -lt 20 ] || { echo "could not enable the controllers" >&2; exit 1; }
done

mkdir -p "$CG/minibox"
echo "$MEMORY" >"$CG/minibox/memory.max"
echo 0 >"$CG/minibox/memory.swap.max" 2>/dev/null || true # no swap: hit the limit, get killed
echo "$PIDS" >"$CG/minibox/pids.max"
echo "$CPU" >"$CG/minibox/cpu.max"
for f in memory.max pids.max cpu.max; do echo "$f = $(cat "$CG/minibox/$f")"; done
