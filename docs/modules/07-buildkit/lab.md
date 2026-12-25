# Lab: faster, safer builds

> Make an install step work without internet, find a leaked token and fix the leak, get files out of a build, and build two
> images with one command.

## Goal

By the end you will have:

- **proof** that a cache mount works: `npm ci` with the network switched off;
- a token that you can read out of one image, and **cannot find** in another;
- a folder with **build artefacts**, without having Node installed;
- a **Bake file** that builds two images from one graph.

<LabLink lab="07-buildkit" :run="['docker buildx bake --print', 'docker buildx bake']" />

The project contains two tiny services, `api` and `worker`. esbuild bundles each into a single file, so the images need no
`node_modules`. The downloads are small: the Node Alpine image and a few packages.

## Step 1 · See the graph

Open the `Dockerfile` and draw on paper which stage gets something from which other stage. Then build the api with plain output:

```bash
docker build --progress=plain --target api -t dc07/api:dev .
```

Which stages do you *not* see in the output, and why?

::: details Answer
`offline-proof`, `artifact` and `worker`. Nothing on the path to `api` needs them, so BuildKit leaves them out.
:::

Run the same command again. All steps are now `CACHED`.

## Step 2 · Fill the cache mount

Compare the two install steps. `Dockerfile.before` has a plain `RUN npm ci`, the `Dockerfile` has a cache mount. `--no-cache` forces
the step to run. It also **starts cache mounts empty**, so both installs download everything, and the second one leaves its
downloads in the cache mount:

```bash
docker build --no-cache --progress=plain -f Dockerfile.before --target build .
docker build --no-cache --progress=plain --target deps .
```

Look for the line `DONE …s` after each `npm ci`: the times are similar, because neither had a cache to use. The benefit comes with
the *next* install, after a change to the lock file. With a handful of packages that saves about a second, with hundreds it saves
minutes. A better proof than a stopwatch is the following.

## Step 3 · Install without a network

The stage `offline-proof` performs the same install under harder conditions:

```dockerfile
ARG ATTEMPT=1
RUN --network=none --mount=type=cache,target=/root/.npm sh -c 'echo "attempt $ATTEMPT" && npm ci --offline'
```

`--network=none` cuts this one instruction off from any network. The `ATTEMPT` argument is there so that you can repeat the step: a new
value is a changed input. `--no-cache` is no use here, because it would empty the very cache you want to test.

```bash
docker build --build-arg ATTEMPT=2 --progress=plain --target offline-proof .
```

The step succeeds, with a line such as `added 3 packages`. Every package came from the cache mount that step 2 filled. In a new builder with an empty cache, the same command
would fail with `ENOTCACHED`.

Where is this folder now? Not in the image:

```bash
docker build --target deps -t dc07-deps .
docker run --rm dc07-deps ls -A /root/.npm
docker buildx du --filter type=exec.cachemount
```

The `ls` shows an empty folder (the mount point), and `buildx du` lists the cache mounts that your builder keeps.

## Step 4 · Find the leak

Now you are the attacker. Someone has built this image with a token:

```bash
docker build -f Dockerfile.secrets --target leaky --build-arg API_TOKEN=tok_not_a_real_secret -t dc07-leaky .
docker history --no-trunc --format "{{.CreatedBy}}" dc07-leaky
```

```text
RUN |1 API_TOKEN=tok_not_a_real_secret /bin/sh -c echo "downloading with …
ARG API_TOKEN=tok_not_a_real_secret
```

The token is in plain sight, for everyone who can pull the image. Would you have been warned?

```bash
docker build --check -f Dockerfile.secrets .
```

```text
Check complete, 1 warning has been found!

WARNING: SecretsUsedInArgOrEnv - https://docs.docker.com/go/dockerfile/rule/secrets-used-in-arg-or-env/
Do not use ARG or ENV instructions for sensitive data (ARG "API_TOKEN")
Dockerfile.secrets:5
```

The check recognizes suspicious *names*. An argument called `ARG THING` would not be noticed.

## Step 5 · Use a secret mount

Put the token in a file. It is listed in the lab's `.gitignore` and `.dockerignore`:

```bash
echo tok_not_a_real_secret > api_token.txt
docker build -f Dockerfile.secrets --target safe --secret id=api_token,src=api_token.txt -t dc07-safe .
```

Now try to find the token again:

```bash
docker history --no-trunc --format "{{.CreatedBy}}" dc07-safe
docker run --rm dc07-safe cat /info.txt
docker run --rm dc07-safe cat /run/secrets/api_token
```

The history shows the instruction with its mount, but no value. `/info.txt` proves that the token was available during the build. The last command fails
with `No such file or directory`.

(In Windows PowerShell 5.1, `>` writes a different text encoding, so the number of characters in `/info.txt` may be higher. That does not matter here.)

