# Images, containers & registries

> After this lesson you can read any image name, choose a sensible tag, download images, and explain why
> ten containers from one image take hardly more space than one.

## Why it matters

A README tells you to run `postgres`. A blog post uses `postgres:17-alpine`. A colleague has
`ghcr.io/acme/api:1.4.2` in a script, and a deployment file contains a name with 64 random-looking characters
at the end. Are these the same kind of thing? Which one should you use, and who made it?

An image name decides **what software runs on your machine**. It is worth ten minutes to learn how to read one.

## Image and container

An **image** is a read-only package. It contains:

- **files**: the program, its runtime, and the system files it needs;
- **settings**: which command to start, default environment variables, and which port the program uses.

A **container** is what you get when you start that package. Docker takes the image, adds a thin layer in which the
container can write its own files, and starts the program.

| | Image | Container |
| --- | --- | --- |
| Is | A package on disk | A process, running or stopped |
| Changes? | Never. You build a new one | Yes. It can write files while it exists |
| How many | One per version | As many as you like from one image |
| List them | `docker images` | `docker ps -a` |
| Delete | `docker image rm` | `docker rm` |

::: tip 🌉 Bridge
In programming terms, an image is a **class** and a container is an **object**. You define the class once and create
as many objects as you need. Changing one object does not affect the class or the other objects.
:::

Try it. Start two containers from one image and give each one a file with the same name:

```bash
docker run --name first alpine:3.22 sh -c "echo one > /note.txt"
docker run --name second alpine:3.22 sh -c "echo two > /note.txt"
docker diff first
```

```text
A /note.txt
```

`docker diff` shows what a container changed compared with its image. `A` means *added*. The second container has
its own `/note.txt`, and the image has none. Delete both containers when you are done:

```bash
docker rm first second
```

## Registries: where images come from

A **registry** is a server that stores images. When you ask for an image that is not on your machine, Docker
downloads it from one. Downloading is called **pulling**, and uploading is called **pushing**.

**Docker Hub** is the default registry. Others include GitHub Container Registry (`ghcr.io`), the registries of the
large cloud providers, and private ones that companies run themselves.

::: tip 🌉 Bridge
A registry is to images what npm, PyPI or Maven Central is to libraries. The difference is that the package is not a
library for your program but a complete, ready-to-run environment.
:::

### Who made this image?

Anyone can publish on Docker Hub, so check the source before you run something. The website marks trustworthy images:

- **Docker Official Images** are maintained and reviewed. They have short names with no owner: `postgres`, `nginx`,
  `node`, `alpine`.
- **Verified Publisher** images come from a company that Docker has verified, such as `grafana/grafana`.
- **Everything else** comes from an individual or an organization. Look at the documentation, the source and the
  date of the last update before you trust it.

This course uses official images almost everywhere.

## The anatomy of an image name

The full form of a name has four parts:

```text
ghcr.io / acme / api : 1.4.2
───┬───   ──┬─   ─┬─   ──┬──
registry  owner  name   tag
```

Docker fills in what you leave out:

| You write | Docker reads |
| --- | --- |
| `nginx` | `docker.io/library/nginx:latest` |
| `postgres:17-alpine` | `docker.io/library/postgres:17-alpine` |
| `grafana/grafana` | `docker.io/grafana/grafana:latest` |
| `ghcr.io/acme/api:1.4.2` | Exactly that |

No registry means Docker Hub (`docker.io`). No owner means `library`, where the official images live. No tag means
`latest`.

### Tags

A **tag** is a label that points to one version of an image. Official images usually offer several levels of detail:

| Tag | Meaning |
| --- | --- |
| `node:24` | The newest Node 24 release |
| `node:24-alpine` | The same, on the small Alpine Linux |
| `node:24-slim` | The same, on a reduced Debian Linux |
| `node:latest` | Whatever the maintainers currently label as latest |

The important word is **label**. A tag can be moved. `node:24` points to one image today and to a newer one next month,
after a security update. That is usually what you want, but it means that two people who pull the same tag at different
times can have different images.

