# Startup order & health checks

> After this lesson you can make a stack start in the right order every time, run migrations as a proper
> step, and choose what happens when something crashes.

## Why it matters

`docker compose up` works on your machine. On a colleague's slower laptop, the API exits with
`ECONNREFUSED`. They run the command a second time, and it works. You add `depends_on`, and it still
fails now and then. Somebody adds `sleep 10` to the start command, which fixes it until the day the
database needs eleven seconds.

The problem is a misunderstanding about the word "started". The container started, and the database in
it was still busy creating its files. Compose can wait for the right moment, if you tell it how to
recognise that moment.

## Running is not ready

In module 03 you saw what Postgres does on its first start: create files, start a temporary server, run
your scripts, stop, start for real. For Docker the container is *running* from the first instant,
because its main process exists. *Ready* comes several seconds later.

A plain `depends_on: [db]` only controls the order in which containers are **started**. It does not
wait for the content. To close the gap you need two things: a way to ask "are you ready?", and a
dependency that waits for a yes.

## Health checks

A **health check** is a command that Docker runs *inside* the container at regular intervals. Exit
code 0 means healthy, and 1 means unhealthy.

```yaml
db:
  image: postgres:17-alpine
  environment:
    POSTGRES_USER: app
    POSTGRES_PASSWORD: demo-only
    POSTGRES_DB: shop
  healthcheck:
    test: ['CMD-SHELL', 'pg_isready -h 127.0.0.1 -U $${POSTGRES_USER} -d $${POSTGRES_DB}']
    interval: 2s
    timeout: 3s
    retries: 15
    start_period: 20s
```

| Setting | Meaning | Default |
| --- | --- | --- |
| `test` | The command. `['CMD', 'prog', 'arg']` runs a program directly, `['CMD-SHELL', '...']` uses the shell | none |
| `interval` | Pause between checks | 30s |
| `timeout` | A check that takes longer counts as failed | 30s |
| `retries` | This many failures in a row mean *unhealthy* | 3 |
| `start_period` | Grace period at the start: failures do not count, but a success makes the container healthy at once | 0s |
| `start_interval` | Interval during the `start_period` (Docker Engine 25 and later) | 5s |

Three details in the example:

- **`$$`** is an escaped dollar sign. A single `$` would be replaced by Compose from *your* environment.
  With two, the shell in the container gets to see the variable.
- **`-h 127.0.0.1`** forces TCP. During initialisation Postgres answers on its Unix socket only, and
  without this option the check can succeed too early.
- **The interval is short**, because everything else waits for it. With the default of 30 seconds, your
  stack would take at least half a minute to start.

`docker compose ps` shows the result:

```text
NAME        SERVICE   STATUS
shop-db-1   db        Up 12 seconds (healthy)
```

### Good checks for common services

| Service | `test` |
| --- | --- |
| Postgres | `pg_isready -h 127.0.0.1 -U user -d db` |
| Redis | `redis-cli ping` |
| HTTP service on Alpine | `wget -q --spider http://127.0.0.1:3000/readyz` |
| Node image without `wget` | `node -e "fetch('http://127.0.0.1:3000/readyz').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"` |

The tool must exist in the image. Many examples use `curl`, which Alpine and slim images do not
contain. The check then fails for ever with `executable file not found`. Also prefer `127.0.0.1` to
`localhost`, because `localhost` can resolve to the IPv6 address `::1`, on which your server may not
listen.

To see why a check fails, ask for its last results:

```bash
docker inspect -f "{{json .State.Health}}" shop-db-1
```

## Dependencies with conditions

In its long form, `depends_on` accepts a condition:

```yaml
api:
  build: ./api
  depends_on:
    db:
      condition: service_healthy
```

| Condition | Waits until | Use for |
| --- | --- | --- |
| `service_started` | The container has been started (the same as the short form) | Things you can live without for a moment |
| `service_healthy` | The health check succeeds | Databases, caches, other APIs |
| `service_completed_successfully` | The container has **exited with code 0** | Migrations, code generation, seeding |

If a dependency becomes unhealthy or fails, `up` stops with an error, and the dependent service is not
started: `dependency failed to start: container shop-db-1 is unhealthy`. That is much better than an
API that starts anyway and fails strangely.

`docker compose down` uses the same information in reverse: first the API stops, then the database.

