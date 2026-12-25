# PID 1, signals & health checks

> After this lesson you can explain why some containers take ten seconds to stop, make yours shut down without
> dropping a request, and give Docker a health check that reports the truth.

## Why it matters

You run `docker stop api` and wait. Ten seconds later the prompt comes back. It is easy to shrug it off, but those ten
seconds are a symptom: your app never heard the request to stop, and Docker finally pulled the plug. Everything in
progress was cut off: half-finished uploads, open database transactions, the response a customer was waiting for.

Now multiply that by every deploy, every restart and every scale-down. Stopping is not an exceptional event for a
container; it is routine. The opposite moment has the same problem: a container counts as "running" the instant its
process starts, even if the app needs another eight seconds before it can answer. This lesson fixes both ends.

## What docker stop does

`docker stop` sends **SIGTERM** to the container's main process, waits for up to 10 seconds, and then sends **SIGKILL**.
A signal is a small message from the kernel to a process. SIGTERM means "please finish up", and a program can handle
it. SIGKILL cannot be handled: the process is simply gone.

The exit code tells you which one ended it:

| Exit code | Meaning |
| --- | --- |
| 0 | The app handled the signal and exited by itself |
| 143 | 128 + 15: ended by SIGTERM without handling it |
| 137 | 128 + 9: killed by SIGKILL, after the timeout or by the out-of-memory killer |

```bash
docker inspect -f "{{.State.ExitCode}}" api
```

## PID 1 is special

Inside a container your main process has process ID 1. On a full Linux system that is the *init* process, and the
kernel gives it two special properties.

**Rule 1: signals without a handler are ignored.** For any other process, SIGTERM without a handler means
termination. For PID 1 the kernel skips that default. If your app does not install a SIGTERM handler, nothing happens
at all, and Docker waits until the timeout. You can see it with a script that does nothing but wait:

```bash
docker run -d --name dc06-nh node:24-alpine node -e "setInterval(() => {}, 1000)"
docker stop dc06-nh       # about 10 seconds
docker inspect -f "{{.State.ExitCode}}" dc06-nh
docker rm dc06-nh
```

```text
137
```

**Rule 2: PID 1 inherits orphans.** When a process dies, its parent must collect its exit status. Until that
happens, the dead process stays in the process table as a **zombie**. If the parent is already gone, the orphan is
handed to PID 1, which is expected to do the collecting (called *reaping*). Your web server was not written for that
job. A few zombies are harmless, but an app that keeps launching helpers such as `ffmpeg` or a headless browser can
collect thousands and run out of process IDs.

::: tip 🌉 Bridge
Think of `docker stop` as a "please save your work, we are closing" announcement. If the person at the front desk
(PID 1) hears it and does not pass it on, everyone in the back office keeps working until the lights go out.
:::

## Who is PID 1 in your container?

That depends on how you write `CMD`. The **exec form** is a JSON array. Docker starts the program directly:

```dockerfile
CMD ["node", "dist/server.js"]
```

The **shell form** is plain text. Docker wraps it as `/bin/sh -c "node dist/server.js"`, so a shell is started first.
A shell does not pass SIGTERM on to its children. That makes the shell PID 1, and your app a child that never hears a
thing.

You may read elsewhere that the shell form *sometimes* works. That is true, and it is worse than failing every time.
Some shells replace themselves with the last command instead of staying around as its parent. Alpine's BusyBox shell does:

```bash
docker run --rm alpine:3.22 sh -c "ps"
```

```text
PID   USER     TIME  COMMAND
    1 root      0:00 ps
```

`ps` is PID 1 here and the shell is gone. In the Debian bookworm image `node:24-slim` the shell stays. So the same Dockerfile
line can stop gracefully on one base image and hang on another. Use the exec form and the question disappears.

### npm as PID 1

`CMD ["npm", "start"]` is exec form, but it still puts two extra processes in front of your app: `npm`, and the shell
that npm uses to run the script. Current npm versions do pass SIGTERM to their direct child. What happens next depends
on that shell again. In a test with the lab's app:

| Base | What `docker stop` did with `npm start` |
| --- | --- |
| `node:24-alpine` | The shell had replaced itself with Node. The app drained, exit code 0 |
| `node:24-slim` | The shell received the signal and died. The app's handler **never ran**, npm reported `signal SIGTERM`, exit code 1 |

The second case stops quickly, so nobody notices the lost requests. Start the runtime directly: `node`, `python`,
`java`. It also saves the memory of an extra Node process.

### Start scripts need exec

Sometimes you do need a script, for example to compute a setting. A script that ends like this has the same problem:

```sh
#!/bin/sh
echo "starting"
node dist/server.js
```

The shell reads the script line by line and waits for `node` to finish. One word repairs it:

```sh
#!/bin/sh
set -e
echo "starting"
exec node dist/server.js
```

`exec` replaces the shell with the program. No new process, same PID 1. When the image has an entrypoint script, end
it with `exec "$@"`, which runs whatever `CMD` contains.

### When to add an init process

`docker run --init`, or `init: true` in Compose, puts a tiny program called **tini** in as PID 1. It forwards signals
to its child and reaps zombies.

- Your app starts child processes: use it.
- You cannot change an app that has no SIGTERM handler: use it. The app is no longer PID 1, so the default behaviour
  works again and it ends at once with code 143.
- Your app handles SIGTERM and starts no children: you do not need it, but it does no harm.

An init process is **not** a cure for a shell in the middle. Tini forwards the signal to its direct child only. With
the naive script above, `--init` makes `docker stop` fast, because the shell dies immediately. The app still gets no
chance to drain. Fast and graceful are different things.

## Draining: what graceful means

Receiving the signal is half the work. The other half is a handler that does the following, in order:

1. Report "not ready", so that no new traffic is sent here.
2. Stop accepting new connections.
3. Finish the requests in progress.
4. Close database pools and flush logs.
5. Exit with code 0, before Docker's timeout.

```js
let shuttingDown = false

function shutdown() {
  if (shuttingDown) return
  shuttingDown = true                       // readiness endpoint now returns 503

  server.close(async () => {                // runs when all requests are finished
    await pool.end()
    process.exit(0)
  })
  server.closeIdleConnections()             // keep-alive sockets without a request

  setTimeout(() => process.exit(1), 8000).unref()   // leave before SIGKILL
}

process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
```

The last timer matters. If one request hangs, you want to exit in a controlled way after 8 seconds instead of being
killed after 10. `unref()` tells Node not to stay alive only for this timer. SIGINT is what Ctrl+C sends, so the same
code runs in development.

Behind a load balancer there is one more subtlety. The balancer needs a moment to notice that you are not ready. If you
close the port at once, requests that are already on their way get refused. Waiting a few seconds between steps 1
and 2 solves this, and it pays off mainly with an orchestrator.

### Adjusting the time limit and the signal

If requests can legitimately take 30 seconds, raise the limit: `docker stop -t 40 api`, `docker run --stop-timeout 40`,
or `stop_grace_period: 40s` in Compose. Keep your internal deadline a little below it.

Some programs expect another signal. For nginx, SIGTERM means a fast shutdown and SIGQUIT a graceful one, which is why
the official nginx image contains:

```dockerfile
STOPSIGNAL SIGQUIT
```

With `STOPSIGNAL` in the image, `docker stop` sends the right signal and nobody has to remember it.

## Health checks

A `HEALTHCHECK` is a command that Docker runs *inside* the container at an interval. Exit code 0 means healthy and 1
means unhealthy.

```dockerfile
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --start-interval=1s --retries=3 \
  CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:3000/readyz"]
```

| Option | Default | Meaning |
| --- | --- | --- |
| `--interval` | 30s | Time between checks |
| `--timeout` | 30s | A check that takes longer counts as failed |
| `--retries` | 3 | Consecutive failures before the status becomes `unhealthy` |
| `--start-period` | 0s | Grace time at startup: failures do not count yet |
| `--start-interval` | 5s | Interval during the grace time (Engine 25 and later) |

