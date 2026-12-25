# Debugging containers systematically

> After this lesson you can take any broken container and find the cause by asking seven questions in a
> fixed order, including containers that die instantly or contain no shell.

## Why it matters

"The container doesn't work." You restart it. You rebuild without cache. You change the port, then the
base image, then both. An hour later it works, you do not know why, and it will be back next week.

Guessing feels fast because every single guess is fast. But Docker already recorded almost everything you
need: the state, the exit code, the last output, the exact configuration. A method means reading those
records in an order where every answer rules out half of the remaining causes.

## The method

| # | Question | Command | What it rules out |
| --- | --- | --- | --- |
| 1 | **State**: is it running? | `docker ps -a` | Start problem or behaviour problem? |
| 2 | **Exit code**: how did it end? | `docker ps -a`, `docker inspect` | App error, kill, or never started |
| 3 | **Logs**: what did it say? | `docker logs --tail 100` | Anything the app knows itself |
| 4 | **Inspect**: what was it told? | `docker inspect` | Wrong env, mount, command, network |
| 5 | **Inside**: what does it see? | `docker exec`, `docker debug` | Files, users, listeners, DNS |
| 6 | **Network**: can it be reached? | a sidecar on the same network | Bind address, name, port, firewall |
| 7 | **Host**: is the machine healthy? | `docker events`, `docker system df`, `df -h` | Disk, memory, daemon |

Stop as soon as you have evidence for a cause. Write down *symptom, evidence, cause* before you change
anything, and change **one thing** at a time.

::: tip 🌉 Bridge
It is the same discipline as reading a stack trace from the top instead of adding `console.log` in random
places. The order of the questions is what makes you fast.
:::

## Steps 1 and 2: state and exit code

```bash
docker ps -a --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
```

The `-a` is essential: without it, a crashed container is invisible. The status narrows things down:

- **Up**: it runs. Skip to the logs, then to the network.
- **Up (unhealthy)**: it runs, but the health check fails. Either the app is ill or the check is wrong.
- **Exited (N)**: it ran and ended. `N` is your first clue.
- **Restarting (N)**: a crash loop. `N` is the exit code of the last attempt.
- **Created**: it never started. Look at the error printed by `docker run`, or at the dependency that it
  waits for.

| Code | Meaning | Usual cause |
| --- | --- | --- |
| 0 | Finished successfully | The main process had nothing to do, or went to the background |
| 1 | Generic app error | Exception at startup: read the log |
| 125 | The daemon refused | Bad flag, port in use, name conflict |
| 126 | Found but not executable | Missing exec bit, or a directory or text file as command |
| 127 | Not found | Typo, wrong `PATH`, binary missing in the image |
| 134 | SIGABRT | The runtime aborted, for example out of heap |
| 137 | SIGKILL | OOM kill, `docker kill`, or a stop that took too long |
| 139 | SIGSEGV | Native crash, often a libc or architecture mismatch |
| 143 | SIGTERM | Normal stop of an app without its own handler |
| 255 | Often the runtime itself | Failure at the last moment before your program started |

Codes above 128 are "128 + signal number". Codes 126 and 127 can also come from a shell *inside* the
container, when a script calls something that does not exist.

## Step 3: logs

```bash
docker logs --tail 100 -t api
docker compose logs --tail 50 api db
```

Read the **first** error, not the last. The last lines are often only consequences. In Compose, view
related services together: "connection refused" in the API and "database system is starting up" in Postgres
in the same second explain each other.

If the log is empty, that is information as well. The program never started, buffered its output, or writes
to a file.

## Step 4: inspect what Docker was told

What you *think* you configured and what the container got are often different things. `docker inspect`
shows the second.

```bash
docker inspect api --format '{{json .State}}'
docker inspect api --format '{{json .Config.Cmd}} {{json .Config.Entrypoint}}'
docker inspect api --format '{{range .Config.Env}}{{println .}}{{end}}'
docker inspect api --format '{{json .Mounts}}'
docker inspect api --format '{{json .NetworkSettings.Networks}}'
docker inspect api --format '{{json .State.Health}}'
```

The last one is underrated. Docker keeps the output of the most recent health checks, so it tells you
directly *why* a container is unhealthy, for example `wget: can't connect to remote host (127.0.0.1):
Connection refused`.

For Compose, `docker compose config` prints the final file after merging overrides and filling in
variables. A surprising number of bugs end right there, at an empty variable.

## Step 5: look from the inside

```bash
docker exec -it api sh
```

Useful questions once you are in: `id` (who am I?), `ls -l /data` (may I write?), `env | sort`,
`netstat -tln` (who listens, on which address?), `nslookup db` (does the name resolve?).

`docker diff` answers one more question from the outside, namely which files changed compared with the image:

```bash
docker diff web
```

```text
C /etc
C /etc/nginx
C /etc/nginx/conf.d
C /etc/nginx/conf.d/default.conf
A /run/nginx.pid
```

