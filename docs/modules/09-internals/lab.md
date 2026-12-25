# Lab: build a container without Docker

> Turn a directory of files into an isolated, limited, networked process with a handful of kernel features,
> then take a real image apart and check its hashes yourself.

## Goal

By the end of this lab you will have:

- a **root filesystem** made of a read-only layer and a writable layer;
- a **cgroup** that kills a process at 64 MB and stops a fork loop at 32 processes;
- a **network** of one bridge and one virtual cable;
- `minibox.sh`, your own container runtime of about ten lines;
- a verified path from `index.json` to the layer bytes of `alpine:3.22`.

<LabLink lab="09-internals" :run="['docker build -t dc09-workshop .', 'node check.mjs']" />

## Step 0 · Open the workshop

These features need Linux and root rights. To have the same Linux on every computer, you work in a container, the
**workshop**:

```bash
cd labs/09-internals
docker build -t dc09-workshop .
docker run -d --privileged --init --cgroupns=private --tmpfs /work:exec,size=128m --name dc09-workshop dc09-workshop
```

| Flag | Why |
| --- | --- |
| `--privileged` | Creating mounts, namespaces and cgroups is forbidden in a normal container |
| `--init` | PID 1 must reap the processes that your experiments leave behind |
| `--cgroupns=private` | `/sys/fs/cgroup` shows only the workshop's own cgroup |
| `--tmpfs /work:exec` | The workshop's root is an overlay, and an overlay on an overlay does not work |

::: warning Privileged means trusted
Such a container could control the host. This one only runs the scripts in `scripts/`, mounts no host directory
and stays inside its own cgroup and namespaces. Read the scripts, they are short, and do not reuse the flag for applications.
[Module 10](/modules/10-security/01-threat-model) shows why.
:::

You also need raw material: the files of a container, and an image archive.

```bash
docker create --name dc09-export alpine:3.22
docker export -o rootfs.tar dc09-export
docker rm dc09-export
docker save -o image.tar alpine:3.22
docker cp rootfs.tar dc09-workshop:/root/rootfs.tar
docker cp image.tar dc09-workshop:/root/image.tar
docker exec -it dc09-workshop sh
```

`docker create` makes a container without starting it, just to have something to export. **All following commands run
inside the workshop**, in `/lab`.

## Step 1 · A root filesystem from two layers

```bash
./01-rootfs.sh
# rootfs: /work/merged (3.22.8)
```

The script unpacks the archive to `/work/lower` and mounts an overlay:

```bash
mount -t overlay overlay \
  -o lowerdir=/work/lower,upperdir=/work/upper,workdir=/work/scratch \
  /work/merged
```

You could already step into it: `chroot /work/merged /bin/sh`. Try it, run `ls /`, and leave with `exit`. It looks
like a container, but only the files are private. Process list, network and hostname are still shared.

## Step 2 · A cgroup with limits

```bash
./02-cgroup.sh
```

```text
memory.max = 67108864
pids.max = 32
cpu.max = 50000 100000
```

Open the script and find the three phases:

1. Move every process from the top cgroup to a leaf called `init`. Without this, the next step fails with
   `Resource busy`, because of the "no internal processes" rule.
2. Write `+memory +pids +cpu` to `cgroup.subtree_control`, so that children get these controllers.
3. `mkdir minibox` and write the limits. Creating a directory *is* creating a cgroup.

## Step 3 · A network cable

```bash
./03-network.sh
# network: minibox eth0 10.99.0.2 <-veth-> br0 10.99.0.1
```

Look at both ends:

```bash
ip -br link              # br0 and veth-box@..., the outer end
ip -n minibox -br addr   # eth0 with 10.99.0.2, the inner end
```

The network namespace has a name (a file in `/run/netns`), so it can exist before any process uses it.
Kubernetes uses the same order for pods: first the network, then the containers.

## Step 4 · Put it together

`minibox.sh` has two important statements. First it joins the cgroup, so that every child is born in it. Then it
joins the network namespace and creates the others:

```bash
echo $$ >/sys/fs/cgroup/minibox/cgroup.procs

exec nsenter --net=/run/netns/minibox \
  unshare --mount --uts --ipc --cgroup --pid --fork --kill-child \
  /lab/init.sh "$@"
```

`init.sh` runs as PID 1 in the new namespaces, still on the old filesystem. It sets the hostname, mounts `/proc`,
`/sys` and `/dev`, changes the root with `pivot_root`, unmounts the old one and finally `exec`s your command.

```bash
./minibox.sh ps
```

```text
PID   USER     TIME  COMMAND
    1 root      0:00 ps
```

One process, PID 1. Now a shell:

```bash
./minibox.sh sh
hostname                  # minibox
ls /lab                   # No such file or directory: the old root is gone
ping -c1 10.99.0.1        # 1 packets received
cat /proc/self/cgroup     # 0::/
echo hello > /hello.txt
rm /etc/motd
exit
```

And where did your changes go?

```bash
find /work/upper -exec ls -ld {} \;
```

```text
drwxr-xr-x    3 root     root            80 Dec 25 19:29 /work/upper
drwxr-xr-x    2 root     root            60 Dec 25 19:29 /work/upper/etc
c---------    2 root     root        0,   0 Dec 25 19:29 /work/upper/etc/motd
-rw-r--r--    1 root     root             6 Dec 25 19:29 /work/upper/hello.txt
```

