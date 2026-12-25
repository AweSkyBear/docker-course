# Resource limits & metrics

> After this lesson you can set memory, CPU and process limits on purpose, tell a kernel OOM kill from a
> runtime that ran out of heap, and decide which numbers deserve an alert.

## Why it matters

Five services share a server. One of them has a slow memory leak. After nine days the host runs out of
memory, and the Linux kernel does what it must: it picks a process and kills it. It picks Postgres. The
leaking service keeps running, the database is down, and the incident report blames "Postgres instability".

By default a container has **no limits**. It can use every byte and every CPU cycle of the host, exactly
like any other process. Limits turn "one bad service takes down everything" into "one bad service gets
restarted". They need some thought though, because a limit you set carelessly is itself a cause of outages.

## Memory

```bash
docker run -d --name api --memory 256m --memory-swap 256m my-api
```

`--memory` (short: `-m`) is a hard limit for the container's cgroup. When the processes inside need more
and the kernel cannot reclaim anything, the **OOM killer** kills a process inside that container. Usually
that is your app, PID 1, and the container exits with code **137** (128 + 9, SIGKILL).

`--memory-swap` is the most misread flag in Docker. It is the **total** of memory and swap, not the swap:

| `--memory` | `--memory-swap` | Result, if the host has swap |
| --- | --- | --- |
| `256m` | not set | 256 MB memory **plus another 256 MB of swap** |
| `256m` | `256m` | 256 MB memory, no swap |
| `256m` | `1g` | 256 MB memory plus 768 MB swap |
| `256m` | `-1` | 256 MB memory, unlimited swap |

For servers, set both to the same value. A service that swaps does not fail. It becomes very slow, which is
harder to notice and harder to diagnose than a clean restart.

### Two different ways to run out of memory

**The kernel's view.** The container crosses its cgroup limit. The process gets SIGKILL: no handler, no
stack trace, no final log line. Docker records it:

```bash
docker inspect --format '{{.State.ExitCode}} oom={{.State.OOMKilled}}' api
```

```text
137 oom=true
```

**The runtime's view.** Node, the JVM and others manage a heap with its *own* maximum. When the heap is
full, the runtime itself gives up, loudly:

```text
FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory
```

`OOMKilled` is `false` here, and the exit code differs: 134 (128 + 6, SIGABRT) with an init process in
front of Node, and 139 in our test when Node itself was PID 1. A JVM throws
`java.lang.OutOfMemoryError` and may even keep running in a damaged state.

The difference matters, because the fixes differ. A kernel kill means the *container* was too small or the
process used too much memory outside the heap. A heap error means the *heap setting* was too small, or
there is a leak.

::: tip Exit code 137 is not always memory
Any SIGKILL gives 137, including `docker kill` and a `docker stop` whose grace period ran out. Only
`OOMKilled: true` tells you it was memory.
:::

### Make the runtime respect the limit

A container limit does not shrink your runtime's ambitions automatically. We measured the default heap
ceiling of Node 24 inside containers of different sizes:

| Container limit | V8 heap limit by default |
| --- | --- |
| 128 MB | 259 MB |
| 256 MB | 259 MB |
| 512 MB | 259 MB |
| 1 GB | 560 MB |

Look at the first two rows. V8 believes it may grow to 259 MB inside a container that dies at 128 MB. It
postpones garbage collection, because in its opinion there is plenty of room, and is killed by the kernel
before it ever tries hard to clean up. So in small containers, set the heap yourself:

```yaml
services:
  api:
    image: my-api
    mem_limit: 256m
    memswap_limit: 256m
    environment:
      NODE_OPTIONS: --max-old-space-size=180
```

Leave a gap of 25 to 40 percent between heap and limit. Buffers, thread stacks, native libraries and the
runtime itself live **outside** the heap. Recent Node versions also accept
`--max-old-space-size-percentage=60`, which follows the container limit.

The JVM reads the container limit too, but uses only 25% of it for the heap by default. In a container
that runs nothing else, that wastes most of your memory. Set it relative to the limit:
`JAVA_TOOL_OPTIONS=-XX:MaxRAMPercentage=70`.

## CPU

```bash
docker run -d --cpus 0.5 my-api
```

CPU is different from memory in one important way: running out does not kill anything. It **throttles**.
`--cpus 0.5` means 50 ms of CPU time in every period of 100 ms. If your process spends its 50 ms in the
first part of the period, it is frozen until the next one starts. You can read the counters inside the
container:

```bash
docker run --rm --cpus 0.5 alpine:3.22 sh -c 'timeout 5 sh -c "while :; do :; done"; grep -E "nr_|throttled" /sys/fs/cgroup/cpu.stat'
```

```text
nr_periods 52
nr_throttled 50
throttled_usec 2486146
```

