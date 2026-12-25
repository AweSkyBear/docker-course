# SPEC — Module 09: Container Internals

Parent: [../../../SPEC.md](../../../SPEC.md) · Authoring rules: [../../SPEC.md](../../SPEC.md) ·
Lab: `labs/09-internals`

## Objectives
- Explain a container as "a process with its own namespaces, a cgroup and an overlay root", and show each
  part in `/proc` and `/sys/fs/cgroup`.
- Map `docker run` flags to kernel files, and predict throttling and OOM kills.
- Read an OCI image: index, manifest, config, layers, digest vs diffID.
- Follow a `docker run` through dockerd, containerd, the shim and runc.

## Lessons
| File | Must cover | Walkthrough |
| --- | --- | --- |
| `01-namespaces.md` | The 8 namespaces; `/proc/PID/ns`; `unshare`, `nsenter`, `lsns`; PID 1; veth + bridge; `exec`, `--network container:`, `--pid` as joins | Creating a container's namespaces |
| `02-cgroups.md` | v2 hierarchy, no internal processes; `memory.max/high`, `cpu.max` and throttling, `pids.max`, io; OOM kill; flags → files; how Node, Java, Go read limits | A container meets its memory limit |
| `03-overlayfs-and-oci.md` | lower/upper/work/merged, copy-up, whiteouts; index/manifest/config/layers; content addressing; digest vs diffID; `docker save`; containerd store vs classic | Pull to merged filesystem |
| `04-runtimes.md` | dockerd → containerd → shim → runc; `config.json`; live-restore; CRI; Podman, crun, gVisor, Kata; capabilities and seccomp intro (→ module 10) | `docker run` across the processes |

## Lab — `labs/09-internals`
A privileged Alpine "workshop" (no host mounts, private cgroup namespace, tmpfs `/work` so overlay is not
stacked on overlay). Scripts build a rootfs, cgroup and network, then `minibox.sh` starts a process in new
namespaces with `pivot_root`. `dissect.sh` verifies a `docker save` archive. All scripts are POSIX sh, LF.

## Acceptance
- [ ] `node check.mjs` passes on a cgroup v2 host and leaves no `dc09-check-*` resources.
- [ ] No step mounts a host path or changes settings outside the workshop's cgroup and namespaces.
- [ ] Outputs in lessons come from real runs; IDs and sizes are marked as varying.
