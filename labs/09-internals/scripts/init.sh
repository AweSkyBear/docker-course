#!/bin/sh
# Runs as PID 1 inside the new namespaces, but still sees the old root filesystem.
set -eu
NEW=/work/merged

hostname minibox
mount --make-rprivate / # our mounts must not travel back to the parent namespace

mount -t proc -o nosuid,nodev,noexec proc "$NEW/proc"
mount -t sysfs -o ro,nosuid,nodev,noexec sysfs "$NEW/sys"
mount -t cgroup2 -o ro,nosuid,nodev,noexec cgroup2 "$NEW/sys/fs/cgroup"
mount -t tmpfs -o nosuid,mode=755 tmpfs "$NEW/dev"
for d in null zero full random urandom tty; do
  : >"$NEW/dev/$d"
  mount --bind "/dev/$d" "$NEW/dev/$d"
done

# Swap the root: the old one ends up in /.old, then disappears.
mkdir -p "$NEW/.old"
cd "$NEW"
pivot_root . .old
cd /
umount -l /.old
rmdir /.old

export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin HOME=/root
exec "$@" # replace this script: the command is now PID 1
