# Lab 11 · Seven broken containers

Seven small Compose projects, each with one realistic fault. Diagnose each from the outside, name the
cause, fix it, and only then compare with the reference fix. The guided version, with hints and
solutions, is in the course: *Module 11 → Lab*.

## Run a case

```bash
cd cases/1-vanishes
docker compose up -d --build
docker compose ps -a
```

The app should answer on <http://localhost:8080>. It does not. Find out why.

If port 8080 is taken, set `WEB_PORT` first: `export WEB_PORT=9090` in bash,
`$env:WEB_PORT = '9090'` in PowerShell.

| Case | Reported symptom |
| --- | --- |
| `1-vanishes` | "It starts without any error, and then it is not there" |
| `2-unreachable` | "The log says it is listening, but the browser gets nothing" |
| `3-lost-dependency` | "The shop returns 502, but the prices service is up" |
| `4-killed` | "It dies while starting and the log just stops" |
| `5-no-visits` | "It worked until we added the volume" |
| `6-never-ready` | "The API works fine, but the worker never starts" |
| `7-no-such-file` | "It says the file does not exist. The file exists!" |

## Files in every case

| File | What it is |
| --- | --- |
| `compose.yaml`, `Dockerfile`, `server.mjs` | The broken project. Edit these |
| `compose.fix.yaml` (and sometimes `Dockerfile.fix`) | **Spoiler**: the minimal fix, as an override file |

Try the reference fix with:

```bash
docker compose -f compose.yaml -f compose.fix.yaml up -d --build
```

## The method

```bash
docker compose ps -a                      # 1. state and exit code
docker compose logs                       # 2. what the app said
docker inspect <container>                # 3. what Docker was told, and what it recorded
docker compose exec <service> sh          # 4. look from the inside (if it is running)
docker compose run --rm --entrypoint sh <service>   # 4b. ... or with another command (if it is not)
```

## Exercises

1. For each case, write one sentence: symptom, evidence, cause, fix.
2. Case 4: fix it a second way, without changing the memory limit.
3. Case 7: prove the cause without opening the `Dockerfile`.
4. Add `restart: always` to case 5 and watch `docker compose ps` and `RestartCount` for a minute.
5. Build an eighth case with `read_only: true` and hand it to a colleague.

## Automated check

With Node 24 on the host: `node check.mjs` (all cases, about two minutes) or `node check.mjs 4 7`.
It uses its own project names (`dc11-check-N`) and ports 18111 to 18117, and removes what it created.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `port is already allocated` | Another case is still running (`docker compose ls`), or set `WEB_PORT` |
| Your fix has no effect | Rebuild and recreate: `docker compose up -d --build` |
| Git Bash rewrites `/app/...` into a Windows path | Prefix the command with `MSYS_NO_PATHCONV=1` |

## Clean up

In each case folder you used:

```bash
docker compose down -v --rmi local
```
