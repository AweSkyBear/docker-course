# Module 09 · Container Internals

> Open the box: see exactly which kernel features make a container, and build one by hand.

## What you'll learn

- **Namespaces**: how a process gets its own process list, network and filesystem, and how `docker exec`
  joins them.
- **cgroups**: what `--memory`, `--cpus` and `--pids-limit` write into the kernel, and what happens at the limit.
- **OverlayFS and the OCI image format**: how layers become one filesystem, and what is really inside an image.
- **Runtimes**: the chain from `docker run` to `runc`, and why Kubernetes does not need `dockerd`.

## Why it matters

Until now you could treat a container as a black box. That works until something odd happens: an app that is
slow although the CPU graph looks calm, a process killed with exit code 137, a deleted file that does not make
the image smaller, a debug shell that cannot see the process it should debug. Each has a simple explanation
one level down.

There is not much down there. A container is a normal Linux process with a few settings, and you can read
every one of them in `/proc` and `/sys`. Once you have built one yourself, the security, operations and
orchestration modules stop being lists of flags and start being consequences.

## Lessons

| # | Lesson | In one line |
| --- | --- | --- |
| 1 | [Namespaces: what a process can see](/modules/09-internals/01-namespaces) | Eight kinds of private view, and how to enter one |
| 2 | [cgroups: what a process can use](/modules/09-internals/02-cgroups) | Limits as files, throttling and the OOM killer |
| 3 | [OverlayFS & the OCI image format](/modules/09-internals/03-overlayfs-and-oci) | Layers, copy-up, whiteouts, manifests and digests |
| 4 | [containerd, runc & what dockerd does](/modules/09-internals/04-runtimes) | Who starts your process, and who keeps it alive |
| 🧪 | [Lab: build a container without Docker](/modules/09-internals/lab) | An overlay, a cgroup, namespaces and a veth cable, by hand |

## Prerequisites

- Modules [01](/modules/01-first-containers/) to [04](/modules/04-networking/): running containers, layers, volumes and networks.
- Helpful: [PID 1, signals & health checks](/modules/06-production-dockerfiles/03-signals-and-health).
- A Docker host with cgroup v2. Docker Desktop and current Linux distributions have it.

## The lab

You will work in a small Linux "workshop" container, so the lab is the same on Windows, macOS and Linux. With
a few shell scripts you turn an exported Alpine filesystem into a running, isolated, resource-limited process
with its own IP address. Then you take a `docker save` archive apart and check its hashes yourself.
[Start the lab →](/modules/09-internals/lab)
