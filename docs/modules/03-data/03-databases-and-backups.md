# Databases, backups & restores

> After this lesson you can run Postgres in a container with initial data, back it up in two ways,
> restore it into a fresh volume, and move to a new major version without losing anything.

## Why it matters

A teammate edits the SQL file that creates the tables, restarts the database container, and nothing
changes. They restart it again. They change the password in the environment variable, and now the new
password is rejected and the old one still works. Eventually they find `docker volume rm` in a forum
answer. Everything works again, and the only copy of the test data is gone.

Each step was reasonable and based on one missing fact: the environment variables and SQL files of a
database image are used **once**, when the data directory is empty. This lesson explains that rule,
and then the thing that would have made the mistake harmless: a backup you have restored before.

## Running Postgres properly

```bash
docker run -d --name db -e POSTGRES_PASSWORD=demo-only -e POSTGRES_DB=shop -v pgdata:/var/lib/postgresql/data -p 127.0.0.1:5432:5432 postgres:17-alpine
```

Four parts deserve attention:

- **The volume** is named, and mounted at the path the image documents.
- **`127.0.0.1:`** publishes the port on your own machine only. Without it, the database is offered to
  every machine that can reach yours ([module 04](/modules/04-networking/01-ports-and-localhost)).
- **The tag** names a major version. With `postgres:latest`, a routine pull could bring a version that
  cannot read your data.
- **The password** is a demo value on the command line. That is acceptable on a laptop and nowhere
  else; [module 10](/modules/10-security/03-secrets) shows the alternatives.

::: warning The path changed in Postgres 18
Images up to 17 keep their data in `/var/lib/postgresql/data`. From 18 on, the image uses a
version-specific subdirectory, and you mount the parent: `-v pgdata:/var/lib/postgresql`. Check the
image documentation when you change the major version.
:::

## Init scripts run once

The image's start script looks for files in `/docker-entrypoint-initdb.d` and runs `*.sql`,
`*.sql.gz` and `*.sh` in alphabetical order. That is why the files are usually numbered:

```text
init/
  01-schema.sql
  02-seed.sql
```

```bash
docker run -d --name db -e POSTGRES_PASSWORD=demo-only -e POSTGRES_DB=shop -v pgdata:/var/lib/postgresql/data -v "${PWD}/init:/docker-entrypoint-initdb.d:ro" postgres:17-alpine
docker logs db
```

```text
/usr/local/bin/docker-entrypoint.sh: running /docker-entrypoint-initdb.d/01-schema.sql
CREATE TABLE

/usr/local/bin/docker-entrypoint.sh: running /docker-entrypoint-initdb.d/02-seed.sql
INSERT 0 3
```

On the next start with the same volume, the log says:

```text
PostgreSQL Database directory appears to contain a database; Skipping initialization
```

This is a safety feature: you would not want a restart to run `CREATE TABLE` or reset a password. It
applies to `POSTGRES_USER`, `POSTGRES_PASSWORD` and `POSTGRES_DB` as well. They describe the database
to *create*, not the one to use. The images for MySQL, MariaDB and MongoDB work the same way.

If an init script fails halfway, you are left with a partly initialised volume, and the next start
skips the rest. While developing, remove the volume and start again. For changes to a database that
already holds data, use **migrations**: numbered change scripts that your application applies in
order. Init scripts are for a first start, not for schema changes. You will build a migration step in
[module 05](/modules/05-compose/02-startup-and-health).

### When is it ready?

"Container is running" and "database accepts connections" are different moments, a few seconds
apart. During initialisation Postgres even starts a temporary server for your scripts, stops it, and
starts the real one. That temporary server listens on a Unix socket only, so ask over TCP to avoid a
false yes:

```bash
docker exec db pg_isready -h 127.0.0.1 -U postgres
```

```text
127.0.0.1:5432 - accepting connections
```

## Backup 1: a logical dump

A **logical backup** asks the running database for its contents, as SQL or in a compact archive.
Postgres ships `pg_dump`, and it is in the image, in exactly the version that matches your server:

```bash
docker exec db pg_dump -U postgres -d shop -Fc -f /tmp/shop.dump
docker cp db:/tmp/shop.dump ./shop.dump
```

`-Fc` selects the compressed custom format, which `pg_restore` can read selectively. The dump is a
consistent snapshot, taken without stopping anything.

To restore, start a new database on a **new volume** and load the file:

