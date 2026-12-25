# cgroups: what a process can use

> After this lesson you can translate Docker's resource flags into kernel files, recognise CPU throttling and
> OOM kills from their counters, and check that your runtime knows its limits.

## Why it matters

An API runs with `--cpus 0.5`. Monitoring shows 50 % CPU, which looks comfortable, yet every few requests one
takes 80 ms longer than the rest. Another service, limited to 512 MB, disappears once a day with exit code 137
and no error in its logs.

Neither application has a bug you could find by reading its code. The first is paused by the kernel many times
per second. The second is killed by the kernel in the middle of an instruction. Both facts are written down in
plain text files, if you know where to look.

## Limits are files

Namespaces decide what a process sees. **Control groups** (cgroups) decide what it may use, and they count what
it did use. A cgroup is a directory below `/sys/fs/cgroup`. You create one with `mkdir`, set a limit by writing
to a file, and add a process by writing its PID to `cgroup.procs`. Children of that process are born in the
same group.

Modern distributions and Docker Desktop use version 2 of the interface, with one tree for all resources:

```text
/sys/fs/cgroup
├── system.slice/…             services of the host
└── docker/
    ├── 3f2a…/                 one directory per container
    │   ├── cgroup.procs       the processes in it
    │   ├── memory.max         a limit
    │   ├── memory.current     a counter
    │   └── cpu.stat
    └── 9bc1…/
```

The exact path depends on the cgroup driver: with systemd it is `system.slice/docker-<id>.scope`. Limits are
hierarchical, so a child can never use more than its parent allows.

In a container, a cgroup namespace makes its own directory look like the root. You can read your own limits
from the inside:

```bash
docker run --rm --memory 256m --cpus 0.5 --pids-limit 100 alpine:3.22 sh -c "cd /sys/fs/cgroup && head memory.max cpu.max pids.max"
```

```text
==> memory.max <==
268435456

==> cpu.max <==
50000 100000

==> pids.max <==
100
```

::: tip 🌉 Bridge
Think of an API plan with quotas. The request limit is `cpu.max`: beyond it you wait for the next window. The
storage limit is `memory.max`: you cannot "wait" for storage, so going beyond it is a hard failure. The usage
page is `cpu.stat` and `memory.current`.
:::

## From flag to file

| `docker run` | Compose | cgroup v2 file | At the limit |
| --- | --- | --- | --- |
| `--memory 256m` | `mem_limit` | `memory.max` | Reclaim, then OOM kill |
| `--memory-swap 256m` | `memswap_limit` | `memory.swap.max` (the difference) | No swap when equal to `--memory` |
| `--memory-reservation 128m` | `mem_reservation` | `memory.low` | Protected when the host is short of memory |
| `--cpus 0.5` | `cpus` | `cpu.max` = `50000 100000` | Throttled until the next period |
| `--cpu-shares 512` | `cpu_shares` | `cpu.weight` (converted) | Nothing: only a share under contention |
| `--cpuset-cpus 0,1` | `cpuset` | `cpuset.cpus` | Runs on these cores only |
| `--pids-limit 100` | `pids_limit` | `pids.max` | `fork` fails |
| `--device-write-bps` | `blkio_config` | `io.max` | Writes are slowed down |

Without flags, all of these are `max`: **a container is unlimited by default** and may use the whole machine.

Two details surprise people. First, `--memory 256m` alone also permits 256 MB of swap if the host has any, so a
leaking app becomes slow before it dies. Set `--memory-swap` to the same value for a clean limit. Second, v2 has
a file `memory.high`, a softer limit that slows a process down and reclaims its memory instead of killing it.
Docker has no flag for it, but you will meet it in systemd and Kubernetes discussions.

### The rule of leaves

Controllers such as `memory` are handed down through `cgroup.subtree_control`. A cgroup that hands resource
controllers to its children may not contain processes itself (only the real root is exempt). This is the
**no internal processes** rule. You will run into it in the lab as `Resource busy`, and it explains why
Docker-in-Docker images begin by moving all processes to a child group called `init`.

## CPU: throttled, not slowed

`--cpus 0.5` does not give you a CPU that is half as fast. It gives you a **quota**: 50 ms of CPU time in every
100 ms period. If your process burns its 50 ms at full speed, it is stopped for the rest of the period, every
thread of it.

```text
period      0 ms                 100 ms                200 ms
            ├────────────────────┼─────────────────────┤
one thread  ██████████░░░░░░░░░░ ██████████░░░░░░░░░░    runs 50 ms, waits 50 ms
4 threads   ███░░░░░░░░░░░░░░░░░ ███░░░░░░░░░░░░░░░░░    quota gone after 12.5 ms
```

A request that needs 60 ms of CPU now takes over 100 ms. More threads make it worse, because they spend the
shared quota faster. The proof is in `cpu.stat`:

