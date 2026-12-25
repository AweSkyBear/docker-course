# Lab: a database that survives

> Lose data on purpose, then make sure it never happens by accident: volumes, dumps, archives, a
> bind-mounted site and a permission error you can diagnose in one command.

## Goal

By the end of this lab you will have:

- seen both ways a container loses data, and kept a Postgres database across a container replacement;
- **restored** a dump and a volume archive into new databases, and checked the rows;
- served a website directly from a folder on your machine, read-only;
- fixed an `EACCES` in the image, and repaired a volume that already had it.

<LabLink lab="03-data" :run="['docker volume create dc03-pgdata']" />

All commands work unchanged in bash, zsh and PowerShell. Everything you create starts with `dc03-`,
so cleaning up cannot touch your other work. Long identifiers in the outputs will differ on your
machine.

## Step 1 · Lose a file

Create a container, write a file, and look at the writable layer:

```bash
docker run -d --name dc03-scratch alpine:3.22 sleep 600
docker exec dc03-scratch sh -c "echo hello > /note.txt"
docker diff dc03-scratch
```

```text
A /note.txt
```

Now replace the container, as you would to change a port:

```bash
docker rm -f dc03-scratch
docker run --rm --name dc03-scratch alpine:3.22 cat /note.txt
```

```text
cat: can't open '/note.txt': No such file or directory
```

Same name, same image, new writable layer.

## Step 2 · Keep a database

Look at the two files in `init/`, then start Postgres with a named volume and those files mounted:

```bash
docker volume create dc03-pgdata
docker run -d --name dc03-db -e POSTGRES_PASSWORD=demo-only -e POSTGRES_DB=shop -v dc03-pgdata:/var/lib/postgresql/data -v "${PWD}/init:/docker-entrypoint-initdb.d:ro" postgres:17-alpine
docker exec dc03-db pg_isready -h 127.0.0.1 -U postgres
```

Repeat the last command until it prints `127.0.0.1:5432 - accepting connections`. The first start
takes several seconds because the database is being created. Then:

```bash
docker exec dc03-db psql -U postgres -d shop -c "SELECT * FROM products"
```

```text
 id |    name     | price_cents
----+-------------+-------------
  1 | Anchor      |        4900
  2 | Rope, 20 m  |        1950
  3 | Life jacket |        3500
(3 rows)
```

Add a row of your own, then destroy the container completely and create a new one:

```bash
docker exec dc03-db psql -U postgres -d shop -c "INSERT INTO products (name, price_cents) VALUES ('Compass', 2700)"
docker stop dc03-db
docker rm dc03-db
docker run -d --name dc03-db -e POSTGRES_PASSWORD=demo-only -e POSTGRES_DB=shop -v dc03-pgdata:/var/lib/postgresql/data -v "${PWD}/init:/docker-entrypoint-initdb.d:ro" postgres:17-alpine
docker exec dc03-db psql -U postgres -d shop -c "SELECT count(*) FROM products"
```

(If the last command cannot connect, wait a second and repeat it.) The count is `4`: your row
survived, and the seed did not run again. Confirm why:

```bash
docker logs dc03-db
```

```text
PostgreSQL Database directory appears to contain a database; Skipping initialization
```

Try to delete the volume while it is in use. Docker protects you:

```bash
docker volume rm dc03-pgdata
```

```text
Error response from daemon: remove dc03-pgdata: volume is in use - [dbe98c29664d...]
```

## Step 3 · Dump and restore

Write the dump inside the container, copy it out, and look at its table of contents:

```bash
docker exec dc03-db pg_dump -U postgres -d shop -Fc -f /tmp/shop.dump
docker cp dc03-db:/tmp/shop.dump ./backups/shop.dump
docker exec dc03-db pg_restore --list /tmp/shop.dump
```

The list should include a line with `TABLE DATA public products`. Now restore into a second database
on its own volume. Note that this one gets **no** init scripts; the dump brings the tables:

```bash
docker run -d --name dc03-restored -e POSTGRES_PASSWORD=demo-only -e POSTGRES_DB=shop -v dc03-restored:/var/lib/postgresql/data postgres:17-alpine
docker exec dc03-restored pg_isready -h 127.0.0.1 -U postgres
```

Once it is ready:

```bash
docker cp ./backups/shop.dump dc03-restored:/tmp/shop.dump
docker exec dc03-restored pg_restore -U postgres -d shop --no-owner /tmp/shop.dump
docker exec dc03-restored psql -U postgres -d shop -c "SELECT name FROM products ORDER BY id"
```

Four names, `Compass` included. You now have a tested backup.

## Step 4 · Archive a whole volume

Stop the database so its files are consistent, then let a helper container do the copying:

```bash
docker stop dc03-db
docker run --rm -v dc03-pgdata:/source:ro -v "${PWD}/backups:/backup" alpine:3.22 tar czf /backup/pgdata.tar.gz -C /source .
```

Look in `backups/`: the archive is several megabytes, while the dump was a few kilobytes. The archive
contains the entire server, including its internal tables and logs. Unpack it into a new volume and
start a database on it:

```bash
docker run --rm -v dc03-copy:/target -v "${PWD}/backups:/backup:ro" alpine:3.22 tar xzf /backup/pgdata.tar.gz -C /target
docker run -d --name dc03-copy -v dc03-copy:/var/lib/postgresql/data postgres:17-alpine
docker exec dc03-copy psql -U postgres -d shop -c "SELECT count(*) FROM products"
```

