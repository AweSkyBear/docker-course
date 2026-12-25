# Lab 03 · A database that survives

## 1. Goal

Lose data on purpose, keep it with a named volume, back it up two ways, serve a bind-mounted site,
and fix the permission error every non-root container meets sooner or later.

The full walkthrough with explanations is in the course: `docs/modules/03-data/lab.md`.

## 2. Prerequisites

- Docker running (`docker version` shows a Client and a Server)
- Host port 8083 free for the static site (change the left side of `-p 8083:80` if not)
- A terminal in this folder. Commands work in bash, zsh and PowerShell (not in `cmd.exe`)

## 3. Run it

```bash
docker volume create dc03-pgdata
docker run -d --name dc03-db -e POSTGRES_PASSWORD=demo-only -e POSTGRES_DB=shop -v dc03-pgdata:/var/lib/postgresql/data -v "${PWD}/init:/docker-entrypoint-initdb.d:ro" postgres:17-alpine
docker exec dc03-db pg_isready -h 127.0.0.1 -U postgres
docker exec dc03-db psql -U postgres -d shop -c "SELECT * FROM products"
```

Dump and copy out, then restore into a new volume:

```bash
docker exec dc03-db pg_dump -U postgres -d shop -Fc -f /tmp/shop.dump
docker cp dc03-db:/tmp/shop.dump ./backups/shop.dump
docker run -d --name dc03-restored -e POSTGRES_PASSWORD=demo-only -e POSTGRES_DB=shop -v dc03-restored:/var/lib/postgresql/data postgres:17-alpine
docker exec dc03-restored pg_isready -h 127.0.0.1 -U postgres
docker cp ./backups/shop.dump dc03-restored:/tmp/shop.dump
docker exec dc03-restored pg_restore -U postgres -d shop --no-owner /tmp/shop.dump
```

Archive the whole volume (stop the database first):

```bash
docker stop dc03-db
docker run --rm -v dc03-pgdata:/source:ro -v "${PWD}/backups:/backup" alpine:3.22 tar czf /backup/pgdata.tar.gz -C /source .
docker run --rm -v dc03-copy:/target -v "${PWD}/backups:/backup:ro" alpine:3.22 tar xzf /backup/pgdata.tar.gz -C /target
```

Static site and permissions:

```bash
docker run -d --name dc03-site -p 8083:80 -v "${PWD}/site:/usr/share/nginx/html:ro" nginx:alpine
docker build -t dc03-perm:broken -f permissions/Dockerfile.broken permissions
docker run --rm -v dc03-visits:/data dc03-perm:broken   # EACCES
docker build -t dc03-perm:fixed permissions
docker run --rm -v dc03-visits2:/data dc03-perm:fixed   # 1 line(s)
```

`node check.mjs` (optional, needs Node 24) runs all of it with its own names and cleans up.

## 4. Tour

| Path | What it is |
| --- | --- |
| `init/*.sql` | Schema and seed, run by the Postgres image on an empty data directory only |
| `backups/` | Where dumps and archives land; contents are git-ignored |
| `site/` | Static page for the read-only bind mount |
| `permissions/Dockerfile.broken` | Non-root user, `/data` missing from the image: EACCES |
| `permissions/Dockerfile` | Same app, `/data` created and owned by `node` |
| `check.mjs` | Automated check, used by CI |

## 5. Exercises

1. Add `init/03-extra.sql` and restart the database. Why does nothing happen?
2. Restore a single table from the dump.
3. Prove that an anonymous volume is left behind by `docker rm` without `-v`.
4. Repair a root-owned volume without rebuilding the image.
5. Seed a volume from an image's own files.

Solutions are in the lesson page.

## 6. Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `invalid reference format` or a strange path error | You are in `cmd.exe`, or the quotes around `"${PWD}/..."` are missing |
| Git Bash turns `/source` into `C:/Program Files/Git/source` | Prefix the command with `MSYS_NO_PATHCONV=1`, or use PowerShell |
| `container name "/dc03-db" is already in use` | `docker rm -f dc03-db`, then run again |
| `password authentication failed` after changing `POSTGRES_PASSWORD` | The password was stored when the volume was created. Use the old one or start with a new volume |
| `port is already allocated` | Pick another host port, e.g. `-p 8093:80` |

## 7. Clean up

```bash
docker rm -f -v dc03-db dc03-restored dc03-copy dc03-site
docker volume rm dc03-pgdata dc03-restored dc03-copy dc03-visits dc03-visits2
docker rmi dc03-perm:broken dc03-perm:fixed
```

"No such container" or "no such volume" only means you skipped that step.
