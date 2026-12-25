# The threat model & how escapes happen

> After this lesson you can say who might attack your containers, what each of them could reach, and which
> settings turn a small bug in an app into control of the whole host.

## Why it matters

A team runs a small internal dashboard next to its production database. The dashboard shows which containers are up, so it
has the Docker socket mounted. It is "only internal", so nobody hurries when a library in it gets a security notice.

One day somebody uses that library bug to run a command in the dashboard. Twenty minutes later they have a copy of the
database, the TLS keys and the deployment credentials. No kernel exploit was needed and Docker had no flaw. One line in
a Compose file had connected the least important service to everything else.

Security work starts with seeing such connections. That is what a threat model is for.

## Four questions

A threat model does not have to be a document of fifty pages. For one service, answer four questions:

1. **What is worth protecting?** Customer data, credentials, computing power, your ability to ship.
2. **Who could attack, and from where?** See the table below.
3. **What can they reach from there?** Files, network, APIs, the host.
4. **What stops them, and what if that fails?**

| Attacker position | How they got there | First things they try |
| --- | --- | --- |
| **Compromised app** | A bug in your code or a dependency | Read secrets, scan the network, stay after a restart |
| **Malicious image** | A typo in a name, a hijacked project, a tampered base | Run as you: steal build secrets, mine coins |
| **Somebody with Docker access** | A stolen laptop, a CI job, a colleague in the `docker` group | Start any container with any mount |
| **A neighbour container** | A less protected service on the same host or network | Talk to databases without a password |

The first row is the one to plan for. Assume that an app *will* be broken into one day. The question is then
how far that person gets: the **blast radius**.

## One kernel for everybody

A container is a process with a restricted view (see [module 09](/modules/09-internals/01-namespaces)). All
containers on a host, and the host itself, use the same Linux kernel:

```text
   virtual machines                    containers
 ┌───────┐ ┌───────┐               ┌───────┐ ┌───────┐
 │ app   │ │ app   │               │ app   │ │ app   │
 │ kernel│ │ kernel│               └───┬───┘ └───┬───┘
 └───┬───┘ └───┬───┘                   │ several hundred system calls
 ┌───┴─────────┴───┐               ┌───┴─────────┴───┐
 │ hypervisor      │               │ one kernel      │
 └─────────────────┘               └─────────────────┘
```

In a VM an attacker has to get past a narrow, simple interface. In a container the interface is the system calls of a
large kernel. That is good enough for your own services, and not enough for code from strangers.

One more fact makes it sharper. By default Docker does not use a user namespace, so root in a container has UID 0 on the host as
well. Only the other restrictions hold it back: namespaces, dropped capabilities, seccomp, and AppArmor or SELinux. Each
of the settings below removes some of them.

::: tip 🌉 Bridge
You know this from the web: input validation in the browser is useful, but the server must assume that it was bypassed. In the
same way, "the attacker is only inside the container" is the *start* of the analysis and not the end.
:::

## Escapes by configuration

Most real escapes are not clever. The container was simply given the host.

### The Docker socket

`/var/run/docker.sock` is the full Docker API without a password. Whoever can write to it can create a container that
mounts the host's root directory and runs as root. So:

> **Access to the Docker socket is root on the host.**

Mounting the socket read-only (`:ro`) does not help. It protects the *file*, but requests still travel through it in both directions.
The same is true for the **`docker` group** on Linux: a member does not need `sudo`, and that is exactly why membership equals
`sudo` without a password. And it applies to the API on TCP port 2375, which is unencrypted, has no authentication and is searched
for by bots on the internet around the clock.

Typical reasons to mount it are dashboards, reverse proxies that discover containers, CI runners and automatic updaters. The
[next lesson](/modules/10-security/02-least-privilege) shows what to do instead.

### `--privileged`

This flag was made for Docker in Docker. It gives the container all capabilities, access to the host's
devices, and turns off the seccomp and AppArmor profiles. With the host's disk device available, a container can mount the disk and
the separate filesystem means nothing.

You used it in the last lab, because building a container needs these powers. An application does not. If a forum answer
suggests `--privileged`, it means "I do not know which permission is missing". Find out which one: a device
(`--device /dev/ttyUSB0`), a single capability (`--cap-add NET_ADMIN`), or just the ownership of a volume.

### Other gifts

