# SPEC — Module 02: Building Images

Parent: [../../../SPEC.md](../../../SPEC.md) · Authoring rules: [../../SPEC.md](../../SPEC.md) ·
Lab: `labs/02-building-images`

## Objectives
- Write a Dockerfile from an empty file, and explain what each instruction does.
- Order instructions so that everyday edits rebuild in seconds.
- Decide between CMD and ENTRYPOINT, and between ARG and ENV, and configure an image from outside.
- Tag, push and pull images, and know when a digest is needed.

## Lessons
| File | Must cover | Walkthrough |
| --- | --- | --- |
| `01-first-dockerfile.md` | FROM, WORKDIR, COPY, RUN, EXPOSE, CMD; build context; `.dockerignore`; build and run a tiny `node:http` app | `docker build`, step by step |
| `02-layers-and-cache.md` | Layers; ordering; what invalidates the cache; `docker history`; deletes do not shrink; `--no-cache`, `--pull`; combining apt/apk steps | Two builds, two orders |
| `03-cmd-entrypoint-env.md` | Shell vs exec form; ENTRYPOINT + CMD table; ENV vs ARG; runtime configuration; entrypoint scripts with `exec "$@"` | Container start with an entrypoint script |
| `04-tags-and-pushing.md` | Tag semantics; the `latest` trap; login; Docker Hub and GHCR; a local `registry:3`; digests; platform mismatch | Push, then pull on another machine |

## Lab — `labs/02-building-images`
A quote board with no dependencies and a simulated five-second install. The learner writes the Dockerfile and
`.dockerignore`, fixes the order, configures the app through the environment, and pushes to a local registry
on port 5001 (5000 is often taken on macOS). Names are prefixed `dc02-`; `check.mjs` uses `dc02-check-*` and
ports 18021 and 18022.

## Out of scope (link forward)
Multi-stage builds, non-root users, health checks (06); cache mounts, build secrets, multi-platform builds (07);
publishing from CI (08); signing (10).

## Acceptance
- `node check.mjs` proves that a code edit repeats the install with the naive file and not with the solution.
- No lesson suggests putting a secret in ARG or ENV.
