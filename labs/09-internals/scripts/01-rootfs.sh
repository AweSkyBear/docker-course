#!/bin/sh
# Step 1: turn an exported filesystem into a copy-on-write root filesystem.
set -eu
TAR=${1:-/root/rootfs.tar}

mkdir -p /work/lower /work/upper /work/scratch /work/merged
[ -e /work/lower/bin ] || tar -xf "$TAR" -C /work/lower

if ! mountpoint -q /work/merged; then
  # lower = read-only image, upper = writable layer, scratch = overlay's private workdir
  mount -t overlay overlay \
    -o lowerdir=/work/lower,upperdir=/work/upper,workdir=/work/scratch \
    /work/merged
fi
echo "rootfs: /work/merged ($(cat /work/merged/etc/alpine-release))"
