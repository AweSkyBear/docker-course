# Multi-stage builds

> After this lesson you can split a Dockerfile into stages so that compilers, dev dependencies and source files
> never reach the image you ship, and you can use the same file to build, test and debug.

## Why it matters

You containerize a TypeScript API. The build needs the TypeScript compiler, type definitions and a bundler. The
running app needs none of them: it needs compiled JavaScript and a handful of libraries. But your Dockerfile runs
`npm install` and `npm run build` in the one image it has, so everything stays. A Go service is an even starker
case: the toolchain is hundreds of megabytes and the thing you actually want is one file.

Everything you leave behind costs you. The image takes longer to push and pull. Your vulnerability scanner reports
problems in tools that never run in production. And anyone who gets a shell inside the container finds a compiler
and a package manager waiting for them.

You might try to clean up with `RUN npm prune` or `RUN rm -rf src`. It does not help: as you saw in
[Layers & the build cache](/modules/02-building-images/02-layers-and-cache), deleting a file in a later layer only
hides it. The bytes are still in the earlier layer and still get shipped.

## Two images from one file

The way out is to build in one image and ship a different one. A Dockerfile may contain several `FROM`
instructions. Each one starts a new **stage**: a fresh filesystem that knows nothing about the previous stage.
`COPY --from=<stage>` reaches into another stage and takes out exactly the files you name.

```dockerfile
# syntax=docker/dockerfile:1

FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM node:24-alpine AS runtime
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
USER node
CMD ["node", "dist/server.js"]
```

The **last stage is the image**. Only its layers are tagged and pushed. The `build` stage did its job, handed over
`/app/dist`, and stays behind in the build cache on your machine, where it speeds up the next build.

Notice what you no longer need: clean-up commands. In a build stage you can install whatever you like, leave caches
lying around and use as many `RUN` lines as you find readable, because none of it ships.

::: tip 🌉 Bridge
You already do this by hand. Your project has a `src/` folder and a `dist/` or `target/` folder, and you deploy the
second one. In a `package.json` you separate `dependencies` from `devDependencies`. A multi-stage build applies the
same split to the entire operating system around your code.
:::

### Name your stages

`AS build` gives the stage a name. Without it you would refer to stages by number (`COPY --from=0`), which breaks
silently when somebody inserts a stage. Always use names. Stage names also show up in the build output, so
`[build 5/5] RUN npm run build` tells you at once where you are.

## Build dependencies vs runtime dependencies

The central question for every file is: *does the running process need this?*

| Needed only to build | Needed to run |
| --- | --- |
| Compilers: `tsc`, `javac`, `go`, `gcc` | The language runtime, if the language needs one |
| Dev dependencies, linters, test frameworks | Production libraries |
| Header packages such as `libpq-dev` | The matching shared library, such as `libpq5` |
| Source code, lock files, build caches | Compiled output, templates, static assets |
| Git, SSH, package managers | CA certificates and time zone data, if used |

The third row trips people up. A native Python or Node module often compiles against a `-dev` package and then loads
the smaller shared library at run time. If you copy only the compiled module to the final stage, it starts and
fails with something like `libpq.so.5: cannot open shared object file`. Install the *runtime* package in the final
stage, not the `-dev` one.

There is a second rule for native code: **build and run on the same C library**. A module compiled on Alpine (musl)
does not work on Debian (glibc), and the other way round. The next lesson explains why. The easy way to comply is a
shared starting stage:

```dockerfile
FROM node:24-alpine AS base
WORKDIR /app

FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM base AS runtime
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
CMD ["node", "dist/server.js"]
```

`FROM base` starts from an earlier stage instead of a registry image. You upgrade Node in one line, and every stage
follows. The separate `deps` stage has another benefit: `deps` and `build` do not depend on each other, so BuildKit
runs them at the same time.

## What the difference looks like

These are the numbers for the app in this module's [lab](/modules/06-production-dockerfiles/lab), as reported by
`docker image ls` on one machine with the containerd image store. Yours will differ:

| Image | Approximate size | Added on top of the base image |
| --- | --- | --- |
| Single stage on `node:24-slim`, dev dependencies included | 387 MB | about 43 MB |
| Multi-stage on `node:24-alpine` | 249 MB | about 5 MB |

Look at the last column. The base image accounts for most of the total, which is why the next lesson is about
choosing one. But the part you control shrank by a factor of eight, and that is the part that changes, and is pushed
and pulled, on every single release. For compiled languages the total shrinks much more, because the runtime image
does not need the toolchain at all.

