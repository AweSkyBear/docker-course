# SPEC — Module 07: BuildKit & Buildx

Parent: [../../../SPEC.md](../../../SPEC.md) · Authoring rules: [../../SPEC.md](../../SPEC.md) ·
Lab: `labs/07-buildkit`

## Objectives
- Explain what BuildKit does with a Dockerfile (frontend, LLB, graph) and read its output.
- Distinguish the layer cache from cache mounts and use both.
- Use secrets during a build without leaving them in the image, and prove it.
- Export files instead of images; bring in extra contexts and verified downloads.
- Build multi-platform images by emulation, cross-compilation or native nodes, and know when to use which.
- Describe several images in one Bake file and share a build cache between machines.

## Lessons
| File | Must cover | Walkthrough |
| --- | --- | --- |
| `01-buildkit.md` | Frontend / LLB / DAG; parallel stages; `# syntax=`; `--progress=plain`; cache mounts for npm, pip, go, apt; bind mounts; layer cache vs cache mount; builders and drivers; `docker buildx du`; heredocs; `--check` | A build as a graph |
| `02-secrets-and-outputs.md` | Why `ARG` leaks (`docker history`); `type=secret`; `type=ssh`; named contexts; `--output` local and tar; `ADD --checksum` | A secret mount during `RUN` |
| `03-multi-platform.md` | Manifest lists; `--platform`; QEMU vs cross-compilation (`BUILDPLATFORM`, `TARGETARCH`) vs native nodes; containerd store vs `docker-container` driver; `imagetools inspect`; exec format error | Pulling and building for two platforms |
| `04-bake.md` | `docker-bake.hcl` targets, groups, `inherits`, variables, matrix; Compose files as input; `--print`; remote cache backends `gha`, `registry`, `inline` | One bake command, several images |

## Lab — `labs/07-buildkit`
- Two bundled Node services from one Dockerfile; a cache mount proven with `--network=none`; a leaking `ARG` against a secret
  mount; artefact export; a Bake file with two default targets; the two-platform release is optional.

## Acceptance
- `node check.mjs` proves the offline install, the leak, the absence of the leak, the export and both images.
- No required step downloads an image over 100 MB.
