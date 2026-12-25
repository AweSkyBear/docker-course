# Lab: containerize a web app

> Package a small web app into an image, make its build fast, run it with two different configurations, and
> send it through a registry of your own.

## Goal

By the end of this lab you will have:

- written a **Dockerfile** and a **`.dockerignore`** for an app you did not write;
- turned a rebuild with a slow install step into one that takes about a second;
- started **one image** with **two configurations**;
- pushed the image to a registry on your own machine and pulled it back.

<LabLink lab="02-building-images" :run="['docker build -t dc02-quotes:1.0.0 .', 'docker run -d --name dc02-app -p 8080:3000 dc02-quotes:1.0.0']" />

The commands in the card work once you have written a `Dockerfile` in step 1. Reference files are in `solution/`. Use them to compare, not to start with.

## Step 0 · Get to know the app

Open `labs/02-building-images`. The *quote board* consists of a server (`server.mjs`), a page (`public/`) and some data (`quotes.json`). It listens on port
`3000` and is started with `node server.mjs`.

The app has no dependencies. So that you can still feel what a slow installation does, `tools/install.mjs` **pretends** to be `npm ci`: it reads
`package.json`, waits five seconds and writes a file to `vendor/`.

There is also `private-notes.txt`. Imagine that it contains credentials.

## Step 1 · Write the Dockerfile

Create a file named `Dockerfile` in the lab folder. Try it on your own first, from this description:

1. Start from `node:24-alpine`.
2. Work in `/app`.
3. Copy the whole project.
4. Run `node tools/install.mjs`.
5. Document port 3000.
6. Start `node server.mjs` by default, in the exec form.

::: details Solution
```dockerfile
FROM node:24-alpine
WORKDIR /app
COPY . .
RUN node tools/install.mjs
EXPOSE 3000
CMD ["node", "server.mjs"]
```
:::

Build it, and watch the installation step take its five seconds:

```bash
docker build -t dc02-quotes:1.0.0 .
```

```text
 => [2/4] WORKDIR /app
 => [3/4] COPY . .
 => [4/4] RUN node tools/install.mjs
 => exporting to image
```

Then run it:

```bash
docker run -d --name dc02-app -p 8080:3000 dc02-quotes:1.0.0
docker logs dc02-app
```

```text
Quote board dev listening on port 3000
```

Open `http://localhost:8080`. You see three quotes and, at the bottom, the version and the time of the installation. Add a quote of your own.

## Step 2 · Keep private files out

Look at what is in your image:

```bash
docker run --rm dc02-quotes:1.0.0 ls -A
```

`private-notes.txt` is there, together with the README, `check.mjs` and the solution. Anyone who has the image can read it:

```bash
docker run --rm dc02-quotes:1.0.0 cat private-notes.txt
```

Create a `.dockerignore`, so that the image contains only what the app needs.

::: details Solution
```text
.git
.env
*.md
private-notes.txt
vendor
solution
check.mjs
Dockerfile*
.dockerignore
```

`vendor` is in the list for the same reason as `node_modules` in a real project: it is created in the image, and a copy from your computer should not overwrite it.
:::

Build again and check. The list should now be short:

```bash
docker build -t dc02-quotes:1.0.0 .
docker run --rm dc02-quotes:1.0.0 ls -A
```

```text
package.json
public
quotes.json
server.mjs
tools
vendor
```

## Step 3 · Stop waiting

Build once more without changing anything. All steps are `CACHED`, and it takes about a second. Now change something small, such as a quote in `quotes.json`, and
build again:

```bash
docker build -t dc02-quotes:1.0.0 .
```

The five seconds are back. Before you read on: which step was the first without `CACHED`, and why does the installation run although no dependency has changed?

Change the Dockerfile, so that the installation depends only on the files that it needs. (There are two: `package.json` and the install script.)

::: details Solution
```dockerfile
FROM node:24-alpine
WORKDIR /app

COPY package.json ./
COPY tools/install.mjs ./tools/
RUN node tools/install.mjs

COPY . .

EXPOSE 3000
CMD ["node", "server.mjs"]
```

`COPY . .` was the first step without `CACHED`, because `quotes.json` is one of the files it copies. Everything after it had to run again.
:::

Build twice: once to fill the cache, and once after another change to `quotes.json`. The second time, you should see:

```text
 => CACHED [2/6] WORKDIR /app
 => CACHED [3/6] COPY package.json ./
 => CACHED [4/6] COPY tools/install.mjs ./tools/
 => CACHED [5/6] RUN node tools/install.mjs
 => [6/6] COPY . .
```

Now replace the container:

```bash
docker rm -f dc02-app
docker run -d --name dc02-app -p 8080:3000 dc02-quotes:1.0.0
```

Your changed quote is there. Note the installation time at the bottom of the page: it is older than your last build, which proves that the layer was reused. The quote
that you added in the browser in step 1 is **gone**, because it only existed in the memory of the old container. [Module 03](/modules/03-data/) solves that.

## Step 4 · One image, two configurations

The app reads its title and colour from environment variables. Start a second container from the same image:

```bash
docker run -d --name dc02-team -p 8081:3000 -e BOARD_TITLE="Team wisdom" -e BOARD_COLOR=crimson dc02-quotes:1.0.0
```

Compare `http://localhost:8080` with `http://localhost:8081`. You did not build anything. Check that both use the same image:

```bash
docker ps --filter name=dc02-
```

Then remove the second one with `docker rm -f dc02-team`.

## Step 5 · Push and pull

Start a registry:

```bash
docker run -d --name dc02-registry -p 127.0.0.1:5001:5000 registry:3
```

Give the image a name that contains the registry's address, and push it:

