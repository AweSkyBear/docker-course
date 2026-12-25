# Multi-platform images

> After this lesson you can explain why an image runs on one machine and not on another, build one tag that works on both
> Intel and ARM, and choose the build method that does not take an hour.

## Why it matters

You build an image on your MacBook, push it, and start it on a cloud server:

```text
exec /usr/local/bin/docker-entrypoint.sh: exec format error
```

The file exists and has the right permissions, and on your laptop everything works. The reason is the processor: Apple Silicon
uses the ARM instruction set, the server an Intel or AMD chip. The program in your image consists of instructions that the server
cannot execute.

The mix is normal today. Developers use Apple laptops with ARM chips, CI runs on Intel, and cloud providers offer ARM servers
that are often cheaper for the same performance. The good news: one image name can serve them all.

## What a platform is

A **platform** is an operating system plus an architecture, written `os/arch` and sometimes with a variant:

| Platform | Typical machines | Also called |
| --- | --- | --- |
| `linux/amd64` | Intel and AMD servers, most CI runners, Windows PCs | x86-64, `x86_64` |
| `linux/arm64` | Apple Silicon, AWS Graviton, Raspberry Pi 4 and 5 with a 64-bit system | `aarch64` |
| `linux/arm/v7` | Older 32-bit ARM boards | armhf |

Containers share the host's kernel, and containers do not translate machine code. That is why the architecture has to match, or
something has to translate, as we will see in a moment. On a Mac or on Windows the system is still `linux`, since your containers
run in a Linux VM.

Interpreted code such as JavaScript or Python does not depend on the architecture. But the *interpreter* does, and so does every native module.
A Node image without a single compiled line of your own is therefore still tied to one architecture.

## One tag, several images

`docker pull node:24-alpine` works on a Mac and on a server, although each needs different files. The tag does not point to an image,
but to an **image index** (also called a *manifest list*): a small table of contents with one entry per platform.

```bash
docker buildx imagetools inspect node:24-alpine
```

```text
Name:      docker.io/library/node:24-alpine
MediaType: application/vnd.oci.image.index.v1+json
Digest:    sha256:deb5d6677935…

Manifests:
  Name:      docker.io/library/node:24-alpine@sha256:…
  MediaType: application/vnd.oci.image.manifest.v1+json
  Platform:  linux/amd64

  Name:      docker.io/library/node:24-alpine@sha256:…
  MediaType: application/vnd.oci.image.manifest.v1+json
  Platform:  linux/arm64/v8
```

When pulling, Docker reads the index, picks the entry that matches your machine, and downloads only its layers. Users notice nothing.
You may also find entries with the platform `unknown/unknown`. Those are not images but *attestations*, information about how the
image was built.

::: tip 🌉 Bridge
It is like a download page with one button. The site detects your system and delivers the right installer. The tag is the button, the
index is the list behind it, and the manifests are the individual installers.
:::

You can override the choice, for example to test the Intel version on a Mac:

```bash
docker run --rm --platform linux/amd64 alpine:3.22 uname -m
```

```text
x86_64
```

## Building for several platforms

```bash
docker buildx build --platform linux/amd64,linux/arm64 -t ghcr.io/acme/app:1.4.0 --push .
```

BuildKit processes the Dockerfile once per platform, and pushes both results together with an index. The interesting question is *how* an
Intel machine executes `RUN npm ci` for ARM. There are three answers.

### 1. Emulation with QEMU

QEMU is a program that translates foreign machine code while it is running. Docker Desktop includes it. On a Linux server, you
register it once:

```bash
docker run --privileged --rm tonistiigi/binfmt --install all
```

Your Dockerfile needs no changes, which makes this the easiest way to start. The price is speed. Installing packages is
tolerable, but heavy computation such as compiling is often several times slower, sometimes ten times or more. A build of three
minutes becomes half an hour, and now and then a tool crashes under emulation that works perfectly on real hardware.

### 2. Cross-compilation

Many compilers can produce code for a processor other than the one they run on. Then nothing needs to be emulated: the compiler runs natively
at full speed and only its *output* is foreign. BuildKit helps with predefined arguments:

| Argument | Meaning | Example |
| --- | --- | --- |
| `BUILDPLATFORM` | The platform of the machine doing the build | `linux/amd64` |
| `TARGETPLATFORM` | The platform the image is for | `linux/arm64` |
| `TARGETOS`, `TARGETARCH` | Its parts | `linux`, `arm64` |

```dockerfile
# syntax=docker/dockerfile:1
FROM --platform=$BUILDPLATFORM golang:1.26-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
ARG TARGETOS TARGETARCH
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -o /out/app .

FROM gcr.io/distroless/static-debian13:nonroot
COPY --from=build /out/app /app
ENTRYPOINT ["/app"]
```

