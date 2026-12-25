# Module 13 · Capstone: Dockyard

> Take a real application you did not write, and give it everything this course taught you: images, a dev stack,
> hardening, a pipeline, a deployment and a way back.

## What you'll build

**Dockyard** is a small status board you host yourself. You add URLs, a worker requests each one every minute, and a
page shows what is up, what is down, how fast it answered and the uptime of the last 24 hours.

You receive the finished application code: an API, a worker, a migration script and a static web page. What is
missing is everything around it. There is no Dockerfile, no Compose file, no proxy, no pipeline. That is the job, and
it is a realistic one: most container work is done on code somebody else wrote.

| Service | Runs | Reachable from outside? |
| --- | --- | --- |
| `proxy` | nginx: serves the web page, forwards `/api/` | Yes, the only published port |
| `api` | Node: add, list and remove URLs, "check now" | No |
| `worker` | Node: requests the URLs, stores results | No, but it can reach the internet |
| `db` | PostgreSQL 17: monitors and check results | No |
| `cache` | Redis 7: cached status list, wake-up signal | No |
| `migrate` | Node, one-off: creates and updates tables, then exits | No |

<LabLink lab="13-capstone" :run="['docker compose up -d --build --wait', 'node check.mjs']" />

## What you'll learn

Nothing new in isolation. The point is making the pieces fit.

| Part of Dockyard | Lesson to revisit |
| --- | --- |
| One image for three processes, small and non-root | [Multi-stage builds](/modules/06-production-dockerfiles/01-multi-stage) |
| Start order, migrations before the API | [Startup order & health checks](/modules/05-compose/02-startup-and-health) |
| Edit code and see it live | [The development loop](/modules/05-compose/04-dev-loop) |
| Dev file plus production overlay | [Config, profiles & multiple files](/modules/05-compose/03-config-and-profiles) |
| nginx in front, no port on the API | [One front door](/modules/04-networking/03-reverse-proxy) |
| Clean exit on `docker stop` | [PID 1, signals & health checks](/modules/06-production-dockerfiles/03-signals-and-health) |
| Read-only, no capabilities, separate networks | [Least privilege at runtime](/modules/10-security/02-least-privilege) |
| Password and token as files | [Secrets that stay secret](/modules/10-security/03-secrets) |
| Two images, one command, two platforms | [Bake](/modules/07-buildkit/04-bake) |
| Test the image, then promote that image | [Tags, promotion & deploying](/modules/08-cicd/03-release-and-deploy) |
| Memory limits and log rotation | [Limits & metrics](/modules/11-operations/02-limits-and-metrics) |
| Backup, restore, rollback | [Databases, backups & restores](/modules/03-data/03-databases-and-backups) |

## Why it matters

Each module had a lab built around one idea. Real systems do not stay in their lane: the read-only filesystem from
module 10 breaks the health file from module 6, the internal network from module 4 breaks the worker that needs the
internet, and a backup script is worth nothing until you have restored from it. You learn those interactions only by
building something with all of it at once.

## Architecture

```text
                 browser
                    │  :8080
 ┌──────────────────▼───────────────────┐
 │ proxy   nginx, UID 101, static files │  networks: public, app
 └──────────────────┬───────────────────┘
                    │  /api/
              ┌─────▼─────┐                        the internet
              │    api    │  app, data                  ▲
              └──┬─────┬──┘                             │ egress
                 │     │                          ┌─────┴─────┐
                 │     │                          │  worker   │  data, egress
                 │     │                          └──┬─────┬──┘
   ┌─────────────▼─────┼─────────────────────────────▼──┐  │
   │ db   PostgreSQL 17, volume db-data                 │  │  data
   └─────────────▲─────┼────────────────────────────────┘  │
                 │     │   ┌───────────────────────────────▼┐
          ┌──────┴──┐  └───►  cache   Redis 7, no volume    │  data
          │ migrate │      └────────────────────────────────┘
          └─────────┘  data
```

## ▶ Walkthrough

