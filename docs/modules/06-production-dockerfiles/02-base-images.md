# Choosing a base image & shrinking it

> After this lesson you can choose between Debian, slim, Alpine, distroless, scratch and hardened images for a given
> app, pin that choice properly, and find out exactly which layers make an image big.

## Why it matters

The first line of a Dockerfile is the decision with the largest effect and usually the least thought.
`FROM node:24` comes from a tutorial, works, and stays for three years. It also brings a C compiler, Python, Git,
Mercurial and the headers for several image libraries, for an app that needs none of them.

Then someone reads that Alpine is tiny and switches everything to `-alpine`. The image shrinks, and a week later the
Python build takes twenty minutes because it suddenly compiles its dependencies from source. Both choices were
guesses. This lesson gives you what you need to choose deliberately.

## What a base image gives you

A base image is a starting filesystem. It provides up to four things:

1. **A C library**, the layer between programs and the Linux kernel. Almost every dynamic binary needs one.
2. **System files** that programs expect: CA certificates, time zone data, `/etc/passwd`, `/tmp`.
3. **Tools for people**: a shell, `ls`, a package manager.
4. **A language runtime**, if you picked an image such as `node` or `python`.

It does not contain a kernel. The container uses the host's kernel, so "Debian image" means Debian's files and
packages, not a running Debian system.

::: tip 🌉 Bridge
Choosing a base image is like choosing a project template. A full template has everything set up and a lot you will
never use. A minimal one starts almost empty and makes you add each piece knowingly. Neither is wrong, but you carry
and patch whatever you start with.
:::

## The contenders

| Base | Shell and package manager | C library | Good for | Watch out for |
| --- | --- | --- | --- | --- |
| Full Debian (`node:24`, `python:3.14`) | Yes, plus compilers | glibc | Build stages that compile native code | Far too much for a runtime image |
| Slim (`node:24-slim`, `debian:trixie-slim`) | Yes, few packages | glibc | The safe default for most apps | You install extra libraries yourself |
| Alpine (`node:24-alpine`, `alpine:3.22`) | BusyBox `sh`, `apk` | **musl** | Small images, pure-JavaScript apps, tools | Different C library, see below |
| Distroless (`gcr.io/distroless/...`) | **None** | glibc (`static` has none) | Runtime stage of finished apps | No shell for debugging or shell-form commands |
| `scratch` | Nothing at all | None | Static binaries | No certificates, users or `/tmp` |
| Hardened (`dhi.io/...` and others) | Runtime variants are minimal, `-dev` variants have tools | Depends on variant | Teams with strict vulnerability requirements | Extra registry login, variant names to learn |

**Distroless** images, maintained by Google, contain a runtime and its libraries but no shell and no package manager.
**`scratch`** is not an image you pull; it is Docker's name for an empty filesystem. **Hardened images** are built and
patched quickly by a vendor, with metadata that lets you verify what is inside. Docker's own Hardened Images catalogue
is free to use, but you have to run `docker login dhi.io` first.

### Approximate sizes

These are the compressed download sizes for `linux/amd64`, read from the registries in December 2026. On disk, the
unpacked files take roughly two to four times as much. Treat them as orders of magnitude:

