# How BuildKit builds: graphs & cache mounts

> After this lesson you can explain what BuildKit does with your Dockerfile, read its output, and use cache mounts so
> that changing one dependency no longer means downloading all of them.

## Why it matters

You ordered your Dockerfile well: lock file first, source second. Code changes build in seconds. Then you add one small
library. The lock file changes, the install layer is invalid, and Docker downloads all 900 packages again, 899 of
which it had a moment ago.

The layer cache cannot help, because it is all or nothing: a step is either unchanged or runs again from the beginning.
BuildKit has a second kind of cache for exactly this case. To use it well, it helps to know how BuildKit works.

## From Dockerfile to graph

`docker build` does not execute your Dockerfile line by line. **BuildKit**, the default build engine, works more like a
compiler:

1. A **frontend** reads the Dockerfile. It is a program that understands the Dockerfile language.
2. It translates the file into **LLB** (low-level build format): a list of small operations such as "take this image",
   "run this command on that filesystem", "copy these files".
3. Each operation knows which others it needs. Together they form a **graph** without loops, often called a DAG.
4. The **solver** starts from the result you asked for and walks backwards. It skips what nobody needs, takes from the
   cache what has not changed, and runs independent operations **in parallel**.

::: tip 🌉 Bridge
Bundlers and build tools such as Make, Gradle or Turborepo work the same way. You declare what depends on what, the tool
computes the order, and it repeats only what is out of date. A Dockerfile stage is a target, and `COPY --from` is a
dependency.
:::

This explains several things you have already seen. Unused stages are skipped because no path in the graph leads to
them. Two stages that do not refer to each other run at the same time. And reordering *stages* in the file changes
nothing, whereas reordering *instructions within a stage* matters, because each instruction builds on the one before.

You can make use of parallelism. Fetching dependencies, building a frontend and compiling a backend can be three stages that
come together only in the last one. The build then takes as long as the slowest chain, not as long as the sum.

## The syntax line

```dockerfile
# syntax=docker/dockerfile:1
```

This first line is not an ordinary comment. It tells BuildKit which frontend to use, and the frontend is itself an image that is
downloaded on demand. `docker/dockerfile:1` means "the newest stable version 1". Everybody on the team, and the CI
server, then uses the same Dockerfile features, regardless of how old their Docker installation is. It must be the very first line.

The features in this lesson also work without the line on current Docker versions. It is still a good habit, because it gives
you new features and bug fixes without an engine upgrade.

## Reading the output

The default output updates in place and hides detail. When something goes wrong or is slow, ask for plain text:

```bash
docker build --progress=plain --target deps .
```

```text
#5 [internal] load .dockerignore
#5 transferring context: 136B done
#5 DONE 0.0s

#7 [deps 2/4] WORKDIR /app
#7 CACHED

#9 [deps 4/4] RUN --mount=type=cache,target=/root/.npm npm ci
#9 2.114 added 3 packages, and audited 4 packages in 2s
#9 DONE 2.6s
```

- `#9` identifies one operation in the graph. Because steps run in parallel, lines from different operations may be
  mixed. Follow one number.
- `[deps 4/4]` is the stage and the step within it.
- `CACHED` means that nothing was executed. `DONE 2.6s` is the time the step took.
- The number in front of a log line (`2.114`) is the number of seconds since that step began.

Look for the **first** step that is not `CACHED`: that is where your cache ends. If `transferring context` reports hundreds
of megabytes, your `.dockerignore` is incomplete.

To repeat work on purpose, use `--no-cache` for everything, or `--no-cache-filter=deps` for a single stage. Both also start the cache mounts of
those steps empty (the next section explains what those are).

## Cache mounts

Package managers have download caches of their own: npm uses `/root/.npm`, pip uses `/root/.cache/pip`. On your laptop, this
makes the second install fast. In a build it is useless, since every `RUN` starts from the previous layer, where the
folder is empty.

A **cache mount** gives a `RUN` instruction a folder that survives between builds:

```dockerfile
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
```

BuildKit keeps the folder in its own storage and attaches it only while this instruction runs. When the lock file changes, the
step runs again, but npm finds 899 of its 900 packages in the folder and downloads one. The folder is **not part of the
image**, so there is nothing to clean up.

### Layer cache or cache mount?

| | Layer cache | Cache mount |
| --- | --- | --- |
| What it stores | The complete result of an instruction | A working folder that a tool manages |
| When it helps | Inputs are unchanged: the step is skipped | Inputs changed: the step runs, but faster |
| You get it by | Good ordering | `--mount=type=cache` |
| Part of the image | Yes, as a layer | No |
| Can be exported for CI | Yes, with `--cache-to` | **No**, it stays in the builder |

They complement each other. The layer cache answers "do I have to do this at all?", the cache mount "do I have to start from
scratch?".

The last row has a consequence. On CI services that give you a new machine for every job, cache mounts are empty each time.
There, only an exported layer cache helps, which [the Bake lesson](/modules/07-buildkit/04-bake) covers.

