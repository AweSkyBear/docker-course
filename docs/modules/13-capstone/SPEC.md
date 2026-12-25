# SPEC — Module 13: Capstone "Dockyard"

Parent: [../../../SPEC.md](../../../SPEC.md) · Authoring rules: [../../SPEC.md](../../SPEC.md) ·
Lab: `labs/13-capstone`

## Product
**Dockyard**: a self-hosted uptime and status board. An admin adds URLs, a worker requests each one every minute, a
page shows what is up. The learner receives the application code and containerizes, hardens and ships it.

## Objectives
Combine modules 01–12 in one system, and practise making and writing down container design decisions.

## Lessons
| File | Must cover | Walkthrough |
| --- | --- | --- |
| `index.md` | What you build, skills mapped to modules, architecture diagram, milestones, time estimate, definition of done. Not a numbered lesson | One check, end to end |
| `01-design.md` | Requirements; container diagram; one image with several commands; networks as a reachability matrix; volumes; secrets; SSRF threat and guard; four short decision records with trade-offs | An SSRF attempt meets three layers |
| `02-build.md` | M1 image, M2 dev stack, M3 health and shutdown, M4 production overlay, M5 hardening, M6 CI, M7 deploy/backup/rollback, M8 optional Kubernetes. Each: goal, requirements, hints, solution in `::: details`, acceptance check | Startup order of the stack |
| `03-ship.md` | Server setup, TLS, first deploy, backups off the host, rollback and migrations, updates, production checklist, limits of the design, where to go next | A bad release rolls back |

There is no `lab.md`: the build guide is the lab.

## Lab — `labs/13-capstone`
- `app/` (api, worker, migrate; only `pg` and `redis`), `web/` (static UI), and the complete reference solution at the root.
- The solution implements M1–M7. `k8s/` (M8) is optional and not covered by `check.mjs`.
- `check.mjs` runs the **production** form (base + overlay) and asserts behaviour, SSRF rules, isolation, hardening,
  graceful shutdown, and backup/restore. It must pass offline once images and npm packages are cached.
- User-supplied URLs: checked by the API (syntax) and by the worker at connect time (address). Private targets need an
  exact `host:port` entry in `ALLOWED_PRIVATE_TARGETS`, which is empty in production.

## Acceptance
- [ ] `node check.mjs` passes.
- [ ] Every excerpt in `02-build.md` matches the file in the lab.
- [ ] Known limits (single host, one shared admin token, no alerting) are stated, not hidden.
