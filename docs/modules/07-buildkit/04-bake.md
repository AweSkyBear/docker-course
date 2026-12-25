# Many images, one command: Bake

> After this lesson you can describe all images of a project in one file, build them in parallel with one command, and share
> the build cache between your laptop, your colleagues and CI.

## Why it matters

It starts harmlessly with one line in the README. A year later, the project has a script:

```bash
docker build --target api --build-arg VERSION=$V -t ghcr.io/acme/api:$V -t ghcr.io/acme/api:latest --label … .
docker build --target worker --build-arg VERSION=$V -t ghcr.io/acme/worker:$V -t ghcr.io/acme/worker:latest --label … .
docker build -f web/Dockerfile --platform linux/amd64,linux/arm64 -t ghcr.io/acme/web:$V …
```

The lines differ in small details, and nobody is sure whether each difference is intentional. The builds run one after the other, although
they share most of their steps. And CI contains a slightly different copy of it all.

**Bake** is a part of Buildx that replaces such scripts with a configuration file.

## A first file

Bake looks for a file named `docker-bake.hcl`. HCL is a simple configuration language, also known from Terraform:

```hcl
group "default" {
  targets = ["api", "worker"]
}

target "api" {
  context = "."
  target  = "api"
  tags    = ["dc07/api:dev"]
}

target "worker" {
  context = "."
  target  = "worker"
  tags    = ["dc07/worker:dev"]
}
```

```bash
docker buildx bake
```

A **target** describes one build. Its fields correspond to the options of `docker build`: `context`, `dockerfile`, `target`, `args`, `tags`,
`platforms`, `labels`, `secret`, `output`. Watch the double meaning: `target "api"` is the name of the Bake target, `target = "api"` inside
is the stage in the Dockerfile. A **group** collects targets, and `default` is built when you give no name.

Bake sends all targets to BuildKit **as a single request**. BuildKit sees one combined graph, so steps that both images share, such as
installing dependencies, are executed once, and the rest runs in parallel.

::: tip 🌉 Bridge
Bake is to `docker build` what Compose is to `docker run`: the long command lines move to a file that is versioned, reviewed and the same for
everyone. Compose describes how containers *run*, Bake how images are *built*.
:::

## Look before you build

```bash
docker buildx bake --print
```

`--print` resolves all variables and inheritance and shows the plan as JSON, without building:

```json
{
  "group": {
    "default": { "targets": ["api", "worker"] }
  },
  "target": {
    "api": {
      "context": ".",
      "dockerfile": "Dockerfile",
      "tags": ["dc07/api:dev"],
      "target": "api"
    }
  }
}
```

(The output is shortened here.) Make this a habit whenever you change the file. It is also the fastest way to find out why an image has the wrong tag. Two
relatives: `bake --list=targets` lists the targets, and `bake --check` runs the
[build checks](/modules/07-buildkit/01-buildkit) for all of them.

## Variables

```hcl
variable "REGISTRY" {
  default = "dc07"
}

variable "TAG" {
  default = "dev"
}

target "api" {
  target = "api"
  tags   = ["${REGISTRY}/api:${TAG}"]
}
```

An environment variable of the same name overrides the default:

```bash
TAG=1.4.0 REGISTRY=ghcr.io/acme docker buildx bake
```

In PowerShell, set them first: `$env:TAG = "1.4.0"; docker buildx bake`.

Single fields can be overridden with `--set`, without a variable:

```bash
docker buildx bake --set "*.platform=linux/amd64" --set api.args.LOG_LEVEL=debug
```

The pattern before the dot selects the targets. That is handy for one-off experiments. If you need the same `--set` twice, it belongs in the file.

HCL also has functions and conditions. A common use is an additional tag for releases only:

```hcl
tags = [
  "${REGISTRY}/api:${TAG}",
  notequal("dev", TAG) ? "${REGISTRY}/api:latest" : "",
]
```

Empty strings are ignored.

## Sharing settings: inherits

```hcl
target "_common" {
  context = "."
  labels = {
    "org.opencontainers.image.source" = "https://github.com/acme/app"
  }
}

target "api" {
  inherits = ["_common"]
  target   = "api"
  tags     = ["${REGISTRY}/api:${TAG}"]
}
```