## Copying from images you did not build

`--from` also accepts any image reference. It is the cleanest way to get a single binary without a package manager
or a `curl | tar` pipeline:

```dockerfile
FROM alpine:3.22
COPY --from=ghcr.io/astral-sh/uv:0.14.0 /uv /uvx /bin/
COPY --from=nginx:alpine /etc/nginx/mime.types /etc/mime.types
```

Pin the tag, as you would for any `FROM`. And check that the file is self-contained: a statically linked binary
such as `uv` can be copied anywhere, but a dynamically linked one also needs its libraries at the paths it expects.

`FROM` does accept a build argument if you declare it before the first `FROM`, which is handy for versions:

```dockerfile
ARG NODE_VERSION=24
FROM node:${NODE_VERSION}-alpine AS base
```

An `ARG` declared up there is only visible in `FROM` lines. To use it inside a stage, repeat `ARG NODE_VERSION` in
that stage.

## Stopping early with --target

By default Docker builds the last stage. `--target` picks another one:

```bash
docker build --target build -t dc06-links:build .
docker run --rm dc06-links:build ls dist
```

```text
server.js
```

This is useful in three situations:

- **Debugging.** The final image may have no shell. Build the stage before it and look around there.
- **Development.** A `dev` stage with a file watcher can live in the same file. Compose selects it with
  `build: { target: dev }`.
- **Testing.** This one deserves its own section.

### A test stage

Tests need dev dependencies and source files, so they belong neither in the build output nor in the shipped image.
Give them a stage:

```dockerfile
FROM build AS test
COPY test ./test
RUN npm test
```

`docker build --target test .` runs the tests in a clean environment, and a failing test fails the build. Because
the result is cached, running it again without changes takes no time at all.

Now the surprise. If you run a plain `docker build .`, the tests **do not run**. BuildKit starts from the last stage
and works backwards to find out what it needs. Nothing in `runtime` copies from `test`, so the stage is skipped. You
can watch this happen with a small file:

```dockerfile
FROM alpine:3.22 AS a
RUN sleep 1; echo a > /a

FROM alpine:3.22 AS unused
RUN echo "I should never run" && sleep 5

FROM alpine:3.22
COPY --from=a /a /a
```

```text
#5 [a 2/2] RUN sleep 1; echo a > /a
#5 DONE 1.6s

#6 [stage-2 2/2] COPY --from=a /a /a
#6 DONE 0.1s
```

The `unused` stage never appears. This is a feature, since a `dev` or `test` stage costs production builds nothing,
but it means your pipeline must build the test target **explicitly**. In CI that is one extra command before the real
build, and [module 08](/modules/08-cicd/01-testing-with-containers) does exactly that.

Tests that need a database do not fit here. A build step cannot reach your Compose services, so keep the test stage
for fast tests without external dependencies.

## ▶ Walkthrough

<SequencePlayer
  title="docker build with four stages"
  :actors="[
    { id: 'you', label: 'docker build', icon: '⌨️' },
    { id: 'bk', label: 'BuildKit', icon: '🏗️' },
    { id: 'deps', label: 'deps stage', icon: '📚' },
    { id: 'build', label: 'build stage', icon: '🔨' },
    { id: 'run', label: 'runtime stage', icon: '📦' },
  ]"
  :steps="[
    { from: 'you', to: 'bk', label: 'build, tag links:prod', say: 'You start a normal build without a target, so the goal is the last stage in the file, runtime.' },
    { from: 'bk', to: 'bk', label: 'work backwards from runtime', kind: 'self', say: 'BuildKit reads the whole file first. Runtime copies from deps and from build, so both are needed. Nothing copies from test, so the test stage is dropped from the plan.' },
    { from: 'bk', to: 'deps', label: 'npm ci --omit=dev', say: 'The deps stage installs production libraries only.' },
    { from: 'bk', to: 'build', label: 'npm ci, then tsc', say: 'At the same time the build stage installs everything, including the compiler. The two stages do not depend on each other, so they run in parallel.' },
    { from: 'deps', to: 'run', label: 'node_modules', kind: 'res', say: 'The runtime stage starts from a clean Alpine image with Node and takes the production libraries.' },
    { from: 'build', to: 'run', label: 'dist folder', kind: 'res', say: 'From the build stage it takes only the compiled JavaScript. The compiler, the type definitions and the TypeScript source are left behind.' },
    { from: 'run', to: 'bk', label: 'image config: user, cmd', kind: 'res', say: 'User, health check and command are recorded as metadata. They add no size.' },
    { from: 'bk', to: 'you', label: 'links:prod', kind: 'res', say: 'Only the layers of the runtime stage become the image. The other stages remain in the local build cache for next time.' },
    { label: 'Source edit: only build + 1 copy rerun', over: ['bk', 'run'], say: 'Edit a source file and build again. Both installs come from the cache. BuildKit repeats the compile step and the small copy of the dist folder.' },
  ]"