```bash
docker run -d --name db2 -e POSTGRES_PASSWORD=demo-only -e POSTGRES_DB=shop -v pgdata2:/var/lib/postgresql/data postgres:17-alpine
docker cp ./shop.dump db2:/tmp/shop.dump
docker exec db2 pg_restore -U postgres -d shop --no-owner /tmp/shop.dump
docker exec db2 psql -U postgres -d shop -c "SELECT count(*) FROM products"
```

(Wait for `pg_isready` between the first two commands.)

::: warning Do not redirect a dump in PowerShell
Many guides use `docker exec db pg_dump ... > shop.dump`. In Windows PowerShell 5.1, `>` treats the
bytes as text and re-encodes them, so the archive is corrupt, and you find out when you need it.
Writing the file inside the container and fetching it with `docker cp` works in every shell.
:::

`pg_dump` covers one database. Roles and other server-wide settings need `pg_dumpall --globals-only`.

## Backup 2: a cold copy of the volume

A **physical backup** copies the data files themselves. It works for any software, whether or not it
has a dump tool. You need a container that mounts the volume and a host folder, and `tar`:

```bash
docker stop db
docker run --rm -v pgdata:/source:ro -v "${PWD}/backups:/backup" alpine:3.22 tar czf /backup/pgdata.tar.gz -C /source .
docker start db
```

Read the middle line slowly, because the pattern is useful for far more than databases. A throwaway
Alpine container sees the volume at `/source` (read-only) and your folder at `/backup`, writes one
archive, and disappears. Restoring is the same picture in reverse:

```bash
docker run --rm -v pgdata-copy:/target -v "${PWD}/backups:/backup:ro" alpine:3.22 tar xzf /backup/pgdata.tar.gz -C /target
```

**Stop the database first.** A running database keeps recent changes in memory and writes to several
files that belong together. `tar` reads them one after another, so a copy of a running database mixes
moments in time. It may start, may refuse, or may be quietly wrong. `docker stop` lets Postgres
finish and close its files properly.

| | Logical dump | Cold volume copy |
| --- | --- | --- |
| Database keeps running | Yes | No |
| Restores into a newer major version | Yes | No, same major version only |
| Single tables | Yes, with `pg_restore -t` | No |
| Works for any software | No, needs a dump tool | Yes |
| Large databases | Slow to restore | Faster |

For everyday work, use the dump. For large production databases there is a third family, continuous
archiving with point-in-time recovery (pgBackRest, WAL-G, or your cloud provider's version), which
can restore to any minute.

::: tip 🌉 Bridge
A dump is like exporting a document as text: any version of any editor can open it. A volume copy is
like copying the program's internal project folder while the program is closed: complete and fast,
but only the same version can be trusted to open it.
:::

### A backup is something you have restored

A file called `backup.tar.gz` is a hope. It becomes a backup when you have restored it somewhere and
queried the result. Docker makes this test very cheap: a new container, a new volume, a minute of
work, no risk to the original. Do it when you set up the backup, and automate it if the data matters.
Then store copies on another machine. A dump on the same disk as the volume shares its fate.

## Upgrading to a new major version

Within a major version (17.4 to 17.6), the data files are compatible. Pull the new image and replace
the container.

Between major versions (17 to 18) the file format changes, and the new server refuses to start on old
files with a message such as `database files are incompatible with server`. That refusal does no
damage, and you can go back to the old image. The straightforward route:

1. Take a dump from the old container, and check that it is not empty.
2. Start the **new** version with a **new** volume (mind the changed path in 18).
3. Restore the dump, then test your application against it.
4. Keep the old volume until you are certain. It is your way back.

`pg_upgrade` converts files in place and is faster for big databases, but it needs both versions
installed, which is awkward with official images.

## Should production databases run in containers?

There is no single right answer, but the reasoning is quite stable. The container is not the
problem: a process in a container uses the disk through a volume with very little overhead. What
matters is everything *around* the database: backups, restore tests, failover, monitoring, upgrades
at 3 a.m.

| Situation | Reasonable choice |
| --- | --- |
| Development, tests, CI | A container, always |
| Small self-hosted service, one server | A container with a volume, off-site backups and tested restores |
| Business-critical data, small team | A managed database. You are paying for the operations |
| Kubernetes with an experienced team | An operator such as CloudNativePG |

What you should not do is run a production database in a container with nobody responsible for its
backups, and call that "simple".

## ▶ Walkthrough

<SequencePlayer
  title="Back up, restore elsewhere, verify"
  :actors="[
    { id: 'you', label: 'you', icon: '🧑‍💻' },
    { id: 'old', label: 'db', icon: '🐘' },
    { id: 'file', label: 'shop.dump', icon: '📄' },
    { id: 'fresh', label: 'db2 + new vol', icon: '🐘' },
  ]"
  :steps="[
    { from: 'you', to: 'old', label: 'pg_dump -Fc -f /tmp/shop.dump', say: 'You run pg dump inside the database container, so the tool version matches the server.' },
    { from: 'old', to: 'old', label: 'consistent snapshot', kind: 'self', say: 'Postgres reads everything as of one moment. Other clients keep reading and writing meanwhile.' },
    { from: 'old', to: 'file', label: 'docker cp to the host', say: 'Docker cp brings the archive to the host byte for byte, with no shell redirection that could damage it.' },
    { from: 'you', to: 'fresh', label: 'run with a new, empty volume', say: 'You start a second Postgres with a new volume. The volume is empty, so the image creates the database shop.' },
    { from: 'you', to: 'fresh', label: 'pg_isready -h 127.0.0.1', say: 'You wait until it accepts TCP connections, which happens only after initialisation is complete.' },
    { from: 'file', to: 'fresh', label: 'docker cp + pg_restore', say: 'The archive goes into the new container and pg restore recreates tables, data and indexes.' },
    { from: 'you', to: 'fresh', label: 'SELECT count(*)', say: 'You query the restored database and compare with the original.' },
    { from: 'fresh', to: 'you', label: '4 rows', kind: 'res', say: 'The numbers match. Now it is a backup and not just a file.' },
  ]"
