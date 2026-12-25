# Docker Course: from first container to production

A free, hands-on Docker course in three levels: beginner, intermediate and advanced.

**14 modules · 12 module labs · a five-service capstone.**
Every lesson combines **text**, an **animated narrated walkthrough**, a **quiz** and progress
tracking; some add a curated video.

| # | Module | Lab |
| --- | --- | --- |
| | **🌱 Beginner** | |
| 00 | Start Here: setup & the Docker mental model | — |
| 01 | Your First Containers: images, `docker run`, logs, exec, cleanup | run, break and explore |
| 02 | Building Images: Dockerfiles, cache, CMD vs ENTRYPOINT, registries | containerize a web app |
| 03 | Data & Volumes: volumes, bind mounts, databases, backups | a database that survives |
| 04 | Networking: ports, DNS, reverse proxies | wire up three containers |
| | **⚙️ Intermediate** | |
| 05 | Docker Compose: health-gated startup, profiles, watch | full-stack dev environment |
| 06 | Production Dockerfiles: multi-stage, base images, signals, health | naive to production image |
| 07 | BuildKit & Buildx: cache mounts, secrets, multi-platform, Bake | faster, safer builds |
| 08 | Containers in CI/CD: testing, GitHub Actions, releases | build, test and release pipeline |
| | **🚀 Advanced** | |
| 09 | Container Internals: namespaces, cgroups, OverlayFS, runc | build a container by hand |
| 10 | Container Security: least privilege, secrets, supply chain | harden a container |
| 11 | Operating Containers: logs, limits, debugging, disk | seven broken containers |
| 12 | Orchestration & Kubernetes: pods, probes, rollouts | Kubernetes in a container |
| 13 | Capstone: **Dockyard**, a self-hosted status board | reference implementation |

## For learners

Open the site, start at **Start Here**, and run the labs from [`labs/`](labs). Labs need only Docker;
Node 24 is optional, for the automated `check.mjs` scripts:

```bash
cd labs/05-compose
node check.mjs
```

## Run the site locally

```bash
npm install
npm run docs:dev        # http://localhost:5180
```

Other scripts: `npm run docs:build`, `npm run docs:preview`, `npm run verify:lessons` (every lesson and
lab exists and has its building blocks) and `npm run verify:videos` (every YouTube ID still exists).

## Deploy for free

1. Push this folder to a **public** GitHub repository (branch `main`).
2. **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Push to `main`. [`deploy-docs.yml`](.github/workflows/deploy-docs.yml) builds and publishes to
   `https://<user>.github.io/<repo>/`, and lab links point to your repo automatically.

Cloudflare Pages, Vercel and Netlify also work: build with `npm run docs:build`, publish
`docs/.vitepress/dist`, and set `COURSE_REPO=https://github.com/<user>/<repo>`.

[`labs-ci.yml`](.github/workflows/labs-ci.yml) runs every lab's check against a real Docker engine.

## Specs & contributing

The course is spec-driven: [SPEC.md](SPEC.md) (master), [docs/SPEC.md](docs/SPEC.md) (site and authoring),
[labs/SPEC.md](labs/SPEC.md) (labs), plus one `SPEC.md` per module. The curriculum's single source of
truth is [`docs/.vitepress/course.ts`](docs/.vitepress/course.ts).

## License

Course text: CC BY 4.0 · Code: MIT. (Adjust to taste before publishing.)
