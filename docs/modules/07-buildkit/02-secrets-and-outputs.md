# Build secrets, contexts & outputs

> After this lesson you can use tokens and SSH keys in a build without leaving a trace of them, feed a build from several
> sources, and get plain files out of it instead of an image.

## Why it matters

Your company publishes internal packages in a private registry. `npm ci` now needs a token, also during the image
build. The quick solution is found in a minute:

```dockerfile
ARG NPM_TOKEN
RUN npm config set //registry.example.com/:_authToken=$NPM_TOKEN && npm ci
```

It works, the pull request is approved, and the token is now readable by everybody who can pull the image. No exploit
needed, just one ordinary Docker command. This lesson shows the leak, the proper way, and then two related topics:
controlling what goes *into* a build and what comes *out*.

## How a build argument leaks

Take this Dockerfile from the lab. Think of the `echo` as any command that uses a token:

```dockerfile
FROM alpine:3.22 AS leaky
ARG API_TOKEN
RUN echo "downloading with a token of ${#API_TOKEN} characters" > /info.txt
```

```bash
docker build -f Dockerfile.secrets --target leaky --build-arg API_TOKEN=tok_not_a_real_secret -t dc07-leaky .
docker history --no-trunc --format "{{.CreatedBy}}" dc07-leaky
```

```text
RUN |1 API_TOKEN=tok_not_a_real_secret /bin/sh -c echo "downloading with a token of ${#API_TOKEN} characters" > /info.txt # buildkit
ARG API_TOKEN=tok_not_a_real_secret
```

Docker records each instruction in the image's history, including the values of the build arguments that it used. The history is
part of the image and is pushed with it.

Variations of the same mistake:

| Attempt | Why it leaks |
| --- | --- |
| `ENV API_TOKEN=…` | Part of the image configuration, and visible in every running container |
| `COPY .npmrc .` and later `RUN rm .npmrc` | The file is still in the earlier layer |
| `ARG` in a build stage that is not shipped | Not in the final image's history, but in the build cache, and in the provenance record if you build with `--provenance=mode=max` |

The third is the most tempting, because `docker history` shows nothing. It remains a bad habit: an exported cache or a detailed
provenance record carries the value to other places.

If a secret ever got into an image that was pushed, **replace the secret**. Deleting the tag does not help, because you cannot know
who has already pulled it.

## Secret mounts

BuildKit can lend a file to a single `RUN` instruction:

```dockerfile
# syntax=docker/dockerfile:1
FROM alpine:3.22 AS safe
RUN --mount=type=secret,id=api_token,required=true \
    API_TOKEN="$(cat /run/secrets/api_token)" \
    && echo "downloading with a token of ${#API_TOKEN} characters" > /info.txt
```

Pass the value on the command line, from an environment variable or a file:

```bash
docker build -f Dockerfile.secrets --target safe --secret id=api_token,env=API_TOKEN -t dc07-safe .
docker build -f Dockerfile.secrets --target safe --secret id=api_token,src=./api_token.txt -t dc07-safe .
```

The secret appears as `/run/secrets/<id>` on an in-memory filesystem while this one instruction is running. It is never written to a layer, to
the history or to the build cache.

- **`required=true`** stops the build when the secret is missing. Without it the file simply does not exist, and you get a
  confusing error later on.
- **`target=/root/.npmrc`** puts the file where a tool expects it.
- **`env=NPM_TOKEN`** supplies the secret as an environment variable for this instruction, with no `cat` needed.

The npm case from the beginning then looks like this. The `.npmrc` in your repository contains only a reference to the variable:

```ini
//registry.example.com/:_authToken=${NPM_TOKEN}
```

```dockerfile
COPY package.json package-lock.json .npmrc ./
RUN --mount=type=secret,id=npm_token,env=NPM_TOKEN,required=true \
    --mount=type=cache,target=/root/.npm \
    npm ci
```

Two things remain your responsibility. A command can still copy the secret somewhere itself: `npm config set` writes
it to a file, and `set -x` or a verbose flag prints it to the log. And **a changed secret does not invalidate the
cache**. BuildKit deliberately ignores the value, so if the step depends on it, use `--no-cache-filter` for that stage.

