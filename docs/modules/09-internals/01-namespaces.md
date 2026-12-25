# Namespaces: what a process can see

> After this lesson you can name the eight Linux namespaces, inspect and enter them, and explain
> `docker exec`, `--network container:` and `--pid` as the same operation: joining a namespace.

## Why it matters

A production container misbehaves. The image is minimal, so there is no `curl`, no `ps`, not even a shell,
and `docker exec` has nothing to execute. A colleague types one command, gets a full set of tools *inside*
the broken container's network and process list, and finds the problem in a minute.

That is not a trick. It is what you can do once you know that "inside the container" is not a place. It is
a set of kernel settings attached to a process, and any other process with enough privilege can be given the
same settings.

## There is no container in the kernel

Linux has no object called "container". It has processes, and each process has attributes: a user, a working
directory, open files. Among those attributes are its **namespaces**. A namespace wraps one global resource,
such as the list of processes or the network interfaces, so that the processes in it see their own copy.

| Namespace | What becomes private | What you notice in a container |
| --- | --- | --- |
| `pid` | Process IDs | Your app is PID 1 and host processes are invisible |
| `mnt` | The mount table | Its own root filesystem and volumes |
| `net` | Interfaces, routes, ports, firewall rules | Its own `eth0`, and its own `localhost` |
| `uts` | Hostname and domain name | The hostname is the container ID |
| `ipc` | Shared memory, semaphores, message queues | No shared memory with other containers |
| `cgroup` | The view of the cgroup tree | `/proc/self/cgroup` says `/` |
| `user` | User and group IDs, and capabilities | **Not used by default**: root is the host's root |
| `time` | Boot and monotonic clocks | Not used by default |

The kernel exposes them as links in `/proc/PID/ns`. The number identifies the namespace, so two processes with
the same number share it:

```bash
docker run --rm alpine:3.22 ls -l /proc/self/ns
```

```text
cgroup -> cgroup:[4026532597]
ipc -> ipc:[4026532595]
mnt -> mnt:[4026532476]
net -> net:[4026532598]
pid -> pid:[4026532596]
pid_for_children -> pid:[4026532596]
time -> time:[4026531834]
time_for_children -> time:[4026531834]
user -> user:[4026531837]
uts -> uts:[4026532594]
```

(Shortened; your numbers differ.) Run it twice. Six numbers change, but `user` and `time` stay the same: those
are the host's own namespaces, shared by every container. Remember the `user` line. It means that UID 0 in
the container *is* UID 0 to the kernel, which is the starting point of
[module 10](/modules/10-security/01-threat-model).

::: tip 🌉 Bridge
Think of a module's scope in a programming language. Two modules can each have a variable called `config`, and
neither sees the other's. The runtime is shared, the names are not. PID 1 or port 80 in a container is such a
scoped name.
:::

## Three system calls, three tools

Everything Docker does with namespaces comes down to three system calls:

| System call | Meaning | Command-line tool |
| --- | --- | --- |
| `clone` | Start a child process in new namespaces | (used by `runc`) |
| `unshare` | Move *myself* into new namespaces | `unshare` |
| `setns` | Move *myself* into an existing namespace | `nsenter` |

You can try them in a throwaway Linux machine. A normal container is not allowed to create namespaces, so this
one is privileged (fine for an experiment, not for an application):

```bash
docker run -it --rm --privileged --name dc09-play alpine:3.22 sh
apk add util-linux iproute2
```

Give a process its own hostname. The change is gone when the process ends:

```bash
unshare --uts sh -c 'hostname inside; hostname'   # inside
hostname                                          # still the container ID
```

Now the process list, which has a surprise in it:

```bash
unshare --pid --fork ps -o pid,comm
```

```text
PID   COMMAND
    1 sh
  346 unshare
  352 ps
```

Why are the old processes still there? `ps` does not ask the kernel for a process list, it reads the files in
`/proc`, and that mount still belongs to the old PID namespace. Mount a fresh `/proc` and the list is right:

```bash
unshare --pid --fork --mount-proc ps
```

```text
PID   USER     TIME  COMMAND
    1 root      0:00 ps
```

This is the key insight of the lesson: **isolation is assembled from parts**. Forget one and the container
leaks. `--fork` is a part too: a process cannot change its own PID, so only its *children* are born in the new
PID namespace.

## PID 1 has a job

The first process in a PID namespace is PID 1, with three consequences you met in
[module 06](/modules/06-production-dockerfiles/03-signals-and-health):