/>

## Common pitfalls

::: warning Copying the whole build stage
`COPY --from=build /app .` brings over `node_modules` with every dev dependency, the source and any stray file, which
undoes the point of the exercise. Name the exact paths you need. If the list becomes long, have the build stage collect
the result in one folder such as `/out`, and copy that.
:::

::: warning Expecting ENV, WORKDIR or USER to carry over
A new `FROM` starts from that image's own configuration. An `ENV` set in the build stage does not exist in the
runtime stage, and `USER node` in one stage does not affect another. If stages should share settings, put them in a
common `base` stage and start from it.
:::

::: warning Assuming the test stage ran
A plain `docker build` skips every stage the final image does not use. If your pipeline has only one build command, your
tests may not have run for months. Build `--target test` as a separate step.
:::

::: warning Mixing C libraries between stages
Installing dependencies on `node:24` (Debian) and copying `node_modules` into `node:24-alpine` works until one package
ships a native binary. Then it fails at run time with a missing symbol or `ERR_DLOPEN_FAILED`. Use the same base family
in the stage that installs and the stage that runs.
:::

## Quiz

<Quiz :questions="[
  { q: 'A Dockerfile has the stages build, test and runtime, in that order. Runtime copies only from build. What does <code>docker build .</code> run?', options: ['All three stages, from top to bottom', 'Only runtime, using files from the host', 'build and runtime; test is skipped', 'build and test; runtime needs a target'], answer: 2, explain: 'BuildKit starts from the last stage and includes only what it depends on. Run the test stage with <code>--target test</code>.' },
  { q: 'Why does <code>RUN rm -rf src node_modules/typescript</code> at the end of a single-stage build not make the image smaller?', options: ['The files remain in earlier layers and are only hidden', 'rm needs root permissions during a build', 'Docker restores deleted files when the container starts', 'The files are locked by the build cache'], answer: 0, explain: 'Layers are additive. A later layer can mark a file as deleted, but the earlier layer that contains it still ships.' },
  { q: 'What does <code>COPY --from=nginx:alpine /etc/nginx/mime.types /etc/</code> do?', options: ['Fails, because nginx is not a stage in this file', 'Starts an nginx container and copies from it', 'Changes the base image to nginx', 'Copies one file out of the published nginx image'], answer: 3, explain: '<code>--from</code> accepts a stage name or any image reference. Docker pulls the image and copies the file; it never runs it.' },
  { q: 'Your Python module compiles in a stage with <code>libpq-dev</code> and fails in the final stage with a missing <code>libpq.so.5</code>. What is the best fix?', options: ['Install libpq-dev in the final stage too', 'Install the runtime library libpq5 in the final stage', 'Copy the whole build stage to the final stage', 'Go back to a single-stage build'], answer: 1, explain: 'Header packages are needed to compile. At run time only the shared library is needed, and its package is much smaller.' },
  { q: 'What is the main benefit of <code>FROM base AS deps</code> and <code>FROM base AS build</code> sharing a base stage?', options: ['The final image has fewer layers', 'The stages run one after the other', 'One place sets the runtime version and C library for all stages', 'The base stage is pushed as its own image'], answer: 2, explain: 'A shared base keeps versions and the C library consistent. The stages can still run in parallel, because neither depends on the other.' },
]" />

## Key takeaways

- Every `FROM` starts a **stage** with a clean filesystem. The last stage is the image; the rest exist only while building.
- `COPY --from` moves **named files** between stages, or out of any published image.
- Ask of every file: does the **running process** need it? Compilers, headers, dev dependencies and source usually do not ship.
- `--target` builds one stage, which is how you run a **test stage** or debug an image without a shell.
- BuildKit **skips stages nobody uses**, so tests in a stage run only when you ask for that stage.
- Keep installing and running on the **same C library**; a shared `base` stage makes that automatic.