## Step 6 · Files instead of an image

```bash
docker build --target artifact -o out .
```

You now have `out/api.mjs` and `out/worker.mjs` on your disk, built without Node or npm on your computer. Look at the first lines of a file: your code and
the `nanoid` library have been combined.

## Step 7 · Bake

Read `docker-bake.hcl`, predict what will be built, and compare with the plan:

```bash
docker buildx bake --print
```

```json
"target": {
  "api": {
    "context": ".",
    "dockerfile": "Dockerfile",
    "labels": { "org.opencontainers.image.version": "dev" },
    "tags": ["dc07/api:dev"],
    "target": "api"
  },
  "worker": { "…": "…" }
}
```

Then build and start it:

```bash
docker buildx bake
docker run -d --name dc07-api -p 8080:3000 dc07/api:dev
```

Open `http://localhost:8080`:

```text
{"service":"api","id":"V1StGXR8","platform":"linux/amd64"}
```

In the build output, lines start with the target's name when a step belongs to only one of them. The install and the bundling appear once, although both
images need them.

Change the tag without touching the file:

```bash
TAG=1.0.0 docker buildx bake --print                        # bash
$env:TAG="1.0.0"; docker buildx bake --print; $env:TAG=""   # PowerShell
```

## Step 8 · Let the check confirm it

```bash
node check.mjs
```

It verifies all the claims above except the build for two platforms, and removes what it created.

## Exercises

1. **Missing secret.** Build the `safe` target without `--secret`. What happens? Remove `required=true` and try again.

   ::: details Solution
   With `required=true` the build stops immediately and names the missing secret. Without it, the instruction starts, `cat` reports
   `No such file or directory`, and the step fails there. If the error of `cat` were ignored, the build would carry on with an empty token and fail much later, or not at all.
   :::

2. **A third image.** Add a target `api-debug` that takes over everything from `api`, but has the tag `dc07/api:debug` and the label `debug=true`.

   ::: details Solution
   ```hcl
   target "api-debug" {
     inherits = ["api"]
     tags     = ["${REGISTRY}/api:debug"]
     labels   = { debug = "true" }
   }
   ```
   `docker buildx bake --print api-debug` shows that lists such as `tags` are replaced, while maps such as `labels` are merged: the version label is still there.
   :::

3. **Matrix.** Replace the targets `api` and `worker` with one target and a matrix.

   ::: details Solution
   ```hcl
   target "service" {
     name     = svc
     matrix   = { svc = ["api", "worker"] }
     inherits = ["_common"]
     target   = svc
     tags     = ["${REGISTRY}/${svc}:${TAG}"]
   }
   ```
   The names `api` and `worker` still exist, so the default group and the `release` target continue to work. Compare the output of `--print` before and after.
   :::

4. **A different base without editing.** Build the `leaky` or `safe` target on another image, using only the command line.

   ::: details Solution
   ```bash
   docker build -f Dockerfile.secrets --target safe --secret id=api_token,src=api_token.txt \
     --build-context alpine:3.22=docker-image://node:24-alpine -t dc07-safe .
   docker run --rm dc07-safe node --version
   ```
   The named context replaces the image with the same name in `FROM`.
   :::

5. **Optional: two platforms.** Build the `release` target. This downloads the Node base image for the other architecture, about 60 MB, and needs the containerd image store.

   ::: details Solution
   ```bash
   docker buildx bake release
   docker run --rm --platform linux/arm64 dc07/worker:dev node -p process.arch
   ```
   Expected output: `arm64`. The build is quick, because all `RUN` instructions are in stages pinned to `$BUILDPLATFORM`. For the
   second platform, BuildKit only has to copy a file. Only the test with `docker run` uses emulation.
   :::

## Stretch goals

- Start a local registry and export a cache with `--cache-to type=registry,ref=localhost:5000/dc07/cache,mode=max`. Delete the local cache of this builder and see what a new
  build takes from the registry. Use a separate `docker-container` builder, so that your normal cache is not affected.
- Add `docker build --check .` to a Git pre-commit hook.
- Convert the build script of one of your projects to a bake file.

## Clean up

```bash
docker rm -f dc07-api
docker image rm dc07-leaky dc07-safe dc07-deps dc07/api:dev dc07/worker:dev
```

Then delete the `out` folder and `api_token.txt`.

## What you practiced

- Reading a build as a **graph** and predicting which stages run.
- Separating the **layer cache** from a **cache mount**, with proof instead of a stopwatch.
- Showing that **build arguments leak** and secret mounts do not.
- Exporting **artefacts**, and building several images with **Bake**.

Next: [Module 08 · Containers in CI/CD](/modules/08-cicd/), where a machine does all this for you.
