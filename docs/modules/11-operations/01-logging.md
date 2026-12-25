# Logs & logging drivers

> After this lesson you can explain what happens to a line your app prints, keep logs from filling the
> disk, choose a logging driver, and write logs that are still useful when ten containers print at once.

## Why it matters

It is Monday and the server refuses everything. Postgres cannot write, deployments fail, even `docker ps`
is slow. `df -h` says the disk is 100% full. The culprit is one file of 61 GB inside
`/var/lib/docker/containers`: the log of a chatty service that has been running happily since spring.

Nobody configured anything wrong. Nobody configured anything at all, and Docker's default logging driver
keeps every line for as long as the container exists. A few lines of configuration on day one prevent
this. While you are at it, you can also make logs searchable and make sure that logging never slows down
your app.

## The contract: write to stdout and stderr

A containerized app does not manage log files. It writes to **standard output** and **standard error**,
and the platform takes care of the rest: capturing, storing, rotating, shipping.

Docker connects both streams of PID 1 to pipes and reads them. That has three consequences:

- `docker logs` shows what the main process and the children that inherited its streams wrote. Something
  written to `/var/log/app.log` inside the container never appears there.
- The app needs no log path, no rotation settings and no credentials for a log server.
- The same image works on a laptop, on a server and in Kubernetes, because they all read the same streams.

Some software insists on files. The official `nginx` image solves that with symbolic links:
`/var/log/nginx/access.log` points to `/dev/stdout` and `error.log` to `/dev/stderr`. You can use the same
trick in your own Dockerfile:

```dockerfile
RUN ln -sf /dev/stdout /var/log/legacy/app.log
```

::: tip 🌉 Bridge
You already know this contract from the terminal. `grep` does not ask where to save its results. It
prints, and *you* decide whether that goes to the screen, a file or another program. Containers apply the
same idea to servers.
:::

## Reading logs

```bash
docker logs --tail 50 -f api           # last 50 lines, then follow
docker logs --since 15m api            # a time window (also --until)
docker logs -t api                     # prefix every line with Docker's own timestamp
docker compose logs -f --tail 20 api worker
```

`docker logs` keeps the two streams apart, so errors can be isolated. In bash,
`docker logs api 2>&1 >/dev/null` prints stderr only. A plain `docker logs api | grep ERROR` can surprise
you, because the pipe carries stdout only: add `2>&1` before the pipe.

Logs belong to the container. `docker rm` deletes them, and so does a deployment that replaces the
container. If you need last week's logs, they must leave the machine.

## Logging drivers

The component that receives the lines is called a **logging driver**. The ones you will meet:

| Driver | Where lines go | Rotation | Choose it when |
| --- | --- | --- | --- |
| `json-file` (default) | A JSON file per container | **None by default** | A log collector reads the files; set limits yourself |
| `local` | A compact internal format per container | Yes: 5 files of 20 MB, compressed | A single host, nothing else reads the files |
| `journald` | The systemd journal of the host | Managed by journald | A Linux host you already run with `journalctl` |
| `fluentd`, `gelf`, `syslog` | A collector over the network | Collector's job | You already operate that collector |
| `awslogs`, `gcplogs`, `splunk` | A cloud service | Service's job | You run on that cloud |
| `none` | Nowhere | – | Output is worthless or huge |

For Grafana Loki there are two routes: the driver plugin published by Grafana, or an agent such as Grafana
Alloy that reads container logs from the outside. Prefer the agent. It keeps working while the daemon does
its own thing, and a plugin problem cannot prevent containers from starting.

### What `json-file` stores

Each line becomes one JSON object:

```json
{"log":"listening on port 3000\n","stream":"stdout","time":"2026-12-25T19:25:18.914403473Z"}
```

The option `max-size` defaults to unlimited. `max-file` defaults to 1 and does nothing unless `max-size`
is set. That is the 61 GB file from the introduction.

## Bounding log size

### For one service, in Compose

```yaml
services:
  api:
    image: ghcr.io/acme/api:1.4.2
    logging:
      driver: json-file
      options:
        max-size: '10m'
        max-file: '3'
```

This keeps at most about 30 MB for the container. The values are strings: quote them. If many services
share the settings, use a YAML anchor (`x-logging: &logging`) and `logging: *logging`.

### For the whole host

In `/etc/docker/daemon.json` on Linux, or *Settings → Docker Engine* in Docker Desktop:

```json
{
  "log-driver": "local",
  "log-opts": {
    "max-size": "20m",
    "max-file": "5"
  }
}
```