::: tip 🌉 Bridge
A build argument is like a password in a commit message: practical, permanent and visible to everyone with access. A secret
mount is like an environment variable in your CI settings: the job can use it, but it is not in the repository.
:::

Build secrets have nothing to do with the secrets of a *running* container, such as a database password. Those are supplied at
start, and [module 10](/modules/10-security/03-secrets) deals with them.

### SSH keys

For private Git repositories, there is a mount for your SSH agent:

```dockerfile
RUN apk add --no-cache git openssh-client \
 && mkdir -p -m 0700 /root/.ssh \
 && ssh-keyscan github.com >> /root/.ssh/known_hosts
RUN --mount=type=ssh git clone git@github.com:acme/private-lib.git /src
```

```bash
docker build --ssh default .
```

The key itself never enters the build. The container only gets access to the *agent*, a program that signs login requests on your
computer. Note that `ssh-keyscan` trusts whatever key it receives at that moment. For stricter requirements, copy a verified
`known_hosts` file instead.

## What goes in: contexts

The build context is the folder at the end of the command: the dot in `docker build .`. `COPY` can only read from there. But you can
pass additional, **named contexts**:

```bash
docker build --build-context shared=../shared-lib -t app .
```

```dockerfile
COPY --from=shared /src ./vendor/shared
```

`shared` behaves like a stage that you did not have to write. A named context can be a folder, a Git repository or an image, and it
also **replaces** a stage or image of the same name. That allows you to test a different base image without editing the file:

```bash
docker build --build-context node:24-alpine=docker-image://node:24-slim .
```

The main use is in repositories with several projects, where a service needs a neighbouring folder. The alternative, to use the
entire repository as context, works as well, but needs a careful `.dockerignore`.

### Verified downloads

To include a file from the internet, you can use `ADD` with a checksum instead of `curl`:

```dockerfile
ADD --checksum=sha256:<hash> https://example.com/tool-1.4.2.tar.gz /tmp/tool.tar.gz
```

The build fails if the content is not exactly what you expect, whether it was damaged, replaced or updated. You need neither
`curl` nor certificates in the image. An archive from a URL is not unpacked automatically, so either do that in the next
`RUN`, or put the download into its own stage and copy only what you need.

Get the hash from the publisher's release page. If you calculate it from your own download, you protect yourself against later changes, but not
against a file that was already wrong.

## What comes out: --output

An image is only one possible result. With `--output` (short `-o`) you decide what BuildKit does with the final filesystem:

| Option | Result |
| --- | --- |
| nothing, or `--load` | An image in your local store |
| `--push` | An image in a registry |
| `-o out`, or `-o type=local,dest=out` | The **files** of the last stage, in a folder |
| `-o type=tar,dest=out.tar` | The same files as a tar archive |
| `-o type=oci,dest=image.tar` | An image as an OCI archive, for example to transfer without a registry |

The third is surprisingly useful. It turns Docker into a portable build machine: nobody has to install the toolchain, yet you get an
ordinary file on your disk. The usual trick is a stage that starts from `scratch` and contains nothing but the result:

```dockerfile
FROM scratch AS artifact
COPY --from=build /app/dist /
```

```bash
docker build --target artifact -o out .
```

```text
out/
├── api.mjs
└── worker.mjs
```

Without the `scratch` stage, you would export the whole Alpine filesystem along with your two files. Typical applications are
compiled binaries for a release page, a website bundle for a CDN, generated code or test reports.

One detail for test reports: a failing `RUN npm test` stops the build, and then nothing is exported. If you need the report in that case
too, write the exit code to a file, export both, and check the code afterwards.

## ▶ Walkthrough

