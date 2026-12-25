# Recipes: Node, Python, Go, Java & static sites

> After this lesson you can write an idiomatic production Dockerfile for the five most common kinds of app, and you
> know the reason behind each line, so that you can adapt it instead of copying it.

## Why it matters

Search for "Dockerfile Python" and you get twenty answers that contradict each other. Some were good advice in 2018.
Some leave out the lock file. Several run as root. Copying one gives you a container that starts, along with
decisions that you have not noticed.

The useful insight is that all good Dockerfiles have **the same shape**. Only the tool names change. Learn the shape
once and you can judge any example you find.

## The shared pattern

1. **Toolchain stage.** Start from an image that can build.
2. **Manifests first.** Copy only the files that list dependencies, then install from the *lock file*.
3. **Source second.** Copy the code and build.
4. **Small runtime stage.** Copy the result, not the workshop.
5. **Non-root user, exec-form command**, and the settings the runtime needs to behave in a container.

::: tip 🌉 Bridge
It is the same routine in every language: `npm ci` is `uv sync --locked` is `go mod download` is
`mvn dependency:go-offline`. A strict install from a lock file, placed before the code, so that it is cached.
:::

The recipes use `RUN --mount=type=cache`. It keeps a package manager's download folder between builds without putting
it into the image. [Module 07](/modules/07-buildkit/01-buildkit) explains it. The recipes also work without it, only
more slowly. Every recipe needs a `.dockerignore` that excludes at least `.git`, `.env*` and local build output such
as `node_modules`, `.venv` or `target`.

Health checks are left out below because they depend on your endpoint. Take the matching line from
[the previous lesson](/modules/06-production-dockerfiles/03-signals-and-health).

## Node with a TypeScript build

```dockerfile
# syntax=docker/dockerfile:1
FROM node:24-alpine AS base
WORKDIR /app

FROM base AS deps
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev

FROM base AS build
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY --from=build /app/dist ./dist
USER node
EXPOSE 3000
CMD ["node", "dist/server.js"]
```

- **`npm ci`** installs exactly what the lock file says and fails if it does not match `package.json`. `npm install` may
  quietly choose newer versions.
- **`NODE_ENV=production` only in the last stage.** Set earlier, it makes `npm ci` leave out dev dependencies, and then
  the build cannot find `tsc`.
- **`package.json` is copied** because Node reads `"type": "module"` from it.
- **`USER node`** exists in the official image with uid 1000. The files stay owned by root, so the app can read but not
  change its own code. That is what you want.
- **`node`, not `npm start`**, for the signal reasons in the previous lesson.

If a bundler such as esbuild puts all libraries into one file, drop the `deps` stage and copy only the bundle. Node 24 can also
run many TypeScript files directly by removing the type annotations. That saves the build, but not the type check: run
`tsc --noEmit` in CI.

## Python

Python's particular problem is that packages are normally installed into system folders, which are hard to copy.
The answer is a **virtual environment**: one folder with everything in it. Build it in one stage and copy it to the next.

### With uv

```dockerfile
# syntax=docker/dockerfile:1
FROM python:3.14-slim AS build
COPY --from=ghcr.io/astral-sh/uv:0.14.0 /uv /bin/
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=0
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --locked --no-dev --no-install-project
COPY . .
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --locked --no-dev

FROM python:3.14-slim
RUN useradd --system --uid 10001 app
WORKDIR /app
COPY --from=build /app /app
ENV PATH="/app/.venv/bin:$PATH" PYTHONUNBUFFERED=1
USER app
EXPOSE 8000
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
```

- **Two `uv sync` calls.** The first installs only dependencies and stays cached while you edit code. The second adds
  your project.
- **`--locked`** fails if `uv.lock` is out of date instead of silently updating it.
- **`UV_LINK_MODE=copy`** is needed because the cache mount is a different filesystem, where hard links do not work.
- **`UV_COMPILE_BYTECODE=1`** compiles `.pyc` files during the build, so the first start is faster.
- **`UV_PYTHON_DOWNLOADS=0`** makes uv use the image's Python. A virtual environment points to its interpreter by path,
  so both stages need the same Python at the same location. Here they share the image.
