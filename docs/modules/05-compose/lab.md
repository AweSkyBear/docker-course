# Lab: a full-stack dev environment

> Start a five-service application with one command, break it to see how the pieces depend on each
> other, and turn it into an environment you would enjoy working in every day.

## Goal

By the end of this lab you will have:

- started **db → migrate → api → web** in the right order, controlled by health checks;
- stopped individual services and seen which failures the application survives;
- edited the page and the API and watched the changes arrive **without a rebuild**;
- used a **profile**, an **override file**, a one-off **seed** job and a complete reset;
- added a feature including its database migration.

<LabLink lab="05-compose" :run="['docker compose up -d --build --wait']" />

You need no Node on your machine. The packages are installed inside the image. If port 8080 is taken,
copy `.env.example` to `.env` and change `WEB_PORT`.

## Step 1 · Read before you run

Open `compose.yaml` and answer these questions before you start anything:

1. Which services start with a plain `docker compose up`, and which do not?
2. In which order do they start, and what does each wait for?
3. Which of them can the `web` container reach?
4. Which ports are open on your machine if you use `compose.yaml` alone?

::: details Answers
1. `web`, `api`, `migrate`, `db` and `redis` start. `seed` and `adminer` have a profile.
2. `db` and `redis` first. `migrate` waits until `db` is healthy. `api` waits until `migrate` has
   finished with exit code 0 and `redis` is healthy. `web` waits until `api` is healthy.
3. Only `api`: they share the network `front`. The database and Redis are on `back`.
4. Only 8080. The debugger and database ports are in `compose.override.yaml`.
:::

Compare your answers with Compose's own view. Find the service `api` in the output, and check where its
`command` comes from:

```bash
docker compose config
```

## Step 2 · Start everything

```bash
docker compose up -d --build --wait
docker compose ps -a
```

The first run builds two images and takes a minute or so. Afterwards the status column should show:

| Service | Status |
| --- | --- |
| `db`, `redis`, `api`, `web` | `Up ... (healthy)` |
| `migrate` | `Exited (0)` |

`Exited (0)` is correct for `migrate`: it is a job, and it has done its work.

```bash
docker compose logs --no-log-prefix migrate
```

```text
applied 001_entries.sql
applied 002_entries_created_at_index.sql
migrations done (2 applied)
```