| Setting | What it gives away |
| --- | --- |
| `-v /:/host`, `-v /etc:/etc` | The host's files, writable as root |
| `-v /home/me:/work` | SSH keys, cloud credentials, tokens in dotfiles |
| `--cap-add SYS_ADMIN` | Mounting and much more. The kernel's manual calls it "the new root" |
| `--cap-add SYS_PTRACE` with `--pid host` | The memory of every process on the host |
| `--network host` | All local services that trust `127.0.0.1` |
| `--security-opt seccomp=unconfined` | A much larger part of the kernel to attack |

Search your repositories for them. This one command finds most of the serious problems:

```bash
git grep -nE "docker\.sock|privileged|SYS_ADMIN|unconfined|network_mode: *.?host|pid: *.?host"
```

And this one shows what is running at the moment. An empty result for `docker.sock` is what you want:

```bash
docker ps -q | xargs docker inspect --format '{{.Name}} privileged={{.HostConfig.Privileged}} caps={{.HostConfig.CapAdd}} binds={{.HostConfig.Binds}}'
```

(In PowerShell: `docker inspect --format '…' (docker ps -q)`.)

## Escapes by bug

Sometimes the configuration is fine and the software below it is not. There are two groups:

- **The runtime.** `runc` works at the border: for a moment it is a host process that handles files controlled by the container.
  In 2019 (CVE-2019-5736) a container could overwrite the host's `runc` binary. In 2024 (CVE-2024-21626) a leaked file descriptor
  gave access to the host's filesystem. In November 2025 three more were fixed at once, all about tricking `runc` with mounts
  and links while it prepares a container.
- **The kernel.** A bug in any system call that a container may use can break the wall. Several per year are serious enough for the news.

You cannot prevent such bugs, but you influence two things. The first is **how long you are exposed**: patch the
kernel, `containerd.io` and Docker regularly, and restart what needs a restart. The second is **how much is reachable**. Many
published kernel exploits need a capability, a user namespace or an unusual system call. A container without
capabilities, with the default seccomp profile and a non-root user is out of reach for a good part of them. When a flaw in the kernel's
`AF_ALG` crypto sockets became public in 2026 (CVE-2026-31431), Docker answered by blocking those sockets in its default
profiles. Everybody who had set `seccomp=unconfined` did not get that protection.

For code that you do not trust at all, put another kernel in between: [gVisor or Kata Containers](/modules/09-internals/04-runtimes), or
a separate VM.

## Without leaving the container

An escape is spectacular, but often unnecessary. From inside an ordinary container an attacker may already:

- read every secret of the app, because the app can read them;
- talk to other services on the same network, which often have no password because "it is internal";
- ask the cloud provider's metadata address `169.254.169.254` for the credentials of the host;
- change the code of the app, if it is writable, and wait for users to log in;
- download tools and send data out, because outgoing traffic is rarely limited.

That is why the next lessons spend as much time on networks and secrets as on isolation.

## Defence in depth

No single measure is enough, and none has to be. You want several independent layers, so that one mistake does not decide everything:

| Layer | Question it answers | Lesson |
| --- | --- | --- |
| Trusted, small, patched image | Is there a way in? | [Supply chain](/modules/10-security/04-supply-chain) |
| Non-root, no capabilities, read-only | What can an intruder do inside? | [Least privilege](/modules/10-security/02-least-privilege) |
| Files instead of variables, short-lived secrets | What can they take along? | [Secrets](/modules/10-security/03-secrets) |
| Separate, internal networks | Where can they go next? | [Least privilege](/modules/10-security/02-least-privilege) |
| No socket, no host mounts, patched host | Can they reach the host? | This one |
| Logs and alerts | Would we notice? | [Logging](/modules/11-operations/01-logging) |

Work in the order of effect. Removing a mounted socket takes five minutes and matters more than a month of work on a custom seccomp profile.

## ▶ Walkthrough

