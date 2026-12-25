# SPEC — Docker Course: from first container to production

> Master specification. Each part has its own `SPEC.md` (see [Spec index](#spec-index)).
> When a part's SPEC conflicts with this file, **this file wins**.

## 1. Goal

Take a developer who has never used Docker and make them **confident at every level**: run and build
containers (beginner), compose environments and ship production-grade images through CI
(intermediate), then understand the internals, secure, operate and orchestrate them (advanced).

## 2. Audience & assumptions

| They already know | They probably don't know (yet) |
| --- | --- |
| One programming language, enough JavaScript to read a 30-line server | What a container is, or why it is not a VM |
| Basic terminal use (`cd`, `ls`, running a command) | Linux processes, signals, users, namespaces |
| Git basics, what a web server, port and database are | Images, layers, volumes, registries, Compose |

Each concept is introduced by **bridging from something a developer already knows**
(`::: tip 🌉 Bridge`), e.g. "a registry is npm for whole environments".

## 3. Learning format (per lesson)

Text + narrated walkthrough + practice: **Why it matters** → **Concepts** → **▶ Walkthrough**
(`<SequencePlayer>`) → optional **🎬 Watch** (verified videos only) → **Common pitfalls** →
**Quiz** → **Key takeaways**. Every module ends with a **hands-on lab** in `labs/NN-*`.

## 4. Curriculum

The order is deliberate: **run → build → persist → connect → compose → harden images → build engine →
pipeline → internals → security → operations → orchestration → capstone.**

| # | Level | Module | Lab | Depends on |
| --- | --- | --- | --- | --- |
| 00 | 🌱 Beginner | Start Here | — | — |
| 01 | 🌱 Beginner | Your First Containers | `01-first-containers` | 00 |
| 02 | 🌱 Beginner | Building Images | `02-building-images` | 01 |
| 03 | 🌱 Beginner | Data & Volumes | `03-data` | 01, 02 |
| 04 | 🌱 Beginner | Networking | `04-networking` | 01, 02 |
| 05 | ⚙️ Intermediate | Docker Compose | `05-compose` | 02–04 |
| 06 | ⚙️ Intermediate | Production Dockerfiles | `06-production-dockerfiles` | 02 |
| 07 | ⚙️ Intermediate | BuildKit & Buildx | `07-buildkit` | 06 |
| 08 | ⚙️ Intermediate | Containers in CI/CD | `08-cicd` | 05, 06 |
| 09 | 🚀 Advanced | Container Internals | `09-internals` | 01–04 |
| 10 | 🚀 Advanced | Container Security | `10-security` | 06, 09 |
| 11 | 🚀 Advanced | Operating Containers | `11-operations` | 05, 06 |
| 12 | 🚀 Advanced | Orchestration & Kubernetes | `12-orchestration` | 05, 06, 11 |
| 13 | 🚀 Advanced | Capstone: Dockyard | `13-capstone` | all |

Plus **Reference**: decision guides, cheat sheets, troubleshooting by symptom, glossary, resources.

## 5. Tech choices

| Concern | Choice | Reason |
| --- | --- | --- |
| Course site | VitePress 1.6 | Markdown + Vue components, static, free hosting |
| Learner requirement | **Docker only**; Node 24 optional (for `check.mjs`) | The course teaches Docker, not Node |
| Sample apps | Zero-dependency `node:http` JavaScript (`.mjs`) unless a lesson needs otherwise | Nothing to distract from Docker |
| Base images | `node:24-alpine`, `postgres:17-alpine`, `redis:7-alpine`, `nginx:alpine`, `alpine:3.22` | Small and consistent across modules |
| Compose file | `compose.yaml`, no `version:` key, Compose v2 (`docker compose`) | Current standard |
| CI | GitHub Actions + GHCR | Free for public repos |
| Kubernetes | k3s running in a container | No extra install |

## 6. Facts all authors must agree on

* `docker` CLI → `dockerd` → `containerd` → `containerd-shim` → `runc`. BuildKit is the default builder.
* `docker stop`: SIGTERM, 10 s grace, SIGKILL. Exit codes: 125 daemon error, 126 not executable,
  127 not found, 137 = 128+9 SIGKILL (often OOM), 143 = 128+15 SIGTERM.
* `localhost` inside a container is the container. DNS by name works on **user-defined** networks only.
* `-p 8080:80` publishes on **all** interfaces; `-p 127.0.0.1:8080:80` on loopback only.
* `EXPOSE` documents; it does not publish. `ARG`/`ENV` are not for secrets.
* `postgres:17` data path is `/var/lib/postgresql/data` (18+ images changed the layout: mount
  `/var/lib/postgresql`).
* The classic image store and the containerd image store report sizes differently, so exact sizes vary:
  give approximate sizes and tell the learner to measure.
* Windows and macOS run containers inside a Linux VM (Docker Desktop uses WSL 2 on Windows).

## 7. Definition of done

- [ ] Every lesson in `docs/.vitepress/course.ts` exists and follows the template (`npm run verify:lessons`).
- [ ] Every module has `SPEC.md`, `index.md`, lessons and `lab.md`.
- [ ] Every lab's `node check.mjs` passes on a machine with Docker.
- [ ] Every video ID is verified (`npm run verify:videos`).
- [ ] `npm run docs:build` succeeds with no dead links.

## Spec index

| Part | Spec |
| --- | --- |
| Site & authoring | [docs/SPEC.md](docs/SPEC.md) |
| Labs | [labs/SPEC.md](labs/SPEC.md) |
| Start Here | [docs/start/SPEC.md](docs/start/SPEC.md) |
| Modules 01–13 | `docs/modules/NN-*/SPEC.md` |
| Reference | [docs/reference/SPEC.md](docs/reference/SPEC.md) |