::: tip 🌉 Bridge
You know this from asynchronous code. `depends_on: [db]` is calling `startDatabase()` without `await`:
it was called first, but nothing says it is finished. `condition: service_healthy` is the `await`. And
`service_completed_successfully` is awaiting a function that runs to its end, such as `await migrate()`.
:::

## Migrations as a job

Your database needs tables before the API can work. Init scripts run only on an empty volume, so they
cannot change an existing schema. A **migration tool** can: it applies numbered scripts in order and
remembers which ones it has already applied.

Where should it run? If the API does it on startup, five copies of the API will try it at the same time,
and a failed migration looks like a crashing API. A job of its own is cleaner:

```yaml
services:
  migrate:
    build: ./api
    command: ['node', 'src/migrate.mjs']
    depends_on:
      db:
        condition: service_healthy

  api:
    build: ./api
    depends_on:
      migrate:
        condition: service_completed_successfully
```

It uses the same image as the API with a different command. The chain is now explicit: the database is
healthy, the migration finishes, the API starts. In the overview the job appears as finished, which is
the desired state here:

```bash
docker compose ps -a
```

```text
NAME             SERVICE   STATUS
shop-api-1       api       Up 5 seconds (healthy)
shop-db-1        db        Up 9 seconds (healthy)
shop-migrate-1   migrate   Exited (0) 6 seconds ago
```

`migrate` runs again on every `up`, so it must be harmless to repeat. Any migration tool guarantees
that: with nothing new to apply, it does nothing.

## Waiting in scripts: `--wait`

`docker compose up -d` returns as soon as the containers have started. In a script or in CI you want to
know when you can begin:

```bash
docker compose up -d --wait
```

This command returns only when all services are running or healthy, and it returns a non-zero exit code
if one of them fails. No `sleep` and no loop. `--wait-timeout 120` limits the patience. Services without
a health check count as soon as they are running, which is another reason to write one. A job such as
`migrate` is handled correctly if another service depends on it with
`service_completed_successfully`. A job on which nothing depends can make `--wait` fail when it
exits.

## Your application must still be able to wait

It is tempting to consider the matter closed. But `depends_on` only helps while Compose is **starting**
the stack. If the database restarts an hour later, nobody restarts your API, and nobody should have to.
In production, the database is probably on a different machine that Compose knows nothing about.

So the application needs two abilities, whatever the environment:

1. **Retry the first connection** a few times, with growing pauses, before giving up.
2. **Survive a lost connection.** With a connection pool this mostly means *not* crashing. In Node's `pg`
   library, for example, you have to handle the pool's `error` event, or a database restart ends the
   entire process.

Startup order is a convenience that keeps the logs clean. Resilience belongs in the application.

## Restart policies

What should happen when a container's process ends? By default, nothing. You can choose:

| `restart:` | After a crash | After `docker compose stop` and a reboot | Typical use |
| --- | --- | --- | --- |
| `'no'` (default) | Stays stopped | Stays stopped | Development, jobs |
| `on-failure:5` | Restarted, at most 5 times | Stays stopped | Jobs that may fail temporarily |
| `unless-stopped` | Restarted | Stays stopped | Services on a server |
| `always` | Restarted | **Started again** | Services that must always run |

Docker waits a little longer before each attempt, so that a container that crashes immediately does not
use up the CPU.

In development, the default is best: you *want* to see a crash. With `always`, containers from old
projects also come back to life every time Docker Desktop starts, and occupy your ports.

::: warning Unhealthy does not mean restarted
Docker marks a container as unhealthy and does nothing else. Restart policies react to the *end of the
process*, not to health. Orchestrators such as Kubernetes do act on failed checks
([module 12](/modules/12-orchestration/03-rollouts-and-probes)).
:::

## ▶ Walkthrough

