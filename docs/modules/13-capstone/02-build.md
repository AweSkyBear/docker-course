# Build guide (milestones)

> After this lesson you can take an application from bare source code to a hardened, tested and deployable set of
> containers, one verified step at a time.

## Why it matters

If you write the Dockerfile, the Compose file, the hardening and the pipeline in one go and then press Enter, you get one
error message and thirty possible causes. Was it the read-only filesystem, the dropped capability, the network, or a
typo?

So you build in milestones. Each adds one property, ends with a check, and leaves something that runs. When a step breaks
the system, you know which one did it, because everything before it was proven.

<LabLink lab="13-capstone" :run="['node check.mjs']" />

## How to work

Create an empty folder and copy only the application into it:

```bash
mkdir dockyard
cp -r app web dockyard/
```

For every milestone, read the goal and the requirements, try it yourself, open the hints when you are stuck, and compare
with the solution at the end. Yours may differ. What counts is the check.

What you need to know about the application:

| Command | Behaviour |
| --- | --- |
| `node src/api.mjs` | Listens on `PORT` (3000). `/healthz`: the process is alive. `/readyz`: the database answers |
| `node src/worker.mjs` | No port. Touches `/tmp/heartbeat` after every successful round |
| `node src/migrate.mjs` | Applies `migrations/*.sql` once each, then exits with 0 or 1 |
| `node src/healthcheck.mjs api` or `worker` | Exits with 0 if that process is healthy |
| `node --test` | Unit tests. No database or network needed |

| Variable | Meaning |
| --- | --- |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_NAME` | PostgreSQL connection |
| `DB_PASSWORD_FILE` (or `DB_PASSWORD`) | Path of a file with the password |
| `REDIS_URL` | For example `redis://cache:6379`. Empty means: work without Redis |
| `ADMIN_TOKEN_FILE`, `REQUIRE_ADMIN_TOKEN` | Token for changes. With `true` the API refuses to start without one |
| `ALLOWED_PRIVATE_TARGETS` | Exact `host:port` pairs that may be private |
| `APP_VERSION` | Shown by `/healthz` and in the logs |

## M1: The image

**Goal.** One image for the API, the worker and the migration. ([Multi-stage builds](/modules/06-production-dockerfiles/01-multi-stage))

**Requirements**

- Production dependencies only, installed with `npm ci` and a cache mount.
- Changing a source file does not reinstall dependencies.
- A `test` stage that fails the build when a unit test fails.
- The final stage runs as a non-root user that cannot modify the code.
- Nothing from outside `app/`, `web/` and `proxy/` can enter the build context.

::: details Hints
- Stages: `base`, `deps`, `test`, `dev`, `runtime`. The last one is the default target.
- `COPY` without `--chown` creates files owned by root. For the runtime stage that is what you want.
- A `.dockerignore` can start with `*` and re-allow folders with `!app`.
- Put the version argument last. It changes on every commit and invalidates everything after it.
:::

::: details Solution: the essential stages
```dockerfile
FROM --platform=$BUILDPLATFORM node:24-alpine AS deps
WORKDIR /app
COPY app/package.json app/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --no-audit --no-fund

FROM base AS test
COPY --from=deps /app/node_modules ./node_modules
COPY app/ ./
RUN node --test

FROM base AS runtime
COPY --from=deps /app/node_modules ./node_modules
COPY app/package.json ./
COPY app/migrations ./migrations
COPY app/src ./src
ARG APP_VERSION=dev
ENV APP_VERSION=$APP_VERSION
USER node
EXPOSE 3000
CMD ["node", "src/api.mjs"]
```

The dependencies are pure JavaScript, so `deps` can run on the build machine's own platform. The runtime stage has no `RUN` at
all. Together that means an ARM image builds on an x86 machine without emulating a single command. With native addons
this shortcut would be wrong: you would copy x86 binaries into the ARM image.
:::

**Check.**

```bash
docker build --target test .
docker build -t dockyard-app:m1 .
docker run --rm dockyard-app:m1 id -u
docker run --rm dockyard-app:m1 touch /app/x
```