- **Signals without a handler are ignored.** The kernel protects PID 1 from default actions, so an app that does
  not handle SIGTERM does not stop on it. SIGKILL sent from outside always works.
- **Orphans become its children.** PID 1 must reap them, or they stay as zombies. `docker run --init` puts a
  tiny init process there.
- **When PID 1 ends, the namespace ends.** The kernel kills every other process in it. That is why a container
  "exits" when its main process exits.

PID namespaces are nested. A process has one PID in every level it is visible from, and the host sees them all:

```text
NSpid:	409	1
```

This line from `/proc/409/status` reads: PID 409 out here, PID 1 in there.

## A network of its own

A new network namespace is empty. It has one interface, `lo`, and that one is down:

```bash
unshare --net ip -br addr
# lo               DOWN
```

Docker connects it with a **veth pair**, a virtual cable with two ends. One end becomes `eth0` in the
container, the other stays on the host and is plugged into a **bridge**, a virtual switch:

```text
  container A                container B
  ┌───────────────┐          ┌───────────────┐
  │ eth0          │          │ eth0          │
  │ 172.18.0.2    │          │ 172.18.0.3    │
  └──────┬────────┘          └──────┬────────┘
     veth│pair                  veth│pair
  ┌──────┴──────────────────────────┴────────┐
  │ bridge br-1a2b… 172.18.0.1 (the gateway) │   host
  └──────────────────┬───────────────────────┘
                     │ NAT and port publishing (firewall rules)
                  host eth0
```

Every network you create with `docker network create` is such a bridge. Two containers on different
networks are plugged into different switches. And `localhost` is a private `lo` in each namespace, which is the
real reason behind the "connection refused" from [module 04](/modules/04-networking/01-ports-and-localhost).

## Joining: exec, network and pid

`docker exec` does not log in to anything. It starts a new process, makes it join the namespaces (and the
cgroup) of the container's main process, and then runs your command. With `nsenter` you can do the same by
hand, choosing which namespaces to join.

`docker run` can join selectively too, and this is the technique from the opening story:

```bash
docker run -d --name dc09-web nginx:alpine

# A second container with the network of the first: same interfaces, same localhost
docker run --rm --network container:dc09-web alpine:3.22 wget -qO- localhost

# A second container with the process list of the first
docker run --rm --pid container:dc09-web alpine:3.22 ps
```

```text
PID   USER     TIME  COMMAND
    1 root      0:00 nginx: master process nginx -g daemon off;
   30 101       0:00 nginx: worker process
   ...
   52 root      0:00 ps
```

The filesystem is still your own debug image, with all its tools. The target's files are reachable through
`/proc/1/root`, if you add the capability to look into other processes:

```bash
docker run --rm --pid container:dc09-web --cap-add SYS_PTRACE alpine:3.22 ls /proc/1/root/etc/nginx
docker rm -f dc09-web
```

| Flag | Effect | Use it for |
| --- | --- | --- |
| `--network container:X` | Share X's network | Debugging, sidecars |
| `--network host` | No network namespace at all | Rare: raw performance, many ports |
| `--pid container:X` | Share X's process list | Debugging, profilers |
| `--pid host` | See every process on the host | Monitoring agents you trust completely |

A Kubernetes **pod** is this idea made permanent: several containers that always share one network namespace.
[Debugging containers](/modules/11-operations/03-debugging) builds a method on these flags.

## Looking from the host

`docker inspect --format` gives you the host PID of a container, and `lsns` lists namespaces with the process
that owns them. On a Linux host:

```bash
sudo lsns -p $(docker inspect -f '{{.State.Pid}}' my-container)
```

On Docker Desktop your containers live in a Linux VM, so this PID does not exist on Windows or macOS. To look
around in the VM, use a container with `--pid host`.

## ▶ Walkthrough