<SequencePlayer
  title="db, then migrate, then api"
  :actors="[
    { id: 'compose', label: 'compose', icon: '🐙' },
    { id: 'db', label: 'db', icon: '🐘' },
    { id: 'migrate', label: 'migrate', icon: '📜' },
    { id: 'api', label: 'api', icon: '⚙️' },
  ]"
  :steps="[
    { from: 'compose', to: 'db', label: 'start', say: 'Compose starts the database first, because everything else depends on it.' },
    { from: 'db', to: 'db', label: 'creating files...', kind: 'self', say: 'The container is running, but Postgres is still initialising. It does not accept connections yet.' },
    { from: 'compose', to: 'db', label: 'pg_isready?', say: 'Every two seconds the health check asks whether the database is ready.' },
    { from: 'db', to: 'compose', label: 'no response', kind: 'error', say: 'The first checks fail. We are inside the start period, so these failures do not count.' },
    { from: 'db', to: 'compose', label: 'accepting connections: healthy', kind: 'res', say: 'After a few seconds the check succeeds, and the container is healthy.' },
    { from: 'compose', to: 'migrate', label: 'start', say: 'The condition service healthy is met, so Compose starts the migration job.' },
    { from: 'migrate', to: 'db', label: 'CREATE TABLE ...', say: 'The job applies all migrations that this database has not seen yet.' },
    { from: 'migrate', to: 'compose', label: 'exit code 0', kind: 'res', say: 'It ends with exit code zero. The condition service completed successfully is met.' },
    { from: 'compose', to: 'api', label: 'start', say: 'Only now does the API start. It finds a running database with the right tables.' },
    { from: 'api', to: 'compose', label: 'healthy, up --wait returns', kind: 'res', say: 'When the health check of the API succeeds as well, docker compose up with the wait flag returns, and your script can go on.' },
  ]"
/>

## Common pitfalls

::: warning depends_on without a condition
The short form waits for the container to start, not for the service in it. For anything that needs time
to become ready, add a health check and `condition: service_healthy`.
:::

::: warning A single dollar sign in the test
`pg_isready -U $POSTGRES_USER` is evaluated by Compose on your machine, where the variable is usually not
set. Compose warns `The "POSTGRES_USER" variable is not set. Defaulting to a blank string.` Write `$$`.
:::

::: warning A check that tests too much
If the API's health check calls every external service, one slow partner makes your own API unhealthy
and prevents the stack from starting. Check what this service cannot work without, and nothing more.
:::

::: warning sleep in the start command
A fixed pause is too long on a fast machine and too short on a slow one. Everything a `sleep` tries to do
here, a health check does properly.
:::

## Quiz

<Quiz :questions="[
  { q: 'What does <code>depends_on: [db]</code> guarantee?', options: ['The database accepts connections', 'The container of db is started first', 'The database has all its tables', 'db is restarted if it crashes'], answer: 1, explain: 'The short form controls the order of starting only. Use a health check with condition: service_healthy to wait until it is ready.' },
  { q: 'Which condition fits a migration job?', options: ['service_started', 'service_healthy', 'service_completed_successfully', 'service_migrated'], answer: 2, explain: 'The dependent service should wait until the job has ended with exit code 0.' },
  { q: 'What does <code>start_period: 20s</code> do?', options: ['Failures in the first 20 seconds do not count', 'The first check runs after 20 seconds', 'The container is stopped after 20 seconds', 'Each check may take up to 20 seconds'], answer: 0, explain: 'Checks do run during this time, and a success makes the container healthy immediately. Only the failures are ignored.' },
  { q: 'A container with <code>restart: always</code> becomes unhealthy, but its process keeps running. What does Docker do?', options: ['It restarts the container', 'It removes the container', 'It stops all dependent services', 'It changes the status and nothing else'], answer: 3, explain: 'Restart policies react to the end of the process. Docker on its own does not restart a container because of a failed health check.' },
  { q: 'Startup order is configured perfectly. Why should the API still handle lost database connections?', options: ['Because Compose ignores depends_on on Linux', 'Because the database can restart at any time later', 'Because health checks close connections', 'Because the migration job keeps the database locked'], answer: 1, explain: 'depends_on matters only when Compose starts the stack. Later interruptions are the job of the application.' },
]" />

## Key takeaways

- **Running** means that the process exists. **Ready** is something only a health check can tell.
- `condition: service_healthy` waits for readiness, `service_completed_successfully` for a finished job.
- Run **migrations as a job of their own**, repeatable, between the database and the API.
- In health checks: short `interval`, sensible `start_period`, `$$` for variables, `127.0.0.1`, and a tool
  that exists in the image.
- **`up -d --wait`** replaces every `sleep` in scripts.
- Restart policies react to **exits**, not to health, and your application must handle lost connections
  itself.
