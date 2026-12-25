# SPEC — Module 06: Production Dockerfiles

Parent: [../../../SPEC.md](../../../SPEC.md) · Authoring rules: [../../SPEC.md](../../SPEC.md) ·
Lab: `labs/06-production-dockerfiles`

## Objectives
- Split build-time from run-time with multi-stage builds, and use stages for tests and debugging.
- Choose a base image on evidence (size, libc, tooling, patch cadence) and measure what makes an image big.
- Make a container stop gracefully: PID 1 rules, exec form, `exec`, `--init`, drain code, `STOPSIGNAL`.
- Report health truthfully with `HEALTHCHECK`, and separate liveness from readiness.
- Write an idiomatic production Dockerfile for Node, Python, Go, Java and static sites.

## Lessons
| File | Must cover | Walkthrough |
| --- | --- | --- |
| `01-multi-stage.md` | Build vs runtime deps; `COPY --from` a stage and an external image; `--target`; test stage; unused stages are skipped | Stages feeding a final image |
| `02-base-images.md` | debian / slim / alpine / distroless / scratch / hardened; musl vs glibc; tags vs digests; `docker history`, `docker image ls`; size table; what makes images big | Finding and removing weight |
| `03-signals-and-health.md` | PID 1 signal rule; shell form differences between shells; npm as PID 1; `exec`; tini; zombies; drain code; `STOPSIGNAL`; stop timeout; health check without curl; liveness vs readiness | `docker stop` with and without a forwarding PID 1 |
| `04-recipes-by-language.md` | Node + TypeScript, Python with uv and pip, Go to scratch/distroless, Java JRE with extracted layers and jlink, static site on unprivileged nginx; reason for each choice | One pattern, five toolchains |

## Lab — `labs/06-production-dockerfiles`
- Express + TypeScript API; `Dockerfile.naive` (`node:24-slim`, root, start script) vs `Dockerfile` (multi-stage alpine).
- Learner compares size, cache behaviour, user, health and stop time.

## Acceptance
- `node check.mjs` proves: cached install after a source edit, uid 1000, healthy status, exit 0 in under 3 s, no
  compiler in the image, smaller than the naive image, naive image killed with 137.
- Sizes and timings in the text are marked approximate and come from real runs or the registry.
