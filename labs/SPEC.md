# SPEC — Hands-on labs

Scope: everything under `labs/`. Parent: [../SPEC.md](../SPEC.md).

## 1. Conventions

* Each lab is **self-contained**: a learner can open only that folder.
* **Docker is the only requirement.** Never require npm install on the host. Sample apps are
  zero-dependency ESM JavaScript (`server.mjs`, `node:http`) unless the lab needs a library.
* Images: `node:24-alpine`, `postgres:17-alpine`, `redis:7-alpine`, `nginx:alpine`, `alpine:3.22`.
  Avoid multi-hundred-MB images in required steps; say so when an optional step pulls one.
* `compose.yaml` sets `name: dc-NN-…`. Hand-run containers, images, volumes and networks are prefixed
  `dcNN-` so cleanup never touches anything else. **Never** tell learners to run
  `docker system prune -a --volumes`; clean up by name.
* Host ports are overridable: `'${WEB_PORT:-8080}:80'`. Databases publish on `127.0.0.1` only, or not at all.
* LF line endings. Demo credentials are obviously fake.

## 2. Layout

```
labs/NN-slug/
  README.md      ← terse version of lab.md: goal, run it, tour, exercises, troubleshooting, clean up
  check.mjs      ← zero-dependency automated check (Node 24): builds, runs, asserts, cleans up
  compose.yaml, Dockerfile, .dockerignore, app files…
```

## 3. check.mjs

* `node check.mjs` proves the lab's reference solution works. Exit 0 = pass. Used by CI.
* Uses `node:child_process` `spawnSync('docker', [...args])` (never a shell string, so it works on
  Windows), high host ports (`18000 + NN*10 + n`), and unique names (`dcNN-check-…`).
* Fails early with a clear message if `docker info` fails.
* Prints `✔ description` / `✘ description` per assertion, cleans up its own resources in `finally`
  (containers, networks, volumes, and the images it built), aims for under 60 s with warm images.
* Polls with a deadline instead of fixed sleeps.