| Family | Full | Slim | Alpine | Distroless |
| --- | --- | --- | --- | --- |
| Node 24 | 410 MB | 81 MB | 63 MB | 56 MB (`nodejs24-debian13`) |
| Python 3.14 | 417 MB | 44 MB | 18 MB | 23 MB (`python3-debian13`, Debian's own Python version) |
| Java 25 (Temurin) | 151 MB (JDK) | 117 MB (JRE) | 78 MB (JRE) | 73 MB (`java25-debian13`) |
| Go 1.26 | 313 MB | not published | 72 MB | not needed: the result is a binary |
| Plain OS | 50 MB (`debian:trixie`) | 30 MB | 4 MB | 1 MB (`static-debian13`) |

Two observations. The step from *full* to *slim* saves most of the weight, and it is nearly free of risk. For
Node, going further from slim to Alpine saves less than 20 MB, because the Node binary itself dominates. Do not
fight compatibility problems for those last megabytes unless you have a reason.

## musl and glibc

Debian, Ubuntu and Red Hat use the C library **glibc**. Alpine uses **musl**, which is smaller and simpler. Programs
compiled against one do not run on the other. The error is famously unhelpful:

```text
sh: ./mytool: not found
```

The file is there. What is missing is the dynamic loader that the binary asks for, `/lib64/ld-linux-x86-64.so.2`,
because Alpine has a different one.

In practice:

- **Pure JavaScript, PHP or Ruby code**: no difference.
- **Go**: no difference when you build static binaries with `CGO_ENABLED=0`.
- **Node native modules**: most popular ones publish musl binaries. The rest compile during `npm ci`, which needs
  `apk add --no-cache python3 make g++` in the build stage.
- **Python**: packages with C code need `musllinux` wheels. Big projects publish them; a smaller one may not, and then
  `pip` compiles from source. If you see `gcc` errors, or builds that take minutes, use `-slim`.
- **Behaviour**: musl's default thread stack is much smaller, its memory allocator can be slower under heavy
  multi-threading, and locale support is limited. Benchmark before moving a performance-critical service.

A sensible default: **slim for Python and anything with native code, Alpine for Node and tooling, distroless or
scratch for static binaries**.

## Pinning: tags move, digests do not

A tag is a label that its owner can move to a new image at any time. That is what you want for security patches and
not what you want for reproducible builds. You choose how much movement to accept:

| Reference | What can change under you |
| --- | --- |
| `node` or `node:latest` | Everything, including the major version |
| `node:24-alpine` | Node minor and patch versions, Alpine version |
| `node:24.4.1-alpine3.22` | Only rebuilds of the same versions, for example with OS patches |
| `node:24-alpine@sha256:…` | Nothing, ever |

A **digest** is the SHA-256 hash of the image's manifest. With tag and digest together, Docker uses the digest and the
tag is documentation. Find it with:

```bash
docker buildx imagetools inspect node:24-alpine
```

```text
Name:      docker.io/library/node:24-alpine
MediaType: application/vnd.oci.image.index.v1+json
Digest:    sha256:<64 hex characters>
```

The catch with digests is that you also freeze the vulnerabilities. A pinned digest makes sense only if something
updates it for you. Dependabot and Renovate can both open a pull request when a base image changes. So:

- **With an update bot:** pin tag plus digest. Every base image change becomes a reviewed, tested pull request.
- **Without one:** use a major or minor tag, and rebuild regularly with `docker build --pull`, so that patched base
  layers are actually fetched.

Never build production images from `latest`. It does not mean "newest stable", it means "whatever was pushed without a
more specific tag".

## Measuring an image

`docker image ls` shows the total, and the total hides a detail:

```bash
docker image ls dc06-links
docker image inspect -f "{{.Size}}" dc06-links:prod
```

```text
REPOSITORY   TAG       IMAGE ID       CREATED         SIZE
dc06-links   prod      d56344d91a08   2 minutes ago   249MB

63516200
```

The same image, 249 MB and about 64 MB. With the **containerd image store**, the default on recent Docker Desktop and on
fresh installations of Engine 29 or later, `image ls` counts the unpacked files *plus* the compressed layers that Docker keeps, while
`inspect` reports the compressed content, which is close to what a `docker pull` downloads. The older store reports the unpacked size
in both places. So compare images with the *same* command on the *same* machine, and never compare your number
with one from a blog post.

`docker history` shows where the weight comes from. This is the lab's naive image, shortened:

```bash
docker history dc06-links:naive
```

```text
IMAGE          CREATED BY                                      SIZE
1f1f7d9a9273   CMD ["sh" "start.sh"]                           0B
<missing>      RUN /bin/sh -c npm run build # buildkit         1.41MB
<missing>      RUN /bin/sh -c npm install # buildkit           42MB
<missing>      COPY . . # buildkit                             65.5kB
<missing>      RUN /bin/sh -c ARCH= OPENSSL_ARCH= && dpkgAr…   157MB
<missing>      # debian.sh --arch 'amd64' out/ 'bookworm' '…   85.3MB
```

Read it from the bottom: 85 MB of Debian, 157 MB of Node, and then 42 MB from your `npm install`. `<missing>` is
normal. It only means that the intermediate layer has no image ID of its own. Add `--no-trunc` to see full commands.

To look *inside* the layers, start with the tools that are already in the image:

```bash
docker run --rm dc06-links:naive du -sh /app/node_modules /usr/local/lib/node_modules
```

The open-source tool **dive** goes further: it lets you browse each layer and highlights files that were added in one
layer and removed in another.

## What makes images big, and the fix

| Cause | How you notice | Fix |
| --- | --- | --- |
| Full base image in the runtime stage | Large layers at the bottom of `docker history` | Use slim, Alpine or distroless for the last stage |
| Build tools and dev dependencies | A large `RUN npm install` or `apt-get install` layer | [Multi-stage build](/modules/06-production-dockerfiles/01-multi-stage) |
| Package manager caches | `/var/lib/apt/lists`, `/root/.npm`, `/root/.cache` have content | Clean in the same `RUN`, or use a [cache mount](/modules/07-buildkit/01-buildkit) |
| Recommended packages | `apt-get` installs dozens you did not ask for | `--no-install-recommends` |
| Files deleted in a later layer | The sum of the layers exceeds what `du` shows | Create and delete in one `RUN`, or do it in a build stage |
| `RUN chown -R` or `chmod -R` | A layer as large as the folder it touched | `COPY --chown=node:node` |
| Everything in the build context | A large `COPY . .` layer | `.dockerignore` |

The `chown` case surprises people. Layers store whole files, so changing the owner of 300 MB of files writes those
300 MB again. Set ownership while copying instead.

For Debian-based images, the canonical install line puts all of this together. The three commands belong in one `RUN`,
because the clean-up must happen in the layer that made the mess:

```dockerfile
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates libpq5 \
 && rm -rf /var/lib/apt/lists/*
```

On Alpine, `apk add --no-cache libpq` does the same job in one step.

### Is smaller always better?

Smaller images start faster on a new machine, cost less to store, and contain less that can be vulnerable. But base
layers are shared: if ten services use `node:24-slim`, a server downloads and stores it once. **One common base across
your services** often saves more than optimizing each image separately.

And a missing shell has a price at three in the morning. With distroless you debug by attaching a second container
that brings its own tools, which [module 11](/modules/11-operations/03-debugging) shows. Take that step when your team
is ready for it.

## ▶ Walkthrough

<SequencePlayer
  title="Putting an image on a diet"
  :actors="[
    { id: 'dev', label: 'You', icon: '🧑‍💻' },
    { id: 'cli', label: 'docker CLI', icon: '⌨️' },
    { id: 'img', label: 'Image', icon: '📦' },
  ]"
  :steps="[
    { from: 'dev', to: 'cli', label: 'docker image ls', say: 'Start by measuring. The total is large, but it does not say why.' },
    { from: 'dev', to: 'cli', label: 'docker history', say: 'The history lists every layer with its size and the command that created it.' },
    { from: 'cli', to: 'dev', label: 'base big, npm install 42 MB', kind: 'res', say: 'Two causes stand out: a heavy base image at the bottom, and a dependency layer full of development tools.' },
    { from: 'dev', to: 'img', label: 'runtime stage on slim or alpine', say: 'First fix: keep the full image for building only, and ship on a smaller base. This is usually the largest saving.' },
    { from: 'dev', to: 'img', label: 'npm ci --omit=dev', say: 'Second fix: install only production dependencies in the stage that ships.' },
    { from: 'dev', to: 'img', label: 'COPY --chown, not RUN chown', say: 'Third fix: a recursive chown had duplicated every file. Setting the owner while copying removes that layer.' },
    { from: 'dev', to: 'cli', label: 'measure again', say: 'Use the same command on the same machine, so the numbers can be compared.' },
    { from: 'cli', to: 'dev', label: 'only small app layers on top', kind: 'res', say: 'Now most of the image is a base layer that other services share. Each release ships only a few megabytes.' },
    { label: 'Pin the base, let a bot update it', over: ['dev', 'img'], say: 'Finally pin the base image by digest and let a bot propose updates, so that small does not turn into outdated.' },
  ]"
