# Lab 08 · A build, test and release pipeline

A small orders API with Postgres, tests at two levels, and a pipeline that you can run on your own machine:
test → build once → push → deploy by digest → roll back. Full guide: `docs/modules/08-cicd/lab.md`.

## Run it

```bash
# Tests only
docker compose -f compose.test.yaml up --build --exit-code-from tests --attach tests
docker compose -f compose.test.yaml down

# The pipeline (needs Node 24 on your machine; the lab page shows the plain docker commands)
node pipeline.mjs ship 1.0.0
node pipeline.mjs ship 1.1.0 --break     # an image that never becomes ready: watch the automatic rollback
node pipeline.mjs status
node pipeline.mjs rollback
```

Ports can be changed with `API_PORT` (8080) and `REGISTRY_PORT` (5508). The pipeline starts a local registry (`registry:3`, about 20 MB).

## Tour

| File | What it is |
| --- | --- |
| `src/`, `migrations/` | The API and its database schema |
| `test/unit/` | Pure logic, run during the image build |
| `test/integration/` | The API against a real Postgres; each test file has its own database |
| `Dockerfile` | Stages `deps`, `test`, `runtime` |
| `compose.test.yaml` | Throwaway test environment, database in memory |
| `compose.deploy.yaml` | What runs on the "server": images only, no `build:` |
| `pipeline.mjs` | The pipeline as a script |
| `github-workflow/ci.yml` | The same as a GitHub Actions workflow, to copy into a repository of your own |
| `check.mjs` | `node check.mjs` runs everything in a temporary copy |

## Exercises

1. Break a unit test, then an integration test. At which point does the pipeline stop each time?
2. Add a migration that is compatible with the previous release, then roll back.
3. Write a migration that breaks the rollback, and explain why.
4. Copy the workflow into a repository of your own and publish an image to GHCR.
5. Pin the actions in the workflow to commit SHAs.

Solutions are in the lab page.

## Troubleshooting

- **Port is already allocated**: set `API_PORT` or `REGISTRY_PORT`.
- **`ship` fails after a change to the database password**: Postgres reads it only when the volume is created. Run `node pipeline.mjs down`.
- **The integration tests cannot find the database**: start them with `compose.test.yaml`, not directly with Node.

## Clean up

```bash
node pipeline.mjs down
docker compose -f compose.test.yaml down --rmi local
```