The third command prints `1000`. The last one fails with `Permission denied`.

## M2: The dev stack

**Goal.** One command starts everything, and saving a file updates the running system.
([Compose basics](/modules/05-compose/01-compose-basics), [the dev loop](/modules/05-compose/04-dev-loop))

**Requirements**

- Services `proxy`, `api`, `worker`, `migrate`, `db`, `cache`, and the volume `db-data`.
- Only the proxy publishes a port, on `127.0.0.1`.
- The migration runs after the database is healthy and before the API and the worker start.
- `docker compose watch` syncs `app/src` and `web`.
- The proxy keeps working after the API container is replaced.

::: details Hints
- A YAML anchor (`x-app: &app`, then `<<: *app`) avoids writing three nearly identical services.
- Do not give the three services the same `image:` name together with `build:`. They export the same tag at the same time, and the
  build can fail with `image ... already exists`.
- `depends_on` knows `service_healthy` and `service_completed_successfully`.
- `watch` writes files into the container as the container's user. The dev stage therefore needs `COPY --chown=node:node`.
- nginx resolves names in `proxy_pass` once, at startup, unless the address is in a variable.
:::

::: details Solution: startup order
```yaml
  api:
    <<: *app
    command: [node, src/api.mjs]
    networks: [app, data]
    depends_on: &needs-db
      db: { condition: service_healthy }
      migrate: { condition: service_completed_successfully }
    develop:
      watch: &watch-app
        - { action: sync+restart, path: ./app/src, target: /app/src }
        - { action: rebuild, path: ./app/package-lock.json }
```
:::

::: details Solution: a proxy that survives redeploys
```nginx
resolver 127.0.0.11 valid=10s ipv6=off;
set $api_upstream http://api:3000;

location /api/ {
  proxy_pass $api_upstream;
}
```

`127.0.0.11` is Docker's DNS server inside every container on a user-defined network. When the API is recreated it may
get a new IP address. With a plain `proxy_pass http://api:3000;` nginx would keep the old one and answer 502.
:::

**Check.**

```bash
docker compose up -d --build --wait
docker compose ps -a
```

```text
NAME                       SERVICE   STATUS                      PORTS
dc-13-capstone-api-1       api       Up 9 seconds (healthy)
dc-13-capstone-cache-1     cache     Up 31 seconds (healthy)
dc-13-capstone-db-1        db        Up 30 seconds (healthy)
dc-13-capstone-migrate-1   migrate   Exited (0) 16 seconds ago
dc-13-capstone-proxy-1     proxy     Up 4 seconds (healthy)      127.0.0.1:8080->8080/tcp
dc-13-capstone-worker-1    worker    Up 9 seconds (healthy)      3000/tcp
```

(Columns shortened.) `migrate` has exited with 0, and that is success, not a problem. Open `http://localhost:8080`, add
`http://api:3000/healthz`, and the badge turns green within a second or two. Then run `docker compose watch`, change
the heading in `web/index.html`, and reload the page.

## M3: Health and graceful shutdown

**Goal.** The stack knows when it is ready, and stopping it loses nothing.
([PID 1, signals & health checks](/modules/06-production-dockerfiles/03-signals-and-health))

**Requirements**

- A health check for every long-running service, without installing `curl`.
- The worker is unhealthy when it runs but cannot do its job.
- `docker compose stop` ends the API and the worker with exit code 0 in a few seconds.
- The board keeps answering while Redis is stopped.

::: details Hints
- A worker has no port to probe. Use the age of its heartbeat file.
- `start_interval` checks often during startup, so `--wait` finishes quickly, and `interval` keeps the running cost low.
- During first-time setup the postgres image starts a temporary server that listens only on the Unix socket. `pg_isready -h 127.0.0.1`
  does not see it, so it waits for the real one.
- The application already handles SIGTERM. Your job is to make sure that it receives the signal: exec-form `command`, no
  shell or `npm run` in between.
:::