<SequencePlayer
  title="How a process gets its own world"
  :actors="[
    { id: 'runc', label: 'runc', icon: '🏗️' },
    { id: 'kernel', label: 'Linux kernel', icon: '🐧' },
    { id: 'app', label: 'your process', icon: '📦' },
    { id: 'exec', label: 'docker exec', icon: '🔧' },
  ]"
  :steps="[
    { from: 'runc', to: 'kernel', label: 'clone with new namespaces', say: 'The runtime asks the kernel for a child process in new pid, mount, network, uts, ipc and cgroup namespaces.' },
    { from: 'kernel', to: 'app', label: 'child is PID 1', kind: 'event', say: 'The child is born as PID 1 of the new PID namespace. On the host it has an ordinary PID as well.' },
    { from: 'app', to: 'kernel', label: 'mount /proc, pivot_root', say: 'Still running setup code, the child mounts a fresh proc filesystem and swaps its root to the image filesystem.' },
    { label: 'veth pair connects the network', over: ['kernel', 'app'], say: 'One end of a virtual cable becomes eth0 inside. The other end is plugged into a bridge on the host.' },
    { from: 'app', to: 'app', label: 'exec your command', kind: 'self', say: 'The setup code replaces itself with your command, which keeps PID 1 and all the namespaces.' },
    { from: 'exec', to: 'kernel', label: 'setns: join namespaces of PID 1', say: 'Later, docker exec starts another process and moves it into the namespaces that already exist.' },
    { from: 'kernel', to: 'exec', label: 'same view as the app', kind: 'res', say: 'The new process sees the same files, network and process list. Nothing was logged in to, only joined.' },
    { from: 'app', to: 'kernel', label: 'PID 1 exits', kind: 'error', say: 'When PID 1 ends, the kernel kills everything left in the PID namespace. The container has stopped.' },
  ]"
/>

## Common pitfalls

::: warning Believing namespaces are a security boundary by themselves
They hide things. They do not limit what root may do with what it still sees. Capabilities, seccomp and user
namespaces do that, and `--privileged` switches most of it off.
:::

::: warning Looking for container processes on Windows or macOS
Task Manager and Activity Monitor show the VM, not your containers. Use `docker top my-container`, or a
container with `--pid host`.
:::

::: warning Reading /proc files that are not namespaced
`/proc/meminfo` and `/proc/cpuinfo` describe the whole machine, also in a container. Tools such as `free` and
`top` therefore show the host's memory. The real limits are in cgroups, the next lesson.
:::

::: warning Leaving a debug container attached
A container started with `--network container:X` depends on X. When X is removed or recreated, the helper is
left with a dead network. Use `--rm` and start a new one.
:::

## Quiz

<Quiz :questions="[
  { q: 'You run <code>unshare --pid --fork ps</code> and still see the old processes. Why?', options: ['The PID namespace was not created', 'ps reads /proc, which still belongs to the old namespace', 'ps needs to be run as root to filter processes', 'The kernel shows all processes to every namespace'], answer: 1, explain: 'The new namespace exists, but <code>/proc</code> was mounted for the old one. Mounting a fresh <code>/proc</code> fixes the view.' },
  { q: 'What does <code>docker exec</code> do in kernel terms?', options: ['Opens an SSH session to the container', 'Sends the command to PID 1, which runs it', 'Copies the container and runs the command in the copy', 'Starts a process that joins the existing namespaces and cgroup'], answer: 3, explain: 'It is a new process that joins with <code>setns</code>. PID 1 is not involved and does not know about it.' },
  { q: 'Which namespace is shared with the host by default?', options: ['user', 'pid', 'net', 'mnt'], answer: 0, explain: 'Docker does not create a user namespace by default, so UID 0 inside is UID 0 for the kernel. Rootless mode and userns-remap change that.' },
  { q: 'What happens to other processes in a container when PID 1 exits?', options: ['They move to the host process list', 'One of them becomes the new PID 1', 'The kernel kills them', 'They keep running until docker stop'], answer: 2, explain: 'The end of PID 1 ends the PID namespace, and the kernel sends SIGKILL to everything left in it.' },
  { q: 'You need <code>curl</code> on the <code>localhost</code> of a container that has no tools. What is the simplest way?', options: ['Install curl with docker exec', 'Run a tools image with <code>--network container:NAME</code>', 'Publish every port to the host', 'Rebuild the image with curl in it'], answer: 1, explain: 'The helper shares the network namespace, so its <code>localhost</code> is the same, and the target is not changed.' },
]" />

## Key takeaways

- A container is a process with its own namespaces. The kernel has no "container" object.
- Eight namespaces exist. Docker creates six by default and shares `user` and `time` with the host.
- `unshare` creates namespaces, `nsenter` joins them, `lsns` and `/proc/PID/ns` show them.
- The first process is PID 1: it must handle signals and reap orphans, and its end is the container's end.
- A container network is a network namespace with a veth cable to a bridge.
- `docker exec`, `--network container:` and `--pid container:` all join existing namespaces, which is the best
  way to debug minimal images.
