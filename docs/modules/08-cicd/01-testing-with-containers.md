# Testing with containers

> After this lesson you can run your tests against a real database that exists only for a few seconds, choose the right place
> for each kind of test, and find out why a test fails only sometimes.

## Why it matters

Your test suite is green. The database is replaced by a mock that returns what you told it to return. In production the first
order fails: a column has a `CHECK` constraint that the mock knew nothing about. The mock confirmed your assumptions; it did not test them.

The alternative used to be a shared test database on some server. There, the tests of two colleagues got in each other's way, old
data piled up, and after a while everyone knew that "you just have to run it again".

Containers solve the dilemma. A real Postgres in exactly the version you use in production is ready in a few seconds, belongs to you alone,
and is gone afterwards.

## Which test goes where

| Level | Tests | Dependencies | Runs in | Typical duration |
| --- | --- | --- | --- | --- |
| **Unit** | Logic: calculations, validation, parsing | None | A stage of the image build, or directly on your computer | Milliseconds each |
| **Integration** | Your code with the real database, queue or cache | Containers | Compose or Testcontainers | Tens to hundreds of milliseconds each |
| **End to end** | The finished image, from outside | The entire environment | Compose, with the production image | Seconds each |

The usual advice still holds: many unit tests, fewer integration tests, very few end-to-end tests. Containers shift the balance a
little, however. Since a real database is now cheap, you no longer need to mock it. A good rule: **mock what you do not control**
(a payment provider), and **use the real thing for what you do** (your database, your cache).

::: tip 🌉 Bridge
It is like a fresh browser profile for each test run: no old cookies, no extensions, no surprises. A container gives you the same
clean start for databases, queues and everything else that runs on a server.
:::

## Unit tests in a build stage

Tests without dependencies fit into the Dockerfile:

```dockerfile
FROM deps AS test
COPY src ./src
COPY test ./test
RUN npm run test:unit
```

```bash
docker build --target test .
```

If a test fails, the build fails. The tests run with the same Node version and the same libraries as the final image. And if nothing has
changed, the result comes from the cache.

As [module 06](/modules/06-production-dockerfiles/01-multi-stage) showed, a normal build skips this stage, so your pipeline has to request it
explicitly. A build step cannot reach a Compose service either. Everything that needs a database therefore belongs in the next section.

## Integration tests with Compose

Describe a throwaway environment in a file of its own:

```yaml
name: dc-08-test

services:
  db:
    image: postgres:17-alpine
    environment:
      POSTGRES_PASSWORD: test-only
    tmpfs: /var/lib/postgresql/data
    command: ['postgres', '-c', 'fsync=off', '-c', 'synchronous_commit=off', '-c', 'full_page_writes=off']
    healthcheck:
      test: ['CMD', 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres']
      interval: 1s
      timeout: 3s
      retries: 30

  tests:
    build:
      context: .
      target: test
    command: ['npm', 'run', 'test:integration']
    environment:
      DATABASE_URL: postgres://postgres:test-only@db:5432/postgres
    depends_on:
      db:
        condition: service_healthy
```

Three details make it fast and reliable:

- **`tmpfs`** keeps the data directory in memory. Nothing is written to disk, and nothing is left behind.
- **`fsync=off`** and the other two settings tell Postgres not to wait for the disk. After a crash the data would be damaged. For
  data that lives for ten seconds, this does not matter; for everything else, never do it.
- **`service_healthy`** makes the tests wait until Postgres accepts connections. The `-h 127.0.0.1` is deliberate. While initializing, the
  official image starts a temporary server that listens only on a Unix socket. Without `-h`, `pg_isready` would find *that one* and report success too early.

There are no published ports. The tests reach the database by the name `db`, so several runs on one machine cannot collide.

### One command, one exit code

CI recognizes success and failure only by the **exit code**. `docker compose up` normally runs until you stop it, so you need this:

```bash
docker compose -f compose.test.yaml up --build --exit-code-from tests --attach tests
docker compose -f compose.test.yaml down
```

`--exit-code-from tests` stops everything when a container exits, and returns the exit code of `tests`. `--attach tests` shows
only the output of the tests, without the database log.

Be careful: the option stops on *any* container that exits, including one that finishes its task successfully, such as a migration service. If your
environment contains one, use this alternative:

```bash
docker compose -f compose.test.yaml up -d --wait db
docker compose -f compose.test.yaml run --rm tests
docker compose -f compose.test.yaml down
```