The start period solves the slow start. The container becomes healthy as soon as one check succeeds, so a generous
value costs nothing. A short start interval means that Compose services waiting for `service_healthy` do not wait
longer than necessary.

```text
NAMES       STATUS
dc06-prod   Up 3 seconds (healthy)
```

### Without curl

Many examples use `curl`, which slim and Alpine images do not contain. Installing it adds size and gives an attacker a
download tool. Use what is there already:

| Image | Check |
| --- | --- |
| Alpine-based | BusyBox `wget -q -O /dev/null URL` |
| Node | `node -e "fetch('http://127.0.0.1:3000/readyz').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"` |
| Python | `python -c "import urllib.request as u; u.urlopen('http://127.0.0.1:8000/readyz', timeout=2)"` |
| Distroless Node | The same Node snippet in exec form, with the path `/nodejs/bin/node` |
| `scratch`, Go | A subcommand of your own binary: `CMD ["/app", "healthcheck"]` |
| Postgres, Redis | `pg_isready`, `redis-cli ping` |

Use `127.0.0.1` rather than `localhost`. In many images `localhost` can also resolve to the IPv6 address `::1`, where
your app may not be listening. And remember that a runtime check starts a new process each time. Starting Node every
second costs noticeable CPU; `wget` costs almost nothing.

### What Docker does with the result

Less than most people think. Docker shows the status and emits an event. Plain Docker **does not restart** an unhealthy
container; restart policies react only to a process that *exits*. The status is used by Compose (`depends_on` with
`condition: service_healthy`, and `up --wait`), by Swarm, and by proxies such as Traefik. Kubernetes ignores
`HEALTHCHECK` and has its own probes, covered in
[module 12](/modules/12-orchestration/03-rollouts-and-probes).

### Liveness and readiness are different questions

- **Liveness**: is this process beyond help, so that only a restart can fix it? Check as little as possible.
- **Readiness**: should this instance get traffic right now? It may consider startup, draining and essential dependencies.

Mixing them up causes outages. Suppose your liveness check queries the database and the database is slow for a minute.
Every instance fails its check and is restarted, all at once, and the returning instances hit the struggling
database with a burst of new connections. A restart was never going to repair the database.

So expose two endpoints: `/livez` returns 200 if the process can answer at all, and `/readyz` returns 503 while
starting or draining. Docker has only one health check, and its result is used to decide when to route traffic or start
dependents, so point it at **readiness**.

## ▶ Walkthrough

<SequencePlayer
  title="docker stop: two ways it can go"
  :actors="[
    { id: 'docker', label: 'Docker', icon: '🐳' },
    { id: 'sh', label: 'PID 1: sh', icon: '🐚' },
    { id: 'app', label: 'Node app', icon: '🟢' },
    { id: 'user', label: 'Client', icon: '🧑' },
  ]"
  :steps="[
    { from: 'user', to: 'app', label: 'GET /slow', say: 'A client sends a request that takes a few seconds. While it is running, someone deploys a new version.' },
    { from: 'docker', to: 'sh', label: 'SIGTERM', say: 'First the naive image. PID 1 is a shell running the start script. Docker sends it SIGTERM.' },
    { from: 'sh', to: 'sh', label: 'no handler: ignored', kind: 'self', say: 'The shell has no handler, and the kernel does not apply the default action to PID 1. The app never hears anything.' },
    { from: 'docker', to: 'sh', label: '10 s later: SIGKILL', kind: 'error', say: 'After ten seconds Docker kills the container. The exit code is 137.' },
    { from: 'app', to: 'user', label: 'connection reset', kind: 'error', say: 'Any request that was still running is cut off. The user sees an error.' },
    { label: 'Now with exec: Node is PID 1', over: ['docker', 'user'], say: 'Now the fixed image. The command is in exec form, or the script ends with exec, so there is no shell in between.' },
    { from: 'docker', to: 'app', label: 'SIGTERM', say: 'The signal reaches the app directly, and the app has a handler.' },
    { from: 'app', to: 'app', label: 'not ready, close listener', kind: 'self', say: 'It reports not ready, stops accepting new connections and keeps working on the open request.' },
    { from: 'app', to: 'user', label: '200 OK', kind: 'res', say: 'The running request finishes normally.' },
    { from: 'app', to: 'docker', label: 'exit 0', kind: 'res', say: 'The app closes its database pool and exits with code zero, well before the deadline. Nobody noticed the deploy.' },
  ]"