/>

## Common pitfalls

::: warning Choosing Alpine for Python because it is smallest
The base is smaller, but packages without `musllinux` wheels compile from source. You add a compiler, wait for the
build, and can end up with a larger image than `python:3.14-slim`. Try slim first.
:::

::: warning Pinning a digest and forgetting it
A digest never changes, which includes never receiving security patches. Pin only when a bot such as Renovate or
Dependabot keeps the digest current.
:::

::: warning Cleaning up in a separate RUN
`RUN rm -rf /var/lib/apt/lists/*` on its own line saves nothing. The files are part of the layer that
`apt-get update` created. Clean up in the same instruction.
:::

::: warning Moving to scratch without certificates
A static binary on `scratch` starts fine, then every HTTPS call fails with `x509: certificate signed by unknown
authority`. Copy `/etc/ssl/certs/ca-certificates.crt` from the build stage, or use `gcr.io/distroless/static-debian13`,
which already includes certificates, time zone data and a non-root user.
:::

## Quiz

<Quiz :questions="[
  { q: 'You copy a tool that was compiled on Debian into an Alpine image. Running it prints <code>not found</code>, although the file is there. Why?', options: ['The file is not executable', 'The binary asks for the glibc loader, which Alpine does not have', 'Alpine blocks programs not installed with apk', 'The PATH variable is empty in Alpine'], answer: 1, explain: 'Alpine uses musl. The message refers to the missing dynamic loader, not to the file itself.' },
  { q: 'A Dockerfile has <code>COPY . .</code> with 300 MB of files, followed by <code>RUN chown -R app:app /app</code>. What is the effect on size?', options: ['None, because ownership is metadata', 'It shrinks, because duplicate files are merged', 'It fails unless USER root is set', 'It grows by about 300 MB, because the files are stored again'], answer: 3, explain: 'Layers store complete files. Changing the owner rewrites each of them. Use <code>COPY --chown</code>.' },
  { q: 'When does pinning a base image by digest make sense?', options: ['When a bot proposes updates to the digest', 'Always, because it makes updates unnecessary', 'Never, because digests expire', 'Only for images on Docker Hub'], answer: 0, explain: 'A digest gives reproducible builds but also freezes vulnerabilities. Something has to move it forward.' },
  { q: 'Two teammates report 249 MB and 64 MB for the same image. What is the most likely reason?', options: ['One of them has a damaged image', 'They built for different platforms', 'One number includes unpacked files, the other only compressed content', 'Docker rounds sizes differently on Windows'], answer: 2, explain: 'Commands and image stores count differently. Compare only numbers from the same command and the same setup.' },
  { q: 'Which base is the best first choice for a Python API that uses several packages with C extensions?', options: ['<code>python:3.14-slim</code>', '<code>python:3.14-alpine</code>', '<code>scratch</code>', '<code>alpine:3.22</code> with apk add python3'], answer: 0, explain: 'Slim uses glibc, so standard binary wheels install without compiling, and the image is about a tenth of the full one.' },
]" />

## Key takeaways

- Going from the **full** to the **slim** variant saves most of the weight at little risk. Go further only for a reason.
- **Alpine uses musl**, not glibc. That is fine for Node and static binaries and often painful for Python and native code.
- **Distroless** and **scratch** drop the shell and package manager: a smaller attack surface, harder debugging.
- **Tags move, digests do not.** Pin digests when a bot updates them; otherwise rebuild regularly with `--pull`.
- `docker history` names the guilty layer. Compare sizes only with the same command on the same machine.
- Clean up **in the same `RUN`**, use `COPY --chown`, and let your services share one base image.