In 50 of 52 periods the process was stopped, for about 2.5 of 5 seconds. For a batch job that is fine. For
a web server it shows up as a strange latency tail: the average looks good and the 99th percentile is
terrible, while CPU usage *seems* moderate.

Two things to know:

- The container still **sees** all CPUs of the host. In the same test, `nproc` printed 22 with
  `--cpus 0.5`. Software that starts one worker per visible core starts far too many. Newer runtimes
  consider the limit (`os.availableParallelism()` in Node 24 returned 1), others need an explicit setting,
  such as `GOMAXPROCS` for older Go versions or the worker count of your web server.
- `--cpu-shares` is a softer tool: a relative weight that matters only when the CPU is contended. Nothing
  is wasted when the neighbours are idle.

## Processes

`--pids-limit 200` caps the number of processes **and threads**. It is the cheapest protection against a
fork bomb or a thread leak. When the limit is reached, creating a process fails with an error such as
`can't fork: Resource temporarily unavailable`. Set it well above normal usage, which you can read in the
`PIDS` column of `docker stats`.

## The same in Compose

```yaml
services:
  api:
    image: my-api
    deploy:
      resources:
        limits:
          cpus: '1.0'
          memory: 256M
          pids: 200
        reservations:
          memory: 128M
```

`docker compose up` applies `deploy.resources.limits`; you do not need Swarm for that. The short service
keys `mem_limit`, `memswap_limit`, `cpus` and `pids_limit` do the same job. `memswap_limit` has no
counterpart under `deploy`, which is why the example further up uses the short form. Use one style per
service.

You can also change a running container without recreating it, which is handy during an incident:

```bash
docker update --memory 512m --memory-swap 512m api
```

Write the new value into `compose.yaml` afterwards, or the next `up` undoes it.

### How to choose numbers

1. Run without a tight limit under realistic load and observe with `docker stats`.
2. Memory limit: the peak you saw, plus 30 to 50 percent. Then set the heap to fit.
3. CPU: start without a limit, or with a generous one, on services that answer users. Limit batch jobs.
4. Check the sum. All memory limits together, plus about 1 GB for the system, should fit into the host.

## Looking at usage

```bash
docker stats --no-stream
```

```text
CONTAINER ID   NAME       CPU %     MEM USAGE / LIMIT   MEM %     NET I/O       BLOCK I/O     PIDS
af6dfbe90d22   web        0.00%     16.73MiB / 64MiB    26.14%    872B / 126B   0B / 12.3kB   23
```

`CPU %` is relative to one core, so 250% means two and a half cores. If `LIMIT` shows the total memory of
the machine, the container has no limit. Memory excludes the reclaimable file cache, so it can differ from
what other tools show.

`docker events` is the companion for "what happened". It streams every start, die, OOM and health change:

```bash
docker events --since 1h --until 0s --filter event=oom --filter event=die
```

The daemon keeps only a limited number of recent events in memory. For history you need a monitoring system.

## From looking to monitoring

`docker stats` shows now. The usual open-source setup for history looks like this:

```text
cAdvisor ──────┐
node-exporter ─┼──▶ Prometheus ──▶ Alertmanager ──▶ you
your app ──────┘         └───────▶ Grafana (dashboards)
```

- **cAdvisor** exposes CPU, memory, network and throttling per container (`ghcr.io/google/cadvisor`).
- **node-exporter** exposes the host: disk, memory, load.
- Your **app** exposes what only it knows: request rate, errors, latency, queue length.
- **Prometheus** scrapes them all every few seconds, stores time series and evaluates alert rules.

cAdvisor needs far-reaching read access to the host, so never publish its port. The Docker daemon can
export metrics itself (`metrics-addr` in `daemon.json`), but those describe the daemon, not your containers.

### What deserves an alert

Alert on what users feel and on what will become an outage soon. Put everything else on a dashboard.

| Alert | Rule of thumb |
| --- | --- |
| Error rate or latency of the service | Outside the target for 5 minutes |
| Container restarts | More than 3 in 15 minutes |
| OOM kill | Every one: the limit or the code is wrong |
| Memory close to the limit | Over 90% for 10 minutes |
| CPU throttling | Over 25% of periods, on services that answer users |
| **Host disk** | Over 80%, or full within 48 hours at the current rate |
| Unhealthy container | For more than a few minutes |

Do not alert on "CPU is at 90%". A busy CPU with good latency is money well spent.

::: tip 🌉 Bridge
Limits are like timeouts on HTTP calls. Without them, one slow dependency can hang the entire system. With
a careless value, you break healthy requests. With a measured value, failures stay small and visible.
:::

## ▶ Walkthrough

