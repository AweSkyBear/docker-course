# containerd, runc & what dockerd does

> After this lesson you can follow `docker run` through every process involved, explain why containers can
> survive a daemon restart, and place Kubernetes, Podman, gVisor and Kata on the same map.

## Why it matters

"Kubernetes has removed Docker" went around the world as a headline, and teams asked whether they had to rebuild
their images. They did not. At the same time an administrator updates Docker on a server and every container
restarts, although a colleague swears that this can be avoided. And a security notice says "update runc", but
nobody remembers installing something with that name.

Docker is not one program. It is a chain of small ones with standard interfaces between them. If you know the
chain, all three stories are easy.

## The chain

```text
docker (CLI)
   │  HTTP API, /var/run/docker.sock
dockerd                      images, networks, volumes, build, the API
   │  gRPC, /run/containerd/containerd.sock
containerd                   pulls and stores images, manages container lifecycles
   │  starts one per container
containerd-shim-runc-v2      stays: parent of your process, holds its output
   │  runs, then it exits
runc                         creates namespaces, cgroup, mounts; starts the process
   └─▶ your process
```

You can see it on your own machine. This container shares the host's process list (on Docker Desktop, that of
the Linux VM):

```bash
docker run -d --name dc09-web nginx:alpine
docker run --rm --pid host alpine:3.22 sh -c "ps -o pid,ppid,args | grep -E 'dockerd|containerd|nginx: m' | grep -v grep"
docker rm -f dc09-web
```

```text
   90    22 /usr/bin/containerd --config /etc/containerd/containerd.toml
  160    22 /usr/local/bin/dockerd --config-file /run/config/docker/daemon.json ...
19219     1 /usr/bin/containerd-shim-runc-v2 -namespace moby -id 493c603a457f...
19241 19219 nginx: master process nginx -g daemon off;
```

Look at the parent IDs in the second column. The parent of nginx is the **shim**, and the parent of the shim is
PID 1. Neither `dockerd` nor `containerd` is an ancestor of your process. And `runc` is missing: its work was
done in a fraction of a second.

### Who does what

| Program | Lives | Responsibility |
| --- | --- | --- |
| `docker` | For one command | Turns flags into API requests. Compose is another such client |
| `dockerd` | Always | The API; networks and DNS, volumes, logs, restart policies; builds through BuildKit |
| `containerd` | Always | Images, snapshots, starting and stopping containers |
| shim | As long as the container | Keeps stdout and stderr open, reaps the process, reports the exit code |
| `runc` | Milliseconds | Talks to the kernel, then `exec`s your command |

::: tip 🌉 Bridge
Compare it to a web stack. The CLI is the frontend, `dockerd` the public API with the product features, `containerd`
an internal service, and `runc` a command-line tool that this service calls. Each layer can be replaced as long as
the interface stays the same.
:::

## runc and the bundle

`runc` knows nothing about images or registries. It gets a **bundle**, which is a directory with an unpacked root
filesystem and a `config.json`. That file is defined by the OCI **runtime specification** and contains everything from this
module in one place (heavily shortened):

```json
{
  "ociVersion": "1.2.0",
  "process": {
    "user": { "uid": 0, "gid": 0 },
    "args": ["nginx", "-g", "daemon off;"],
    "cwd": "/",
    "capabilities": { "bounding": ["CAP_CHOWN", "CAP_KILL", "CAP_NET_BIND_SERVICE"] },
    "noNewPrivileges": false
  },
  "root": { "path": "rootfs" },
  "mounts": [{ "destination": "/proc", "type": "proc", "source": "proc" }],
  "linux": {
    "namespaces": [{ "type": "pid" }, { "type": "network" }, { "type": "mount" }],
    "resources": { "memory": { "limit": 268435456 }, "pids": { "limit": 100 } },
    "seccomp": { "defaultAction": "SCMP_ACT_ERRNO" }
  }
}
```

Nearly every `docker run` flag ends up as a line in this file. On a Linux host you can read the real one while a
container runs, below `/run/containerd/io.containerd.runtime.v2.task/moby/<container-id>/config.json` (as root).

So there are two OCI specifications that matter to you. The *image* spec from the last lesson says what you ship.
The *runtime* spec says how to start it. Because both are open, an image built with Docker runs everywhere.

### The last safety layers

Two parts of `config.json` are not namespaces or cgroups:

- **Capabilities** split the power of root into about 40 pieces, such as `CAP_NET_ADMIN` (configure networks) or
  `CAP_SYS_TIME` (set the clock). Docker leaves 14 of them to a container's root by default.
- **seccomp** is a filter for system calls. Docker's default profile refuses several dozen that ordinary
  programs never need, among them `mount`, `unshare` and `setns` for processes without the matching capability.

You can see the filter at work. Creating a namespace is refused in a normal container:

```bash
docker run --rm alpine:3.22 unshare --uts id
# unshare: unshare(0x4000000): Operation not permitted
```

How to tighten both is the subject of [least privilege](/modules/10-security/02-least-privilege).

## Restarting the daemon without stopping containers

The shim exists for one reason: to separate the life of your container from the life of the daemons. It holds
the container's output streams and waits for the exit code, so `dockerd` and `containerd` may go away and come back.

Yet by default `dockerd` stops all containers when it shuts down. You have to ask for the other behaviour in
`/etc/docker/daemon.json`:

```json
{ "live-restore": true }
```

Then `systemctl reload docker`, and from now on a restart of the daemon leaves the containers running.
It has limits you should know:

- It is meant for daemon restarts and **patch** upgrades, not for a jump to a new major version.
- While the daemon is away, nothing reads the logs. A pipe with 64 KB sits in between, and an app that fills it
  blocks on its next write.
- Restart policies, health checks and published-port changes are the daemon's work, so they pause.
- It does not work for Swarm services.

A reboot of the host still stops everything, of course. For kernel updates you need a second host, and that leads to
[orchestration](/modules/12-orchestration/01-why-orchestrate).

## What Kubernetes uses

The agent on every Kubernetes node, the kubelet, needs only "start this container" and "stop that one". It
speaks the **Container Runtime Interface** (CRI), a small gRPC API. `containerd` implements CRI itself, and CRI-O is an
alternative built just for this purpose.

`dockerd` does not speak CRI, so Kubernetes used to carry an adapter called dockershim. It was removed in version
1.24. What disappeared was one unnecessary link of the chain:

```text
before 1.24:  kubelet → dockershim → dockerd → containerd → shim → runc
today:        kubelet → containerd → shim → runc
```

Your images did not change, because the image format belongs to OCI and not to Docker. Docker stays what it was:
the tool to build images and to run containers on a developer's machine or on a single server.

## Other links for the chain

**Same kernel, different tools:**

- **Podman** has a CLI that is compatible with Docker, but no central daemon. Each command starts containers directly
  through a monitor process, and it is rootless by default.
- **crun** is a runtime written in C, a replacement for `runc` that starts a little faster and uses less memory. It is
  the default in several Red Hat based distributions.
- **nerdctl** is a Docker-like CLI that talks directly to `containerd`, handy on Kubernetes nodes.

**Stronger isolation:** all of the above share the host's kernel, so a kernel bug is a possible way out. Two
runtimes add a second wall:

| Runtime | How | Price |
| --- | --- | --- |
| `runc`, `crun` | Kernel features only | None, and full compatibility |
| **gVisor** (`runsc`) | A kernel in user space answers the system calls | Slower system calls and I/O, some calls unsupported |
| **Kata Containers** | Every container or pod in a small virtual machine | More memory, slower start, needs virtualisation |

They fit the same interface, so you select them per container after installing and registering them:
`docker run --runtime runsc …`. Use them to run code you do not trust, such as customer plugins or a public code
runner. For your own services, the measures of module 10 give more for less effort.

## ▶ Walkthrough