- **`PYTHONUNBUFFERED=1`** sends log lines out immediately. Without it, the last lines before a crash can be missing from
  `docker logs`.
- **`--host 0.0.0.0`**: a server that listens on `127.0.0.1` inside the container cannot be reached from outside.

### With pip

The structure is the same, and the virtual environment does the work:

```dockerfile
# syntax=docker/dockerfile:1
FROM python:3.14-slim AS build
RUN python -m venv /venv
COPY requirements.txt .
RUN --mount=type=cache,target=/root/.cache/pip \
    /venv/bin/pip install -r requirements.txt

FROM python:3.14-slim
RUN useradd --system --uid 10001 app
WORKDIR /app
COPY --from=build /venv /venv
COPY . .
ENV PATH="/venv/bin:$PATH" PYTHONUNBUFFERED=1
USER app
EXPOSE 8000
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
```

`requirements.txt` should contain exact versions of all packages, including indirect ones, for example generated by
`pip-compile` or `uv pip compile`. If a package needs a compiler, install `build-essential` in the build stage only.

## Go

Go is the ideal case. The compiler can produce a single file that needs nothing else.

```dockerfile
# syntax=docker/dockerfile:1
FROM golang:1.26-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download
COPY . .
RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/app ./cmd/app

FROM gcr.io/distroless/static-debian13:nonroot
COPY --from=build /out/app /app
EXPOSE 8080
ENTRYPOINT ["/app"]
```

- **`CGO_ENABLED=0`** switches off linking against C code, so the binary is static. The Alpine Go image has no C compiler and
  would do this anyway, but on `golang:1.26` (Debian) the binary may otherwise look for glibc and fail in the final image.
- **`-ldflags="-s -w"`** removes the symbol table and debug information, which typically saves a quarter of the size or
  more. Panic traces still work. **`-trimpath`** keeps your local paths out of the binary.
- **The second cache mount** keeps compiled packages, so a rebuild compiles only what changed.
- **`:nonroot`** makes the image run as uid 65532.

With `scratch` you save about one more megabyte and supply the rest yourself:

```dockerfile
FROM scratch
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=build /out/app /app
USER 65532:65532
ENTRYPOINT ["/app"]
```

Certificates are needed for outgoing HTTPS. The user has to be a number, since there is no `/etc/passwd` to look a name
up in. For most teams `distroless/static` is the better deal. Rust follows the same pattern, with the `musl` target for
a static binary.

## Java

A Java build needs a JDK (compiler included). The running app needs only a JRE. The second idea is to avoid
shipping one big jar file: 95 percent of a typical "fat jar" is libraries that rarely change, yet a one-line edit
produces an entirely new 60 MB layer. Spring Boot can split its jar for you:

```dockerfile
# syntax=docker/dockerfile:1
FROM eclipse-temurin:25-jdk AS build
WORKDIR /src
COPY .mvn .mvn
COPY mvnw pom.xml ./
RUN --mount=type=cache,target=/root/.m2 ./mvnw -B dependency:go-offline
COPY src src
RUN --mount=type=cache,target=/root/.m2 ./mvnw -B package -DskipTests
RUN cp target/*.jar application.jar \
 && java -Djarmode=tools -jar application.jar extract --layers --destination /out

FROM eclipse-temurin:25-jre
RUN useradd --system --uid 10001 app
WORKDIR /app
COPY --from=build /out/dependencies/ ./
COPY --from=build /out/spring-boot-loader/ ./
COPY --from=build /out/snapshot-dependencies/ ./
COPY --from=build /out/application/ ./
USER app
EXPOSE 8080
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=75", "-jar", "application.jar"]
```

- **Four `COPY` lines, ordered from rarely to often changed.** After a code edit only the last, small layer is new.
- **`-XX:MaxRAMPercentage=75`** lets the heap use 75 percent of the *container's* memory limit. The JVM recognizes the
  limit, but by default it uses only about a quarter of it for the heap. Leave room: threads and metaspace live outside the heap.