```bash
docker run --rm --cpus 0.5 alpine:3.22 sh -c "timeout 5 sh -c 'while :; do :; done'; cat /sys/fs/cgroup/cpu.stat"
```

```text
usage_usec 2579074
nr_periods 52
nr_throttled 50
throttled_usec 2492980
```

(Some lines omitted.) In 5 seconds the loop got 2.5 seconds of CPU and was stopped in 50 of 52 periods. If
`nr_throttled` grows while an app is slow, raise the quota or reduce its threads. A graph of average CPU use
will never show it.

`--cpu-shares` is different: a relative weight that matters only when containers compete. An idle machine gives
everything to whoever asks. Shares are often the better choice for batch work next to a web server.

## Memory: the OOM killer

Memory cannot be handed out later, so it works differently. When the group reaches `memory.max`:

1. The kernel **reclaims**: it drops cached file pages and swaps, if swap is allowed.
2. If that does not free enough, the **OOM killer** picks a process in the group, usually the largest, and
   sends SIGKILL. Nothing can catch it, so the app writes no last log line.
3. If the victim was PID 1, the container exits with code 137 (128 + 9).

```bash
docker run --name dc09-oom --memory 32m --memory-swap 32m alpine:3.22 tail /dev/zero
docker inspect dc09-oom --format '{{.State.OOMKilled}} {{.State.ExitCode}}'
docker rm dc09-oom
```

```text
true 137
```

`tail /dev/zero` keeps an endless line in memory, a handy test. If the killed process was not PID 1, for example
one worker of many, the container keeps running. Then only the counter `oom_kill` in `memory.events` tells you.

`memory.current` includes the **page cache**, so a container that reads many files appears to sit near its
limit while it is perfectly healthy. `docker stats` subtracts the inactive part of the cache. What cannot be reclaimed is
`anon` in `memory.stat`: heaps and stacks.

## Processes and disk

`pids.max` counts processes *and threads*. At the limit, creating one more fails:

```text
sh: can't fork: Resource temporarily unavailable
```

It costs nothing and stops a fork bomb or a leak of child processes from taking the host down. A few hundred is
generous for most services, though a JVM with many threads may need more.

`io.max` limits bandwidth and operations per block device. It is harder to use: you need the device name, and
ordinary writes go to the page cache first. It is a tool for noisy databases, not a default.

## Does your runtime know?

`/proc/meminfo` and `/proc/cpuinfo` are not namespaced. A runtime that sizes itself from them believes it owns
the whole host, allocates accordingly and gets killed. Modern runtimes read the cgroup files:

| Runtime | Memory | CPU |
| --- | --- | --- |
| Node.js 20+ | Heap limit about half of the container limit, up to a cap | `os.availableParallelism()` honours the quota (Node 24), `os.cpus()` lists all host cores |
| Java 15+ (and updated 8, 11) | Heap 25 % of the limit; change with `-XX:MaxRAMPercentage` | `availableProcessors()` honours the quota |
| Go | No automatic limit; set `GOMEMLIMIT` | `GOMAXPROCS` honours the quota since Go 1.25 |
| Python | No limit of its own | `os.cpu_count()` returns the host's cores |

Do not trust the table, measure:

```bash
docker run --rm --memory 1g --cpus 2 node:24-alpine node -p "[v8.getHeapStatistics().heap_size_limit/1048576, os.totalmem()/1048576, os.cpus().length, os.availableParallelism()]"
```

On a machine with 22 cores and 16 GB, this reported a heap limit of about 560 MB, a total memory of about
15,700 MB, 22 CPUs and an available parallelism of 2. The two functions that ignore the limits are the ones many
libraries use to choose a worker count.

Two rules follow. Set the heap explicitly when you know the container size, for example
`NODE_OPTIONS=--max-old-space-size=384` in a 512 MB container. And leave a gap: buffers, stacks, JIT code and native
libraries live *outside* the heap but count towards `memory.max`.

A heap limit below the container limit has another benefit. The runtime fails with its own out-of-memory
error and a stack trace, instead of vanishing with 137.

Choosing good numbers from measurements is the subject of
[Resource limits & metrics](/modules/11-operations/02-limits-and-metrics).

## ▶ Walkthrough