`api` takes over everything from `_common` and adds to it or overrides it. With several parents, the later one wins. The
underscore is only a convention that says "not meant to be built directly".

This also gives you a clean split between development and release. Development builds one platform, quickly. The release adds what costs time:

```hcl
target "api-release" {
  inherits  = ["api"]
  platforms = ["linux/amd64", "linux/arm64"]
  attest    = ["type=provenance,mode=max", "type=sbom"]
}
```

## Matrix: one target, many variants

If targets differ in just one value, a matrix generates them:

```hcl
target "service" {
  name     = svc
  matrix   = { svc = ["api", "worker", "mailer"] }
  inherits = ["_common"]
  target   = svc
  tags     = ["${REGISTRY}/${svc}:${TAG}"]
}
```

This creates the targets `api`, `worker` and `mailer`, plus a group called `service`. `name` is required, because every target needs a name of its own. With several
lists, Bake builds all combinations, for example three services on two Node versions.

Do not overuse it. Two targets written out are easier to read than a matrix with exceptions.

## Using it with Compose

Bake can also read Compose files. In a folder with a `compose.yaml` and without a bake file, `docker buildx bake` builds every service that has a `build` section.

If both exist, Bake loads **both** and merges them. You can use this deliberately: `compose.yaml` describes the development build, and
`docker-bake.hcl` adds platforms and tags for the release to targets of the same name. If you did not intend this, the effect is confusing.
`--print` shows what came out, and `-f docker-bake.hcl` limits Bake to one file.

When do you need which? As long as `docker compose build` is enough, stay with it. Bake pays off as soon as you publish several images,
need several platforms, or want variants of an image.

## Sharing the cache between machines

The build cache is local. A new CI machine starts from zero and rebuilds everything, even if a colleague built the same commit five minutes ago.
**Cache backends** store the layer cache in a place that others can reach:

| Backend | Where the cache is stored | Suitable for |
| --- | --- | --- |
| `inline` | Inside the pushed image itself | Simple images with one stage |
| `registry` | As a separate reference in your registry | Teams, any CI system, multi-stage builds |
| `gha` | In the GitHub Actions cache | GitHub Actions, without further setup |
| `local` | In a folder | CI systems that can save folders between jobs |

```hcl
target "_ci" {
  cache-from = ["type=registry,ref=ghcr.io/acme/app:buildcache"]
  cache-to   = ["type=registry,ref=ghcr.io/acme/app:buildcache,mode=max"]
}
```

The two sides are independent. `cache-from` reads, and a missing cache is not an error. `cache-to` writes.

**The mode is the important setting.** With `mode=min`, the default, only the layers of the *final* image are stored. In a multi-stage build, the expensive
steps are in the other stages, so the cache then contains little that is useful. `mode=max` stores the layers of all stages. It
takes longer to upload, but for multi-stage builds it is nearly always right. `inline` supports only `min`.

Two practical notes:

- **Several images need several places.** If two targets write to the same reference, the last one wins and overwrites the other. Use a name
  per target, and with `gha` a `scope` each: `type=gha,scope=api,mode=max`.
- **Not every builder can do everything.** With the `docker` driver and the classic image store, only `inline` works. Use the containerd store or a
  `docker-container` builder for the rest.

And a reminder from the first lesson: this is about the *layer* cache. Cache mounts are not exported.

Who should write? Usually only CI on the main branch. Laptops and pull requests read. This keeps the cache tidy, and nobody can place manipulated
layers in it that later end up in a release.

## ▶ Walkthrough