- **`-DskipTests`** belongs here only if your pipeline runs the tests elsewhere.
- **`java` in exec form** runs as PID 1. The JVM handles SIGTERM and runs shutdown hooks, and current Spring Boot versions
  drain requests by default.

Not using Spring? Build with your tool's option to copy dependencies to a folder, then use two `COPY` lines: libraries
first, your classes second.

### A custom runtime with jlink

`jlink`, part of the JDK, assembles a runtime that contains only the modules you name:

```dockerfile
FROM eclipse-temurin:25-jdk AS jre
RUN jlink --add-modules java.base,java.logging,java.net.http,java.sql,java.naming \
    --strip-debug --no-man-pages --no-header-files --compress zip-6 --output /jre

FROM debian:trixie-slim
COPY --from=jre /jre /opt/java
ENV PATH="/opt/java/bin:$PATH"
```

`jdeps --print-module-deps` helps you find the list. Frameworks that use reflection may need modules that it cannot see,
and then the app fails at run time. The saving is real, but the maintenance is too. Start with a JRE image and use
`jlink` if size is a measured problem.

## A static site

React, Vue, Astro and most documentation generators produce a folder of files. You need Node to build it and a web server
to deliver it. Node does not run in production at all.

```dockerfile
# syntax=docker/dockerfile:1
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
COPY . .
RUN npm run build

FROM nginxinc/nginx-unprivileged:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
```

```nginx
server {
  listen 8080;
  root /usr/share/nginx/html;

  # Hashed file names never change, so browsers may keep them for a year.
  location /assets/ {
    add_header Cache-Control "public, max-age=31536000, immutable";
    try_files $uri =404;
  }

  # Everything else falls back to index.html, for client-side routing.
  location / {
    add_header Cache-Control "no-cache";
    try_files $uri $uri/ /index.html;
  }
}
```

- **`nginx-unprivileged`** is maintained by the nginx team. It runs as uid 101 and listens on 8080. The standard image
  starts its main process as root in order to use port 80.
- **No `CMD`**: the one in the base image is right, including the graceful `STOPSIGNAL`.
- **Two cache rules.** `index.html` must always be checked again, otherwise users keep an old version that refers to
  deleted files.

One trap is specific to frontends: variables such as `VITE_API_URL` are inserted **at build time**. Setting them with
`docker run -e` has no effect, because the JavaScript is already finished. If one image should serve several environments,
use relative URLs behind a [reverse proxy](/modules/04-networking/03-reverse-proxy), or load a small `config.json` at startup.

## Choosing at a glance

| App | Build image | Runtime image | Most important detail |
| --- | --- | --- | --- |
| Node | `node:24-alpine` | `node:24-alpine` or slim | `npm ci --omit=dev` in its own stage |
| Python | `python:3.14-slim` | the same image | Copy a virtual environment |
| Go | `golang:1.26-alpine` | `distroless/static:nonroot` | `CGO_ENABLED=0` |
| Java | `eclipse-temurin:25-jdk` | `eclipse-temurin:25-jre` | Separate layers for libraries |
| Static site | `node:24-alpine` | `nginx-unprivileged:alpine` | Settings are fixed at build time |

## ▶ Walkthrough

<SequencePlayer
  title="One pattern, any language"
  :actors="[
    { id: 'src', label: 'Repository', icon: '📁' },
    { id: 'build', label: 'Build stage', icon: '🔨' },
    { id: 'run', label: 'Runtime stage', icon: '📦' },
  ]"
  :steps="[
    { from: 'src', to: 'build', label: 'manifest and lock file only', say: 'Copy just the files that describe dependencies: package-lock, uv.lock, go.sum or pom.xml.' },
    { from: 'build', to: 'build', label: 'strict install, cached', kind: 'self', say: 'Install exactly what the lock file says. This is the slow step, and it repeats only when the lock file changes.' },
    { from: 'src', to: 'build', label: 'source code', say: 'The code comes second, because it changes with every commit.' },
    { from: 'build', to: 'build', label: 'compile or bundle', kind: 'self', say: 'Compile with tsc, go build, Maven or your bundler. Plain Python has little to compile, but its virtual environment plays the same role.' },
    { from: 'build', to: 'run', label: 'dependencies, rarely changed', kind: 'res', say: 'Into a small runtime image, copy the dependencies first. They form a layer that most releases share.' },
    { from: 'build', to: 'run', label: 'app code, often changed', kind: 'res', say: 'Then copy your own code as the last layer. A normal release uploads only this one.' },
    { from: 'run', to: 'run', label: 'non-root user, exec-form command', kind: 'self', say: 'Set an unprivileged user and start the runtime directly, so that signals arrive.' },
    { label: 'Same shape, different tools', over: ['src', 'run'], say: 'Once you see this shape, a Dockerfile in an unfamiliar language is easy to read, and missing parts stand out.' },
  ]"
