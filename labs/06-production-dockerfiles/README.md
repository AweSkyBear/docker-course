# Lab 06 · From naive to production image

One small Express + TypeScript API, two Dockerfiles. Build both, compare them on size, cache, user,
health and stop time, then fix what the naive one gets wrong. Full guide: `docs/modules/06-production-dockerfiles/lab.md`.

## Run it

```bash
docker build -f Dockerfile.naive -t dc06-links:naive .
docker build -t dc06-links:prod .
docker image ls dc06-links

docker run -d --name dc06-naive -p 8081:3000 dc06-links:naive
docker run -d --name dc06-prod  -p 8082:3000 dc06-links:prod
docker ps --filter name=dc06          # only dc06-prod reports (healthy)

docker stop dc06-naive                # about 10 s, exit 137
docker stop dc06-prod                 # about 1 s or less, exit 0
```

The naive image uses `node:24-slim` (about 80 MB to download). The full `node:24` makes the difference far more
dramatic, but costs over 1 GB of disk: change the `FROM` line if you want to see it.

## Tour

| File | What it is |
| --- | --- |
| `Dockerfile.naive` | One stage, `COPY . .` first, dev dependencies, root, a start script without `exec` |
| `Dockerfile` | Four stages, cached installs, non-root, `HEALTHCHECK`, exec-form `CMD` |
| `src/server.ts` | The API: `/`, `/slow?ms=`, `/livez`, `/readyz`, and a SIGTERM handler that drains |
| `start.sh` | The innocent-looking script that breaks `docker stop` |
| `check.mjs` | `node check.mjs` verifies all of it (`SKIP_NAIVE=1` skips the slim download) |

## Exercises

1. Repair the naive image's stop time by changing one word in `start.sh`.
2. Run the naive image with `--init`. It stops fast. Is it graceful?
3. Keep the npm download cache between builds with a cache mount.
4. Make the root filesystem read-only and see whether the app cares.
5. Switch the runtime stage to a distroless base (downloads about 55 MB).

Solutions are in the lab page.

## Troubleshooting

- **Port already allocated**: change the left side of `-p 8082:3000`.
- **`Cannot find module` with a stray `\r` in the path**: `start.sh` was saved with Windows (CRLF) line endings. Save it with LF.
- **Container name in use**: run the clean-up commands below.

## Clean up

```bash
docker rm -f dc06-naive dc06-prod
docker image rm dc06-links:naive dc06-links:prod
```