<SequencePlayer
  title="A memory leak meets a limit"
  :actors="[
    { id: 'app', label: 'Node app', icon: '📦' },
    { id: 'kernel', label: 'Linux kernel', icon: '🐧' },
    { id: 'daemon', label: 'dockerd', icon: '🐳' },
    { id: 'mon', label: 'Monitoring', icon: '📈' },
  ]"
  :steps="[
    { label: 'limit 256 MB, restart: always', over: ['app', 'daemon'], say: 'The container runs with a memory limit of 256 megabytes and a restart policy. The app leaks a little memory with every request.' },
    { from: 'app', to: 'kernel', label: 'allocate more memory', say: 'Memory usage climbs. The kernel charges every page to the cgroup of the container.' },
    { from: 'kernel', to: 'mon', label: 'usage 92% of limit', kind: 'event', say: 'Monitoring reads the cgroup counters and warns while there is still time to act.' },
    { from: 'kernel', to: 'kernel', label: 'limit hit, reclaim fails', kind: 'self', say: 'At the limit, the kernel first drops file cache that belongs to the container. Eventually there is nothing left to reclaim.' },
    { from: 'kernel', to: 'app', label: 'SIGKILL', kind: 'error', say: 'The OOM killer ends the process. There is no handler, no stack trace and no last log line.' },
    { from: 'kernel', to: 'daemon', label: 'oom, exit 137', kind: 'event', say: 'Docker records exit code 137 and sets OOMKilled to true.' },
    { from: 'daemon', to: 'app', label: 'restart', say: 'The restart policy starts the container again. The neighbours on the host never noticed anything.' },
    { from: 'daemon', to: 'mon', label: 'restart count +1', kind: 'event', say: 'The second alert fires: an OOM kill happened. Now somebody can look for the leak during working hours.' },
  ]"
/>

## Common pitfalls

::: warning Setting only --memory on a host with swap
The container silently gets the same amount again as swap. Instead of a clean restart you get a service
that is a hundred times slower. Set `--memory-swap` to the same value.
:::

::: warning Heap equal to the container limit
`--max-old-space-size=256` in a 256 MB container guarantees a kernel kill, because the process needs memory
outside the heap as well. Keep a gap.
:::

::: warning Raising the limit whenever 137 appears
That is right if the app needs the memory, and merely postpones the problem if it leaks. Look at the curve
first: a plateau means the limit was too small, a straight line upwards means a leak.
:::

::: warning Trusting free, top or nproc inside a container
They show the host's memory and CPUs, not the limits. Read `/sys/fs/cgroup/memory.max` and
`/sys/fs/cgroup/cpu.max`, or use `docker stats`.
:::

## Quiz

<Quiz :questions="[
  { q: 'A container runs with <code>--memory 300m</code> and no other memory flag, on a host with swap. How much can it use?', options: ['300 MB in total', '300 MB of memory plus 300 MB of swap', '300 MB of memory plus unlimited swap', '150 MB of memory plus 150 MB of swap'], answer: 1, explain: 'If --memory-swap is not set, the container may use as much swap again as its memory limit. Set both to the same value to prevent swapping.' },
  { q: 'The log ends with <code>JavaScript heap out of memory</code> and <code>OOMKilled</code> is false. What happened?', options: ['The kernel killed the container', 'The host ran out of memory', 'A PID limit was reached', 'V8 hit its own heap limit and aborted'], answer: 3, explain: 'The runtime gave up by itself, so there is an error message. A kernel OOM kill leaves no message and sets OOMKilled to true.' },
  { q: 'An API with <code>--cpus 0.5</code> has a good average latency and a terrible 99th percentile. What do you check first?', options: ['Throttling counters in <code>cpu.stat</code>', 'The size of the image', 'The restart policy', 'The number of layers'], answer: 0, explain: 'When the quota of a period is used up, all threads are paused until the next period. That appears as latency spikes, not as high CPU usage.' },
  { q: 'Why can Node be OOM killed in a 128 MB container although little memory is truly needed?', options: ['Node ignores SIGKILL', 'Alpine images need 100 MB', 'The default heap ceiling is above the container limit, so V8 cleans up too late', 'Limits below 256 MB are not supported'], answer: 2, explain: 'In our measurement the default heap ceiling was 259 MB. Set --max-old-space-size to a value clearly below the container limit.' },
  { q: 'Which of these is the best candidate for an alert in the middle of the night?', options: ['CPU usage above 90%', 'Image older than 30 days', 'A container was started', 'Host disk will be full in a few hours'], answer: 3, explain: 'A full disk stops every service on the host and can be predicted. High CPU usage with good latency is not a problem.' },
]" />

## Key takeaways

- Containers have **no limits by default**. One leak can take down the whole host.
- Memory limits **kill** (137, `OOMKilled: true`), CPU limits **throttle**, PID limits make forks **fail**.
- `--memory-swap` is the **sum** of memory and swap. Set it equal to `--memory` on servers.
- Size the runtime's heap **below** the container limit. Defaults do not fit small containers.
- `docker stats` and `docker events` answer "now". Prometheus and Grafana answer "since when".
- Alert on symptoms users feel, on OOM kills, on restart loops and on the disk.