/>

## Common pitfalls

::: warning Changing POSTGRES_PASSWORD on an existing volume
The variable is read only when the database is created. To change the password of an existing one, run
`ALTER USER postgres PASSWORD '...'` inside it.
:::

::: warning Editing init scripts and restarting
They are skipped as soon as the volume holds a database. In development, delete the volume by name if
you can afford to lose the data. Otherwise write a migration.
:::

::: warning Copying the files of a running database
`tar` or `docker cp` on a live data directory can produce an archive that looks fine and is broken.
Stop the container, or use the database's own dump tool.
:::

::: warning Trusting an untested backup
Empty dumps, wrong database names and expired credentials are all found in one minute by restoring,
or on the worst day of the year by needing to.
:::

## Quiz

<Quiz :questions="[
  { q: 'You add a new file to <code>/docker-entrypoint-initdb.d</code> and restart the container. The volume already has a database. What happens?', options: ['Only the new script runs', 'All scripts run again', 'No script runs', 'Postgres refuses to start'], answer: 2, explain: 'Init scripts run only when the data directory is empty. The log says that initialization is skipped.' },
  { q: 'Why run <code>pg_dump</code> through <code>docker exec</code> instead of installing it on the host?', options: ['The version always matches the server', 'It is the only way to connect to Postgres', 'It avoids the need for a user name', 'It makes the dump file smaller'], answer: 0, explain: 'The image contains the client tools of the same version, and nobody has to install anything. An older pg_dump refuses to dump a newer server.' },
  { q: 'What must you do before archiving a database volume with <code>tar</code>?', options: ['Publish the port of the database', 'Change the owner of all files to root', 'Remove the container and its image', 'Stop the database container'], answer: 3, explain: 'A live database changes several related files while tar reads them. Stopping it gives you one consistent state on disk.' },
  { q: 'You start <code>postgres:18</code> on a volume created by version 17. What do you expect?', options: ['It converts the files automatically', 'It does not use the old data as it is', 'It deletes the old files and starts empty', 'It works, because volumes are portable'], answer: 1, explain: 'Major versions use different on-disk formats, and 18 also changed the path. Dump from the old version and restore into a new volume.' },
  { q: 'When does a dump file count as a backup?', options: ['When it is larger than zero bytes', 'When it is stored in a named volume', 'When it was restored and checked', 'When pg_dump exits without output'], answer: 2, explain: 'Only a restore proves that the file is complete and that you know the procedure. A new container and volume make that test cheap.' },
]" />

## Key takeaways

- Init scripts and `POSTGRES_*` variables apply only when the data directory is **empty**.
- Pin the **major version** and mount the volume at the path documented for it.
- **`pg_dump` + `docker cp`** gives a portable backup from a running server, safely in any shell.
- A **helper container with `tar`** backs up any volume. Stop the database first.
- Major upgrades: dump, new version, **new volume**, restore, and keep the old volume for a while.
- A backup you have never restored is a guess.
