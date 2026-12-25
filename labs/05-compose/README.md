# Lab 05 · Guestbook: a full-stack dev environment

## 1. Goal

Run a small application (nginx, Node API, Postgres, migrations, Redis) with one command, develop in it
with Compose watch, and use profiles, overrides and one-off jobs.

```text
browser ──► web (nginx) ──/api/──► api (Node) ──► db (Postgres)
            static page               └────────► redis (page counter, optional)

startup:  db healthy ──► migrate exits 0 ──► api healthy ──► web
```

The full walkthrough with explanations is in the course: `docs/modules/05-compose/lab.md`.

## 2. Prerequisites

- Docker with Compose v2 (`docker compose version`)
- Free ports 8080, 5433 and 9229 (8081 for Adminer). To change them, copy `.env.example` to `.env`
- Nothing else: npm packages are installed inside the image

## 3. Run it

```bash
docker compose up -d --build --wait
docker compose ps -a
docker compose run --rm seed
```

Open http://localhost:8080. Then:

```bash
docker compose watch                          # sync edits; stop with Ctrl+C
docker compose --profile tools up -d          # Adminer on http://localhost:8081
docker compose -f compose.yaml up -d --wait   # without the development settings
```

Adminer login: system PostgreSQL, server `db`, user `guestbook`, password `demo-only`, database
`guestbook`.

`node check.mjs` (optional, needs Node 24) starts a separate copy of the project, tests it and removes it.

## 4. Tour

| Path | What it is |
| --- | --- |
| `compose.yaml` | The stack: health checks, dependencies, networks, profiles |
| `compose.override.yaml` | Development only: watch rules, `node --watch`, debugger, database port |
| `.env.example` | Everything you can change |
| `api/src/` | Server, database pool, counter, migration and seed scripts |
| `api/migrations/` | Numbered SQL files, each applied once |
| `web/` | nginx configuration and the static page |
| `check.mjs` | Automated check, used by CI |

## 5. Exercises

1. Add a migration and a new field.
2. Move the database password into a Compose secret.
3. Break the health check of the database and read what Compose reports.
4. Run a second, independent copy of the stack at the same time.
5. Set a breakpoint in the API.

Solutions are in the lesson page.

## 6. Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `port is already allocated` | Copy `.env.example` to `.env` and change `WEB_PORT`, `DB_PORT` or `DEBUG_PORT` |
| `dependency failed to start` | `docker compose ps -a`, then `docker compose logs db migrate` |
| `password authentication failed` | You changed `DB_PASSWORD` after the volume was created. Change it back, or `docker compose down -v` (deletes the entries) |
| Edits have no effect | `docker compose watch` must be running. Otherwise `docker compose up -d --build` |
| `network ... has active endpoints` on `down` | Adminer is still running: `docker compose --profile tools down` |

## 7. Clean up

```bash
docker compose --profile "*" down -v --rmi local
```

This removes the containers, networks, images and the database volume of this project only.
