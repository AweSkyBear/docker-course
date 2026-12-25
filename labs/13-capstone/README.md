# Lab 13: Dockyard, a self-hosted status board

Containerize, harden and ship a five-service app. You get the application code; the containers are your job.
The guide with goals, hints and checkpoints is module 13 of the course site
(`docs/modules/13-capstone/02-build.md`).

| Service | Image | Job |
| --- | --- | --- |
| `proxy` | nginx, unprivileged | The only published port. Serves `web/`, forwards `/api/` |
| `api` | ours | REST API: list, add, remove, check now |
| `worker` | ours, other command | Requests every monitored URL once a minute and stores the result |
| `db` | postgres:17-alpine | The truth |
| `cache` | redis:7-alpine | Cached status list, wake-up signal for the worker. Optional at runtime |
| `migrate` | ours, other command | One-off: applies `app/migrations/*.sql`, then exits |

## Two ways to work

**Build mode.** Copy only the application into an empty folder and write everything else yourself:

```bash
mkdir dockyard
cp -r app web dockyard/
```

**Study mode.** Read the solution in this folder milestone by milestone, run it, do the exercises.

## Run the solution

```bash
docker compose up -d --build --wait
```

Open http://localhost:8080 (another port: set `WEB_PORT`). Add `http://api:3000/healthz` to let Dockyard watch
itself, then any public site. Development needs no admin token.

```bash
docker compose watch                  # save a file in app/src or web and it is live
docker compose logs -f api worker
docker compose down                   # keeps the data; add -v to delete this lab's volume too
```

## Check it

```bash
node check.mjs
```

Builds the production images, starts the production stack on port 18131 with throwaway secrets, runs 32 checks
(behaviour, SSRF rules, hardening, shutdown, backup and restore) and removes what it created. Needs Node 24.
To check your own work, copy `check.mjs` into your folder. It expects the file, service and variable names used here.

## Tour

| File | Look for |
| --- | --- |
| `Dockerfile` | Five stages; the final one contains no `RUN` |
| `.dockerignore` | Ignores everything, then allows three folders |
| `compose.yaml` | Four networks, file secrets, dependency order, `watch` |
| `compose.prod.yaml` | `!reset`, images by tag, limits, log rotation, read-only |
| `docker-bake.hcl` | `test`, default and `release` targets |
| `proxy/default.conf` | `resolver` plus a variable, so redeploys do not cause a 502 |
| `app/src/target.mjs` | The SSRF guard |
| `scripts/` | `deploy.sh`, `backup.sh`, `restore.sh` for a Linux server |
| `github-workflow/ci.yml` | Push a candidate, test that image, then promote it |
| `k8s/` | Optional Kubernetes manifests |

## Run it like production

On Linux, macOS, or Git Bash/WSL on Windows:

```bash
mkdir -p secrets/prod
openssl rand -hex 24 > secrets/prod/db_password.txt
openssl rand -hex 24 > secrets/prod/admin_token.txt
chmod 700 secrets && chmod 444 secrets/prod/*.txt
cp .env.prod.example .env.prod         # set REGISTRY

REGISTRY=ghcr.io/your-name TAG=v1 docker buildx bake --load
SKIP_PULL=1 sh scripts/deploy.sh v1    # SKIP_PULL: use the images you just built
```

The production overlay uses the same project name, and so the same volume, as the development stack. The password is
stored in the volume when it is first created: run `docker compose down -v` first if you started the dev stack here.

## Exercises

1. Add a second worker with `docker compose up -d --scale worker=2 --wait` and show from the logs that no URL is checked twice.
2. Delete npm from the runtime image. Does the image shrink? Does a vulnerability scan report less?
3. Break a release on purpose and watch `scripts/deploy.sh` roll back.
4. Put Caddy in front of the proxy for automatic HTTPS (see `03-ship.md`).

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `port is already allocated` | `WEB_PORT=8090 docker compose up -d` (PowerShell: `$env:WEB_PORT = '8090'`) |
| `password authentication failed for user "dockyard"` | The volume was created with another password. `docker compose down -v` deletes the lab's data and starts over |
| api restarts with `EACCES ... /run/secrets/...` | The secret file is not readable for UID 1000: `chmod 444` the file, `chmod 700` its folder |
| `blocked: host resolves to a private address` | Working as designed. For one internal target set `ALLOWED_PRIVATE_TARGETS=host:port` |
| Every site is down with `ENOTFOUND` | The worker has no internet or DNS. It must be on the `egress` network |

## Clean up

```bash
docker compose down -v --rmi local
docker image rm dockyard/dockyard-app:dev dockyard/dockyard-proxy:dev   # only if you ran bake
```
