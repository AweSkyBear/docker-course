#!/bin/sh
# Undo steps 1-3. Removing the workshop container does the same: nothing lives outside it.
set -u
if [ -f /sys/fs/cgroup/minibox/cgroup.kill ]; then echo 1 >/sys/fs/cgroup/minibox/cgroup.kill; sleep 1; fi
rmdir /sys/fs/cgroup/minibox 2>/dev/null
ip link del br0 2>/dev/null
ip netns del minibox 2>/dev/null
umount /work/merged 2>/dev/null
rm -rf /work/lower /work/upper /work/scratch /work/merged
echo "minibox removed"
