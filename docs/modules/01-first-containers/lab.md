# Lab: run, break and explore containers

> Run a web server, a Linux shell, a database and a cache without installing them, lose a change on
> purpose, and find out why three containers refuse to stay up.

## Goal

By the end of this lab you will have:

- served a page with nginx, changed it in **three** ways, and seen which change survives;
- looked around in a throwaway Linux system;
- run Postgres and Redis, each with one command;
- diagnosed three failing containers using only their state, exit code and logs;
- removed everything you created, and nothing else.

<LabLink lab="01-first-containers" :run="['docker run -d --name dc01-web -p 8080:80 nginx:alpine']" />

All containers in this lab have names that start with `dc01-`, so you can recognize them later. IDs, dates and sizes in the
expected output will differ on your machine. The four images need roughly 600 MB of disk space.

::: tip Windows
Use PowerShell or WSL. If you prefer Git Bash, run `export MSYS_NO_PATHCONV=1` first. Otherwise it rewrites arguments such as
`/usr/share/nginx/html`.
:::

## Step 1 · Start a web server

Open a terminal in the lab folder:

```bash
cd labs/01-first-containers
docker run -d --name dc01-web -p 8080:80 nginx:alpine
```

Docker pulls the image if necessary and prints the container ID. Check that it is running:

```bash
docker ps --filter name=dc01-
```

```text
CONTAINER ID   IMAGE          COMMAND                  CREATED        STATUS        PORTS                                     NAMES
a760cc49fbd6   nginx:alpine   "/docker-entrypoint.…"   1 second ago   Up 1 second   0.0.0.0:8080->80/tcp, [::]:8080->80/tcp   dc01-web
```

Open `http://localhost:8080`. You should see **Welcome to nginx!** If port 8080 is in use, remove the container with
`docker rm dc01-web` and start again with `-p 8081:80`.

Now look at the log. Your visit is in it:

```bash
docker logs --tail 5 dc01-web
```

## Step 2 · Change the page from inside, and lose it

Open a shell in the running container:

```bash
docker exec -it dc01-web sh
```

The prompt changes to `/ #`. Replace the page and leave:

```sh
echo '<h1>Edited inside</h1>' > /usr/share/nginx/html/index.html
exit
```

Reload the browser: your heading is there. **Before you go on, make two predictions.** Does the change survive a stop and a start?
Does it survive a new container?

```bash
docker stop dc01-web
docker start dc01-web
```

Reload. The change is **still there**: it is the same container, with the same files. Now replace the container:

```bash
docker rm -f dc01-web
docker run -d --name dc01-web -p 8080:80 nginx:alpine
```

Reload. **Welcome to nginx!** is back. (If you still see the old page, force a reload with `Ctrl+F5`.) Your change was in the
writable layer of the old container and was deleted with it. The image never changed.

## Step 3 · Bring your own page

The lab folder contains `page/index.html`. First copy it into the container:

```bash
docker cp page/index.html dc01-web:/usr/share/nginx/html/index.html
```

Reload, and you see *Hello from my own page*. This works without a shell, but like the edit in step 2, it lasts only as long as the
container. A more durable way is to connect the folder itself:

```bash
docker rm -f dc01-web
docker run -d --name dc01-web -p 8080:80 -v "${PWD}/page:/usr/share/nginx/html:ro" nginx:alpine
```

Now edit `page/index.html` with your normal editor and reload. The change appears at once, because nginx reads the file from your disk.
The `:ro` at the end means read-only. Try to write from the inside:

```bash
docker exec dc01-web sh -c "echo test > /usr/share/nginx/html/index.html"
```

```text
sh: can't create /usr/share/nginx/html/index.html: Read-only file system
```

## Step 4 · A throwaway Linux

```bash
docker run --rm -it --name dc01-shell alpine:3.22 sh
```

Try these commands inside, one at a time:

```sh
cat /etc/os-release
hostname
ps
ls /home
apk add curl
curl --version
exit
```

You are in Alpine Linux, the host name is the container ID, and there are only two processes: your shell and `ps`. None of your files are
visible. `apk` is Alpine's package manager, and it can install `curl` in a few seconds.

Start the same command again and type `curl --version`. The answer is `sh: curl: not found`. It is a new container, and the one with
`curl` in it is gone. Type `exit`.

## Step 5 · A database and a cache

```bash
docker run -d --name dc01-db -e POSTGRES_PASSWORD=not-a-real-secret postgres:17-alpine
```

Give it a few seconds, then ask the database for its version, using the client that is in the same image:

```bash
docker exec -it dc01-db psql -U postgres -c "select version()"
```

The answer starts with `PostgreSQL 17`. You did not publish a port, so nothing outside Docker can reach this database. `docker exec` works
anyway, because it runs *inside* the container.

Redis needs no configuration at all:

```bash
docker run -d --name dc01-redis redis:7-alpine
docker exec dc01-redis redis-cli set greeting hello
docker exec dc01-redis redis-cli get greeting
```

```text
OK
hello
```

See what all three containers cost you. They typically use a few dozen megabytes of memory each:

```bash
docker stats --no-stream dc01-web dc01-db dc01-redis
```

## Step 6 · Three containers that do not stay up

Start all three. The third command prints an error, and that is intended:

```bash
docker run -d --name dc01-nopass postgres:17-alpine
docker run -d --name dc01-idle alpine:3.22
docker run -d --name dc01-missing alpine:3.22 node --version
```

`docker ps` shows none of them. Use `docker ps -a --filter name=dc01-`:

```text
IMAGE                COMMAND                  STATUS                      NAMES
alpine:3.22          "node --version"         Created                     dc01-missing
alpine:3.22          "/bin/sh"                Exited (0) 6 seconds ago    dc01-idle
postgres:17-alpine   "docker-entrypoint.s…"   Exited (1) 10 seconds ago   dc01-nopass
```

(Some columns are left out here.) Explain each one before you open the answers. `docker logs NAME` helps with one of them.

::: details dc01-nopass
Exit code 1: the program itself reported an error, so read the log.

```text
Error: Database is uninitialized and superuser password is not specified.
       You must specify POSTGRES_PASSWORD to a non-empty value for the
       superuser. For example, "-e POSTGRES_PASSWORD=password" on "docker run".
```

The fix is to remove the container and run it again with `-e POSTGRES_PASSWORD=...`.
:::

::: details dc01-idle
Exit code 0: nothing went wrong. The default command of Alpine is a shell. Without `-it` it gets no input, so it is finished immediately, and
the container ends with it. Give it a command with something to do, or a terminal.
:::

::: details dc01-missing
It never started, which is why the state is *Created* and the log is empty. The error message was printed by `docker run`:

```text
exec: "node": executable file not found in $PATH
```

Alpine does not contain Node. The exit code of the `docker run` command was 127. You need an image that contains the program, such as
`node:24-alpine`.
:::

## Exercises

1. **Two servers at once.** Run a second nginx named `dc01-web2`, next to the first one. First try it with `-p 8080:80` and read the error.

   ::: details Solution
   ```bash
   docker run -d --name dc01-web2 -p 8080:80 nginx:alpine
   ```

   The message ends with `Bind for 0.0.0.0:8080 failed: port is already allocated`. The container was created but not started, so its name is
   taken. Remove it and choose another host port:

   ```bash
   docker rm dc01-web2
   docker run -d --name dc01-web2 -p 8081:80 nginx:alpine
   ```

   Both containers use port 80 internally. That is not a conflict, because each has its own network.
   :::

2. **Ask precise questions.** Use `docker inspect --format` to print only the exit code and the command of `dc01-nopass`.

   ::: details Solution
   ```bash
   docker inspect --format "{{.State.ExitCode}} {{json .Config.Cmd}}" dc01-nopass
   ```

   ```text
   1 ["postgres"]
   ```
   :::

3. **Produce a failure of your own.** Start a container named `dc01-token` that prints `missing API_TOKEN` and ends with exit code 3. Then find both
   facts from the outside.

   ::: details Solution
   ```bash
   docker run -d --name dc01-token alpine:3.22 sh -c "echo missing API_TOKEN; exit 3"
   docker ps -a --filter name=dc01-token
   docker logs dc01-token
   ```

   The status is `Exited (3)`, and the log contains the message. An exit code of 3 has no general meaning. The program decides.
   :::

4. **Use a tool without installing it.** Print the version of Node in `node:24-alpine` and leave no container behind.

   ::: details Solution
   ```bash
   docker run --rm node:24-alpine node --version
   ```

   The image is another 60 MB or so to download, and Module 02 uses it as well.
   :::

5. **Slow to stop.** Run `sleep 600` in Alpine as `dc01-sleep`, and measure how long `docker stop` takes. Compare it with `dc01-web`. What are the two
   exit codes?

   ::: details Solution
   ```bash
   docker run -d --name dc01-sleep alpine:3.22 sleep 600
   docker stop dc01-sleep
   docker stop dc01-web
   docker ps -a --filter name=dc01-
   ```

   `dc01-sleep` takes about ten seconds and shows `Exited (137)`: it did not react to the polite signal, so Docker killed it. nginx shuts down properly in
   a second or two and shows `Exited (0)`.
   :::

## Clean up

First look at what is there, then remove it by name:

```bash
docker ps -a --filter name=dc01-
docker rm -f -v dc01-web dc01-web2 dc01-db dc01-redis dc01-nopass dc01-idle dc01-missing dc01-token dc01-sleep
```

`-v` also removes the anonymous volumes that Postgres and Redis created. Messages about containers that do not exist are harmless: you may not have done
every exercise. Keep the images, because the next modules use them.

## Stretch goals

- Run `docker diff` on a running nginx container that has no mount. Which files did nginx itself create?
- Start Redis with the password `not-a-real-secret`. Use its page on Docker Hub, and remember that a command can follow the image name.
- With Node 24 installed, run `node check.mjs` in the lab folder. Then read it: it goes through the same steps as you did.

## What you practiced

- `docker run` in its three everyday forms: a **server** (`-d -p`), a **shell** (`--rm -it`) and a **one-off command** (`--rm`).
- Seeing the difference between **stopping** and **replacing** a container.
- Three ways to get files into a container, and how long each lasts.
- Diagnosing with `ps -a`, exit codes and `logs`.
- Cleaning up **by name** instead of deleting everything.

So far you used images that other people made. Next: [build your own](/modules/02-building-images/).
