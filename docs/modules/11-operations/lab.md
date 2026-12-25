# Lab: seven broken containers

> Seven small projects, seven realistic faults. Find the evidence, name the cause, fix it, and prove it.

## Goal

By the end of this lab you will have diagnosed the seven failures that account for a large share of all
"Docker does not work" questions, and you will have used the method from
[lesson 3](/modules/11-operations/03-debugging) often enough to do it without the table.

<LabLink lab="11-operations" :run="['cd cases/1-vanishes', 'docker compose up -d --build', 'docker compose ps -a']" />

## The rules

1. Do **not** open `compose.fix.yaml` or `Dockerfile.fix` before you have a diagnosis. They are the solution.
2. Diagnose from the *running system* first (`ps`, `logs`, `inspect`, `exec`), then read the code.
3. For each case, write one line: **symptom → evidence → cause → fix**.
4. Clean up before you go to the next case: `docker compose down -v --rmi local`.

Every app should answer on `http://localhost:8080`. If that port is taken, set `WEB_PORT` before `up`. In
PowerShell use `curl.exe`. In Git Bash, prefix commands that contain container paths with
`MSYS_NO_PATHCONV=1`.

The outputs below come from Docker Engine 28 on Docker Desktop. Names, times and sizes will differ slightly
on your machine.

## Step 1 · It vanishes

> "It starts without any error, and then it is not there."

```bash
cd labs/11-operations/cases/1-vanishes
docker compose up -d --build
docker compose ps -a
```

```text
NAME                IMAGE             SERVICE   STATUS
dc-11-case1-web-1   dc-11-case1-web   web       Exited (0) 3 seconds ago
```

`docker compose logs` prints nothing at all.

::: details Hint
Exit code 0 means "finished, all good". Which process is PID 1 here, and what does it do after its last
line? <code v-pre>docker inspect --format '{{json .Config.Cmd}}' dc-11-case1-web-1</code> tells you where to look.
:::

::: details Solution
`start.sh` contains `node server.mjs &`. The `&` sends the server to the background, the script reaches its
end, and the shell exits with 0. The shell was PID 1, so the container is over, and the kernel kills the
server along with it.

**Fix:** run the server in the foreground, ideally as PID 1 itself: `CMD ["node", "server.mjs"]`. If you
need a start script, end it with `exec node server.mjs`. The same fault hides in `service nginx start` and
in any program that turns itself into a daemon.
:::

## Step 2 · Nobody can reach it

> "The log says it is listening, but the browser gets nothing."

```bash
cd ../2-unreachable
docker compose up -d --build
docker compose logs
curl http://localhost:8080
```

```text
web-1  | listening on http://127.0.0.1:3000
curl: (52) Empty reply from server
```

On a Linux host the message may be `Connection reset by peer` instead.

::: details Hint
Try the same request from inside: `docker compose exec web wget -qO- http://127.0.0.1:3000`. Then look at
who listens on which address: `docker compose exec web netstat -tln`.
:::

::: details Solution
`netstat` shows `127.0.0.1:3000`. That is the loopback interface *of the container*. Docker forwards
published traffic to the container's `eth0`, where nobody listens.

**Fix:** listen on `0.0.0.0`. Here an environment variable is enough: `HOST: 0.0.0.0`. Many development
servers (Vite, Django, Flask) bind to loopback by default and need the same change.

Do not confuse this with `127.0.0.1:8080:3000` under `ports:`. That limits access on the *host* side and is
good practice.
:::

## Step 3 · The lost dependency

> "The shop returns 502, but the prices service is up."

```bash
cd ../3-lost-dependency
docker compose up -d --build
curl http://localhost:8080
docker compose logs shop
```

```text
shop cannot reach prices
shop-1  | shop listening on port 3000
shop-1  | GET http://localhost:4000/ failed: ECONNREFUSED
```

::: details Hint
Read the URL in the log slowly. Who is `localhost`, seen from the `shop` container? Compare with
`docker compose exec shop wget -qO- http://prices:4000`.
:::

