# SPEC — Module 11: Operating Containers

Parent: [../../../SPEC.md](../../../SPEC.md) · Authoring rules: [../../SPEC.md](../../SPEC.md) ·
Lab: `labs/11-operations`

## Objectives
- Keep logs useful and bounded: stdout/stderr contract, drivers, rotation, delivery modes.
- Set memory, CPU and PID limits on purpose, size runtime heaps to match, and read the metrics.
- Debug any broken container with one repeatable method instead of guessing.
- Keep a single Docker host healthy: restarts, upgrades, disk, backups, hardening.

## Lessons
| File | Must cover | Walkthrough |
| --- | --- | --- |
| `01-logging.md` | stdout/stderr contract; `json-file` (no rotation by default), `local`, `journald`, remote drivers, Loki; `max-size`/`max-file`; `daemon.json` applies to new containers only; structured logs; blocking vs non-blocking; multi-line; dual logging | A log line from `console.log` to `docker logs` |
| `02-limits-and-metrics.md` | `--memory`, `--memory-swap`, `--cpus`, `--pids-limit`; Compose; kernel OOM vs in-process OOM; heap sizing for Node and JVM; throttling; `docker stats`/`events`; cAdvisor + Prometheus + Grafana; what to alert on | A memory leak meets a limit |
| `03-debugging.md` | State → exit code → logs → inspect → inside → network → host; exit codes; crash loops; `docker debug`; sidecar sharing namespaces; distroless; entrypoint override; `docker diff`; symptom table | Debugging a crash loop |
| `04-reliability-and-disk.md` | Restart policies and backoff; health checks do not restart; `live-restore`; safe upgrades; `system df`; build cache GC; targeted prune; VHDX growth; backups; host checklist; automatic updaters | A safe image upgrade with rollback |

## Lab
Seven small Compose projects in `cases/`, each with one realistic fault and a `compose.fix.yaml` override
as reference solution: background process (exit 0), loopback bind, wrong host name, kernel OOM kill,
volume permissions, wrong health check port, CRLF entrypoint. `check.mjs` proves that every broken case
fails as described and every fix works. The CRLF case is produced inside its Dockerfile, because
`.gitattributes` enforces LF.

## Acceptance
- [ ] Output shown in the docs comes from real runs, with IDs and sizes marked as approximate.
- [ ] `node check.mjs` passes and leaves no containers, volumes, networks or images behind.
- [ ] No instruction in the module runs a blanket prune.