Restart the daemon to apply it. Now the part that catches almost everyone: **existing containers keep
their old settings**. The driver and its options are fixed when a container is *created*. Restarting the
container does not help. You must recreate it:

```bash
docker compose up -d --force-recreate
```

Verify instead of hoping:

```bash
docker inspect --format '{{.HostConfig.LogConfig.Type}} {{json .HostConfig.LogConfig.Config}}' api
```

```text
json-file {"max-file":"3","max-size":"10m"}
```

An empty `{}` next to `json-file` means unlimited. Next to `local` it means the driver's own sane defaults.

::: tip Which one should be the default?
On a host without a log collector, use `local`. It is smaller, faster and rotates on its own. Keep
`json-file` with `max-size` when an agent reads the files, because the files of the `local` driver are
private to the daemon and must not be read by other tools.
:::

## What happens when the driver is slow

By default delivery is **blocking**. The daemon reads your app's pipe and hands each message to the driver.
If a remote driver stalls, the pipe fills up, and the next `console.log` in your app waits. A log server
outage has just become an application outage.

**Non-blocking** mode puts a buffer in between:

```yaml
logging:
  driver: fluentd
  options:
    mode: non-blocking
    max-buffer-size: 4m
```

If the buffer (1 MB by default) is full, new messages are **dropped**. That is the trade: with `blocking`
you may lose availability, with `non-blocking` you may lose log lines.

| | `blocking` (default) | `non-blocking` |
| --- | --- | --- |
| Slow driver | The app waits on write | The app continues |
| Buffer full | Not applicable | Lines are lost |
| Good for | `local`, `json-file`: disk writes are fast | Any driver that crosses the network |

If you must not lose a record, such as an audit entry or a payment, do not treat it as a log line. Store
it in a database.

### Dual logging

With a remote driver, can you still run `docker logs`? Since Docker Engine 20.10, yes. When the selected
driver cannot be read back, Docker also keeps a small local cache with the `local` driver (5 files of
20 MB by default). You can tune it with `cache-max-size` and `cache-max-file`, or turn it off with
`cache-disabled: 'true'` if disk space is precious. It means that `docker logs` remains your first tool no
matter where logs are shipped.

## Structured logs

`User 4711 failed to log in after 3 attempts` is pleasant to read and painful to query. Print one JSON
object per line instead:

```js
console.log(JSON.stringify({
  time: new Date().toISOString(),
  level: 'warn',
  msg: 'login failed',
  userId: 4711,
  attempts: 3,
  requestId: req.headers['x-request-id'],
}))
```

Now "all warnings for this request, across six services" is a filter, not a regular expression. In
practice you use a library (pino, structlog, slog, Logback with a JSON encoder), and you switch to a
human-readable format for development only.

Four habits pay off:

- Include a **request or trace ID** and pass it on to the services you call.
- Log at `info` for events, not for every loop iteration. Make the level configurable through an
  environment variable.
- **Never log secrets**, tokens or whole request bodies. Logs are copied to more places than your database.
- Do not add colour codes in production. They end up as `\u001b[31m` in every search result.

### Multi-line messages

Docker has no concept of a multi-line message. A Java stack trace with 40 lines becomes 40 separate log
entries, mixed with lines from other requests. Collectors can glue them together with patterns, but that is
fragile. JSON solves it at the source: the whole stack trace is one string with `\n` inside, on one line.

One detail for very long lines: Docker splits messages larger than 16 KB into parts. If your JSON objects
regularly exceed that, you are logging payloads, and you should stop.

## ▶ Walkthrough

<SequencePlayer
  title="The life of a log line"
  :actors="[
    { id: 'app', label: 'App (PID 1)', icon: '📦' },
    { id: 'daemon', label: 'dockerd', icon: '🐳' },
    { id: 'driver', label: 'Log driver', icon: '🗄️' },
    { id: 'dev', label: 'You', icon: '🧑‍💻' },
  ]"
  :steps="[
    { from: 'app', to: 'daemon', label: 'write line to stdout', say: 'The app prints a line. Its standard output is not a terminal but a pipe that Docker set up when the container started.' },
    { from: 'daemon', to: 'driver', label: 'message + stream + time', say: 'Docker reads the line, adds a timestamp and the stream name, and passes it to the logging driver that was chosen when the container was created.' },
    { from: 'driver', to: 'driver', label: 'append, rotate at max-size', kind: 'self', say: 'A file based driver appends the line. If max-size is set and reached, it rotates the file and deletes the oldest one. Without max-size, json-file grows forever.' },
    { from: 'dev', to: 'daemon', label: 'docker logs --since 5m', say: 'You ask for the last five minutes.' },
    { from: 'daemon', to: 'driver', label: 'read back', say: 'The daemon asks the driver to read. Drivers for remote systems cannot do that, so Docker reads its local cache instead. This is dual logging.' },
    { from: 'daemon', to: 'dev', label: 'matching lines', kind: 'res', say: 'You see the lines, with stdout and stderr still separated.' },
    { from: 'daemon', to: 'driver', label: 'remote driver hangs', kind: 'error', say: 'Now imagine a network driver whose server is down. In blocking mode, delivery stops.' },
    { from: 'app', to: 'app', label: 'write() waits', kind: 'self', say: 'The pipe fills up and the next print statement in your app blocks. Requests hang although your code is fine.' },
    { label: 'non-blocking: buffer, then drop', over: ['app', 'driver'], say: 'In non-blocking mode a buffer absorbs the stall, and lines are dropped when it is full. You choose which of the two losses you prefer.' },
  ]"
