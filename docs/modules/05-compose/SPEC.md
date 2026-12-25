# SPEC — Module 05: Docker Compose

Parent: [../../../SPEC.md](../../../SPEC.md) · Authoring rules: [../../SPEC.md](../../SPEC.md) ·
Lab: `labs/05-compose`

## Objectives
- Translate any `docker run` command into a Compose service, and explain what Compose adds.
- Start dependencies in the right order using health checks and one-off jobs.
- Configure one file for several situations: `.env`, profiles, override files, includes.
- Work in a tight edit-and-see loop, debug in a container, and reset the environment safely.

## Lessons
| File | Must cover | Walkthrough |
| --- | --- | --- |
| `01-compose-basics.md` | `docker run` to YAML; services, networks, volumes; project name; `up`, `down`, `ps`, `logs`, `exec`, `run`; `down -v`; service DNS; recreate semantics; `build` vs `image` | What `docker compose up` does, first and second time |
| `02-startup-and-health.md` | Running vs ready; `healthcheck` syntax and parameters including `start_period`; `depends_on` conditions; `service_completed_successfully` for migrations; `--wait`; retries in the app; restart policies | db, migrate, api in order |
| `03-config-and-profiles.md` | `.env` interpolation vs `env_file` vs `environment`, precedence; `${VAR:?err}`; `config`; profiles; override files and merge rules; `include`; `extends`; anchors and `x-`; secrets and configs | Where one variable's value comes from |
| `04-dev-loop.md` | Bind mount vs `develop.watch` (`sync`, `sync+restart`, `rebuild`); `node --watch`; debugger port; one-off commands; seeding; resetting state | Editing a source file, then a dependency |

## Lab — `labs/05-compose`
"Guestbook": `web` (nginx, static files, proxy to the API), `api` (Node with `pg`), `db` (Postgres),
`migrate` (one-off), `redis` (optional page counter), `seed` (profile `seed`), `adminer` (profile
`tools`). `compose.yaml` holds what is always true, `compose.override.yaml` the development settings
(watch, `node --watch`, debugger, database port). `package-lock.json` is committed, and packages are
installed inside the image only.

## Acceptance
- [ ] `node check.mjs` exits 0 and removes its project, volumes and images.
- [ ] `docker compose config -q` succeeds with and without the override file.
- [ ] The stack starts with no `.env` file present.
- [ ] The database, Adminer and debugger ports bind to `127.0.0.1`.
