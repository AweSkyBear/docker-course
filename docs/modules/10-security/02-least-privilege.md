# Least privilege at runtime

> After this lesson you can write a hardened Compose service from memory, explain what every line prevents, and
> fix the things that break when you add it.

## Why it matters

You add `USER node` to an image and the app fails with `EACCES`. You set `read_only: true` and it cannot write its cache. You drop
all capabilities and the database will not start. After three such evenings the usual conclusion is that hardening "does not work with our
app", and everything is reverted.

In fact each restriction has a small, known set of consequences. If you know them, a service is hardened in ten minutes, and the
result is a template for the next one.

## The template

```yaml
services:
  web:
    image: ghcr.io/acme/web:1.4.2
    user: '1000:1000'
    read_only: true
    tmpfs:
      - /tmp:size=16m,mode=1777,noexec,nosuid,nodev
    cap_drop: [ALL]
    security_opt: ['no-new-privileges:true']
    mem_limit: 256m
    pids_limit: 100
    cpus: 1
    networks: [front, back]
```

Each line answers something an intruder wants to do:

| They want to | Line | Result |
| --- | --- | --- |
| Install tools, change your code | `read_only` + `noexec` | Nowhere to put them |
| Use powers of root | `user`, `cap_drop` | There are none |
| Become root through a setuid program | `no-new-privileges` | The setuid bit is ignored |
| Exhaust the host | the limits | Only this container suffers |
| Move on to other services | `networks` | Not on the same network |

Now one after the other, with what breaks.

## A user that is not root

`USER` in the Dockerfile sets the default. `user:` in Compose or `--user` overrides it. Prefer **numbers**: `1000:1000` needs no entry in
`/etc/passwd`, and tools such as the Kubernetes setting `runAsNonRoot` can check a number but not a name.

**What breaks, and the fix:**

- *Files belong to root.* Usually that is good: the app can read its code but not change it. Give it only the directories it really writes to, with
  `COPY --chown` or `RUN mkdir /data && chown 1000:1000 /data`.
- *A volume was created by root earlier.* A new named volume takes over the ownership of the directory in the image. An existing one does not. Repair it
  once: `docker run --rm -v mydata:/data alpine:3.22 chown -R 1000:1000 /data`.
- *Ports below 1024.* Rarely a problem today. Docker sets `net.ipv4.ip_unprivileged_port_start=0` in a container's own network namespace, so any
  user can listen on port 80. With `--network host` or other platforms it can still fail. Port 8080 works everywhere.
- *The image starts as root on purpose.* Official images for Postgres and Redis fix ownership as root and then change to their own user. With all
  capabilities dropped, this first phase fails. Start directly as the final user, such as `user: '999:1000'` for `redis:7-alpine`, and give it a
  directory it owns.

## Capabilities: root in slices

Linux divides the power of root into about 40 **capabilities**. Docker keeps 14 for a container's root by default:

```text
CHOWN  DAC_OVERRIDE  FOWNER  FSETID  KILL  SETGID  SETUID  SETPCAP
NET_BIND_SERVICE  NET_RAW  SYS_CHROOT  MKNOD  AUDIT_WRITE  SETFCAP
```

Your web app needs none of them. Drop all, then add back what is proven to be necessary:

```yaml
cap_drop: [ALL]
cap_add: [NET_BIND_SERVICE]   # only if it really must bind a port below 1024
```

For a non-root process the *effective* set is empty anyway. `cap_drop: [ALL]` also empties the **bounding set**, the upper limit for
everything started in the container. So it matters even when you already use `USER`, for instance after somebody ran `docker exec -u 0`:

```bash
docker run --rm --cap-drop ALL alpine:3.22 chown 1000 /etc/passwd
# chown: /etc/passwd: Operation not permitted
```

That is UID 0, and it cannot change the owner of a file. Root without capabilities is a user with a famous number.

If a program fails and you do not know which capability it lacks, look at the failing operation: changing owners is `CHOWN`, changing user is
`SETUID`/`SETGID`, reading files of others is `DAC_OVERRIDE`. Add one at a time. If the answer seems to be `SYS_ADMIN`, look for another design.

## no-new-privileges

A **setuid** program runs with the rights of its owner. `su` and `sudo` work like that, and so does a forgotten vulnerable tool in your base
image. `no-new-privileges:true` sets a flag in the kernel: neither this process nor its children can ever gain rights through `exec`.

