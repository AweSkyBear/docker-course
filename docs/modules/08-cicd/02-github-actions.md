# Building images in GitHub Actions

> After this lesson you can write a workflow that tests every pull request, publishes images from the main branch with
> traceable tags, reuses its build cache, and holds no more permissions than it needs.

## Why it matters

"Can you quickly build the image? Yours always works." When a team hears this sentence, its release depends on one
laptop: on the files that happen to be there, the versions installed on it, and the person who owns it.

An automatic build removes that dependency. It takes the code from the repository, always performs the same steps, and
records what came out. With GitHub Actions you need one file, and standard runners are free for public repositories.

## The vocabulary

A **workflow** is a YAML file in `.github/workflows/`. An event, for example a push, starts it. It consists of
**jobs**, and each job runs on a fresh virtual machine, the **runner**. A job consists of **steps**. A step either
executes a command (`run`) or uses a ready-made **action** (`uses`).

"Fresh" is the word to remember. The runner knows nothing about earlier runs: no images, no build cache, no login.
Whatever two jobs should share has to be passed on deliberately. In exchange, nobody can say "works on my machine".

Docker, Buildx and Compose are preinstalled on `ubuntu-latest`.

::: tip 🌉 Bridge
Think of a workflow as a `package.json` script that somebody else runs, on an empty computer, each time you push.
Everything that is only in your head or on your disk has to be written down.
:::

## The complete workflow

This is a shortened version of the one in the lab. Read it once from top to bottom; the explanation follows.

```yaml
name: CI

on:
  pull_request:
  push:
    branches: [main]
    tags: ['v*.*.*']

permissions:
  contents: read

jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@v7
      - run: docker compose -f compose.test.yaml up --build --exit-code-from tests --attach tests

  image:
    needs: test
    runs-on: ubuntu-latest
    timeout-minutes: 15
    permissions:
      contents: read
      packages: write
    steps:
      - uses: actions/checkout@v7
      - uses: docker/setup-buildx-action@v4

      - uses: docker/login-action@v4
        if: github.event_name != 'pull_request'
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}

      - id: meta
        uses: docker/metadata-action@v6
        with:
          images: ghcr.io/${{ github.repository }}
          tags: |
            type=sha
            type=ref,event=branch
            type=semver,pattern={{version}}
            type=semver,pattern={{major}}.{{minor}}

      - id: build
        uses: docker/build-push-action@v7
        with:
          context: .
          push: ${{ github.event_name != 'pull_request' }}
          tags: ${{ steps.meta.outputs.tags }}
          labels: ${{ steps.meta.outputs.labels }}
          cache-from: type=gha
          cache-to: type=gha,mode=max
```

### Test first, then build

The `test` job contains a single command, the same one you use on your computer. This is intentional. The less logic is
in the YAML file, the more you can try out locally, and the easier it is to move to a different CI system. `needs: test`
makes the second job wait for the first and skips it if the tests fail.

### The five steps of an image build

1. **`actions/checkout`** fetches your code.
2. **`docker/setup-buildx-action`** creates a builder with the `docker-container` driver. It can use the GitHub cache and
   build several platforms.
3. **`docker/login-action`** logs in to the registry, and logs out again at the end of the job.
4. **`docker/metadata-action`** calculates tags and labels from the event.
5. **`docker/build-push-action`** runs `docker buildx build` with all of that.

If you build several images with a bake file, replace the last step with `docker/bake-action` (current major version: v7).

### Which tags come out

| Event | Tags |
| --- | --- |
| Pull request | Only a `sha-…` tag is calculated, and nothing is pushed |
| Push to `main` | `sha-1a2b3c4`, `main` |
| Git tag `v1.4.2` | `sha-1a2b3c4`, `1.4.2`, `1.4`, `latest` |

`latest` appears because `metadata-action` adds it automatically for semver tags. Setting `flavor: latest=false` turns this
off. The labels contain, among other things, the commit and the address of the repository, in the standard fields
`org.opencontainers.image.*`. GHCR uses the source label to connect the image with your repository.

## Permissions

The automatic **`GITHUB_TOKEN`** is created for each job and expires when the job ends. It is all you need for GitHub's own
registry, GHCR: no password, no personal token to store, nothing to renew.

What the token may do is defined by `permissions`. At the top there is `contents: read` for all jobs, and only the
`image` job additionally gets `packages: write`. As soon as you list permissions, everything not mentioned is turned off.
If the test job ran a manipulated library, it could still not publish an image.

For another registry you need credentials that are stored in the repository settings:

```yaml
- uses: docker/login-action@v4
  with:
    username: ${{ vars.DOCKERHUB_USERNAME }}
    password: ${{ secrets.DOCKERHUB_TOKEN }}
```

Use an access token with limited rights, never your password. For cloud registries such as Amazon ECR or Google Artifact
Registry, log in with **OIDC** if possible: the runner proves its identity and receives short-lived credentials, so no
permanent secret exists.

### Pull requests do not push

