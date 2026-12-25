#!/bin/sh
# Step 3: a network namespace, a bridge and a virtual cable between them.
# All of it lives in the workshop container's own network namespace.
set -eu
[ -e /run/netns/minibox ] || ip netns add minibox

if ! ip link show br0 >/dev/null 2>&1; then
  ip link add br0 type bridge
  ip addr add 10.99.0.1/24 dev br0
  ip link set br0 up
fi

if ! ip link show veth-box >/dev/null 2>&1; then
  ip link add veth-box type veth peer name eth0 netns minibox
  ip link set veth-box master br0
  ip link set veth-box up
  ip -n minibox link set lo up
  ip -n minibox addr add 10.99.0.2/24 dev eth0
  ip -n minibox link set eth0 up
  ip -n minibox route add default via 10.99.0.1
fi
echo "network: minibox eth0 10.99.0.2 <-veth-> br0 10.99.0.1"