### Recipes

```dockerfile
# npm
RUN --mount=type=cache,target=/root/.npm npm ci

# pip
RUN --mount=type=cache,target=/root/.cache/pip pip install -r requirements.txt

# Go: downloaded modules and compiled packages
RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    go build -o /out/app .

# apt: needs exclusive access, therefore sharing=locked
RUN --mount=type=cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,target=/var/lib/apt,sharing=locked \
    apt-get update && apt-get install -y --no-install-recommends gcc
```

Debian-based images are configured to delete downloaded `.deb` files after each install. The official documentation
shows an additional line that turns this off, without which the first apt mount saves little.

Three rules for cache mounts:

- **The build must succeed with an empty cache.** BuildKit may delete the folder at any time to free space.
- **Do not put results there.** Whatever a later instruction needs must be written outside the mount. A `target/` folder in a cache
  mount is gone when the instruction ends, so copy the finished file out in the *same* `RUN`.
- **Mind the user.** The folder belongs to root by default. If the instruction runs as another user, add `uid=1000,gid=1000`.

Mounts are identified by their target path, so two Dockerfiles that both use `/root/.npm` share one cache. That is
usually welcome. If not, for example between two incompatible toolchains, set `id=some-name`.

## Bind mounts in RUN

`--mount=type=bind` makes files from the build context, or from another stage, available to one instruction without copying them to a
layer:

```dockerfile
RUN --mount=type=bind,source=package.json,target=package.json \
    --mount=type=bind,source=package-lock.json,target=package-lock.json \
    --mount=type=cache,target=/root/.npm \
    npm ci
```

The files are read-only by default. This saves a small `COPY` layer, but its real use is with large inputs: a 500 MB
installer from another stage can be run without ever being stored in this stage. For two small manifest files, `COPY` is just as
good and easier to read.

## Heredocs

For steps with several lines, heredocs replace the chains of `&& \`:

```dockerfile
RUN <<EOF
set -e
apk add --no-cache tzdata
cp /usr/share/zoneinfo/Europe/Sofia /etc/localtime
EOF

COPY <<EOF /etc/myapp/config.ini
[server]
port = 8080
EOF
```

`set -e` is important. Without it, the shell continues after a failed command, and only the last command decides
whether the step succeeds. Variables such as `$PORT` are replaced in the heredoc unless you quote the marker: `<<'EOF'`.

## Checks without building

```bash
docker build --check .
```

This analyses the Dockerfile and executes nothing. It takes a second and finds real mistakes: a shell-form `CMD`, an undefined
variable, a stage name that is used twice, or this one from the lab:

```text
WARNING: SecretsUsedInArgOrEnv - https://docs.docker.com/go/dockerfile/rule/secrets-used-in-arg-or-env/
Do not use ARG or ENV instructions for sensitive data (ARG "API_TOKEN")
Dockerfile.secrets:5
```

The command fails if there are warnings, so it works as a CI step. A normal build shows the same
warnings at the end, where they are easy to overlook.

## Builders and drivers

**Buildx** is the CLI plugin behind `docker build`. It sends the work to a **builder**, and there can be more than one:

```bash
docker buildx ls
```

```text
NAME/NODE           DRIVER/ENDPOINT   STATUS    BUILDKIT   PLATFORMS
desktop-linux*      docker
 \_ desktop-linux    \_ desktop-linux running   v0.24.0    linux/amd64 (+2), linux/arm64, …