It breaks nothing in normal applications. The only victims are programs that rely on `sudo`, and in an image there should not be any.
You can set it for all containers in `daemon.json` with `"no-new-privileges": true`.

## A read-only filesystem

With `read_only: true` the container's writable layer disappears. An attacker cannot replace your code, plant a web shell or edit
configuration. As a side effect you learn where your app writes.

**What breaks:** programs that write temporary files, caches, PID files or sockets. The error is easy to recognise:

```text
Read-only file system
```

Mount a `tmpfs` where it is needed, with a size, because it counts as memory. `noexec` stops programs that were dropped there from being started
directly. It does not stop `node /tmp/evil.js`, since then the program is `node`. That is why a smaller image without shells and interpreters helps as well.

To find the places in advance, run the app normally, use it, and ask Docker:

```bash
docker diff my-container
```

Each `A` or `C` is a path that needs a tmpfs, a volume or a configuration change.

## seccomp, AppArmor, SELinux

These are on by default, and your main task is **not to switch them off**.

- **seccomp** filters system calls. Docker's default profile allows most and blocks several dozen dangerous or obsolete ones. If a program needs one of
  them, write a profile based on the default (`--security-opt seccomp=profile.json`) instead of `unconfined`.
- **AppArmor** (Ubuntu, Debian) and **SELinux** (Fedora, RHEL) restrict access to files and kernel interfaces, whatever the user ID says. With SELinux,
  bind mounts need the option `:z` (shared) or `:Z` (private) to get the right label. This is the usual reason for "permission denied" on a file that has the right
  owner and mode.

A custom seccomp profile for each app costs a lot of maintenance. Do it last, if at all.

## Limits and networks

Without limits, one compromised or simply broken container can stop all others on the host. `mem_limit`, `cpus` and `pids_limit` are explained in
[cgroups](/modules/09-internals/02-cgroups). They protect availability, which is a part of security.

For networks, the default of Compose is one network on which everybody reaches everybody. Split it by need:

```yaml
services:
  proxy: { networks: [front] }
  web:   { networks: [front, back] }
  db:    { networks: [back] }
networks:
  front: {}
  back:
    internal: true
```

The proxy cannot reach the database. `internal: true` removes the route to the outside, so a compromised database cannot send its data anywhere or download
tools. Remember to publish on `127.0.0.1` whatever needs no visitors: published ports bypass many host firewalls such as `ufw`, because Docker adds its own rules.

::: tip 🌉 Bridge
This is the principle behind OAuth scopes. You do not give an integration an admin token because it is convenient. You give it `read:orders`, and if it fails you
look at what it really needed.
:::

## Root that is not root

Everything so far limits a container's root. You can also make it an ordinary user on the host, with **user namespaces**:

| | `userns-remap` | Rootless mode |
| --- | --- | --- |
| Daemon runs as | root | Your user |
| UID 0 in the container is | A high, unprivileged UID | Your own UID |
| Protects against a daemon bug | No | Yes |
| Set up | `"userns-remap": "default"` in `daemon.json` | `dockerd-rootless-setuptool.sh install` |
| Costs | Not available with the containerd image store; existing images are hidden; ownership of bind mounts | Needs `uidmap` and subordinate IDs; networking in user space can be slower |

Rootless mode is the stronger choice and a good default for shared development machines and CI hosts. It changes the most, so try it on
a new machine first.

## When something needs the Docker API

Sometimes a tool really has to talk to Docker. In order of preference:

1. **Do without.** Give a reverse proxy a static configuration. Use the CI platform's own builders.
2. **Put a proxy in front of the socket.** A small container holds the socket and forwards only listed requests, such as `GET /containers/json`. The
   tool gets a network address of the proxy, on an internal network of its own. `tecnativa/docker-socket-proxy` is a well-known one.
3. **Use a rootless daemon** just for this tool.

Be careful even with read access: `inspect` returns the environment variables of all containers, with every secret in them. And a proxy that
allows `POST /containers/create` protects nothing.

## ▶ Walkthrough

