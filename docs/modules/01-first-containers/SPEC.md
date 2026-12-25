# SPEC — Module 01: Your First Containers

Parent: [../../../SPEC.md](../../../SPEC.md) · Authoring rules: [../../SPEC.md](../../SPEC.md) ·
Lab: `labs/01-first-containers`

## Objectives
- Explain what a container is, and how it differs from a virtual machine, without jargon.
- Read any image name, pull images, and tell image, container and registry apart.
- Run containers with the everyday flags of `docker run`, and find out what an image expects.
- Follow a container through its lifecycle, read logs and exit codes, and clean up without collateral damage.

## Lessons
| File | Must cover | Walkthrough |
| --- | --- | --- |
| `01-what-is-a-container.md` | "Works on my machine"; process with a fence; VM vs container; Linux VM on Windows and macOS; namespaces and cgroups in one paragraph, linking to module 09; when not to use one | The same app on two machines |
| `02-images-and-registries.md` | Image vs container; anatomy of an image name; tags, `latest`, digests; Docker Hub, official images; pull; layers intro; rate limits | `docker pull` with a shared layer |
| `03-docker-run.md` | Foreground vs `-d`; `--name`, `--rm`, `-it`, `-p`, `-e`, `-v` preview; command override; `--restart` teaser; reading an image's docs | A published port, request by request |
| `04-inspect-and-clean-up.md` | Lifecycle states; `ps -a`, `logs`, `exec`, `cp`, `inspect --format`, `stats`; stop vs kill; exit codes; `rm`, `image rm`; safe pruning | Diagnosing a container that exits |

## Lab — `labs/01-first-containers`
nginx edited through `exec` and lost on recreate; `cp` and a bind mount; interactive Alpine; Postgres and
Redis with environment variables; three containers that exit immediately; cleanup by name.
Containers are prefixed `dc01-`; `check.mjs` uses `dc01-check-*` and port 18011.

## Acceptance
- No Dockerfile is needed anywhere in this module.
- `node check.mjs` passes and leaves no containers or volumes behind.
- Every command works in PowerShell and bash.