::: details Solution
`localhost` inside `shop` is `shop`, and nothing listens on port 4000 there. The second command works,
because Compose put both containers on one network, where each service name resolves through Docker's DNS.

**Fix:** `PRICES_URL: http://prices:4000/`. Use the service name and the **container** port. You do not need
to publish 4000 for that.
:::

## Step 4 · Killed

> "It dies while starting and the log just stops."

```bash
cd ../4-killed
docker compose up -d --build
docker compose ps -a
docker compose logs
```

```text
STATUS: Exited (137) 4 seconds ago
web-1  | warming a 150 MB cache
web-1  | cache: 10 MB, process: 72 MB
...
web-1  | cache: 70 MB, process: 133 MB
```

::: details Hint
137 = 128 + 9. Who sends SIGKILL without being asked?
<code v-pre>docker inspect --format '{{.State.OOMKilled}} {{.HostConfig.Memory}}' dc-11-case4-web-1</code>
:::

::: details Solution
The output is `true 100663296`: the kernel killed the process at a limit of 96 MB. No error appears in the
log, because a process cannot react to SIGKILL. The app wants 150 MB for its cache, plus the runtime.
(The process reports a little more than 96 MB before it dies, because its own figure also counts pages
that are charged elsewhere, such as the shared Node binary.)

**Fix:** decide which side is wrong. Either the budget is too small (`mem_limit: 320m`, as in the reference
fix) or the app is too greedy (`CACHE_MB: 20`). Both are valid; having no limit is not.
:::

## Step 5 · No visits

> "It worked until we added the volume."

```bash
cd ../5-no-visits
docker compose up -d --build
docker compose logs
```

```text
web-1  |   errno: -13,
web-1  |   code: 'EACCES',
web-1  |   syscall: 'open',
web-1  |   path: '/data/visits.log'
```

::: details Hint
Two questions: which user is the process, and who owns the directory? The container is dead, so ask a new one:
`docker compose run --rm web id` and `docker compose run --rm web ls -ld /data`.
:::

::: details Solution
```text
uid=1000(node) gid=1000(node) groups=1000(node)
drwxr-xr-x    2 root     root          4096 Dec 25 19:25 /data
```

The image has no `/data`, so Docker creates the mount point as root, and the `node` user may not write.

**Fix:** create the directory with the right owner in the image, before `USER`:

```dockerfile
RUN mkdir /data && chown node:node /data
```

An **empty** named volume takes over content and ownership from the image when a container mounts it. As
soon as the volume contains files, this no longer happens. Then you repair it once:
`docker compose run --rm --user root web chown -R node:node /data`.

Running the app as root also "works". It trades a small bug for a security problem.
:::

## Step 6 · Never ready

> "The API works fine, but the worker never starts."

```bash
cd ../6-never-ready
docker compose up -d --build
docker compose ps -a
curl http://localhost:8080
```

```text
dependency failed to start: container dc-11-case6-api-1 is unhealthy

dc-11-case6-api-1      Up 7 seconds (unhealthy)   127.0.0.1:8080->3000/tcp
dc-11-case6-worker-1   Created

hello from case 6
```

The API answers and is unhealthy at the same time.

::: details Hint
Docker stores the output of the last checks:
<code v-pre>docker inspect --format '{{json .State.Health}}' dc-11-case6-api-1</code>
:::

::: details Solution
The recorded output says `wget: can't connect to remote host (127.0.0.1): Connection refused`. The check
calls port **8080**. That is the published port on the host. The check runs *inside* the container, where
the app listens on **3000**.

**Fix:** `http://127.0.0.1:3000/healthz`. `worker` waits for `service_healthy`, so it starts as soon as the
check is right. A health check is code. Test it like code:
`docker compose exec api wget -q -O - http://127.0.0.1:3000/healthz`.
:::

## Step 7 · No such file

> "It says the file does not exist. The file exists!"

```bash
cd ../7-no-such-file
docker compose up -d --build
docker compose ps -a
docker compose logs
```

```text
STATUS: Exited (255) 3 seconds ago
web-1  | exec /usr/local/bin/entrypoint.sh: no such file or directory
```

