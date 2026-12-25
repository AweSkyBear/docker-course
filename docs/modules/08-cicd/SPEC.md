# SPEC — Module 08: Containers in CI/CD

Parent: [../../../SPEC.md](../../../SPEC.md) · Authoring rules: [../../SPEC.md](../../SPEC.md) ·
Lab: `labs/08-cicd`

## Objectives
- Test against real dependencies in containers, isolated and repeatable, and avoid the usual causes of flakiness.
- Write a GitHub Actions workflow that builds, caches, tags and pushes images with minimal permissions.
- Tag so that every image can be traced to a commit; build once and promote by digest.
- Deploy to a single server, verify health, roll back, and change the database schema without breaking the rollback.

## Lessons
| File | Must cover | Walkthrough |
| --- | --- | --- |
| `01-testing-with-containers.md` | Test levels with real dependencies; `--exit-code-from`, `--wait`; tmpfs databases; Testcontainers with example; test stage; flakiness; isolation | Integration tests with Compose |
| `02-github-actions.md` | checkout → setup-buildx → login → metadata → build-push; `packages: write` and `GITHUB_TOKEN`; `type=gha,mode=max`; platforms and matrix; pull requests without push; pinning by SHA | From push to GHCR |
| `03-release-and-deploy.md` | Build once, promote by digest; sha + semver tags; retention; Compose over SSH / Docker context; zero-downtime options on one host; rollback; expand/contract | Deploy, failure, rollback |

Action versions: checkout v7, setup-node v7, setup-buildx v4, setup-qemu v4, login v4, metadata v6, build-push v7
(checked December 2026).

## Lab — `labs/08-cicd`
- Orders API with unit tests (in the image build) and integration tests (Compose, Postgres on tmpfs).
- `pipeline.mjs` simulates test → build → push to a local registry → deploy by digest → rollback.
- `github-workflow/ci.yml` is the equivalent workflow. It lives outside `.github/` so that it does not run in this repository.

## Acceptance
- `node check.mjs` proves two releases, an automatic rollback of a broken one, a manual rollback without a build, surviving
  data and a pipeline that stops on a failing unit test.