`latest` is not special. It is the tag used when you do not give one, and it does not update itself. With a database, it
can give you a new major version by surprise. **Always write a tag that includes at least the major version**, such as
`postgres:17-alpine`.

### Digests

When you need to be certain, use a **digest**. It is a fingerprint calculated from the contents of the image. If a single
byte changes, the digest changes too. List the digests of your images like this:

```bash
docker images --digests alpine
```

```text
REPOSITORY   TAG       DIGEST                    IMAGE ID       CREATED       SIZE
alpine       3.22      sha256:49340b346798...    49340b346798   7 weeks ago   12.8MB
```

(The digest is shortened here. The real one has 64 characters after `sha256:`, and yours may differ, because the tag
may have moved since.) You can use a digest instead of a tag: `alpine@sha256:...` always means precisely that image. You
will use digests again in [Module 02](/modules/02-building-images/04-tags-and-pushing) and in production.

## Pulling and listing images

`docker run` pulls a missing image automatically. You can also do it yourself:

```bash
docker pull nginx:alpine
```

If you have the image and the tag has not moved, the last lines are:

```text
Status: Image is up to date for nginx:alpine
docker.io/library/nginx:alpine
```

`docker run` does **not** check for a newer version when it finds the tag on your machine. `docker pull` does. That is why
an old `latest` can stay old for years.

Now list what you have:

```bash
docker images
```

```text
REPOSITORY   TAG         IMAGE ID       CREATED       SIZE
nginx        alpine      25a0ee122bb0   2 weeks ago   102MB
alpine       3.22        49340b346798   7 weeks ago   12.8MB
```

Your sizes will be a little different. Docker can store images in two ways that count differently, and tags move. Docker
29 and newer also print another set of columns, with *disk usage* and *content size* in place of a single size. The longer
command `docker image ls` does the same thing.

## Layers, briefly

While pulling, you see several lines, each with its own progress bar. An image is not one big file. It is a stack of
**layers**, and each layer holds the files that one build step added or changed.

```text
nginx:alpine                  my-app (also based on Alpine)
┌──────────────────────┐      ┌──────────────────────┐
│ nginx configuration  │      │ my program           │
│ nginx program        │      │ libraries            │
├──────────────────────┤      ├──────────────────────┤
│ Alpine system files  │ same │ Alpine system files  │
└──────────────────────┘ layer└──────────────────────┘
```

Layers are read-only and identified by their contents, so Docker can **share** them. If two images start with exactly the
same layer, it is downloaded and stored once. The same goes for containers: ten nginx containers share the image's layers,
and each only adds a thin writable layer of its own.

So the sizes in `docker images` are not simply additive. In [Module 02](/modules/02-building-images/02-layers-and-cache) you
create layers yourself, and learn to use them for fast builds.

## Pull limits on Docker Hub

Docker Hub limits how many images you may pull. At the time of writing, it is **100 pulls per six hours** without logging in,
counted per IP address, and **200 per six hours** with a free personal account. Paid plans have no such limit. The current
numbers are on [Docker's usage page](https://docs.docker.com/docker-hub/usage/).

You will rarely notice on your own. In an office, many people may share one address, and then you may see:

```text
toomanyrequests: You have reached your unauthenticated pull rate limit.
```

Create a free account and run `docker login`. Images that you already have are not affected.

## ▶ Walkthrough

You already have `alpine:3.22`. Now you pull another image that starts with the same Alpine layer.

<SequencePlayer
  title="docker pull, layer by layer"
  :actors="[
    { id: 'cli', label: 'docker CLI', icon: '⌨️' },
    { id: 'daemon', label: 'Docker engine', icon: '🐳' },
    { id: 'reg', label: 'Docker Hub', icon: '☁️' },
  ]"
  :steps="[
    { from: 'cli', to: 'daemon', label: 'pull acme/tool:2', say: 'You ask for an image. The command line client passes the request to the engine.' },
    { from: 'daemon', to: 'daemon', label: 'docker.io/acme/tool:2', kind: 'self', say: 'The engine completes the name. No registry was given, so it uses Docker Hub.' },
    { from: 'daemon', to: 'reg', label: 'what does tag 2 point to?', say: 'It asks the registry which image the tag points to right now.' },
    { from: 'reg', to: 'daemon', label: 'manifest: three layers', kind: 'res', say: 'The answer is a manifest. It is a short list of the layers, each identified by its digest.' },
    { from: 'daemon', to: 'daemon', label: 'layer 1: already here', kind: 'self', say: 'The first layer has the same digest as the Alpine layer you already have, so it is not downloaded again.' },
    { from: 'daemon', to: 'reg', label: 'get layers 2 and 3', say: 'Only the missing layers are requested. They are downloaded in parallel.' },
    { from: 'reg', to: 'daemon', label: 'compressed layers', kind: 'res', say: 'Layers travel compressed and are unpacked on your machine. The engine checks each digest, so a damaged download is noticed.' },
    { from: 'daemon', to: 'cli', label: 'digest and status', kind: 'res', say: 'The image is ready. No container has been started. Pulling only stores the package.' },
  ]"