<SequencePlayer
  title="One bug, two configurations"
  :actors="[
    { id: 'attacker', label: 'attacker', icon: '🕵️' },
    { id: 'app', label: 'dashboard', icon: '📊' },
    { id: 'docker', label: 'Docker API', icon: '🐳' },
    { id: 'host', label: 'host', icon: '🖥️' },
  ]"
  :steps="[
    { from: 'attacker', to: 'app', label: 'request that triggers the bug', say: 'A known bug in a library lets the attacker run a command inside the dashboard container.' },
    { from: 'app', to: 'app', label: 'look around', kind: 'self', say: 'The first look is always the same. Which user am I, which secrets, which mounts, which network?' },
    { label: 'Version A: docker.sock is mounted', over: ['app', 'docker'], say: 'In the first version, the socket of the Docker API is mounted, so that the dashboard can list containers.' },
    { from: 'app', to: 'docker', label: 'create container, mount host root', say: 'The API does not ask for a password. It accepts any request, including a new container with the disk of the host.' },
    { from: 'docker', to: 'host', label: 'done, as root', kind: 'error', say: 'Docker does what it was asked to do. The attacker now has the host and every container on it.' },
    { label: 'Version B: a proxy, read-only requests', over: ['app', 'docker'], say: 'Now the same bug, but the dashboard only reaches a small proxy that allows listing containers and nothing else.' },
    { from: 'app', to: 'docker', label: 'create container', say: 'The attacker tries the same request.' },
    { from: 'docker', to: 'app', label: '403 from the proxy', kind: 'res', say: 'The proxy refuses it. The attacker is still in the dashboard container, as a user without rights.' },
    { from: 'app', to: 'app', label: 'write tools, gain rights: refused', kind: 'error', say: 'The filesystem is read-only, there are no capabilities to use and no way to gain new ones.' },
    { label: 'Same bug, small blast radius', over: ['attacker', 'host'], say: 'The bug still has to be fixed. But it cost you a container and not a company.' },
  ]"
/>

## Common pitfalls

::: warning "It is only internal"
Attackers move from the weakest service to the most valuable one. Internal tools are popular first steps, because nobody patches them.
:::

::: warning Mounting the socket read-only and feeling safe
`:ro` applies to the socket file, not to the API behind it. Every request still works.
:::

::: warning Relying on Docker Desktop's VM
On macOS and Windows an escape ends in a VM first, but your home directory is shared with it. For developers it often holds the most
valuable secrets of all.
:::

::: warning Fixing CVEs before configuration
A container with zero known vulnerabilities and a mounted socket is worse than one with twenty findings and no privileges. Start with
the settings.
:::

## Quiz

<Quiz :questions="[
  { q: 'A monitoring tool asks for <code>-v /var/run/docker.sock:/var/run/docker.sock:ro</code>. What does that grant?', options: ['Read access to the list of containers', 'Read access to container logs only', 'Full control of the host', 'Nothing until a password is set'], answer: 2, explain: 'Read-only protects the socket file, not the API. Any request is accepted, including one that starts a container with the host disk mounted.' },
  { q: 'Why is a container a weaker wall than a virtual machine?', options: ['It shares the kernel with the host', 'It has no filesystem of its own', 'It cannot limit memory', 'It always runs as root'], answer: 0, explain: 'A kernel bug that is reachable from a container affects the host. A VM has its own kernel and a much narrower interface below it.' },
  { q: 'A colleague is added to the <code>docker</code> group on a server. What have you given them?', options: ['Permission to build images', 'Access to their own containers', 'Read access to all images', 'The equivalent of root on that server'], answer: 3, explain: 'Members can use the Docker API, and this API can start a container with any host path mounted, as root.' },
  { q: 'What reduces the risk from kernel bugs you do not know yet?', options: ['Using a larger base image', 'Fewer capabilities and the default seccomp profile', 'Publishing fewer ports', 'Restarting containers every night'], answer: 1, explain: 'Many exploits need a certain capability or system call. If the container cannot use it, the bug is out of reach.' },
  { q: 'Which of these do you fix first?', options: ['A medium CVE in a compression library', 'A missing SBOM', 'A dashboard with the Docker socket mounted', 'An image that is 200 MB too large'], answer: 2, explain: 'It turns any bug in the dashboard into control of the host, and it is quick to remove.' },
]" />

## Key takeaways

- Plan for a compromised app, and ask how far an intruder would get: the blast radius.
- Containers share the host's kernel, and by default root inside is UID 0 outside.
- `docker.sock`, the `docker` group, `--privileged` and wide host mounts give away the host by design.
- Runtime and kernel bugs do happen. Patch quickly, and offer them as little as possible to work with.
- Much damage needs no escape: secrets, flat networks and cloud metadata are reachable from inside.
- Use several independent layers, and begin with the settings that have the largest effect.
