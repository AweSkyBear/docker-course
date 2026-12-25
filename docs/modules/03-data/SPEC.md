# SPEC — Module 03: Data & Volumes

Parent: [../../../SPEC.md](../../../SPEC.md) · Authoring rules: [../../SPEC.md](../../SPEC.md) ·
Lab: `labs/03-data`

## Objectives
- Predict which files survive when a container is stopped, removed or replaced.
- Choose between a named volume, a bind mount and tmpfs, and write each one with `-v` and `--mount`.
- Diagnose permission errors on mounts by comparing numeric uids.
- Run Postgres with persistent data, back it up two ways and prove the backup restores.

## Lessons
| File | Must cover | Walkthrough |
| --- | --- | --- |
| `01-volumes.md` | Writable layer, copy-on-write, `docker diff`; named vs anonymous volumes; `-v` vs `--mount`; prepopulation of empty volumes; inspect, lifecycle, sharing between containers | A write to an image file, then a write to a volume |
| `02-bind-mounts.md` | Dev use; mounts hide image contents (`node_modules` trap); read-only; tmpfs; uid/gid problems on Linux and with volumes; Windows/macOS file sharing speed and events; path syntax per shell | A non-root process hitting EACCES, then the fix |
| `03-databases-and-backups.md` | Postgres init scripts and the empty-volume rule; `pg_dump`/`pg_restore`; cold tar copy with a helper container; major-version upgrades; databases in production containers | Dump, new volume, restore, verify |

## Lab — `labs/03-data`
Plain `docker` commands only. Lose data without a volume, keep it with one, dump and restore into a new
volume, archive a stopped volume with `tar`, serve a read-only bind-mounted site, fix EACCES for a
non-root image. All commands run unchanged in bash and PowerShell.

## Acceptance
- [ ] `node check.mjs` exits 0 and leaves no `dc03-check-*` resources.
- [ ] No binary dump is ever created with `>` on the host (Windows PowerShell 5.1 corrupts it).
- [ ] Volume deletion is always by name; no `prune` with volumes.
- [ ] The Postgres 17 vs 18 mount path difference is stated.