```

The **driver** decides where BuildKit runs:

| Driver | BuildKit runs | Use it for |
| --- | --- | --- |
| `docker` | Inside the Docker daemon | The default. Results appear directly in `docker image ls` |
| `docker-container` | In a container of its own | A specific BuildKit version, all cache backends, separate storage. Typical for CI |
| `kubernetes` | In pods of a cluster | Shared builders for a team |
| `remote` | On a BuildKit server that you operate | Large, permanent build machines |

```bash
docker buildx create --name dc07-builder --driver docker-container
docker buildx build --builder dc07-builder --load -t app .
docker buildx rm dc07-builder
```

A builder with the `docker-container` driver does not put its results into your local images by itself. You have to say
what should happen to them: `--load` (into the local store) or `--push` (to a registry). Without either, the build runs,
prints a warning, and leaves only cache behind.

### What the cache occupies

```bash
docker buildx du
docker system df
```

The first lists every cache record with its size, the second shows the total next to images and volumes. BuildKit cleans
up on its own when limits are reached. If you need space right away, remove just the older part:

```bash
docker buildx prune --filter until=168h
```

This deletes build cache not used for a week, and touches neither images, containers nor volumes. The cost is a slower next build.

## ▶ Walkthrough

<SequencePlayer
  title="What happens after docker build"
  :actors="[
    { id: 'cli', label: 'docker build', icon: '⌨️' },
    { id: 'fe', label: 'Frontend', icon: '📖' },
    { id: 'solver', label: 'Solver', icon: '🧠' },
    { id: 'cache', label: 'Build cache', icon: '🗄️' },
    { id: 'npm', label: 'Registry', icon: '🌍' },
  ]"
  :steps="[
    { from: 'cli', to: 'fe', label: 'Dockerfile, target api', say: 'Buildx sends the request to BuildKit. The syntax line decides which frontend reads the Dockerfile.' },
    { from: 'fe', to: 'solver', label: 'graph of operations (LLB)', say: 'The frontend translates the text into small operations that know what they depend on.' },
    { from: 'solver', to: 'solver', label: 'walk back from the target', kind: 'self', say: 'The solver starts at the result you asked for. Stages that nobody needs drop out here.' },
    { from: 'solver', to: 'cache', label: 'known results?', say: 'For each operation it asks whether a result with the same inputs already exists.' },
    { from: 'cache', to: 'solver', label: 'base: yes, install: no', kind: 'res', say: 'You added one library, so the lock file is different. The base image is cached, but the install step has to run.' },
    { from: 'cache', to: 'solver', label: 'cache mount /root/.npm', kind: 'res', say: 'For that step BuildKit attaches the cache mount. It still contains the downloads of earlier builds.' },
    { from: 'solver', to: 'npm', label: 'download 1 package', say: 'The package manager finds almost everything in the folder and downloads only what is new.' },
    { from: 'solver', to: 'solver', label: 'independent stages in parallel', kind: 'self', say: 'Stages that do not depend on each other run at the same time.' },
    { from: 'solver', to: 'cli', label: 'image', kind: 'res', say: 'The finished layers are exported as an image. The cache mount is not part of it.' },
  ]"
/>

## Common pitfalls

::: warning Expecting cache mounts to help on fresh CI machines
Cache mounts live in the builder's storage and are not included in `--cache-to`. On a runner that exists for one job only, they start
empty. Use an exported layer cache there, and keep the mounts for local builds and permanent builders.
:::

::: warning Build output that disappears
`RUN --mount=type=cache,target=/app/target cargo build --release` succeeds, and the next `COPY --from` cannot find the binary, because
`/app/target` was only mounted. Add `&& cp target/release/app /out/` to the same instruction.
:::

::: warning apt-get update in its own RUN
`RUN apt-get update` followed by `RUN apt-get install` is an old trap. The first layer stays cached for weeks, and
the second then asks for package versions that no longer exist. Always put both in one instruction.
:::

::: warning Heredocs that hide failures
A `RUN <<EOF` block without `set -e` succeeds if its last line succeeds, no matter what happened before. Start each one with
`set -e`.
:::

## Quiz

<Quiz :questions="[
  { q: 'You add one library, so the lock file changes. What does <code>RUN --mount=type=cache,target=/root/.npm npm ci</code> do?', options: ['It runs, and downloads mostly just the new package', 'It is skipped, because the cache mount already exists', 'It downloads every package again', 'It fails, because the cache no longer matches the lock file'], answer: 0, explain: 'The layer cache no longer applies, so the step runs. The mounted folder still contains the earlier downloads.' },
  { q: 'Two stages do not refer to each other, and the last stage copies from both. How does BuildKit run them?', options: ['One after the other, in the order of the file', 'Only the second one, since it is closer to the end', 'At the same time', 'It merges both into one stage'], answer: 2, explain: 'BuildKit runs independent parts of the graph in parallel. The order of stages in the file is irrelevant.' },
  { q: 'Where do the files in a cache mount end up?', options: ['In the layer of the instruction', 'In the storage of the builder, not in the image', 'In the build context on your computer', 'In the registry, next to the image'], answer: 1, explain: 'The folder is attached only while the instruction runs. That is why there is nothing to clean up, and also why results do not belong there.' },
  { q: 'A build with a <code>docker-container</code> builder succeeds, but <code>docker image ls</code> does not show the image. Why?', options: ['The build used the wrong platform', 'The image is waiting for the next docker push', 'Images from this driver are always hidden', 'It was built without <code>--load</code> or <code>--push</code>'], answer: 3, explain: 'This driver runs separately from the daemon. You have to say where the result should go.' },
  { q: 'What does <code>docker build --check .</code> do?', options: ['Builds the image and scans it for vulnerabilities', 'Compares the image with the one in the registry', 'Analyses the Dockerfile without running it', 'Runs the HEALTHCHECK command once'], answer: 2, explain: 'It applies the build checks to the Dockerfile and fails if there are warnings. No instruction is executed.' },
]" />

## Key takeaways

- BuildKit compiles a Dockerfile into a **graph**, skips what is not needed, and runs independent stages **in parallel**.
- Use `--progress=plain` and look for the first step that is **not `CACHED`**.
- The **layer cache** skips a step. A **cache mount** makes a step that has to run faster, and is never part of the image.
- Cache mounts stay in the **builder**: great locally, empty on fresh CI machines.
- `# syntax=docker/dockerfile:1` gives everyone the same Dockerfile features; `docker build --check` finds mistakes in a second.
- **Builders** decide where a build runs. With `docker-container` you must choose `--load` or `--push`.