With `push` set to false for pull requests, the image is only built. That is what you want: the check shows whether the
Dockerfile still works, without publishing unreviewed code. For pull requests from forks it could not work anyway, because
GitHub normally gives them a read-only token and no secrets.

There is an event called `pull_request_target` that does have those rights. Do not use it to build code from a pull
request. Anybody could then open a pull request and execute their own commands with *your* permissions.

## The cache

Since each runner starts empty, every build would begin from zero. These two lines change that:

```yaml
cache-from: type=gha
cache-to: type=gha,mode=max
```

BuildKit saves its layers in the GitHub Actions cache and loads them in the next run. `mode=max` includes the layers of
*all* stages. Without it, exactly the expensive ones would be missing. Things to know:

- **The space is limited**, by default to 10 GB per repository. GitHub removes entries that have not been used for a week,
  and evicts older ones when the space is full.
- **Branches are separated.** A pull request can read the cache of its target branch, but not that of another pull request.
  A cache written on `main` benefits everybody.
- **Several images** need a separate `scope` each, otherwise they overwrite each other: `type=gha,scope=api,mode=max`.
- **Cache mounts are not included.** `RUN --mount=type=cache` starts with an empty folder on each runner. It does no harm,
  but it does not help here.

If the limit becomes a problem, use `type=registry`. The [Bake lesson](/modules/07-buildkit/04-bake) compares the backends.

Be realistic about the gain: loading a cache takes time as well. For an image that builds in 20 seconds, a cache can even
make things slower. Measure before you add it.

## Several platforms

The simple way needs one more action for emulation, and one more line:

```yaml
- uses: docker/setup-qemu-action@v4
- uses: docker/setup-buildx-action@v4
- uses: docker/build-push-action@v7
  with:
    platforms: linux/amd64,linux/arm64
    push: true
    tags: ${{ steps.meta.outputs.tags }}
```

This is suitable if your Dockerfile [cross-compiles](/modules/07-buildkit/03-multi-platform) or does not do much for the
second platform. If it takes too long, use a matrix with native runners. Each job builds one platform and pushes it **by
digest**, without a tag:

```yaml
strategy:
  matrix:
    include:
      - { platform: linux/amd64, runner: ubuntu-latest }
      - { platform: linux/arm64, runner: ubuntu-24.04-arm }
runs-on: ${{ matrix.runner }}
steps:
  # checkout, setup-buildx, login as above
  - id: build
    uses: docker/build-push-action@v7
    with:
      platforms: ${{ matrix.platform }}
      outputs: type=image,name=ghcr.io/${{ github.repository }},push-by-digest=true,push=true
```

Afterwards, one more job combines the digests under one tag. In essence it runs a single command:

```bash
docker buildx imagetools create -t ghcr.io/acme/app:1.4.2 ghcr.io/acme/app@sha256:AMD64_DIGEST ghcr.io/acme/app@sha256:ARM64_DIGEST
```

The Docker documentation contains the complete example, including the transfer of the digests between the jobs. Add it when
you need it, not in advance.

## Pinning actions

`uses: docker/login-action@v4` executes someone else's code with access to your login. `v4` is a Git tag, and its owner can
move it. If an attacker takes over the account, the next run executes *their* code. This has really happened, for example in
March 2025 with the widely used `tj-actions/changed-files`.

A commit hash cannot be moved:

```yaml
- uses: docker/login-action@8aa5831fb8d48d8f76594c7ddde61ae58019f550 # v4.8.0
```

The comment tells people which version it is, and Dependabot understands it and updates both together. This needs one more
file, `.github/dependabot.yml`:

```yaml
version: 2
updates:
  - package-ecosystem: github-actions
    directory: /
    schedule: { interval: weekly }
  - package-ecosystem: docker
    directory: /
    schedule: { interval: weekly }
```

The second entry does the same for base images in your Dockerfile. This course writes `@v4` because it is easier to read. In
a repository that publishes something, use hashes. Look one up with:

```bash
git ls-remote https://github.com/docker/login-action refs/tags/v4.8.0
```

## Useful extras

```yaml
concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}
```

This cancels the running build of a pull request when a newer commit arrives. Do not cancel builds on `main` or for
releases, because a half-finished deployment is worse than a slow one.

**`timeout-minutes`** should be in every job. The default is six hours, and a test that hangs will use them.

**The digest** of the image is available as `steps.build.outputs.digest`. Pass it on to the deployment instead of a tag. The
[next lesson](/modules/08-cicd/03-release-and-deploy) explains why.

## ▶ Walkthrough