::: details Solution
```yaml
  worker:
    healthcheck:
      test: [CMD, node, src/healthcheck.mjs, worker]
      interval: 15s
      timeout: 4s
      retries: 3
      start_period: 15s
      start_interval: 1s

  db:
    stop_grace_period: 30s
    healthcheck:
      test: [CMD, pg_isready, -h, 127.0.0.1, -U, dockyard, -d, dockyard]
```

`/readyz` checks PostgreSQL but not Redis. The API can work without Redis, so a Redis outage must not mark it as
unhealthy.
:::

**Check.**

```bash
docker compose stop cache
curl.exe -i http://localhost:8080/api/monitors    # Linux and macOS: curl
docker compose start cache
docker compose stop api worker
docker compose ps -a api worker
docker compose logs --tail 2 api
```

The list still arrives, now with `x-cache: miss` every time. Both containers show `Exited (0)`. The log ends like this:

```text
api-1  | {"time":"2026-12-25T19:24:58.654Z","level":"info","msg":"shutting down","signal":"SIGTERM"}
api-1  | {"time":"2026-12-25T19:24:58.657Z","level":"info","msg":"bye"}
```

Exit code 137 instead means that the signal never arrived and Docker killed the process after ten seconds.

## M4: The production overlay

**Goal.** The same services with production settings, in a second file that contains only the differences.
([Config, profiles & multiple files](/modules/05-compose/03-config-and-profiles),
[limits](/modules/11-operations/02-limits-and-metrics))

**Requirements**

- Production never builds. It runs `${REGISTRY}/dockyard-app:${TAG}` and refuses to start without a tag.
- CPU, memory and process limits on every service.
- Logs rotate: at most three files of 10 MB per container.
- Long-running services restart after a crash or reboot. `migrate` does not.

::: details Hints
- `${TAG:?message}` stops Compose with your message when the variable is missing.
- Compose merges mappings, so leaving out `build` in the overlay does not remove it. `build: !reset null` does.
- `!reset` is lost when it comes in through a YAML merge (`<<`). Write it in each service, then look at the result with
  `docker compose config`.
- Leave memory for Node beyond its heap. 256 MB is generous for this API, and `docker stats` shows what it really uses.
:::

::: details Solution
```yaml
x-runtime: &runtime
  restart: unless-stopped
  logging:
    driver: json-file
    options: { max-size: 10m, max-file: '3' }

x-app: &app
  <<: *runtime
  image: ${REGISTRY:?set REGISTRY, for example ghcr.io/your-name}/dockyard-app:${TAG:?set TAG to a git sha}
  read_only: true
  tmpfs: ['/tmp:size=16m']

services:
  api:
    <<: *app
    build: !reset null
    deploy:
      resources:
        limits: { cpus: '1.0', memory: 256M, pids: 100 }
```

Third-party images keep readable defaults and can be pinned from outside:
`image: ${POSTGRES_IMAGE:-postgres:17-alpine}`. Set `POSTGRES_IMAGE=postgres:17-alpine@sha256:…` in `.env.prod` if you
want exact reproducibility.
:::

**Check.** Look at the merged result before you run it. This needs no images:

```bash
cp .env.prod.example .env.prod      # the template is in the lab folder
docker compose --env-file .env.prod -f compose.yaml -f compose.prod.yaml config
```

Without a tag you get your own error message, `set TAG to a git sha`. That is a pass. In PowerShell set it with
`$env:TAG = 'v1'`, in bash with `export TAG=v1`, and run it again. The output must not contain `build:` under any service.
(It still appears as an `action: rebuild` line in the unused `watch` section.)

## M5: Hardening

**Goal.** An attacker who takes over one container finds as little as possible.
([Least privilege](/modules/10-security/02-least-privilege), [secrets](/modules/10-security/03-secrets))

**Requirements**