/>

## Common pitfalls

::: warning Copying a virtual environment to a different Python
A `.venv` stores the path and version of its interpreter. Build it on `python:3.14` and run it on `python:3.13`, or on an
image where Python is installed somewhere else, and you get `No such file or directory` or `ModuleNotFoundError`. Use the
same image in both stages.
:::

::: warning Letting local folders overwrite the build
Without a `.dockerignore`, `COPY . .` brings your laptop's `node_modules` or `.venv` into the image, on top of what was just
installed. Native modules built for macOS or Windows then fail on Linux.
:::

::: warning Assuming the default heap fits
A Java service in a 512 MB container uses roughly 128 MB of heap by default and spends its time collecting garbage. The opposite
mistake is `-Xmx512m` in a 512 MB container: the total exceeds the limit and the process is killed with exit code 137.
:::

::: warning Listening on localhost only
Development servers such as Flask's or Uvicorn's listen on `127.0.0.1` by default. In a container that means that no published port
can reach them. Set the host to `0.0.0.0`.
:::

## Quiz

<Quiz :questions="[
  { q: 'Why do all recipes copy the lock file before the source code?', options: ['Package managers refuse to run if source files exist', 'The dependency layer stays cached when only code changes', 'It reduces the size of the final image', 'The lock file must have an older timestamp'], answer: 1, explain: 'A layer is rebuilt when its inputs change. Installing before copying the code keeps the slow step cached.' },
  { q: 'A Go binary built with default settings on <code>golang:1.26</code> (Debian) does not start on <code>scratch</code>. What is the most likely fix?', options: ['Copy the Go toolchain to the final stage', 'Add a shell to the final image', 'Run the container as root', 'Build with <code>CGO_ENABLED=0</code>'], answer: 3, explain: 'With cgo, the binary can depend on the C library of the build image. Without cgo it is static and needs no other files.' },
  { q: 'Your React image is started with <code>-e VITE_API_URL=https://api.example.com</code>, but the app still uses the old URL. Why?', options: ['nginx removes environment variables', 'The variable must be declared with EXPOSE', 'The value was inserted into the JavaScript during the build', 'Browsers cache environment variables'], answer: 2, explain: 'The bundler replaces these variables at build time. The running container only delivers finished files.' },
  { q: 'What is the advantage of extracting a Spring Boot jar into four folders?', options: ['A code change replaces only one small layer', 'The application no longer needs a JRE', 'Classes are loaded from the network on demand', 'It removes unused libraries'], answer: 0, explain: 'Libraries stay in an unchanged layer, so a release pushes and pulls only the application classes.' },
  { q: 'What does copying a virtual environment achieve in the Python recipe?', options: ['It makes Python code run faster', 'It allows any Python version in the final stage', 'It avoids the need for a lock file', 'All installed packages move to the final stage as one folder'], answer: 3, explain: 'A virtual environment collects packages in one place, while compilers and caches stay behind. The Python version must match.' },
]" />

## Key takeaways

- Every good Dockerfile has the same shape: **manifest, locked install, source, build, small runtime, non-root, exec form**.
- **Node**: separate stages for production dependencies and for the build. **Python**: build a virtual environment and copy it.
- **Go**: a static binary on `distroless/static`. **Java**: a JRE plus layers split by how often they change.
- **Static sites** need Node only to build. Their settings are fixed at build time.
- Order runtime `COPY` lines from **rarely changed to often changed**, so that releases stay small.