<SequencePlayer
  title="A container meets its memory limit"
  :actors="[
    { id: 'docker', label: 'Docker', icon: '🐳' },
    { id: 'cgroup', label: 'cgroup files', icon: '📁' },
    { id: 'kernel', label: 'Linux kernel', icon: '🐧' },
    { id: 'app', label: 'app (PID 1)', icon: '📦' },
  ]"
  :steps="[
    { from: 'docker', to: 'cgroup', label: 'memory.max = 268435456', say: 'You ran a container with a memory limit of 256 megabytes. The runtime creates a cgroup directory and writes the limit in bytes.' },
    { from: 'docker', to: 'cgroup', label: 'write PID to cgroup.procs', say: 'The container process is placed in the group. Every child it starts will belong to the group too.' },
    { from: 'app', to: 'kernel', label: 'allocate and touch memory', say: 'The app grows. Each page it really uses is charged to the cgroup and counted in memory.current.' },
    { from: 'app', to: 'kernel', label: 'one page over the limit', say: 'Usage reaches memory.max. The kernel cannot postpone this, because the page is needed now.' },
    { from: 'kernel', to: 'cgroup', label: 'reclaim page cache', kind: 'self', say: 'First it tries the gentle way and drops cached file data that can be read from disk again.' },
    { from: 'kernel', to: 'app', label: 'SIGKILL', kind: 'error', say: 'Not enough was freed. The OOM killer ends the largest process in the group. No handler runs and no log line is written.' },
    { from: 'kernel', to: 'cgroup', label: 'oom_kill + 1', kind: 'event', say: 'The event is counted in memory.events, which is your evidence.' },
    { from: 'cgroup', to: 'docker', label: 'OOMKilled, exit 137', kind: 'res', say: 'Docker records OOMKilled true and exit code 137. The restart policy decides what happens next.' },
  ]"
/>

## Common pitfalls

::: warning Treating every 137 as out of memory
137 only means SIGKILL. `docker stop` ends with it too, when an app ignores SIGTERM for 10 seconds. Check
`OOMKilled` and `memory.events` before you raise a limit.
:::

::: warning Setting the heap equal to the container limit
A 512 MB heap in a 512 MB container is an OOM kill with a delay. Keep a quarter or more for memory outside the
heap, then measure.
:::

::: warning Reading throttling as "needs more replicas"
If average CPU is low but latency is spiky, look at `nr_throttled`. A larger quota or fewer threads often
fixes what more replicas only hide.
:::

::: warning Using free or top in a container
They read `/proc/meminfo`, so they show the host. Use `docker stats` from outside, or `memory.current` and
`memory.max` from inside.
:::

## Quiz

<Quiz :questions="[
  { q: 'What does <code>--cpus 0.5</code> do to a busy single-threaded process?', options: ['It runs for 50 ms in each 100 ms period, then waits', 'It runs at half the clock speed all the time', 'It is moved to a slower CPU core', 'Nothing, unless other containers need the CPU'], answer: 0, explain: 'It is a quota in <code>cpu.max</code>. The last option describes <code>--cpu-shares</code>.' },
  { q: 'Average CPU is 40 percent, but latency is spiky. Which counter do you check first?', options: ['<code>memory.current</code>', '<code>pids.current</code>', '<code>nr_throttled</code> in <code>cpu.stat</code>', '<code>oom_kill</code> in <code>memory.events</code>'], answer: 2, explain: 'Short bursts can use up the quota in a period even when the average is low. <code>nr_throttled</code> counts the periods in which that happened.' },
  { q: 'A worker process was OOM killed, but the container still runs. How can that be?', options: ['The OOM killer only sends a warning first', 'The victim was not PID 1', 'Docker restarted the container too fast to notice', 'The memory limit is not a hard limit'], answer: 1, explain: 'The container ends when PID 1 ends. If a child was the victim, only <code>memory.events</code> shows it.' },
  { q: 'Why does <code>free</code> in a container show 16 GB when the limit is 256 MB?', options: ['The limit has not been applied yet', 'free includes swap in its total', 'The image was built on a larger machine', 'It reads <code>/proc/meminfo</code>, which describes the host'], answer: 3, explain: 'This file is not namespaced. The limit is in <code>/sys/fs/cgroup/memory.max</code>.' },
  { q: 'What does <code>--memory 256m</code> without <code>--memory-swap</code> allow on a host with swap?', options: ['256 MB of memory and no swap', '256 MB of memory and swap together', '256 MB of memory plus 256 MB of swap', '256 MB of memory plus unlimited swap'], answer: 2, explain: 'Docker allows the same amount again as swap. Set <code>--memory-swap</code> to the same value to switch swap off.' },
]" />

## Key takeaways

- A cgroup is a directory in `/sys/fs/cgroup`. Limits and counters are plain files.
- Containers are unlimited unless you set limits.
- CPU limits **throttle**: the process waits for the next period. Look at `nr_throttled`.
- Memory limits **kill**: reclaim first, then SIGKILL and exit code 137. Look at `OOMKilled` and `oom_kill`.
- `/proc/meminfo` shows the host. Check that your runtime reads the cgroup, and set the heap below the limit.
- `pids.max` is a cheap protection that belongs on every service.