`A` is added, `C` changed, `D` deleted. Great for finding unexpected log files, or proof that somebody
edited a running container.

### The container is dead: replace the entrypoint

You cannot `exec` into a stopped container. Start a new one from the same image, with the same
configuration, but with a shell instead of the app:

```bash
docker run --rm -it --entrypoint sh my-api
docker compose run --rm --entrypoint sh api     # keeps env, volumes and networks of the service
```

Then run the original command by hand and read the error calmly. For Compose this is the better variant,
because the fault is often in the environment or in a volume and not in the image. Want to look at a file
in the *crashed* container itself? `docker cp api:/app/config.json .` works on stopped containers too.

### There is no shell: distroless and scratch

Minimal images contain no `sh`, `ls` or `curl`, and `docker exec` fails with `executable file not found`.
That is good for security and inconvenient right now. There are two ways in.

**Docker Debug** attaches a shell with its own toolbox (vim, curl, htop and more) to any container or
image, running or stopped, without modifying the image:

```bash
docker debug api
```

It ships with Docker Desktop and has been free for all users since version 4.49; earlier it needed a paid
subscription. On a Linux server with only Docker Engine it is normally not installed.

**A debug sidecar** works everywhere. You start a second container with tools and let it join the
namespaces of the first:

```bash
docker run --rm -it --pid=container:api --network container:api alpine:3.22 sh
```

Inside this shell:

- `ps` lists the processes of `api`, because you share its PID namespace.
- `wget -qO- http://localhost:3000` reaches the app even if it listens on loopback only, because you share
  its network namespace.
- `ls /proc/1/root/` shows the **filesystem of the other container**, through its process 1.

If you need more tools, install them in the sidecar (`apk add tcpdump curl bind-tools`) or use an image
made for this, such as `nicolaka/netshoot` (several hundred MB unpacked). The target remains untouched.
Hardened targets may require an extra capability: `--cap-add SYS_PTRACE` for access to the processes of
other users.

## Step 6: the network, from near to far

"Connection failed" has a handful of causes. Test one hop at a time:

1. **In the container itself.** Does `wget -qO- http://127.0.0.1:3000` work through `exec` or a sidecar? If
   not, the app is the problem.
2. **From a neighbour on the same network**, by name:
   `docker run --rm --network myapp_default alpine:3.22 wget -qO- http://api:3000`. Works in 1 but not
   here? The app listens on `127.0.0.1` instead of `0.0.0.0`, or the containers do not share a network.
3. **From the host**, through the published port. Works in 2 but not here? Check `docker port api`: is it
   published, with the correct container port?
4. **From another machine.** Works in 3 but not here? Published on `127.0.0.1`, or a firewall.

The error message carries information too:

| Message | Meaning |
| --- | --- |
| `Connection refused` | Machine reached, nobody listens on that address and port |
| `Empty reply from server`, `Connection reset` | Docker's port forwarding accepted, the app behind it did not |
| Timeout | Packets disappear: firewall, wrong network, wrong IP |
| `Could not resolve host`, `ENOTFOUND` | DNS: wrong name, or not on the same user-defined network |

## Step 7: the host

If several containers behave strangely at once, stop debugging containers.

```bash
docker events --since 30m --until 0s
docker system df
df -h                             # Linux server
journalctl -u docker --since -30m # daemon log on systemd hosts
```

A full disk produces wonderfully misleading errors: databases that refuse to start, builds that fail at
random steps, health checks that time out.

## Crash loops

With a restart policy, a broken container flickers between `Restarting` and `Up` for a second, and `exec`
always comes too late. Take the pressure out first:

```bash
docker inspect --format '{{.RestartCount}} {{.State.ExitCode}}' api
docker logs --tail 40 api              # output of all attempts, oldest first
docker update --restart=no api         # end the loop, keep the evidence
docker compose run --rm --entrypoint sh api
```

Look at the time between start and exit. Dying immediately points to configuration: a missing variable, a
wrong path, a permission. Dying after a constant 30 seconds points to a timeout. Dying after hours points to
memory.

## Symptom table

| Symptom | Likely cause | Check |
| --- | --- | --- |
| Exits at once with 0 | Main process runs in the background | `docker inspect` → command |
| `Up`, but the port gives no answer | App bound to 127.0.0.1 | `netstat -tln` inside |
| `ECONNREFUSED 127.0.0.1:5432` | `localhost` used for another container | The connection string |
| 137, log ends abruptly | OOM kill | `OOMKilled` |
| `EACCES` or `permission denied` on a mount | Owner of the volume differs from `USER` | `id`, `ls -ld` |
| `Read-only file system` | `read_only: true` without a tmpfs | Which path is written? |
| `no such file or directory` for an existing script | CRLF line ending or missing interpreter | `od -c` on the first line |
| `exec format error` | Image for a different CPU architecture, or script without `#!` | `docker image inspect` → `Architecture` |
| Works after `up`, old code | Image not rebuilt, or volume hides files | `--build`, `.Mounts` |

## ▶ Walkthrough