`FROM --platform=$BUILDPLATFORM` says: this stage runs on *my* machine. The final stage has no such setting, so it
uses the target platform. It contains only a `COPY`, which requires no foreign code to run.

The position of `ARG TARGETARCH` is deliberate. Everything above it is identical for all platforms, and BuildKit executes it only once. If the
line stood at the top, the dependencies would be downloaded separately per platform.

**The same idea works for JavaScript.** A bundle made by esbuild or Vite is the same on every processor. Build it once in a stage with
`--platform=$BUILDPLATFORM` and copy it to a runtime image for each platform:

```dockerfile
FROM --platform=$BUILDPLATFORM node:24-alpine AS build
WORKDIR /app
COPY . .
RUN npm ci && npm run build

FROM node:24-alpine
WORKDIR /app
COPY --from=build /app/dist ./
CMD ["node", "api.mjs"]
```

The lab's Dockerfile uses this pattern. Caution applies to `node_modules`: if you copy a folder with native modules, it contains
binaries for the *build* platform. Then the install has to run on the target platform.

### 3. Native machines

The third option is to let each platform be built by a machine of that type. A builder can consist of several nodes:

```bash
docker buildx create --name multi --driver docker-container ssh://build@amd64-host
docker buildx create --name multi --append ssh://build@arm64-host
docker buildx build --builder multi --platform linux/amd64,linux/arm64 --push .
```

BuildKit assigns the work by platform. In CI, you often get the same result with a matrix: one job on an Intel runner, one on an ARM
runner, and a final job that creates the index from both digests. GitHub offers `ubuntu-24.04-arm` runners for this.
[Module 08](/modules/08-cicd/02-github-actions) shows the workflow.

### Which one?

| Situation | Method |
| --- | --- |
| Go, Rust, .NET, or a pure JavaScript bundle | Cross-compilation |
| Interpreted app, a few native modules, short build | Emulation |
| Native code without cross-compilation support, long builds | Native machines |
| You deploy to a single type of server | **None of it.** Build with `--platform linux/amd64` |

The last row deserves emphasis. Multi-platform builds cost time and complexity. For a private service whose servers are all Intel machines, one platform
is enough. Publish several when others use the image, when your fleet is mixed, or when developers with ARM laptops should run it without emulation.

## Where multi-platform images can be stored

The classic image store can hold only one platform per tag. The build then stops with:

```text
ERROR: Multi-platform build is not supported for the docker driver.
```

You have two options:

- **Use the containerd image store.** It can hold an index with several platforms. It is the default on current Docker Desktop versions and on fresh
  installations of Engine 29 or later. After an upgrade from an older version, it has to be switched on.
- **Use a `docker-container` builder** and `--push` the result directly to a registry. `--load` cannot transfer several platforms to a
  classic store.

Which store do you have?

```bash
docker info --format "{{.DriverStatus}}"
```

```text
[[driver-type io.containerd.snapshotter.v1]]
```

If the output mentions `io.containerd.snapshotter`, you are using the containerd store.

## Finding out what you have

```bash
docker image inspect --format "{{.Os}}/{{.Architecture}}" app         # a local image
docker buildx imagetools inspect ghcr.io/acme/app:1.4.0               # an image in a registry
docker version --format "{{.Server.Os}}/{{.Server.Arch}}"             # your Docker engine
```

With `exec format error`, compare the first and the third line. If the platforms are the same, there are two other possible causes: a start script without
`#!/bin/sh` in the first line, or a binary that was compiled for the wrong architecture and copied into a correct image.

If Docker notices the difference itself, it prints a warning instead:

```text
WARNING: The requested image's platform (linux/amd64) does not match the detected host platform (linux/arm64/v8) and no specific platform was requested
```

The container then runs under emulation. For a quick test that is fine, for daily work you notice it in speed and battery life.

## ▶ Walkthrough