`motd` is a **whiteout**: a character device `0, 0`. The original is untouched in `/work/lower/etc/motd`.

## Step 5 · Hit the limits

```bash
./minibox.sh tail /dev/zero ; echo "exit $?"
grep oom_kill /sys/fs/cgroup/minibox/memory.events
```

```text
exit 137
oom_kill 1
```

(Your shell may also print `Killed`, and there may be an `oom_group_kill 0` line.) Then a small fork loop:

```bash
./minibox.sh sh -c 'for i in $(seq 1 50); do sleep 1 & done'
# sh: can't fork: Resource temporarily unavailable
```

The workshop itself is not affected by either. That is the point of a cgroup.

## Step 6 · Dissect an image

```bash
./dissect.sh
```

```text
top level:      blobs index.json manifest.json oci-layout
index           sha256:49340b346798  platforms: amd64 armv6 armv7 arm64v8 386 ppc64le riscv64 s390x
manifest        sha256:9db293488671
config          sha256:812e99317af7  linux/amd64  Cmd=["/bin/sh"]
layer 0         sha256:710f3da1112f  3794375 bytes (gzip)
  diffID        sha256:fdc5834cb53a  = sha256 of the uncompressed tar
all digests verified
```

Digests and sizes change with each Alpine patch release. With the classic image store there is no `index` line, and the
layer is a plain `tar`, so digest and diffID are equal.

The script calculates the SHA-256 of every blob and compares it with the file name. This is what your Docker client does
on every pull.

## Exercises

1. **See it from outside.** Start `./minibox.sh sleep 300 &` and find out which namespaces it shares with the workshop.

   ::: details Solution
   ```bash
   P=$(pgrep -fx "sleep 300")
   lsns -p $P -o NS,TYPE,PID,COMMAND
   lsns -p 1 -o NS,TYPE,PID,COMMAND
   grep NSpid /proc/$P/status      # for example: NSpid: 43 1
   ```
   Only the `user` and `time` numbers are equal, exactly as with a Docker container and its host.
   :::

2. **Write your own `docker exec`.** Get a `ps` that runs in the minibox from exercise 1.

   ::: details Solution
   ```bash
   nsenter -t $P -a ps
   ```
   It shows `sleep 300` as PID 1 and your `ps`. `nsenter` joined the namespaces but not the cgroup: the new process is still
   counted in `/init`. A real `docker exec` joins both.
   :::

3. **Make throttling visible.** Time a counting loop with half a CPU, then with a tenth of one.

   ::: details Solution
   ```bash
   LOOP='i=0; while [ $i -lt 1000000 ]; do i=$((i+1)); done'
   time ./minibox.sh sh -c "$LOOP"
   time env CPU="10000 100000" ./minibox.sh sh -c "$LOOP"
   grep throttled /sys/fs/cgroup/minibox/cpu.stat
   ```
   In our run: 3.7 s and 24.6 s of real time, for about 2 s of CPU time both times. `user` hardly changes, `real` does.
   :::

4. **Run two at once.** Start `sleep 300` and `sleep 301` in two miniboxes. What do they share that two Docker containers
   would not?

   ::: details Solution
   `lsns -t pid` shows two PID namespaces, but both use the same network namespace, the same cgroup (so they share the 64 MB) and
   the same `/work/upper`. A real runtime creates all three per container and gives them unique names. This is most
   of the bookkeeping that `containerd` and `dockerd` do.
   :::

5. **Find what is missing.** Run `./minibox.sh grep Cap /proc/self/status` and compare it with
   `docker run --rm alpine:3.22 grep Cap /proc/self/status` on your host.

   ::: details Solution
   `CapEff` is `000001ffffffffff` in the minibox (all capabilities) and `00000000a80425fb` in a Docker container (14 of them).
   Your minibox is isolated in what it sees but has the full power of root. `runc` also drops capabilities, loads a
   seccomp filter, hides sensitive files in `/proc`, and sets `no_new_privs` if asked. Without them it is not a security boundary.
   :::

## Stretch goals

- Give the minibox internet access. You need `net.ipv4.ip_forward` and a NAT rule in the workshop's network namespace, and a
  `resolv.conf` in the root filesystem.
- Add a second lower directory with one extra file and list both in `lowerdir`. Which one wins if both have the file?
- Add a user namespace with `unshare --user --map-root-user` and find out which steps of `init.sh` now fail.
- Extend `dissect.sh` to list the files of each layer and to report `.wh.` entries. Run it on an image of your own.

## Check and clean up

```bash
node check.mjs
```

Leave the workshop with `exit`. Then, on your host:

```bash
docker rm -f dc09-workshop
docker rmi dc09-workshop
```

Delete `rootfs.tar` and `image.tar` as well. You did not have to undo any mounts or cables: they lived in the
workshop's namespaces and are gone with it.

## What you practiced

- Mounting an **overlay** and reading its upper layer, including a whiteout.
- Creating a **cgroup**, respecting the leaf rule, and proving its limits with counters.
- Combining **namespaces** with `unshare`, `nsenter` and `pivot_root`.
- Following **digests** from the index to the uncompressed layer.
- Seeing what isolation alone does *not* give you, which is where the next module starts.

Next: [Container Security](/modules/10-security/).