<SequencePlayer
  title="A secret that leaves no trace"
  :actors="[
    { id: 'you', label: 'docker build', icon: '⌨️' },
    { id: 'bk', label: 'BuildKit', icon: '🏗️' },
    { id: 'run', label: 'RUN step', icon: '⚙️' },
    { id: 'reg', label: 'Private npm', icon: '🔐' },
    { id: 'img', label: 'Image', icon: '📦' },
  ]"
  :steps="[
    { from: 'you', to: 'bk', label: '--secret id=npm_token,env=...', say: 'You name the secret and say where its value comes from. The value itself does not appear in the command.' },
    { from: 'bk', to: 'bk', label: 'reach RUN with secret mount', kind: 'self', say: 'BuildKit works through the graph. It asks your client for the secret only when an instruction needs it.' },
    { from: 'bk', to: 'run', label: 'mount in memory', say: 'For this one instruction, the secret is provided as a file in memory or as an environment variable.' },
    { from: 'run', to: 'reg', label: 'npm ci with token', say: 'The package manager reads the token and logs in to the private registry.' },
    { from: 'reg', to: 'run', label: 'packages', kind: 'res', say: 'The packages arrive and are written to node modules.' },
    { from: 'run', to: 'bk', label: 'step done, mount removed', kind: 'res', say: 'When the instruction ends, the mount is gone. The new layer contains the packages, but not the token.' },
    { from: 'bk', to: 'img', label: 'layers and history', say: 'The history records only that a secret mount with this name was used, not its value.' },
    { label: 'docker history: nothing to find', over: ['bk', 'img'], say: 'Whoever pulls the image finds no token in the layers, in the history or in the configuration.' },
  ]"
/>

## Common pitfalls

::: warning Unsetting the variable at the end
`ENV TOKEN=abc` followed by `RUN unset TOKEN` changes nothing. The `RUN` affects only its own shell, and the value stays in the image
configuration.
:::

::: warning Secrets in the build context
A `.env` file in the project folder ends up in the image with `COPY . .`. Exclude `.env*` in `.dockerignore`, and check the result with
`docker run --rm IMAGE ls -la /app`.
:::

::: warning Exporting into a folder with files you need
`-o out` writes into the folder and overwrites files with the same name, but it does not delete old ones. After you rename an
output file, both versions are there. Empty the folder before a release build, and never export into your source folder.
:::

::: warning Printing the secret yourself
Debugging with `RUN --mount=type=secret,id=x cat /run/secrets/x` writes the value to the build log, and in CI many people can read that. Print
the length or a hash instead.
:::

## Quiz

<Quiz :questions="[
  { q: 'A token was passed with <code>--build-arg</code> and used in the final stage. Who can read it?', options: ['Only the person who ran the build', 'Only administrators of the registry', 'Nobody, build arguments are deleted after the build', 'Anyone who can pull the image'], answer: 3, explain: 'The value is part of the image history. <code>docker history --no-trunc</code> shows it.' },
  { q: 'You discover that a token is in an image you pushed yesterday. What is the most important step?', options: ['Delete the tag from the registry', 'Revoke the token and create a new one', 'Push a new image with the same tag', 'Make the repository private'], answer: 1, explain: 'You cannot find out who already has a copy. Only a revoked token is harmless.' },
  { q: 'What does <code>required=true</code> do in a secret mount?', options: ['It stops the build if the secret was not supplied', 'It asks for the secret interactively', 'It encrypts the secret in the layer', 'It invalidates the cache when the secret changes'], answer: 0, explain: 'By default a missing secret is ignored, and the error appears later and is harder to understand.' },
  { q: 'Why does the artifact stage start with <code>FROM scratch</code>?', options: ['Scratch builds faster than Alpine', 'Only scratch stages can be exported', 'So that only your files are exported, without an operating system', 'Because exported files need no permissions'], answer: 2, explain: 'The export contains the complete filesystem of the stage. Starting from scratch, that is exactly what you copied.' },
  { q: 'What does <code>--build-context shared=../shared-lib</code> make possible?', options: ['The build can write to the folder', '<code>COPY --from=shared</code> can read from this folder', 'The folder is mounted into the running container', 'The folder replaces the main build context'], answer: 1, explain: 'A named context is an additional, read-only source for the build. The main context remains.' },
]" />

## Key takeaways

- **Build arguments are public.** `docker history --no-trunc` shows their values. The same goes for `ENV` and deleted files.
- **`--mount=type=secret`** lends a value to one instruction and leaves nothing behind. Add `required=true`.
- **`--mount=type=ssh`** gives access to your SSH agent, not to the key.
- A leaked secret must be **replaced**, not merely deleted.
- **Named contexts** add more sources, and `ADD --checksum` verifies downloads.
- `--output` exports **files**. Combined with a `scratch` stage, Docker becomes a build machine without local toolchains.