<SequencePlayer
  title="One build, two platforms, one tag"
  :actors="[
    { id: 'dev', label: 'buildx', icon: '⌨️' },
    { id: 'bk', label: 'BuildKit amd64', icon: '🏗️' },
    { id: 'reg', label: 'Registry', icon: '📦' },
    { id: 'arm', label: 'ARM server', icon: '💪' },
  ]"
  :steps="[
    { from: 'dev', to: 'bk', label: 'platform amd64 + arm64', say: 'You ask for two platforms on an Intel machine.' },
    { from: 'bk', to: 'bk', label: 'build stage, once, native', kind: 'self', say: 'The build stage is pinned to the build platform, so the compiler runs at full speed without emulation.' },
    { from: 'bk', to: 'bk', label: 'compile for amd64 and for arm64', kind: 'self', say: 'After the ARG for the target architecture, the paths separate. The compiler produces one binary for each platform.' },
    { from: 'bk', to: 'bk', label: 'one runtime stage each', kind: 'self', say: 'For each platform BuildKit takes the matching base image and copies the matching binary into it.' },
    { from: 'bk', to: 'reg', label: 'push 2 manifests', say: 'Both images are pushed, each with its own digest.' },
    { from: 'bk', to: 'reg', label: 'push index as app:1.4.0', say: 'Finally the index is pushed. The tag refers to it, and it lists both platforms.' },
    { from: 'arm', to: 'reg', label: 'pull app:1.4.0', say: 'Later an ARM server pulls the same tag.' },
    { from: 'reg', to: 'arm', label: 'index: amd64, arm64', kind: 'res', say: 'It gets the index and finds the entry for its own platform.' },
    { from: 'reg', to: 'arm', label: 'arm64 layers only', kind: 'res', say: 'Only the ARM layers are downloaded. The program starts natively, without an exec format error.' },
  ]"
/>

## Common pitfalls

::: warning Fixing the platform in FROM
`FROM --platform=linux/amd64 node:24` in the *final* stage forces Intel for everybody, whatever `--platform` says. The build check
`FromPlatformFlagConstDisallowed` warns about it. Set the platform on the command line, and use `--platform=$BUILDPLATFORM` only for build
stages.
:::

::: warning Forgetting ARG before using TARGETARCH
The values are predefined, but a stage sees them only after `ARG TARGETARCH`. Without that line the variable is empty, `GOARCH=` falls back
to the build platform, and your "ARM image" contains an Intel binary.
:::

::: warning Testing only one of the platforms
The build succeeded for both, but only one was ever started. Run at least a smoke test on each:
`docker run --rm --platform linux/arm64 IMAGE --version`.
:::

::: warning Downloading a fixed binary
`ADD https://…/tool-linux-amd64` places an Intel program in every variant of the image. Build the URL with `${TARGETARCH}`, and note that projects do not agree on
names: some use `arm64`, others `aarch64`.
:::

## Quiz

<Quiz :questions="[
  { q: 'What does the tag of a multi-platform image refer to?', options: ['To one image that contains the binaries of all platforms', 'To an index that lists one image per platform', 'To the image of the platform that was built last', 'To an emulator that translates the image'], answer: 1, explain: 'The index is a small list. Docker picks the entry for its platform and downloads only those layers.' },
  { q: 'What does <code>FROM --platform=$BUILDPLATFORM</code> achieve in a build stage?', options: ['The stage runs natively, even if the image is for another platform', 'The final image runs on all platforms', 'The stage is executed once for each target platform', 'Emulation is used to speed up the stage'], answer: 0, explain: 'The tools run at full speed on the build machine. They either cross-compile or produce output that does not depend on the platform.' },
  { q: 'A Rust project takes 4 minutes natively and 40 minutes for ARM on an Intel runner. Which change helps least?', options: ['Cross-compile for ARM', 'Build the ARM image on an ARM runner', 'Leave out ARM if no server needs it', 'Use a smaller base image in the final stage'], answer: 3, explain: 'The time is lost compiling under emulation. The size of the final image has nothing to do with it.' },
  { q: 'You copy <code>node_modules</code> with a native module from a stage pinned to <code>$BUILDPLATFORM</code>. What happens on the other platform?', options: ['Docker converts the module automatically', 'The build stops with an error', 'The container starts and fails to load the module', 'Nothing, node_modules is independent of the platform'], answer: 2, explain: 'The module contains machine code for the build platform. Dependencies with native code must be installed for the target platform.' },
  { q: 'All your servers are <code>linux/amd64</code>, and you build on an Apple Silicon laptop. What is the simplest correct approach?', options: ['Build for all platforms Docker supports', 'Build with <code>--platform linux/amd64</code>', 'Install QEMU on every server', 'Set the platform in the final FROM line'], answer: 1, explain: 'One target platform is enough. Better still, let CI build the image on an amd64 runner.' },
]" />

## Key takeaways

- An image belongs to a **platform**. The wrong one gives you `exec format error`, or slow emulation.
- A multi-platform tag points to an **index**, and each machine downloads only its own variant.
- Three methods: **emulation** (simple, slow), **cross-compilation** (fast, needs support), **native machines** (fast, more infrastructure).
- `--platform=$BUILDPLATFORM` plus `ARG TARGETARCH` is the pattern for cross-compilation; bundled JavaScript needs only the first.
- Storing several platforms locally requires the **containerd image store**. Otherwise build with `docker-container` and `--push`.
- If you have only one kind of server, build for **one platform**.
