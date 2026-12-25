# Lab: from naive to production image

> Build the same app with two Dockerfiles, measure five differences, and repair the naive version with changes you
> can explain.

## Goal

By the end you will have:

- a **side-by-side comparison** of size, cache behaviour, user, health and stop time;
- proof that a request in flight **survives** `docker stop` on the production image and dies on the naive one;
- a naive image that you repaired yourself, one word at a time.

<LabLink lab="06-production-dockerfiles" :run="['docker build -f Dockerfile.naive -t dc06-links:naive .', 'docker build -t dc06-links:prod .']" />

The app is a small Express API in TypeScript. You need only Docker. The naive image downloads `node:24-slim`, about
80 MB. Outputs below come from a real run; your IDs, times and sizes will differ.

## Step 1 · Read before you build

Open `Dockerfile.naive` and `start.sh`:

```dockerfile
FROM node:24-slim
WORKDIR /app
COPY . .
RUN npm install
RUN npm run build
EXPOSE 3000
CMD ["sh", "start.sh"]
```

Write down your predictions:

1. What happens to `npm install` when you change a comment in `src/server.ts`?
2. Which user runs the app?
3. What is in the image that the running app does not need?
4. Which process is PID 1?
5. How will Docker know that the app is ready?

::: details Answers
1. It runs again, because `COPY . .` comes before it.
2. root. The official Node image creates a `node` user but does not switch to it.
3. The TypeScript compiler, the type definitions, the source code and npm's download cache.
4. `sh`. The Node process is its child.
5. It will not. There is no `HEALTHCHECK`.
:::

## Step 2 · Build both and compare sizes

```bash
docker build -f Dockerfile.naive -t dc06-links:naive .
docker build -t dc06-links:prod .
docker image ls dc06-links
```

```text
REPOSITORY   TAG     IMAGE ID       CREATED         SIZE
dc06-links   naive   1f1f7d9a9273   5 seconds ago   387MB
dc06-links   prod    d56344d91a08   2 minutes ago   249MB
```

Find out where the difference comes from:

```bash
docker history dc06-links:naive
docker history dc06-links:prod
```

In the naive image, `RUN npm install` adds about 42 MB. In the production image, `COPY /app/node_modules` adds under
5 MB. The rest of the gap is the base image. (If you have over 1 GB to spare, change the first line to `FROM node:24` and
see what the full image does.)

## Step 3 · Change one line, build again

Add a comment to `src/server.ts` and repeat both builds with plain output:

```bash
docker build --progress=plain -f Dockerfile.naive -t dc06-links:naive .
docker build --progress=plain -t dc06-links:prod .
```

The naive build runs the full `npm install` again. In the production build, look for these lines (step numbers vary):

```text
#9 [deps 2/2] RUN npm ci --omit=dev
#9 CACHED

#10 [build 2/5] RUN npm ci
#10 CACHED
```

Only `COPY src`, the compile step and one small copy are repeated.

## Step 4 · Run both

```bash
docker run -d --name dc06-naive -p 8081:3000 dc06-links:naive
docker run -d --name dc06-prod  -p 8082:3000 dc06-links:prod
```

Open `http://localhost:8081` and `http://localhost:8082` in a browser, or use `curl` (`curl.exe` in Windows PowerShell):

```text
{"service":"links-api","pid":9,"uid":0}
{"service":"links-api","pid":1,"uid":1000}
```

The naive app is a child process of something else and runs as root. The production app is PID 1 and runs as uid 1000.
`docker top` confirms it:

```bash
docker top dc06-naive
```

```text
UID     PID     PPID    ...   CMD
root    16023   16001   ...   sh start.sh
root    16095   16023   ...   node dist/server.js
```

And only one of them can tell you how it is doing:

```bash
docker ps --filter name=dc06
```

```text
CONTAINER ID   IMAGE              STATUS                   PORTS                    NAMES
db9ccb7061f9   dc06-links:prod    Up 3 seconds (healthy)   0.0.0.0:8082->3000/tcp   dc06-prod
92e1ef21160a   dc06-links:naive   Up 5 seconds             0.0.0.0:8081->3000/tcp   dc06-naive
```

## Step 5 · Stop both, with a stopwatch

In bash use `time docker stop …`. In PowerShell use `Measure-Command { docker stop … }`.

```bash
time docker stop dc06-naive
time docker stop dc06-prod
```

About **11 seconds** for the first and about **1 second** for the second. The logs and exit codes tell you why:

```bash
docker logs dc06-naive
docker logs dc06-prod
docker inspect -f "{{.Name}} {{.State.ExitCode}}" dc06-naive dc06-prod
```

```text
starting links-api
listening on 3000 as pid 9, uid 0

listening on 3000 as pid 1, uid 1000
SIGTERM received, draining
drained in 1 ms, bye

/dc06-naive 137
/dc06-prod 0
```

The naive app contains exactly the same SIGTERM handler. It just never received the signal.