<SequencePlayer
  title="docker run, process by process"
  :actors="[
    { id: 'cli', label: 'docker CLI', icon: '⌨️' },
    { id: 'dockerd', label: 'dockerd', icon: '🐳' },
    { id: 'containerd', label: 'containerd', icon: '📦' },
    { id: 'shim', label: 'shim', icon: '🧷' },
    { id: 'runc', label: 'runc', icon: '🏗️' },
  ]"
  :steps="[
    { from: 'cli', to: 'dockerd', label: 'POST create, then start', say: 'The CLI turns your flags into JSON and sends it to the Docker API through a socket.' },
    { from: 'dockerd', to: 'dockerd', label: 'network, volumes, defaults', kind: 'self', say: 'The daemon applies its defaults, prepares volumes and network, and writes a runtime specification.' },
    { from: 'dockerd', to: 'containerd', label: 'create task', say: 'It hands the specification and the prepared root filesystem to containerd.' },
    { from: 'containerd', to: 'shim', label: 'start one shim', say: 'containerd starts a small helper process for this container and lets go of it.' },
    { from: 'shim', to: 'runc', label: 'runc create, runc start', say: 'The shim calls runc with the bundle: a root filesystem and config.json.' },
    { from: 'runc', to: 'runc', label: 'namespaces, cgroup, seccomp', kind: 'self', say: 'runc sets up everything from this module and then replaces itself with your command.' },
    { from: 'runc', to: 'shim', label: 'runc is gone, the app stays', kind: 'res', say: 'The runtime exits. The shim is now the parent of your process and holds its output.' },
    { from: 'dockerd', to: 'dockerd', label: 'restart with live-restore', kind: 'self', say: 'Later the daemon is updated and restarts. The shim and your process do not notice.' },
    { from: 'dockerd', to: 'shim', label: 'reconnect through containerd', say: 'The new daemon finds the running shims and continues to read their logs.' },
    { from: 'shim', to: 'cli', label: 'exit code', kind: 'event', say: 'When the app ends, the shim reports its exit code up the chain, and docker ps shows Exited.' },
  ]"
/>

## Common pitfalls

::: warning Updating Docker but not containerd and runc
They are separate packages (`containerd.io` includes `runc`). Security notices for `runc` are fixed by updating that
package, and containers started earlier keep running as they were started. Compare `docker version` with the notice.
:::

::: warning Building against the Docker socket in Kubernetes
Tools that mounted `/var/run/docker.sock` from the node fail on containerd nodes. Use BuildKit in a
pod, or build in CI. Mounting that socket was a security problem anyway.
:::

::: warning Killing the shim to stop a stuck container
You lose the exit code and the output, and the container's state gets confused. If `docker kill` has no effect, the process
usually hangs in the kernel waiting for a disk or network mount. Fix that.
:::

::: warning Assuming live-restore is on
Test it on a quiet machine: <code v-pre>docker info --format "{{.LiveRestoreEnabled}}"</code>, then restart the daemon and
check the uptime in `docker ps`.
:::

## Quiz

<Quiz :questions="[
  { q: 'Which process is the parent of your application on the host?', options: ['dockerd', 'containerd', 'runc', 'containerd-shim'], answer: 3, explain: 'The shim stays for the lifetime of the container. runc has already exited, and the daemons are not ancestors, so they can restart.' },
  { q: 'What does runc need to start a container?', options: ['A root filesystem and a <code>config.json</code>', 'An image name and a registry login', 'A running dockerd', 'A Dockerfile and a build context'], answer: 0, explain: 'That is an OCI bundle. Images, registries and networks are the business of the layers above.' },
  { q: 'Kubernetes 1.24 removed dockershim. What did it mean for images built with Docker?', options: ['They had to be rebuilt with containerd', 'They needed a conversion to the CRI format', 'Nothing, they are OCI images', 'They only run on nodes with Docker installed'], answer: 2, explain: 'Only the path from the kubelet to the runtime became shorter. The image format is an open standard.' },
  { q: 'You turn on live-restore and restart dockerd. What is paused meanwhile?', options: ['All container processes', 'Restart policies and health checks', 'Traffic between containers', 'Access to volumes'], answer: 1, explain: 'Those are features of the daemon. The processes, their network and their mounts belong to the kernel.' },
  { q: 'You must run code uploaded by strangers. Which change helps most against kernel bugs?', options: ['Podman instead of Docker', 'crun instead of runc', 'A smaller base image', 'gVisor or Kata Containers'], answer: 3, explain: 'The first two share the host kernel with every container. gVisor and Kata put another kernel in between.' },
]" />

## Key takeaways

- `docker` → `dockerd` → `containerd` → shim → `runc` → your process.
- `runc` sets up the kernel features from `config.json` and exits. The shim stays as the parent.
- With `live-restore`, containers keep running through a daemon restart. It is off by default.
- Kubernetes talks to `containerd` or CRI-O through CRI. Your images run there unchanged.
- The OCI image and runtime specs make the links replaceable: Podman, crun, gVisor, Kata.
- `runc` and `containerd` need security updates too.