- No process of yours runs as root, including nginx.
- `cap_drop: [ALL]` and `no-new-privileges` everywhere. Add back only what a service demonstrably needs.
- Read-only root filesystem for `proxy`, `api`, `worker` and `cache` in production.
- The four networks from the [design](/modules/13-capstone/01-design#networks-write-the-reachability-matrix-first).
- Password and admin token as secret files. Production does not start without them.

::: details Hints
- `nginxinc/nginx-unprivileged` runs as UID 101, listens on 8080 and keeps its temporary files in `/tmp`. It needs a `tmpfs` there.
- The postgres entrypoint starts as root, fixes the ownership of the data directory and switches user. That takes a few capabilities.
- `user: redis` skips the root phase of the redis entrypoint, so it needs none.
- A read-only root breaks `docker compose watch`. Keep `read_only` in the production file.
- Compose bind-mounts secret files with the permissions they have on the host. UID 1000 in the container must be able to read them.
:::

::: details Solution
```yaml
x-hardened: &hardened
  cap_drop: [ALL]
  security_opt: ['no-new-privileges:true']

services:
  db:
    <<: *hardened
    cap_add: [CHOWN, DAC_OVERRIDE, FOWNER, SETGID, SETUID]

  cache:
    <<: *hardened
    user: redis
    command: [redis-server, --save, '', --appendonly, 'no', --maxmemory, 64mb, --maxmemory-policy, allkeys-lru]
    read_only: true
    tmpfs: [/data]

networks:
  public: {}
  app:
    internal: true
  data:
    internal: true
  egress: {}
```

For the secret files on a Linux server: `chmod 700` on the folder and `chmod 444` on the files. Other users of the server cannot
get into the folder, and the container, which sees only the mounted file, can read it.
:::

**Check.** With the dev stack running, try to break your own rules:

```bash
docker compose exec proxy nc -zw2 db 5432
docker compose exec api nc -zw2 1.1.1.1 443
docker compose exec worker nc -zw2 1.1.1.1 443
```

The first prints `nc: bad address 'db'`: on the proxy's networks that name does not exist. The second fails because there is
no route. The third succeeds, exit code 0, because the worker needs the internet. A test that only shows failures proves little, so
always include one connection that must work.

Then submit `http://db:5432` in the web page. The answer is `only ports 80 and 443 are allowed`.

## M6: CI

**Goal.** Every change is tested as a full stack, and the image that was tested is the image that ships.
([Bake](/modules/07-buildkit/04-bake), [GitHub Actions](/modules/08-cicd/02-github-actions),
[scanning](/modules/10-security/04-supply-chain))

**Requirements**

- `docker buildx bake` builds both images. `bake test` runs the unit tests.
- Pull requests: test and scan, push nothing, and have no permission to push.
- `main`: push `:<sha>` as a candidate, test and scan exactly that image, then give it the tag `:main`.
- Images for amd64 and arm64, with SBOM and provenance.

::: details Hints
- Bake variables take their value from environment variables with the same name.
- Bake reads `compose.yaml` as well as `docker-bake.hcl`. Services become targets and merge with yours if the names match. Check with
  `docker buildx bake --print`.
- `docker buildx imagetools create --tag NEW OLD` adds a tag in the registry without rebuilding.
- Image names must be lowercase. GitHub account names do not have to be.
- `docker/bake-action` builds from the Git context by default. `source: .` uses your checkout.
:::

::: details Solution: the job chain
```yaml
jobs:
  candidate:           # bake test, then bake release with push: :<sha>
    permissions: { contents: read, packages: write }
  verify:              # node check.mjs against the pushed image, then a vulnerability scan
    needs: candidate
    permissions: { contents: read, packages: read }
  promote:             # imagetools create --tag :main :<sha>
    needs: [candidate, verify]
    permissions: { packages: write }
```

The complete workflow is `github-workflow/ci.yml` in the lab. Actions are referenced by major version, except the
third-party scanner, which is pinned to a commit. A tag can be moved to different code, a commit hash cannot.
:::

**Check.** Locally, without GitHub:

```bash
docker buildx bake test
docker buildx bake --load
docker buildx bake release --print
node check.mjs
```

The last command starts your production stack with throwaway secrets, runs 32 checks and cleans up. It takes less than a minute
when the base images are already there.

## M7: Deploy, back up, roll back

**Goal.** Three scripts that you have seen work, including the bad day.
([Release & deploy](/modules/08-cicd/03-release-and-deploy), [backups](/modules/03-data/03-databases-and-backups))

**Requirements**

- `deploy.sh <tag>`: pull, back up, switch, wait for health, and go back to the previous tag if the new one is not healthy.
- `backup.sh`: a compressed dump that is verified and never half-written under its final name.
- `restore.sh <file>`: all or nothing.

::: details Hints
- `docker compose up -d --wait` returns a non-zero exit code when a service does not become healthy.
- Pull before you touch anything. A registry outage should not cause downtime.
- `pg_dump -Fc` writes to stdout. Use `exec -T`, or the terminal emulation corrupts binary data.
- Do not redirect binary data with `>` in Windows PowerShell 5.1, which re-encodes it as text. Use Git Bash, WSL or the server.
:::

::: details Solution: the core of deploy.sh
```bash
[ "${SKIP_PULL:-}" = 1 ] || TAG="$new" dc pull
[ -z "$old" ] || sh scripts/backup.sh

if TAG="$new" dc up -d --remove-orphans --wait --wait-timeout 120; then
  echo "$new" > .deployed-tag
  echo "deployed $new (previous: ${old:-none})"
  exit 0
fi

echo "error: $new did not become healthy" >&2
if [ -n "$old" ]; then
  echo "rolling back to $old" >&2
  TAG="$old" dc up -d --remove-orphans --wait --wait-timeout 120
fi
exit 1
```

`dc` is a small function in `scripts/_common.sh` that adds the env file and both Compose files. The rollback restores the
*code*, not the data. That is why every migration must also work with the previous version.
:::

**Check.** Prepare secrets as described in the lab README, then deploy twice. In between, build an image that crashes at startup:

```text
$ sh scripts/deploy.sh v2
backups/dockyard-20261225T192706Z.dump
deployed v2 (previous: v1)
$ sh scripts/deploy.sh v3
backups/dockyard-20261225T192717Z.dump
dependency failed to start: container dc-13-capstone-api-1 is unhealthy
error: v3 did not become healthy
...
rolling back to v2
```

(Compose progress lines left out.) Finish with a restore: remove a monitor in the page, run `restore.sh` with the latest dump, and
see it come back.

## M8: Kubernetes (optional)

**Goal.** The same two images, unchanged, on a cluster. ([Kubernetes core](/modules/12-orchestration/02-kubernetes-core))

`k8s/dockyard.yaml` contains the translation. It is deliberately plain, and `check.mjs` does not cover it. Compare:

| Compose | Kubernetes |
| --- | --- |
| `depends_on: service_completed_successfully` | A Job. The API simply is not ready until the database answers |
| `healthcheck` | Readiness probe on `/readyz`, liveness probe on `/healthz`, never the other way round |
| secret file | Secret mounted as a volume, same `_FILE` variables |
| `read_only`, `cap_drop` | `securityContext`, enforced by the `restricted` pod security level |
| networks | Nothing by default: every pod can reach every pod. You need NetworkPolicies |

::: details A trap: DB_PORT
Kubernetes injects variables for every Service into every pod. A Service named `db` produces `DB_PORT=tcp://10.43.0.12:5432`, and
our configuration expects a number. `enableServiceLinks: false` in the pod spec turns this off.
:::

## ▶ Walkthrough

<SequencePlayer
  title="docker compose up --wait, in order"
  :actors="[
    { id: 'compose', label: 'Compose', icon: '🐙' },
    { id: 'data', label: 'db + cache', icon: '🗄️' },
    { id: 'migrate', label: 'migrate', icon: '📜' },
    { id: 'app', label: 'api + worker', icon: '⚙️' },
    { id: 'proxy', label: 'proxy', icon: '🚪' },
  ]"
  :steps="[
    { from: 'compose', to: 'compose', label: 'networks, volume, containers', kind: 'self', say: 'Compose creates four networks and the volume, then creates every container without starting it.' },
    { from: 'compose', to: 'data', label: 'start', say: 'The database and the cache depend on nothing, so they start first and at the same time.' },
    { from: 'data', to: 'compose', label: 'db healthy', kind: 'res', say: 'pg_isready succeeds over TCP. The temporary server of the first-time setup does not count, because it only listens on a socket.' },
    { from: 'compose', to: 'migrate', label: 'start', say: 'Now the one-off migration container starts, from the same image as the api.' },
    { from: 'migrate', to: 'data', label: 'advisory lock, CREATE TABLE', say: 'It takes a lock, applies the files that are missing, and records them.' },
    { from: 'migrate', to: 'compose', label: 'exit 0', kind: 'res', say: 'Exit code zero satisfies service_completed_successfully. With any other code, Compose stops here and the api never meets a wrong schema.' },
    { from: 'compose', to: 'app', label: 'start', say: 'The api and the worker start in parallel.' },
    { from: 'app', to: 'compose', label: 'api healthy: readyz 200', kind: 'res', say: 'The health check runs every second during startup, so this is noticed almost at once.' },
    { from: 'compose', to: 'proxy', label: 'start', say: 'The proxy comes last. The first visitor finds a working api behind it.' },
    { label: 'All healthy: --wait returns 0', over: ['compose', 'proxy'], kind: 'note', say: 'The command returns success only now. The deploy script relies on exactly this exit code.' },
  ]"
