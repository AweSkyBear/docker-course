# Lab 09 · Build a container without Docker

## 1. Goal

Assemble a container from the raw Linux pieces (an overlay root filesystem, a cgroup, namespaces, a
veth cable), then take a `docker save` archive apart and verify every digest in it.

Docker is only used to give you a Linux machine to work in: a **workshop** container. That makes the
lab identical on Linux, macOS and Windows.

> The workshop runs `--privileged`, because creating namespaces, mounts and cgroups needs it. No host
> directory is mounted and nothing outside the container's own cgroup and namespaces is changed. Use
> it for this lab only; [module 10](../10-security) explains why the flag is dangerous elsewhere.

## 2. Prerequisites

- Docker with cgroup v2: `docker info --format '{{.CgroupVersion}}'` prints `2`
- About 30 MB of disk

## 3. Run it

```bash
docker build -t dc09-workshop .
docker run -d --privileged --init --cgroupns=private --tmpfs /work:exec,size=128m --name dc09-workshop dc09-workshop

docker create --name dc09-export alpine:3.22
docker export -o rootfs.tar dc09-export
docker rm dc09-export
docker save -o image.tar alpine:3.22
docker cp rootfs.tar dc09-workshop:/root/rootfs.tar
docker cp image.tar dc09-workshop:/root/image.tar

docker exec -it dc09-workshop sh
```

Then, **inside the workshop**:

```bash
./01-rootfs.sh
./02-cgroup.sh
./03-network.sh
./minibox.sh ps
./minibox.sh tail /dev/zero ; echo $?   # 137
./dissect.sh
```

## 4. Tour

| File | What it shows |
| --- | --- |
| `Dockerfile` | The workshop: Alpine + `util-linux`, `iproute2`, `jq` |
| `scripts/01-rootfs.sh` | Unpack an exported filesystem, mount it as an overlay |
| `scripts/02-cgroup.sh` | Leaf cgroup, controllers, `memory.max`, `pids.max`, `cpu.max` |
| `scripts/03-network.sh` | Network namespace, bridge, veth pair |
| `scripts/minibox.sh` | The runtime: join the cgroup, create namespaces, start `init.sh` |
| `scripts/init.sh` | Inside: hostname, `/proc`, `/sys`, `/dev`, `pivot_root`, `exec` |
| `scripts/dissect.sh` | index → manifest → config + layers, with digests and diffIDs |
| `scripts/teardown.sh` | Undo everything |

## 5. Exercises

1. Run a second minibox while the first is running, and find both with `lsns`.
2. Start a minibox with `MEMORY=16M` and find out which command no longer runs.
3. Enter a running minibox with `nsenter` (your own `docker exec`).
4. Find the whiteout that a deleted file leaves in `/work/upper`.
5. List what `minibox.sh` lacks compared to `runc`.

Solutions are in the course: *Container Internals → Lab*.

## 6. Check

```bash
node check.mjs
```

Builds its own workshop under a unique name, runs the scripts, asserts, and cleans up.

## 7. Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `this lab needs cgroup v2` | An old distribution on cgroup v1. Use a newer one, or Docker Desktop |
| `mount: ... wrong fs type, bad option` in step 1 | `/work` is not a tmpfs, so overlay sits on overlay. Recreate the workshop with the `--tmpfs` flag |
| `Resource busy` when writing `cgroup.subtree_control` | Processes are still in the parent cgroup. `02-cgroup.sh` moves them; run it again |
| `not found` when starting a script | CRLF line endings. Check out with LF (`git config core.autocrlf input`) and rebuild |

## 8. Clean up

```bash
docker rm -f dc09-workshop
docker rmi dc09-workshop
```

Delete `rootfs.tar` and `image.tar` from this folder too.