```bash
docker tag dc02-quotes:1.0.0 localhost:5001/dc02-quotes:1.0.0
docker push localhost:5001/dc02-quotes:1.0.0
```

The last line contains the digest. **Copy it**, you need it in exercise 4. Ask the registry what it has (in PowerShell, use `curl.exe`):

```bash
curl http://localhost:5001/v2/dc02-quotes/tags/list
```

```text
{"name":"dc02-quotes","tags":["1.0.0"]}
```

Now remove the local name, and run the image straight from the registry, as a server would:

```bash
docker image rm localhost:5001/dc02-quotes:1.0.0
docker rm -f dc02-app
docker run -d --name dc02-app -p 8080:3000 localhost:5001/dc02-quotes:1.0.0
```

```text
Unable to find image 'localhost:5001/dc02-quotes:1.0.0' locally
1.0.0: Pulling from dc02-quotes
...
Status: Downloaded newer image for localhost:5001/dc02-quotes:1.0.0
```

It is quick, because the layers are still on your machine under the name `dc02-quotes:1.0.0`. The page works as before.

## Exercises

1. **Stamp the version.** The footer shows `Version dev`. Make it show `1.1.0`, without editing a file of the app. The program reads the variable `APP_VERSION`.

   ::: details Solution
   Add this **near the end** of the Dockerfile, after `COPY . .`, so that a new version number does not invalidate the installation:

   ```dockerfile
   ARG APP_VERSION=dev
   ENV APP_VERSION=$APP_VERSION
   ```

   ```bash
   docker build --build-arg APP_VERSION=1.1.0 -t dc02-quotes:1.1.0 .
   docker run --rm dc02-quotes:1.1.0 node -p process.env.APP_VERSION
   ```

   This prints `1.1.0`. `-e APP_VERSION=1.1.0` would show the same text, but then the version would not be part of the image, and anyone could claim any version.
   :::

2. **Find the weight.** Which step contributes most to the size of the image, and how much do your own files add?

   ::: details Solution
   ```bash
   docker history dc02-quotes:1.0.0
   ```

   Your own steps are at the top and add only a few kilobytes. Nearly everything comes from the base image, above all the step that installs Node, with well over a
   hundred megabytes. To make this image smaller, you would have to choose a different base.
   :::

3. **Deleting does not shrink.** Prove it with two temporary images: one creates a 20 MB file and deletes it in a second `RUN`, and the other does both in one.

   ::: details Solution
   Create `Dockerfile.two`:

   ```dockerfile
   FROM alpine:3.22
   RUN dd if=/dev/urandom of=/big bs=1M count=20
   RUN rm /big
   ```

   And `Dockerfile.one`:

   ```dockerfile
   FROM alpine:3.22
   RUN dd if=/dev/urandom of=/big bs=1M count=20 && rm /big
   ```

   ```bash
   docker build -t dc02-two -f Dockerfile.two .
   docker build -t dc02-one -f Dockerfile.one .
   docker history dc02-two
   docker history dc02-one
   ```

   In `dc02-two`, one step still accounts for about 21 MB, although the file is no longer visible. In `dc02-one`, the step adds practically nothing. Afterwards:
   `docker image rm dc02-two dc02-one`, and delete the two files.
   :::

4. **Run by digest.** Start the image from your registry with the digest from step 5 instead of the tag.

   ::: details Solution
   ```bash
   docker rm -f dc02-app
   docker run -d --name dc02-app -p 8080:3000 localhost:5001/dc02-quotes@sha256:PASTE-YOUR-DIGEST
   ```

   If somebody pushes a different `1.0.0` later, this command still starts exactly the same image.
   :::

5. **Refuse to start.** Build a variant that ends with a helpful message when `BOARD_TITLE` is missing, and still stops quickly with `docker stop`.

   ::: details Solution
   You need an entrypoint script, as in [lesson 3](/modules/02-building-images/03-cmd-entrypoint-env). Both files are in the `solution/` folder:
   `docker-entrypoint.sh` and `Dockerfile.entrypoint`. The latter builds on your image `dc02-quotes:1.0.0`:

   ```bash
   docker build -t dc02-quotes:strict -f solution/Dockerfile.entrypoint solution
   docker run --rm dc02-quotes:strict
   ```

   ```text
   BOARD_TITLE is required, for example: -e BOARD_TITLE=Quotes
   ```

   With `-e BOARD_TITLE=Quotes`, it starts normally. `exec "$@"` in the last line of the script makes `node` the main process, so that it receives the stop signal.
   :::

## Clean up

```bash
docker rm -f -v dc02-app dc02-team dc02-registry
docker images --filter "reference=dc02-*" --filter "reference=localhost:5001/dc02-*"
```

Remove the images that are listed by name, for example:

```bash
docker image rm dc02-quotes:1.0.0 dc02-quotes:1.1.0 dc02-quotes:strict localhost:5001/dc02-quotes:1.0.0
```

An image that you ran by digest is removed with the same reference that you used to start it.

## Stretch goals

- Push the image to Docker Hub or `ghcr.io` with your own user name, and run it on another computer or in a Codespace. Check its contents first.
- Containerize a small project of your own. Which files does its installation step really need?
- Change `CMD` to the shell form, build, and measure `docker stop`. Then look at the process list with `docker top dc02-app`. Is there a shell? Some shells replace
  themselves with a single simple command, so the result may surprise you.
- With Node 24 installed, run `node check.mjs`. It tests the reference solution, including the cache behaviour.

## What you practiced

- Writing a Dockerfile from a description, and checking what is really **in** the image.
- Finding the first step that is not cached, and changing the **order** to fix it.
- Configuring **one image** from outside instead of building several.
- Moving an image through a **registry**, by tag and by digest.

Your app still forgets everything when its container is replaced. Next: [data and volumes](/modules/03-data/).