<SequencePlayer
  title="From git push to a published image"
  :actors="[
    { id: 'dev', label: 'You', icon: '🧑‍💻' },
    { id: 'gh', label: 'GitHub', icon: '🐙' },
    { id: 'run', label: 'Runner', icon: '🤖' },
    { id: 'cache', label: 'Actions cache', icon: '🗄️' },
    { id: 'reg', label: 'GHCR', icon: '📦' },
  ]"
  :steps="[
    { from: 'dev', to: 'gh', label: 'git push to main', say: 'You merge a pull request. The push to the main branch is an event that starts the workflow.' },
    { from: 'gh', to: 'run', label: 'job test', say: 'GitHub provides an empty virtual machine. It checks out the code and runs the tests with Compose.' },
    { from: 'run', to: 'gh', label: 'exit 0', kind: 'res', say: 'The tests pass. Only now does the second job start, on another fresh machine.' },
    { from: 'gh', to: 'run', label: 'job image, packages: write', say: 'This job receives a token that may write packages. The test job did not have that right.' },
    { from: 'run', to: 'cache', label: 'cache-from type=gha', say: 'The runner has no local build cache, so BuildKit asks the GitHub cache.' },
    { from: 'cache', to: 'run', label: 'npm ci layer', kind: 'res', say: 'The dependencies are unchanged, so this layer is loaded instead of built.' },
    { from: 'run', to: 'reg', label: 'push sha-1a2b3c4 and main', say: 'The image is pushed with the tags that the metadata action calculated from the event.' },
    { from: 'reg', to: 'run', label: 'digest sha256:...', kind: 'res', say: 'The registry confirms the digest. From now on, it identifies exactly this image.' },
    { from: 'run', to: 'cache', label: 'cache-to mode=max', say: 'The layers of all stages are saved for the next run.' },
    { label: 'Runner is deleted', over: ['run', 'reg'], say: 'The machine is deleted. What remains is the image, the cache and a log that anyone on the team can read.' },
  ]"
/>

## 🎬 Watch

<VideoEmbed id="R8_veQiYBjI" title="GitHub Actions Tutorial - Basic Concepts and CI/CD Pipeline with Docker" author="TechWorld with Nana" />

The video explains the basic concepts well. It is older than this course, so take the version numbers of the actions from
here.

## Common pitfalls

::: warning denied: permission_denied: write_package
Either the job lacks `packages: write`, or the package already exists and was created manually. In the second case, open the
package settings on GitHub and give the repository access under *Manage Actions access*.
:::

::: warning Uppercase letters in the image name
Image names must be lowercase, but `github.repository` can contain capital letters. `metadata-action` converts them. If you
assemble a name yourself in a `run` step or in `outputs`, you have to do that too, otherwise you get
`repository name must be lowercase`.
:::

::: warning Generated files are missing in the image
Without `context: .`, `build-push-action` takes the code directly from Git and ignores everything that earlier steps have
changed in the folder. If your workflow generates files before the build, set `context: .`.
:::

::: warning Secrets as build-args
`build-args: TOKEN=…` ends up in the image history, also when the value comes from GitHub's secrets. Use the `secrets` input,
which becomes a [secret mount](/modules/07-buildkit/02-secrets-and-outputs).
:::

## Quiz

<Quiz :questions="[
  { q: 'What do you need to push images to GHCR from a workflow in the same repository?', options: ['A personal access token of an administrator', '<code>packages: write</code> and the automatic <code>GITHUB_TOKEN</code>', 'A Docker Hub account with a paid plan', 'An SSH key that is stored on the runner'], answer: 1, explain: 'The token is created for each job and expires afterwards. No permanent secret is needed.' },
  { q: 'Why is <code>mode=max</code> set for the cache of a multi-stage build?', options: ['It also stores the layers of the earlier stages', 'It increases the storage limit of the repository', 'It compresses the image more strongly', 'It also exports the cache mounts'], answer: 0, explain: 'The default stores only layers of the final image. Installing and compiling usually happen in earlier stages.' },
  { q: 'Why pin an action to a commit hash instead of <code>@v4</code>?', options: ['Hashes are downloaded faster', 'GitHub no longer supports tags', 'Hashes update themselves automatically', 'A tag can be moved to different code later'], answer: 3, explain: 'With a hash, exactly the code you reviewed is executed. Dependabot keeps it up to date.' },
  { q: 'Why should a pull request build the image but not push it?', options: ['Forks cannot start workflows', 'Runners for pull requests have no Docker', 'Building is enough to check it, and the code is not reviewed yet', 'The build cache is not available there'], answer: 2, explain: 'Publishing happens after the merge, with reviewed code. For forks the token is normally read-only anyway.' },
  { q: 'The test job consists of one <code>docker compose</code> command. What is the main advantage?', options: ['It makes a Dockerfile unnecessary', 'It needs no runner', 'You can run the same command locally', 'It is the only way to test in Actions'], answer: 2, explain: 'If the logic is in Compose rather than in YAML steps, you can reproduce a failure on your computer, and you do not depend on one CI system.' },
]" />

## Key takeaways

- The standard route is **checkout → setup-buildx → login → metadata → build-push**, with a separate test job before it.
- **`GITHUB_TOKEN`** plus `packages: write` is enough for GHCR. Give each job only the permissions it needs.
- **Pull requests build, but do not push.** Do not run their code with `pull_request_target`.
- Runners start empty. **`type=gha,mode=max`** brings the layer cache back, but not cache mounts.
- For several platforms, use **cross-compilation** or a **matrix with native runners** before relying on emulation.
- Pin actions to a **commit hash** and let Dependabot update them.