<SequencePlayer
  title="From Add to a green badge"
  :actors="[
    { id: 'web', label: 'Browser', icon: '🌐' },
    { id: 'proxy', label: 'proxy', icon: '🚪' },
    { id: 'api', label: 'api', icon: '🖥️' },
    { id: 'data', label: 'db + cache', icon: '🗄️' },
    { id: 'worker', label: 'worker', icon: '⚙️' },
  ]"
  :steps="[
    { from: 'web', to: 'proxy', label: 'POST /api/monitors', say: 'You type a URL and press Add. The browser only ever talks to the proxy, the one container with a published port.' },
    { from: 'proxy', to: 'api', label: 'forward over the app network', say: 'nginx looks up the name api through the Docker DNS server and forwards the request over an internal network.' },
    { from: 'api', to: 'data', label: 'INSERT INTO monitors', say: 'The api checks the shape of the URL and stores it. PostgreSQL holds the truth.' },
    { from: 'api', to: 'data', label: 'LPUSH wake', kind: 'event', say: 'It also pushes a wake-up signal into Redis. This is only a hint. If Redis is down, the worker still finds the new row on its next round.' },
    { from: 'api', to: 'web', label: '201 Created', kind: 'res', say: 'The answer goes back at once. Nobody waits for the target site.' },
    { from: 'data', to: 'worker', label: 'BRPOP returns', kind: 'event', say: 'The worker was blocked on Redis and wakes up.' },
    { from: 'worker', to: 'data', label: 'claim due monitors', say: 'It claims everything that is due. Row locks make sure that a second worker would skip these rows.' },
    { from: 'worker', to: 'worker', label: 'GET https://example.com', kind: 'self', say: 'It resolves the name, refuses private addresses, and sends one request through the egress network.' },
    { from: 'worker', to: 'data', label: 'INSERT INTO checks, drop cache', say: 'The result is stored and the cached list is deleted, so the next read is fresh.' },
    { from: 'web', to: 'proxy', label: 'GET /api/monitors', say: 'The page refreshes every five seconds and the badge turns green.' },
  ]"
/>

## Lessons

| Page | What you do |
| --- | --- |
| [Requirements & container design](/modules/13-capstone/01-design) | Decide images, networks, volumes and secrets before writing YAML |
| [Build guide (milestones)](/modules/13-capstone/02-build) | Seven milestones and an optional eighth, each with a check |
| [Ship it & production checklist](/modules/13-capstone/03-ship) | A server, TLS, backups, rollback, and what is still missing |

## Milestones

| # | Milestone | You have |
| --- | --- | --- |
| M1 | Image | One tested, non-root image for api, worker and migrate |
| M2 | Compose dev stack | The whole system from one command, with live reload |
| M3 | Health and shutdown | A stack that knows when it is ready and stops without losing work |
| M4 | Production overlay | Immutable tags, limits, log rotation, no builds |
| M5 | Hardening | Read-only, no capabilities, four networks, secrets as files |
| M6 | CI | Candidate image, tested and scanned, then promoted |
| M7 | Deploy, back up, roll back | Three scripts you have seen work, including the failure path |
| M8 | Kubernetes (optional) | The same images on a cluster |

## Time estimate

About 8 to 12 hours if you build everything yourself, spread over several sessions. Reading the solution milestone by
milestone and doing the exercises takes 3 to 4 hours.

## Prerequisites

Modules 01 to 08 for M1 to M6, modules 10 and 11 for M4, M5 and M7, module 12 for M8. You need Docker and a terminal.
Node 24 on the host is only needed for `check.mjs`. A server is optional: M7 can be done entirely on your machine.

## Definition of done

- [ ] `docker compose up -d --build --wait` gives a working board on a clean machine.
- [ ] Only the proxy publishes a port. The proxy cannot reach the database, the API cannot reach the internet.
- [ ] No container of yours runs as root, and the production ones have a read-only filesystem.
- [ ] `http://db:5432` and `http://169.254.169.254` are refused, and you can explain which layer refuses them.
- [ ] `docker compose stop api worker` ends with exit code 0 for both, in well under ten seconds.
- [ ] You have deleted the data and restored it from a backup.
- [ ] You have deployed a broken version and seen the previous one come back.
- [ ] `node check.mjs` passes.

Start with [Requirements & container design](/modules/13-capstone/01-design).