/>

## Common pitfalls

::: warning Changing daemon.json and expecting running containers to follow
Log settings are part of the container's creation-time configuration. After changing the default, recreate
the containers and verify with `docker inspect`.
:::

::: warning Emptying or deleting the log file by hand
Deleting an open log file does not free the space, because the daemon still holds it open, and editing the
files of the `local` driver can break reading. Fix the configuration and recreate the container. In an
emergency on Linux, `truncate -s 0` on a `json-file` log frees space at once, at the price of the history.
:::

::: warning Logging to a file inside the container
The file lives in the writable layer. It is invisible to `docker logs`, not rotated by Docker, counted
against your disk, and gone after the next deployment. Write to stdout or link the file to `/dev/stdout`.
:::

::: warning Empty logs from a program that clearly prints something
Many runtimes buffer stdout when it is not a terminal. Python is the classic: set `PYTHONUNBUFFERED=1` or
run `python -u`. Otherwise the last lines before a crash, the ones you need, are lost with the buffer.
:::

## Quiz

<Quiz :questions="[
  { q: 'You add <code>max-size</code> to <code>daemon.json</code> and restart the daemon. A container created last month still writes an unlimited log. Why?', options: ['The option exists only for the <code>local</code> driver', 'The daemon needs two restarts to apply it', 'Log settings are fixed when a container is created', 'The value has to be given in bytes'], answer: 2, explain: 'Defaults from daemon.json apply to new containers. Recreate the old one, for example with <code>docker compose up -d --force-recreate</code>.' },
  { q: 'Which driver rotates logs without any extra configuration?', options: ['<code>local</code>', '<code>json-file</code>', '<code>none</code>', 'All of them'], answer: 0, explain: 'The local driver keeps up to 5 compressed files of 20 MB each by default. json-file has no size limit unless you set max-size.' },
  { q: 'Your remote log server goes down and the API stops answering. What is the likely link?', options: ['Docker stops containers whose logs fail', 'The health check reads the log server', 'The driver restarts the container in a loop', 'Blocking delivery: writes to stdout wait for the driver'], answer: 3, explain: 'In the default blocking mode a stalled driver fills the pipe and the app waits when it prints. Use <code>mode: non-blocking</code> for network drivers and accept that lines may be dropped.' },
  { q: 'A service uses the <code>fluentd</code> driver. What does <code>docker logs</code> do on a current engine?', options: ['It fails, because fluentd cannot be read', 'It reads a local cache kept by Docker', 'It queries the fluentd server', 'It shows only stderr'], answer: 1, explain: 'Dual logging keeps a bounded local copy when the selected driver cannot be read back.' },
  { q: 'What is the most robust way to keep a 40-line stack trace together?', options: ['Raise <code>max-buffer-size</code>', 'Write it to stderr instead of stdout', 'Emit it as one JSON object on a single line', 'Print it with a sleep between the lines'], answer: 2, explain: 'Docker treats every newline as the end of a message. Inside a JSON string the newlines are escaped, so the trace stays one entry.' },
]" />

## Key takeaways

- Containers log to **stdout and stderr**. The platform stores, rotates and ships.
- The default `json-file` driver has **no size limit**. Set `max-size` and `max-file`, or switch to `local`.
- Logging configuration is applied when a container is **created**. Recreate, then verify with `docker inspect`.
- Use `non-blocking` for drivers that cross the network, and know that it can drop lines.
- One **JSON object per line** makes logs searchable and solves the multi-line problem.
- Logs disappear with the container. Whatever you need later has to be shipped elsewhere.