/>

## Common pitfalls

::: warning Believing a fast stop is a graceful stop
With `--init`, or with `npm start` on Debian, the container may end within a second because the *shell* died. Your
handler still did not run. Check for your own log line, such as "SIGTERM received", and for exit code 0.
:::

::: warning Raising the timeout instead of fixing the signal
`stop_grace_period: 60s` on a container that ignores SIGTERM only means that you wait a minute before the same hard
kill. First make sure the signal arrives, then adjust the time.
:::

::: warning A health check that tests other systems
If `/readyz` calls three other services that also call each other, one slow service makes everything unhealthy. Check
only what this instance cannot work without, with short timeouts. Keep liveness free of dependencies.
:::

::: warning Shell features in an exec-form health check
`HEALTHCHECK CMD ["wget", "-q", "http://127.0.0.1:3000", "||", "exit", "1"]` passes `||` to wget as an argument. Operators
need the shell form: `HEALTHCHECK CMD wget -q -O /dev/null http://127.0.0.1:3000 || exit 1`. A shell is fine here, because
the check is short-lived and gets no signals.
:::

## Quiz

<Quiz :questions="[
  { q: 'A Node process without any SIGTERM handler runs as PID 1. What happens on <code>docker stop</code>?', options: ['It ends immediately with code 143', 'Node installs a handler by default and drains', 'Docker refuses to stop the container', 'Nothing until the timeout, then SIGKILL and code 137'], answer: 3, explain: 'The kernel does not apply default signal actions to PID 1. Without a handler, SIGTERM has no effect.' },
  { q: 'What does <code>exec</code> change in <code>exec node dist/server.js</code> at the end of a start script?', options: ['The program replaces the shell and keeps its PID', 'The program runs in the background', 'The program runs with root permissions', 'The shell forwards signals to the program'], answer: 0, explain: 'No shell remains, so the app is PID 1 and gets the signals directly.' },
  { q: 'You add <code>--init</code> to an image whose start script does not use <code>exec</code>. What do you get?', options: ['A graceful shutdown, because tini signals all processes', 'No change, the stop still takes 10 seconds', 'A fast stop, but the app handler does not run', 'An error, because two init processes conflict'], answer: 2, explain: 'Tini signals its direct child, the shell. The shell ends, the container ends, and the app is killed without draining.' },
  { q: 'Docker marks a container started with <code>--restart always</code> as <code>unhealthy</code>. What does plain Docker do next?', options: ['It restarts the container', 'It shows the status and leaves the container running', 'It stops the container after 10 seconds', 'It removes the published ports'], answer: 1, explain: 'Restart policies react to exits, not to health. Compose, Swarm and some proxies use the status.' },
  { q: 'Why should a liveness check not query the database?', options: ['Databases do not allow frequent connections', 'It would make the check too slow to be useful', 'A database problem would trigger restarts that cannot fix it', 'Health checks have no network access'], answer: 2, explain: 'Liveness means only a restart helps. Restarting every instance because the database is slow makes the outage worse.' },
]" />

## Key takeaways

- `docker stop` sends **SIGTERM**, waits **10 seconds**, then sends **SIGKILL**. Exit code 0 is graceful, 143 unhandled, 137 killed.
- PID 1 **ignores signals it has no handler for**, and it inherits orphaned processes.
- Use the **exec form** and start the runtime directly. End start scripts with **`exec`**.
- **Drain**: report not ready, stop accepting, finish requests, close resources, exit 0 before the deadline.
- `--init` reaps zombies and forwards signals to **one child**; it does not make an app graceful.
- Health checks need no `curl`, belong on `127.0.0.1`, and in Docker should answer the **readiness** question.