`4` again. You did not pass `POSTGRES_PASSWORD` this time. Why was it not required?

::: details Answer
The variable is needed only to *create* a database. The volume already contains one, so initialisation
is skipped and the stored password applies.
:::

## Step 5 · Serve a site from your folder

```bash
docker run -d --name dc03-site -p 8083:80 -v "${PWD}/site:/usr/share/nginx/html:ro" nginx:alpine
```

Open [http://localhost:8083](http://localhost:8083). Change `v1` to `v2` in `site/index.html`, save,
and refresh the browser. The container was not touched. Now try the other direction:

```bash
docker exec dc03-site touch /usr/share/nginx/html/x
```

```text
touch: /usr/share/nginx/html/x: Read-only file system
```

## Step 6 · Fix a permission error

`permissions/write.mjs` appends a line to `/data/visits.txt`. Build the broken image and run it:

```bash
docker build -t dc03-perm:broken -f permissions/Dockerfile.broken permissions
docker run --rm -v dc03-visits:/data dc03-perm:broken
```

```text
uid 1000 cannot write /data/visits.txt: EACCES
```

Diagnose before you fix. Who owns the directory?

```bash
docker run --rm -v dc03-visits:/data alpine:3.22 ls -ldn /data
```

```text
drwxr-xr-x    2 0        0             4096 Dec 25 19:24 /data
```

Owner `0` (root), process `1000`. Compare the two Dockerfiles in `permissions/`, then build the fixed
one and use a new volume:

```bash
docker build -t dc03-perm:fixed permissions
docker run --rm -v dc03-visits2:/data dc03-perm:fixed
docker run --rm -v dc03-visits2:/data dc03-perm:fixed
```

```text
uid 1000 wrote /data/visits.txt: 1 line(s)
uid 1000 wrote /data/visits.txt: 2 line(s)
```

## Exercises

1. **A new init script.** Create `init/03-extra.sql` with an `INSERT`, then `docker restart dc03-db`.
   Is the row there? How would you apply it to the existing database?

   ::: details Solution
   No: the volume already holds a database, so scripts are skipped. Run the file yourself. It is
   already visible inside the container through the bind mount:
   ```bash
   docker exec dc03-db psql -U postgres -d shop -f /docker-entrypoint-initdb.d/03-extra.sql
   ```
   In a real project this would be a migration. Delete the file afterwards.
   :::

2. **Restore one table.** In `dc03-restored`, drop the `products` table and bring back only that table
   from the dump.

   ::: details Solution
   ```bash
   docker exec dc03-restored psql -U postgres -d shop -c "DROP TABLE products"
   docker exec dc03-restored pg_restore -U postgres -d shop --no-owner -t products /tmp/shop.dump
   docker exec dc03-restored psql -U postgres -d shop -c "SELECT count(*) FROM products"
   ```
   The rows are back. `-t` restores the table and its data only, without the primary key, the unique
   constraint or the automatic `id`: compare `\d products` in both databases. Without `-t` you would get everything.
   :::

3. **Find an orphan.** Start Postgres without `-v`, note its volume, remove the container without `-v`,
   and prove that the volume is still there.

   ::: details Solution
   ```bash
   docker run -d --name dc03-anon -e POSTGRES_PASSWORD=demo-only postgres:17-alpine
   docker inspect -f "{{range .Mounts}}{{.Name}}{{end}}" dc03-anon
   docker rm -f dc03-anon
   docker volume ls
   ```
   The 64-character name from the second command is still listed. Delete it with
   `docker volume rm` and that name. With `docker rm -f -v` it would have gone with the container.
   :::

4. **Repair without rebuilding.** Make `dc03-perm:broken` work on the `dc03-visits` volume.

   ::: details Solution
   ```bash
   docker run --rm -v dc03-visits:/data alpine:3.22 chown -R 1000:1000 /data
   docker run --rm -v dc03-visits:/data dc03-perm:broken
   ```
   It now prints `1 line(s)`. This is the fix for volumes that already contain data. The image should
   be fixed as well, or the next new volume fails again.
   :::

5. **Seed a volume from an image.** Without copying any file by hand, create a volume that contains
   nginx's default pages, and list them.

   ::: details Solution
   ```bash
   docker run --rm -v dc03-web:/usr/share/nginx/html nginx:alpine true
   docker run --rm -v dc03-web:/x alpine:3.22 ls /x
   docker volume rm dc03-web
   ```
   `50x.html` and `index.html`: an empty volume is filled from the image at the mount path. A bind
   mount of an empty folder would have stayed empty.
   :::

## Stretch goals

- Write a script that dumps the database to a file with today's date in its name, restores it into a
  temporary container and fails if the row count is zero.
- Run `dc03-perm:fixed` with `--read-only`. It still works. Why?
- Run the site container with `--mount` instead of `-v`, then misspell the host folder in both forms
  and compare what happens on your platform.

## Clean up

```bash
docker rm -f -v dc03-db dc03-restored dc03-copy dc03-site
docker volume rm dc03-pgdata dc03-restored dc03-copy dc03-visits dc03-visits2
docker rmi dc03-perm:broken dc03-perm:fixed
```

## What you practiced

- Telling the **writable layer** and a **named volume** apart by replacing containers.
- Using the image's **init scripts**, and recognising when they are skipped.
- **Logical and physical backups**, each restored into a new volume and verified.
- **Read-only bind mounts** for files you edit on the host.
- Diagnosing a mount permission error by comparing **numeric uids**.

Next: make containers talk to each other in [Networking](/modules/04-networking/).