## Step 6 · Stop during a request

Start the production container again. In one terminal, send a request that takes 6 seconds:

```bash
docker start dc06-prod
curl "http://localhost:8082/slow?ms=6000"
```

While it waits, stop the container from a second terminal:

```bash
docker stop dc06-prod
```

`docker stop` waits for the request to finish, and `curl` prints its answer:

```text
{"waitedMs":6000}
```

Do the same with `dc06-naive` on port 8081 and `ms=8000`, but add `-t 2` to `docker stop`, so that the timeout ends
first. This time `curl` reports `Empty reply from server` or a similar error. That is what your users see on every deploy.

## Step 7 · Let the check confirm it

If you have Node 24 on your machine:

```bash
node check.mjs
```

```text
✔ production image builds
✔ a source edit does not reinstall dependencies
✔ app answers and node is PID 1
✔ runs as a non-root user (uid 1000)
✔ health check reports healthy
✔ the TypeScript compiler is not in the image
✔ stops gracefully in under 3 s with exit code 0 (942 ms, exit 0)
✔ production image is smaller than the naive one (64 MB vs 94 MB)
✔ naive container runs as root, behind a shell (uid 0, pid 9)
✔ naive container ignores SIGTERM and is killed (3986 ms, exit 137)

All checks passed
```

The check reads sizes with `docker image inspect`, which can count differently from `docker image ls`. The
[lesson on base images](/modules/06-production-dockerfiles/02-base-images) explains why.

## Exercises

1. **One word.** Make the naive container stop gracefully by changing only `start.sh`.

   ::: details Solution
   ```sh
   #!/bin/sh
   echo "starting links-api"
   exec node dist/server.js
   ```
   Rebuild and repeat step 5. `docker logs` now shows `SIGTERM received, draining`, the app reports `pid 1`, and the exit code
   is 0.
   :::

2. **Fast but not graceful.** Undo exercise 1 and start the naive image with `docker run -d --init …`. How long does
   stopping take, and what is the exit code? Is the problem solved?

   ::: details Solution
   It stops in under a second with exit code 143, but the log has no `SIGTERM received` line. Tini forwarded the signal to its child,
   the shell. The shell died, and the container ended with the app still in it. Requests in progress are lost,
   only faster than before.
   :::

3. **Keep the downloads.** Add a cache mount to both `npm ci` lines of the production Dockerfile, so that changing one
   dependency does not download all of them again.

   ::: details Solution
   ```dockerfile
   RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev
   ```
   The folder lives in the builder, not in the image. [Module 07](/modules/07-buildkit/01-buildkit) covers cache mounts in detail.
   :::

4. **Read-only.** Run the production image with `--read-only --cap-drop ALL`. Does it still work?

   ::: details Solution
   ```bash
   docker run -d --read-only --cap-drop ALL --name dc06-ro -p 8083:3000 dc06-links:prod
   ```
   Yes. The app writes nothing to disk and needs no special privileges. An app that needs temporary files would also need `--tmpfs /tmp`.
   Remove the container with `docker rm -f dc06-ro`.
   :::

5. **No shell at all.** Change the runtime stage to distroless (downloads about 55 MB). What else has to change?

   ::: details Solution
   ```dockerfile
   FROM gcr.io/distroless/nodejs24-debian13:nonroot AS runtime
   WORKDIR /app
   ENV NODE_ENV=production
   COPY --from=deps /app/node_modules ./node_modules
   COPY package.json ./
   COPY --from=build /app/dist ./dist
   EXPOSE 3000
   HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --start-interval=1s \
     CMD ["/nodejs/bin/node", "-e", "fetch('http://127.0.0.1:3000/readyz').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
   CMD ["dist/server.js"]
   ```
   The entrypoint is already Node, so `CMD` contains only the script. There is no `wget`, so the check uses Node itself. `USER` is
   gone because the `nonroot` tag sets it. The dependencies were installed on Alpine and now run on Debian. That works here,
   because Express is pure JavaScript. With native modules you would base the other stages on `node:24-slim`.
   :::

## Stretch goals

- Add a `test` stage that runs `node --test`, and verify that a plain `docker build` skips it.
- Run `docker build --check -f Dockerfile.naive .` and then change its last line to shell form. What does the checker say?
- Containerize one of your own projects with the recipe for its language, then measure it like in steps 2 to 5.

## Clean up

```bash
docker rm -f dc06-naive dc06-prod
docker image rm dc06-links:naive dc06-links:prod
```

## What you practiced

- Splitting **build and runtime** into stages, and proving with `docker history` what that saves.
- Ordering instructions so that a source edit **does not reinstall dependencies**.
- Reading **PID, user, health and exit code** to judge how a container behaves.
- Telling a **graceful** stop from one that is merely fast.

Next: [Module 07 · BuildKit & Buildx](/modules/07-buildkit/), the engine behind these builds.