<SequencePlayer
  title="Debugging a crash loop, question by question"
  :actors="[
    { id: 'you', label: 'You', icon: '🧑‍💻' },
    { id: 'docker', label: 'Docker', icon: '🐳' },
    { id: 'api', label: 'api', icon: '📦' },
    { id: 'side', label: 'New container', icon: '🔧' },
  ]"
  :steps="[
    { from: 'you', to: 'docker', label: 'docker ps -a', say: 'Question one: what is the state? You include stopped containers.' },
    { from: 'docker', to: 'you', label: 'Restarting (1)', kind: 'res', say: 'A crash loop. Exit code one is a generic application error, so the app did start and then gave up. Kills and missing binaries are ruled out.' },
    { from: 'you', to: 'docker', label: 'docker logs --tail 40', say: 'Question three: what did it say?' },
    { from: 'docker', to: 'you', label: 'EACCES: open /data/visits.log', kind: 'res', say: 'Permission denied on a file in a mount. Now you have a suspect: ownership of the volume.' },
    { from: 'you', to: 'docker', label: 'docker update --restart=no', say: 'You stop the loop so that nothing changes while you look.' },
    { from: 'docker', to: 'api', label: 'stays stopped', kind: 'event', say: 'The container stays down. Its logs and its state are preserved.' },
    { from: 'you', to: 'side', label: 'compose run --entrypoint sh', say: 'You start a new container with the same image, user, volume and environment, but with a shell instead of the app.' },
    { from: 'side', to: 'you', label: 'uid=1000, /data owned by root', kind: 'res', say: 'The id command says user 1000. A listing says that the directory belongs to root and that others may not write. That is the proof.' },
    { label: 'Cause proven, change one thing', over: ['you', 'side'], say: 'The image has to create the directory with the right owner. You change exactly that, rebuild and verify with the same questions.' },
  ]"
/>

## Common pitfalls

::: warning Deleting the evidence
`docker compose down` removes the container together with its logs and its state. Save them first, or at
least run `docker logs` and `docker inspect` before you clean up. In production, restart services only
after you captured both.
:::

::: warning Fixing it inside the container
Installing a package or editing a file through `docker exec` can confirm a theory. It is not a fix: the
change disappears with the container. Put the change into the Dockerfile or the Compose file.
:::

::: warning Rebuilding with --no-cache as a reflex
It costs minutes and hides the cause. If a cached layer is really the problem, find out which one and why
its inputs did not change.
:::

::: warning Testing from the wrong place
A successful `curl localhost:3000` *inside* the container says nothing about reachability from outside.
Always note where a test was run.
:::

## Quiz

<Quiz :questions="[
  { q: 'A container shows <code>Exited (127)</code>. What do you check first?', options: ['Memory limits', 'Whether the command exists in the image and is spelled correctly', 'The owner of the volumes', 'The published ports'], answer: 1, explain: '127 means that the command was not found. Look at the entrypoint and command with docker inspect, then check the image.' },
  { q: 'The image has no shell. How do you see the processes and listening ports of a running container on a Linux server?', options: ['Rebuild it on a bigger base image', 'It is impossible without a restart', 'Copy a shell into it with <code>docker cp</code>', 'Start a sidecar that joins its PID and network namespaces'], answer: 3, explain: 'A second container started with --pid=container:NAME and --network container:NAME brings its own tools and leaves the target untouched.' },
  { q: 'A request works inside the container but not from a neighbour on the same network. What is the most likely cause?', options: ['The app listens on 127.0.0.1 only', 'The port is not published', 'The host firewall blocks it', 'The image has the wrong architecture'], answer: 0, explain: 'Containers on the same network do not need published ports, but the app must listen on all interfaces, not only on loopback.' },
  { q: 'What is the advantage of <code>docker compose run --entrypoint sh api</code> over <code>docker run</code> with the same image?', options: ['It is faster', 'It changes the crashed container', 'It keeps the environment, volumes and networks of the service', 'It publishes all ports'], answer: 2, explain: 'Many faults are in the configuration rather than in the image. compose run reproduces that configuration. It does not publish the ports of the service unless you ask for it.' },
  { q: 'Five unrelated containers become unstable within a minute. Where do you look?', options: ['In the logs of the oldest container', 'In the Dockerfile of each service', 'At the host: disk, memory and daemon', 'At the registry'], answer: 2, explain: 'A shared symptom suggests a shared cause. A full disk or memory pressure on the host is far more likely than five simultaneous bugs.' },
]" />

## Key takeaways

- Ask in order: **state, exit code, logs, inspect, inside, network, host**. Stop when you have evidence.
- Exit codes are the cheapest clue: 0 nothing left to do, 126/127 command problem, 137 killed.
- For a dead container, start a new one with the same configuration and `--entrypoint sh`.
- For a container without a shell, use `docker debug` or a sidecar that shares its namespaces.
- Test the network one hop at a time and note where each test ran.
- Capture logs and state before removing anything, and change one thing at a time.