/>

## 🎬 Watch

A longer introduction that covers the same ground from another angle:

<VideoEmbed id="pg19Z8LL06w" title="Docker Crash Course for Absolute Beginners [NEW]" author="TechWorld with Nana" />

## Common pitfalls

::: warning Relying on latest
`latest` is an ordinary label, not a promise. Your colleague's `latest` can be six months older than yours. Write the version
you mean.
:::

::: warning Expecting docker run to update an image
If the tag is on your machine, `docker run` uses it without asking the registry. Run `docker pull` first, or add
`--pull always`, when you want the newest version.
:::

::: warning Deleting a container to free up an image's space
Containers are usually small. The space is in the images, and removing a container never deletes its image. Use
`docker image rm` for that.
:::

::: warning Running the first search result
Names on Docker Hub can look alike. Check the badge and the owner, and prefer the image that the software's own documentation
recommends.
:::

## Quiz

<Quiz :questions="[
  { q: 'What does Docker read when you write <code>redis:7-alpine</code>?', options: ['A file named redis in the current folder', 'The official image on Docker Hub with the tag 7-alpine', 'The newest Redis on any registry', 'A container named redis'], answer: 1, explain: 'The full name is <code>docker.io/library/redis:7-alpine</code>. The missing registry and owner are filled in with the defaults.' },
  { q: 'Two developers pull <code>node:24</code> a month apart. Do they have the same image?', options: ['Yes, a tag never changes', 'Yes, if both have the same processor', 'No, each pull creates a new image', 'Not necessarily, because the tag can move'], answer: 3, explain: 'A tag is a label that maintainers move to newer builds. Only a digest identifies exact contents.' },
  { q: 'You start ten containers from a 100 MB image. Roughly how much extra disk space do they need at first?', options: ['Very little, because they share the image layers', 'About 1 GB, because each one gets a copy', 'About 100 MB, for one shared copy', 'It depends on the registry'], answer: 0, explain: 'The read-only layers are shared. Each container only adds a thin writable layer, which starts almost empty.' },
  { q: 'What happens if you leave out the tag?', options: ['Docker refuses to start', 'Docker picks the most stable version', 'Docker uses the tag latest', 'Docker downloads all tags'], answer: 2, explain: 'The default is simply the label <code>latest</code>. It says nothing about stability or age.' },
  { q: 'A script must always run exactly the same image contents. What should it use?', options: ['The tag <code>latest</code>', 'A digest', 'The shortest image name', 'A container name'], answer: 1, explain: 'A digest is calculated from the contents, so it cannot point to something else later.' },
]" />

## Key takeaways

- An **image** is a read-only package. A **container** is a process started from it, with its own thin writable layer.
- A full name is `registry/owner/name:tag`. Missing parts default to Docker Hub, `library` and `latest`.
- **Tags can move, digests cannot.** Use a tag with at least a major version.
- Prefer official or verified images, and know who published what you run.
- Images consist of shared layers, so many containers and related images take less space than you would expect.
- Next: [the flags of docker run](/modules/01-first-containers/03-docker-run).