`up -d --wait` returns only when the services are healthy, and fails if one of them does not get there. `run` passes on the exit code of the tests. This is also the
better form for daily work: leave the database running and repeat only the second line.

### Testing the finished image

A last, small test should run against the image you are going to ship. Start it with its dependencies and `--wait`, then send one or two
requests. The `--wait` alone already tells you that the image starts, that its configuration is complete, and that the health check passes. A forgotten file in a multi-stage
build is not detected by any unit test, but it is detected here.

## Testcontainers: containers from test code

With Compose, the environment surrounds the tests. **Testcontainers** turns that around. It is a library for Java, Node, Python, Go, .NET and other
languages, and the *test itself* starts the containers it needs:

```js
import { after, before, test } from 'node:test'
import { PostgreSqlContainer } from '@testcontainers/postgresql'

let db
before(async () => { db = await new PostgreSqlContainer('postgres:17-alpine').start() }, { timeout: 60_000 })
after(() => db?.stop())

test('stores an order', async () => {
  const pool = createPool(db.getConnectionUri())
  // …
})
```

The library picks a free port, waits until the service is ready, and cleans up at the end. A helper container called *Ryuk* removes leftovers even if the test process crashes.

| | Compose | Testcontainers |
| --- | --- | --- |
| Environment is defined in | A YAML file | The test code |
| Start from the IDE | Start the services first | Just run the test |
| Needs access to Docker | Your terminal or CI | The test process |
| A different setup per test | Awkward | Natural |
| Language | Any | One with a library |

The third row needs attention. If your tests themselves run *in* a container, they need access to the Docker socket, and with it practically full control over the
host. In that case Compose is the better choice. For tests started directly on your computer or a CI runner, Testcontainers is very comfortable.

GitHub Actions has a third option: `services:` in the workflow starts containers next to the job. It works well, but it exists only there, so you cannot run the same
setup on your laptop.

## Isolation: tests that do not disturb each other

A clean database at the start is not enough. Test A inserts an order, test B counts orders. Run in a different order or in parallel, B fails. There are three common solutions:

| Method | How | Good to know |
| --- | --- | --- |
| Empty the tables | `TRUNCATE` before each test | Simple. Tests in the same database must not run in parallel |
| Transaction per test | Start one, and roll it back at the end | Very fast. Does not work if the code under test commits by itself |
| Database per test file | `CREATE DATABASE test_ab12…` and migrate | Files can run in parallel. Costs a fraction of a second per file |

The lab combines the first and the third: each file creates its own database, and within it the tables are emptied before each test. One Postgres
container is enough for all of them. A container *per test* is almost never necessary.

Do run your **real migrations** when setting up the test database, not a separate schema file. That way, every test run also tests the migrations.

## Tests that fail only sometimes

A flaky test is worse than none, because it teaches the team to ignore red builds. In container environments, the usual causes are:

- **Waiting for a fixed time.** `sleep 5` is enough on your laptop and not on a busy CI machine. Wait for a *condition* instead: a health check, or a loop with
  a deadline.
- **"Started" is mistaken for "ready".** `depends_on` without `condition: service_healthy` waits only for the process to start.
- **Fixed ports.** Two jobs on the same machine both want 5432. Publish no ports, or let Docker choose a free one (`-p 127.0.0.1::5432`).
- **Moving versions.** With `postgres:latest`, your tests change without a commit. Use the version you have in production.
- **Leftovers.** A volume from yesterday contains yesterday's data. Use `tmpfs`, and always run `down`, also after a failure.
- **Time and order.** Tests that depend on the time zone or on rows coming back in a certain order without `ORDER BY`.

If a test fails only in CI, first look at the logs of the *other* containers, for example with `docker compose logs db`. Print them automatically when the job
fails, since the runner is gone afterwards.

## ▶ Walkthrough