Open [http://localhost:8080](http://localhost:8080). The page greets you and counts visits, but the
guestbook is empty. Fill it with sample data:

```bash
docker compose run --rm seed
docker compose run --rm seed
```

```text
seeded 3 entries
nothing to do: 3 entries already there
```

(Compose also prints lines about the dependencies it checks.) Reload the page and sign the guestbook
yourself.

## Step 3 · Break things

**Is the data safe?** Remove all containers and start again:

```bash
docker compose down
docker compose up -d --wait
```

Your entry is still there, because `down` keeps the volume. And the visit counter? Think about it, then
check.

::: details Answer
The counter starts again at 1. The `redis` service has no named volume. The Redis image declares an
anonymous one, but the new container gets a new one. For a counter of no importance that is a deliberate
choice. For the database it would be a disaster.
:::

**What can fail?** Stop Redis and reload the page, then do the same with the database:

```bash
docker compose stop redis
curl.exe http://localhost:8080/api/info
docker compose start redis
docker compose stop db
curl.exe http://localhost:8080/api/entries
docker compose start db
curl.exe http://localhost:8080/api/entries
```

```text
{"greeting":"Welcome aboard","visits":null}
{"error":"database unavailable"}
```

(Use `curl` outside Windows PowerShell.) Without Redis the guestbook works and simply shows no counter.
Without the database the API cannot do its job, but it says so cleanly, does not crash, and reconnects
as soon as the database is back. Compose had no part in that: look at `api/src/db.mjs` and
`api/src/counter.mjs`.

## Step 4 · The development loop

Start watch mode in a second terminal in the same folder, and leave it running:

```bash
docker compose watch
```

1. **The page.** Change the heading in `web/public/index.html` and reload the browser. The action is
   `sync`, and nginx serves the new file immediately.
2. **The API.** In `api/src/server.mjs`, change `greeting: GREETING` to
   `greeting: GREETING.toUpperCase()`. Reload the page after a second. The file was synced, and
   `node --watch` restarted the process. `docker compose logs --tail 5 api` shows it.
3. **The nginx configuration.** Add the line `add_header X-Lab "05";` inside the `server` block of
   `web/default.conf`, above the first `location`. Watch reports a sync and a restart. Check with
   `curl.exe -I http://localhost:8080/api/info`.

Look at the watch terminal after each change: it names the service and the action. Undo your changes
when you are done, and stop watch with Ctrl+C.

## Step 5 · Tools on demand

```bash
docker compose --profile tools up -d
```

Open Adminer at [http://localhost:8081](http://localhost:8081). System *PostgreSQL*, server `db`, user
`guestbook`, password `demo-only`, database `guestbook`. (The first start pulls an image of about 45 MB,
compressed.) Look at the table `schema_migrations`: this is how `migrate` knows what is already done.

Stop it again without touching the rest:

```bash
docker compose --profile tools rm --stop --force adminer
```

If you only need a quick query, you do not need Adminer at all:

```bash
docker compose exec db psql -U guestbook -d guestbook -c "SELECT author, message FROM entries"
```

## Step 6 · Without the development settings

```bash
docker compose -f compose.yaml up -d --wait
docker compose -f compose.yaml ps
```

`api` and `db` were recreated: no `node --watch`, no debugger, no database port. The same file you develop
with also describes the plain setup, and the difference is one file. Go back with
`docker compose up -d --wait`.

## Exercises

1. **A migration.** Give every entry an optional `mood` (a short text), and return it from
   `GET /entries`. Existing entries must survive.

   ::: details Solution
   Create `api/migrations/003_entries_mood.sql`:
   ```sql
   ALTER TABLE entries ADD COLUMN mood text CHECK (length(mood) <= 20);
   ```
   Add `mood` to the column list of the `SELECT` in `api/src/server.mjs`. Migrations are part of the
   image, so rebuild:
   ```bash
   docker compose up -d --build --wait
   docker compose logs --no-log-prefix migrate
   ```
   The log ends with `applied 003_entries_mood.sql` and `migrations done (1 applied)`. The first two were
   not run again. An init script would have done nothing here, because the volume is not empty.
   :::

2. **A secret.** Give Postgres its password as a file instead of an environment variable. Why is it not
   enough to change only the `db` service?

   ::: details Solution
   Create `secrets/db_password.txt` containing `demo-only`, and in `compose.yaml`:
   ```yaml
   services:
     db:
       environment:
         POSTGRES_PASSWORD_FILE: /run/secrets/db_password   # replaces POSTGRES_PASSWORD
       secrets: [db_password]

   secrets:
     db_password:
       file: ./secrets/db_password.txt
   ```
   Then run `docker compose up -d --wait`. This works because the volume already has the same password.
   The API, `migrate` and `seed` still receive theirs through `PGPASSWORD`, so
   `docker compose exec api env` still reveals it. To finish the job, let those services use the secret
   too, and have `db.mjs` read the file and pass `password` to the pool. In a real project, add
   `secrets/` to `.gitignore`.
   :::

3. **A broken health check.** In the `db` health check, replace `pg_isready` with `pg_isreadyy`, and start
   the stack. What does Compose report, how long does it take, and where do you find the actual cause?

   ::: details Solution
   After roughly 50 seconds (the start period, then 15 failed checks at intervals of 2 seconds) Compose
   gives up: `dependency failed to start: container dc-05-guestbook-db-1 is unhealthy`. The cause is in the
   results of the check:
   ```bash
   docker inspect -f "{{json .State.Health}}" dc-05-guestbook-db-1
   ```
   You will find `pg_isreadyy: not found`. The database itself was fine all along, as
   `docker compose logs db` shows. A wrong check looks exactly like a broken service.
   :::

4. **Two copies.** Run a second, independent guestbook next to the first one, without changing any file.

   ::: details Solution
   Use a different project name and different ports. In bash:
   ```bash
   WEB_PORT=8090 docker compose -p guestbook-two -f compose.yaml up -d --build --wait
   ```
   In PowerShell, set the variable first: `$env:WEB_PORT='8090'`, and remove it afterwards with
   `Remove-Item Env:WEB_PORT`. With `-f compose.yaml` the debugger and database ports are not published, so
   only one port has to differ. The second guestbook is empty: it has its own volume. Remove it with
   `docker compose -p guestbook-two -f compose.yaml down -v --rmi local`.
   :::

5. **A breakpoint.** Attach your editor to the API and stop when somebody signs the guestbook.

   ::: details Solution
   Use the `launch.json` from [lesson 4](/modules/05-compose/04-dev-loop), with `localRoot` pointing to
   `labs/05-compose/api` relative to the folder you have open. Set a breakpoint in the
   `'POST /entries'` handler in `src/server.mjs`, start the configuration and submit the form. If you use
   Chrome, open `chrome://inspect` and choose the target there.
   :::

## Stretch goals

- Give Redis a named volume so that the counter survives `down`.
- Require the password: replace `:-demo-only` with `:?` and a helpful message, and see what a new
  colleague would experience.
- Add a service `backup` under a profile of its own that writes a `pg_dump` to a mounted folder.

## Clean up

```bash
docker compose --profile "*" down -v --rmi local
```

This removes the containers, networks, images and volumes of this project, and nothing else.

## What you practiced

- Reading a Compose file, and checking it with `docker compose config`.
- **Health-gated startup** with a migration job, and scripting it with `--wait`.
- Telling apart what **Compose** guarantees (order) and what the **application** must handle (failures).
- A fast loop with **watch**, and development settings in an **override file**.
- **Profiles**, one-off jobs, and running two copies with different project names.

Your images work, but they are not yet fit for production. That is next, in
[Production Dockerfiles](/modules/06-production-dockerfiles/).