::: details Hint
List it with a different entrypoint, and it is there, and executable:
`docker compose run --rm --entrypoint ls web -l /usr/local/bin/entrypoint.sh`. So which *other* file is
missing? Look at the first line byte by byte:
`docker compose run --rm --entrypoint od web -c /usr/local/bin/entrypoint.sh`
:::

::: details Solution
```text
0000000   #   !   /   b   i   n   /   s   h  \r  \n   s   e   t       -
```

The file has Windows line endings (CRLF). The kernel reads the interpreter from the first line and looks for
a program called `/bin/sh\r`. *That* file does not exist.

**Fix:** store shell scripts with LF. The lasting solution is a `.gitattributes` with `*.sh text eol=lf`.
As a safety net, strip the characters in the Dockerfile: `RUN sed -i 's/\r$//' /usr/local/bin/entrypoint.sh`.

Neighbouring faults: if the exec bit is missing, you get `permission denied` and code 126. If the script
starts with `#!/bin/bash` on Alpine, you get this same message, because Alpine has no bash.
:::

## Exercises

1. **A crash loop.** Add `restart: always` to the `web` service of case 5 (without the fix) and watch it for
   a minute. What does the status show, and how do the pauses develop?

   ::: details Solution
   `docker compose ps` shows `Restarting (1)`, and
   <code v-pre>docker inspect --format '{{.RestartCount}}' dc-11-case5-web-1</code> keeps rising, but more and more slowly:
   the delay doubles from 100 ms up to one minute. End the loop without losing the evidence:
   `docker update --restart=no dc-11-case5-web-1`.
   :::

2. **Case 4 without more memory.** Make the app start within the existing 96 MB.

   ::: details Solution
   ```yaml
   services:
     web:
       environment:
         CACHE_MB: 20
   ```
   Check the headroom with `docker compose stats --no-stream`. The heap setting of Node would not help
   here: Buffers live outside the V8 heap.
   :::

3. **A sidecar.** In case 2 (broken), get an answer from the app without `docker compose exec` and without
   changing anything.

   ::: details Solution
   ```bash
   docker run --rm --network container:dc-11-case2-web-1 alpine:3.22 wget -qO- http://127.0.0.1:3000
   ```
   The new container shares the network namespace, and so its loopback interface is the one the app
   listens on.
   :::

4. **Bound the logs.** Give any case `max-size: '1m'` and `max-file: '2'`, and prove that it is active.

   ::: details Solution
   ```yaml
   services:
     web:
       logging:
         driver: json-file
         options: { max-size: '1m', max-file: '2' }
   ```
   After `docker compose up -d`:
   <code v-pre>docker inspect --format '{{json .HostConfig.LogConfig}}' dc-11-case1-web-1</code>. Compose recreates the
   container, because logging options cannot be changed on an existing one.
   :::

5. **An eighth case.** Build one for a colleague: take the *fixed* case 5, add `read_only: true`, and make
   the app write a temporary file to `/tmp`.

   ::: details What your colleague should find
   The log shows `EROFS: read-only file system`. The volume at `/data` stays writable, because mounts are
   separate from the root filesystem. Fix: `tmpfs: [/tmp]`.
   :::

## Stretch goals

- With Node 24 installed, run `node check.mjs` in `labs/11-operations` and read how it proves each fault.
  It takes about two minutes for all cases; `node check.mjs 4` runs a single one.
- Use `docker events` in a second terminal while case 4 starts, and find the `oom` and `die` events.
- Write a short runbook for your team: the seven questions, your own top five symptoms, where logs live.

## What you practiced

- Going from **state and exit code** to logs, configuration and the inside view, in that order.
- Telling apart faults of the **process** (1, 4), the **network** (2, 3), **files** (5, 7) and the
  **check itself** (6).
- Starting a replacement container with another entrypoint to examine a dead one.
- Proving a cause before changing anything, and verifying the fix the same way.

Clean up every case you used with `docker compose down -v --rmi local`.

Next: what if one host is not enough? Continue with
[Orchestration & Kubernetes](/modules/12-orchestration/).