<SequencePlayer
  title="An intruder meets each layer"
  :actors="[
    { id: 'intruder', label: 'intruder', icon: '🕵️' },
    { id: 'kernel', label: 'Linux kernel', icon: '🐧' },
    { id: 'fs', label: 'filesystem', icon: '📁' },
    { id: 'net', label: 'network', icon: '🌐' },
  ]"
  :steps="[
    { label: 'A bug lets the intruder run commands', over: ['intruder', 'net'], say: 'Assume that the worst has happened in the app. Now every line of the template gets its turn.' },
    { from: 'intruder', to: 'fs', label: 'overwrite /app/server.mjs', say: 'First idea: change the application, to stay after a restart.' },
    { from: 'fs', to: 'intruder', label: 'Read-only file system', kind: 'error', say: 'read_only stops it. The code also belongs to root, and the process is user 1000.' },
    { from: 'intruder', to: 'fs', label: 'start a tool from /tmp', say: 'Second idea: put a program in the one place that can be written.' },
    { from: 'fs', to: 'intruder', label: 'Permission denied (noexec)', kind: 'error', say: 'The tmpfs is mounted with noexec, so programs in it cannot be started directly.' },
    { from: 'intruder', to: 'kernel', label: 'run a setuid program', say: 'Third idea: become root through a setuid program that is part of the image.' },
    { from: 'kernel', to: 'intruder', label: 'no new privileges', kind: 'error', say: 'The kernel ignores the setuid bit. Even as root there would be no capabilities.' },
    { from: 'intruder', to: 'net', label: 'scan for a database', say: 'Fourth idea: look for other services.' },
    { from: 'net', to: 'intruder', label: 'only the neighbours it needs', kind: 'res', say: 'The app can reach its own cache, and nothing else. This path stays open, so the cache should still ask for a password.' },
    { label: 'Fix the bug, rotate the secrets', over: ['intruder', 'net'], say: 'The intruder could read what the app can read. So you still patch and rotate, but only for one service.' },
  ]"
/>

## Common pitfalls

::: warning Hardening the app and forgetting the rest
The database and the cache deserve the same lines. A YAML anchor (`x-hardened: &hardened`) keeps them in one place.
:::

::: warning chmod 777 to get rid of EACCES
It makes the directory writable for every process that gets in. Find out who owns it (`ls -ln`), and give it to the user of the app.
:::

::: warning Restricting everything at once
If five things change, you do not know which one broke the app. Add one line, start, test, go on. The lab follows this order.
:::

::: warning Testing only the start
Some writes and capabilities are needed only for an upload or a log rotation. Run your integration tests against the hardened container.
:::

## Quiz

<Quiz :questions="[
  { q: 'Your image has <code>USER 1000</code>. Why add <code>cap_drop: [ALL]</code>?', options: ['User 1000 keeps all 14 default capabilities', 'It also limits everything that could become root later', 'It is required for read_only to work', 'It makes the container start faster'], answer: 1, explain: 'It empties the bounding set, the upper limit for all processes in the container, including a root shell or a setuid program.' },
  { q: 'With <code>cap_drop: [ALL]</code> the official Redis image fails while starting. What is the clean fix?', options: ['Run it with <code>privileged: true</code>', 'Add <code>SYS_ADMIN</code>', 'Remove cap_drop for databases', 'Start it directly as its own user with a directory it owns'], answer: 3, explain: 'The entrypoint starts as root to change ownership and user, which needs capabilities. Skip this phase by starting as the final user.' },
  { q: 'What does <code>no-new-privileges</code> prevent?', options: ['A setuid program from raising its rights', 'Creating new users in the container', 'Pulling images with root users', 'Adding capabilities in Compose'], answer: 0, explain: 'The kernel then ignores setuid bits and file capabilities when a program is started.' },
  { q: 'What does <code>internal: true</code> do to a network?', options: ['Hides it from docker network ls', 'Encrypts traffic between its containers', 'Removes the route to the outside', 'Allows only containers of one image'], answer: 2, explain: 'Containers on it can talk to each other but not to the internet, which makes stealing data and loading tools harder.' },
  { q: 'A dashboard needs a list of running containers. What is the best option here?', options: ['Mount the socket with <code>:ro</code>', 'Add the dashboard user to the docker group', 'Run it with <code>--pid host</code>', 'A socket proxy that allows only this request'], answer: 3, explain: 'The first two give full API access, which means root on the host. A filtering proxy reduces it to the one request needed.' },
]" />

## Key takeaways

- The template: non-root, read-only with tmpfs, no capabilities, `no-new-privileges`, limits, separate networks.
- Each restriction breaks a few known things, and each of them has a specific fix that is not "allow everything".
- Root without capabilities can do very little. `SYS_ADMIN` is nearly everything.
- Leave seccomp and AppArmor or SELinux on. Not disabling them is most of the benefit.
- Rootless mode makes even the daemon unprivileged.
- Keep the Docker socket out of containers, or put a strict proxy in front of it.