/>

## Common pitfalls

::: warning Hardening everything in one commit
`read_only`, `cap_drop`, a new user and four networks together produce one useless error. Add one, run the check, continue.
:::

::: warning Changing the password after the first start
`POSTGRES_PASSWORD_FILE` is only read when the volume is empty. Later you change the password with `ALTER ROLE` inside the database
and update the file. In development `docker compose down -v` is quicker, and deletes the data.
:::

::: warning `npm run api` as the container command
npm becomes PID 1 and the application its child. Signals and exit codes then pass through a process that you do not control.
Start `node` directly.
:::

::: warning Trusting a config you have not rendered
Anchors, merges, overlays and `!reset` interact. `docker compose config` shows what Docker will really get. Read it once per
milestone.
:::

## Quiz

<Quiz :questions="[
  { q: 'Why does the proxy configuration put the API address into a variable?', options: ['nginx then looks the name up again instead of keeping the first IP', 'Variables are faster than literal addresses', 'It hides the address from visitors', 'proxy_pass accepts only variables'], answer: 0, explain: 'With a literal name nginx resolves once at startup. After a redeploy the container may have another IP and visitors see 502.' },
  { q: 'Redis is down. What should the health check of the api report?', options: ['Unhealthy, because a dependency is missing', 'Healthy, but only for the first minute', 'Healthy, because the api can still do its job without Redis', 'Nothing, health checks need Redis'], answer: 2, explain: 'Readiness answers the question: can this instance serve requests? Redis is optional here, PostgreSQL is not.' },
  { q: 'The pipeline tests the image and then runs a fresh build for the release. What is wrong with that?', options: ['It uses too many tags', 'The released image is not the one that was tested', 'Buildx cannot build twice', 'The scan would find more problems'], answer: 1, explain: 'A base image or package index may have changed in between. Push a candidate, test that digest, and add a tag to it.' },
  { q: 'The production file simply omits <code>build:</code>. What happens after merging?', options: ['Compose reports a conflict', 'The build section is removed', 'Compose ignores the image name', 'The build section from the base file is still there'], answer: 3, explain: 'Overlays add and replace, they do not delete. Use <code>build: !reset null</code> and verify with docker compose config.' },
  { q: 'A rollback puts the previous image back. Which condition must hold for it to work?', options: ['The old code must be able to run on the new database schema', 'The volume must be deleted first', 'Redis must be empty', 'The new image must stay on the server'], answer: 0, explain: 'The schema has already been migrated. Additive migrations keep the previous version working. Remove old columns one release later.' },
]" />

## Key takeaways

- One property per milestone, one **check** per property. Never harden and debug at the same time.
- One image, several commands. The final stage copies, it does not install or compile.
- Health means "can do its job". Optional dependencies do not belong in it.
- The overlay contains only differences, and `docker compose config` shows the truth.
- Test isolation with a connection that must fail **and** one that must work.
- **Push, test, promote**: the tested digest is the released digest.
- A deploy script is finished when you have watched it roll back.