<SequencePlayer
  title="docker buildx bake in CI"
  :actors="[
    { id: 'ci', label: 'CI job', icon: '🤖' },
    { id: 'bake', label: 'Bake', icon: '📋' },
    { id: 'bk', label: 'BuildKit', icon: '🏗️' },
    { id: 'reg', label: 'Registry', icon: '📦' },
  ]"
  :steps="[
    { from: 'ci', to: 'bake', label: 'TAG=1.4.0 docker buildx bake', say: 'The CI job sets the tag as an environment variable and calls Bake without a target name.' },
    { from: 'bake', to: 'bake', label: 'variables, inherits, matrix', kind: 'self', say: 'Bake reads the file, fills in the variables and resolves inheritance. The default group contains the api and the worker.' },
    { from: 'bake', to: 'bk', label: 'both targets, one request', say: 'Both targets go to BuildKit together and form one graph.' },
    { from: 'bk', to: 'reg', label: 'cache-from: buildcache', say: 'The machine is brand new and its local cache is empty, so BuildKit looks into the shared cache in the registry.' },
    { from: 'reg', to: 'bk', label: 'dependency layers found', kind: 'res', say: 'The lock file has not changed since the last build, so the install step is taken from there.' },
    { from: 'bk', to: 'bk', label: 'shared build stage, once', kind: 'self', say: 'The build stage is used by both images but runs only once. After that, the two runtime stages are built in parallel.' },
    { from: 'bk', to: 'reg', label: 'push api:1.4.0, worker:1.4.0', say: 'Both images are pushed with consistent tags.' },
    { from: 'bk', to: 'reg', label: 'cache-to, mode=max', say: 'Finally BuildKit uploads the cache of all stages, so that the next machine does not start from zero.' },
  ]"
/>

## Common pitfalls

::: warning The merged Compose file
If Bake builds services you never listed, there is a `compose.yaml` in the folder. Bake reads it automatically along with the bake file.
Check with `--print`, and name the file with `-f` if you want only one.
:::

::: warning Remote cache without mode=max
CI exports a cache, and still the install step runs every time. In a multi-stage build, `mode=min` leaves out exactly this step. Set `mode=max`.
:::

::: warning Secrets as args
`args = { NPM_TOKEN = "…" }` in a bake file is a build argument like any other and
[ends up in the image history](/modules/07-buildkit/02-secrets-and-outputs). Use `secret = ["type=env,id=npm_token,env=NPM_TOKEN"]`.
:::

::: warning Results that go nowhere
With a `docker-container` builder, `docker buildx bake` alone builds everything and then discards it. Add `--load` or `--push`, just as with
`docker buildx build`.
:::

## Quiz

<Quiz :questions="[
  { q: 'Two Bake targets use the same build stage. How often does it run in one <code>docker buildx bake</code>?', options: ['Twice, because the targets are independent', 'Once, because BuildKit receives both as one graph', 'Once per CPU core', 'Never, Bake always uses the cache'], answer: 1, explain: 'Bake sends all targets in one request. BuildKit recognizes identical steps and executes them once.' },
  { q: 'What does <code>docker buildx bake --print</code> do?', options: ['Prints the build log in plain text', 'Prints the Dockerfile after all replacements', 'Builds the images and prints their digests', 'Shows the resolved build plan without building'], answer: 3, explain: 'You see the final tags, arguments and platforms of every target as JSON.' },
  { q: 'Your multi-stage build exports its cache with <code>mode=min</code>. What is missing in the cache?', options: ['The layers of the stages before the final one', 'The base image of the final stage', 'The tags of the image', 'The layers of the final image'], answer: 0, explain: 'Min stores only the layers that are in the resulting image. The expensive install and compile steps are in other stages, so use max.' },
  { q: 'What is the purpose of <code>inherits</code>?', options: ['It copies files from another image', 'It makes a target wait for another one', 'It takes over settings from another target', 'It connects Bake with a Compose file'], answer: 2, explain: 'A target can take over settings and change individual ones, for example a release target that adds platforms.' },
  { q: 'You have one image and one platform, and <code>docker compose build</code> works well. What does this lesson recommend?', options: ['Switch to Bake as early as possible', 'Stay with Compose until you need more', 'Use both files for the same image', 'Write a shell script'], answer: 1, explain: 'Bake is worth it with several published images, platforms or variants. For a simple case it is one more file to maintain.' },
]" />

## Key takeaways

- `docker-bake.hcl` describes builds as **targets** and **groups**. `docker buildx bake` builds the `default` group.
- All targets form **one graph**: shared steps run once, the rest in parallel.
- **Variables** are overridden by environment variables, **`inherits`** avoids repetition, and a **matrix** generates variants.
- Check the plan with **`--print`**, especially if there is also a Compose file.
- **Cache backends** share the layer cache between machines. For multi-stage builds use **`mode=max`**, and one place per image.