<SequencePlayer
  title="Integration tests with Compose"
  :actors="[
    { id: 'ci', label: 'CI job', icon: '🤖' },
    { id: 'dc', label: 'Compose', icon: '🐙' },
    { id: 'db', label: 'Postgres', icon: '🐘' },
    { id: 't', label: 'Tests', icon: '🧪' },
  ]"
  :steps="[
    { from: 'ci', to: 'dc', label: 'up --build --exit-code-from tests', say: 'The CI job uses the same command that you use on your computer.' },
    { from: 'dc', to: 'dc', label: 'build test stage: unit tests', kind: 'self', say: 'Compose builds the test stage. The unit tests run during the build. If one fails, no database is ever started.' },
    { from: 'dc', to: 'db', label: 'start, data in memory', say: 'Postgres starts with its data directory in memory.' },
    { from: 'db', to: 'dc', label: 'healthy', kind: 'res', say: 'The health check asks over TCP every second. Only when it succeeds does Compose go on.' },
    { from: 'dc', to: 't', label: 'start tests', say: 'Now the test container starts, from exactly the stage that was just built.' },
    { from: 't', to: 'db', label: 'CREATE DATABASE, migrate', say: 'Each test file creates its own database and applies the real migrations.' },
    { from: 't', to: 'db', label: 'INSERT with a negative total', say: 'One test deliberately tries to store an invalid value.' },
    { from: 'db', to: 't', label: 'check constraint violated', kind: 'error', say: 'The real database refuses, as the test expects. A mock would have accepted it.' },
    { from: 't', to: 'dc', label: 'exit 0', kind: 'res', say: 'All tests pass, and the container ends with code zero. Compose stops the database.' },
    { from: 'dc', to: 'ci', label: 'exit 0', kind: 'res', say: 'Compose passes the exit code on, and the job is green. After down, nothing is left.' },
  ]"
/>

## Common pitfalls

::: warning Losing the exit code
`docker compose up -d` returns 0 as soon as the containers are started, whatever the tests do. The pipeline is then always green. Use `--exit-code-from` or
`docker compose run`, and check it once with a test that fails on purpose.
:::

::: warning A different database in the tests
SQLite in tests and Postgres in production is convenient until you use `ON CONFLICT`, JSON columns or time zones. With containers there is hardly any reason left for
it. Use the same major version as well.
:::

::: warning Testing an image you do not ship
The `test` stage proves that your *code* works. It says nothing about the final stage, where a file may be missing or the user may lack permissions. Start the
production image at least once before you publish it.
:::

::: warning Mounting the source code in CI
`volumes: ['.:/app']` in the test environment hides what is in the image, including its `node_modules`. Useful during development, but in CI you want to test the image
itself. Keep the two files separate.
:::

## Quiz

<Quiz :questions="[
  { q: 'What does <code>docker compose up --exit-code-from tests</code> do?', options: ['Starts only the service tests', 'Repeats the tests until they succeed', 'Shows the exit codes of all containers', 'Stops everything when a container exits and returns the exit code of tests'], answer: 3, explain: 'This is what lets CI see whether the tests passed. Without it, up runs on, or reports only that the containers were started.' },
  { q: 'Why does the test database use <code>tmpfs</code> and <code>fsync=off</code>?', options: ['It is faster, and the data is thrown away anyway', 'Otherwise Postgres cannot run in a container', 'It makes the tests run in a fixed order', 'It protects the test data from other containers'], answer: 0, explain: 'Without disk access and without waiting for it, setup and tests are considerably faster. For data you want to keep, both would be a serious mistake.' },
  { q: 'The integration tests in one file pass alone, but fail together with others. What is the most likely cause?', options: ['The database image is too old', 'The Docker network is too slow', 'The tests share data in the same tables', 'The tests need more memory'], answer: 2, explain: 'Tests that depend on a shared state influence each other. A database per file, or empty tables before each test, solves it.' },
  { q: 'Your tests run in a container, and you are considering Testcontainers. What speaks against it?', options: ['Testcontainers supports only Java', 'The test container would need access to the Docker socket', 'Testcontainers cannot start Postgres', 'Containers cannot communicate with each other'], answer: 1, explain: 'Access to the socket means practically full control over the host. If the tests run in a container anyway, Compose is the better fit.' },
  { q: 'Which dependency should you usually mock?', options: ['Your Postgres database', 'Your Redis cache', 'The API of an external payment provider', 'Your own migrations'], answer: 2, explain: 'You do not control the external service, and it should not receive test payments. Your own infrastructure is easy to start in a container.' },
]" />

## Key takeaways

- With containers, tests can use the **real database** in the version you run in production. Mock only what you do not control.
- **Unit tests** fit into a build stage, **integration tests** into a throwaway Compose environment.
- `--exit-code-from` or `docker compose run` delivers the **exit code** that CI needs.
- **`tmpfs`** and disabled `fsync` make test databases fast. Health checks make them reliable.
- **Testcontainers** starts containers from the test code: comfortable on a computer or runner, problematic inside a container.
- Isolate tests **by database or by emptied tables**, and wait for conditions rather than for a fixed time.
