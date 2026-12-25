# Tagging & pushing images

> After this lesson you can give images meaningful names, push them to a registry, pull them on another
> machine, and be certain which version is running.

## Why it matters

Your image works, but it exists only on your laptop. A colleague wants to try it, and a server should run it. Sending files around is not a
solution. You need a place where others can fetch it: a registry.

Then the second question comes up. Something breaks in production on Friday evening, and somebody asks: "Which version is running?" The answer is
`latest`. Nobody can say what that was, or which image worked before it. How you name images decides whether going back takes thirty seconds or the
whole evening.

## A tag is a label

You know the anatomy of a name from [Module 01](/modules/01-first-containers/02-images-and-registries): `registry/owner/name:tag`. You can assign names
when you build, and you may assign several at once:

```bash
docker build -t quotes:1.4.2 -t quotes:latest .
```

Or give an existing image another name later:

```bash
docker tag quotes:1.4.2 quotes:stable
```

`docker tag` **copies nothing**. It attaches a second label to the same image. `docker images` then shows several lines with the same image ID, and they
do not use several times the space. In the same way, `docker image rm quotes:stable` only removes this label, as long as the image has another one.

::: tip 🌉 Bridge
Tags are like **branches** in Git: names that point to something and can be moved. A digest is like a **commit hash**: it is calculated from the contents and
never means anything else.
:::

## Useful tags

A common and practical scheme uses the version number of your software in several levels of detail:

| Tag | Points to | Moves? |
| --- | --- | --- |
| `1.4.2` | Exactly this release | It should never move |
| `1.4` | The newest bug fix of 1.4 | With every bug-fix release |
| `1` | The newest 1.x | With every release of version 1 |
| `sha-3f2a91c` | The build of one Git commit | Never |
| `latest` | Whatever was pushed as `latest` most recently | Constantly |

Users of your image can choose for themselves: `1.4` for automatic bug fixes, or `1.4.2` for full control. For your own deployments, use a tag that never
moves, meaning a complete version or a commit.

### The latest trap

`latest` sounds like "the newest version". Docker does not know that. It is only the tag used when you do not write one. This leads to three problems:

1. **It is not necessarily new.** Push `1.5.0` without also pushing `latest`, and `latest` still points to the old version.
2. **It is not the same everywhere.** A server that pulled `latest` in May keeps that image until someone pulls again.
3. **You cannot go back.** After an update, "the previous `latest`" has no name any more.

For a quick experiment on your own machine, it is fine. In scripts, in Dockerfiles and on servers, write a version.

## Practice with your own registry

A registry is an ordinary program, and there is an official image for it. So you can practice without an account and without publishing anything:

```bash
docker run -d --name registry -p 127.0.0.1:5001:5000 registry:3
```

It listens on port 5000 in the container. On the host we use 5001, because on macOS port 5000 is often taken by the AirPlay receiver.

The **name** of an image decides where a push goes. To push to this registry, the name must start with its address:

```bash
docker tag quotes:1.4.2 localhost:5001/quotes:1.4.2
docker push localhost:5001/quotes:1.4.2
```

```text
The push refers to repository [localhost:5001/quotes]
...
1.4.2: digest: sha256:9f1c... size: 1572
```

(The values are examples.) The last line contains the **digest** under which the registry stored the image. Ask the registry what it has, using its API:

```bash
curl http://localhost:5001/v2/_catalog
curl http://localhost:5001/v2/quotes/tags/list
```

```text
{"repositories":["quotes"]}
{"name":"quotes","tags":["1.4.2"]}
```

In Windows PowerShell, use `curl.exe`. To see a real pull, remove the local name and fetch it again:

```bash
docker image rm localhost:5001/quotes:1.4.2
docker pull localhost:5001/quotes:1.4.2
```

This registry has no login and no encryption. Docker accepts that only for `localhost`. For any other address, it expects HTTPS. When you
remove the container together with its volume, the images in it are gone.

## Push to Docker Hub

1. Create a free account at [hub.docker.com](https://hub.docker.com).
2. Log in from the terminal:

   ```bash
   docker login
   ```

   Docker shows a code and opens a page in the browser where you confirm it. Your password never has to be typed into the terminal.
3. Tag the image with your user name as the owner, and push it:

   ```bash
   docker tag quotes:1.4.2 YOUR-NAME/quotes:1.4.2
   docker push YOUR-NAME/quotes:1.4.2
   ```

Anyone can now run `docker run YOUR-NAME/quotes:1.4.2`.

::: warning Public means public
A new repository on Docker Hub is normally public. Before the first push, check what is in the image: `docker run --rm quotes:1.4.2 ls -la` and
`docker history quotes:1.4.2`. If a secret does get out, deleting the image is not enough. Someone may already have it, so change the secret.
:::

## Push to GitHub Container Registry

If your code is on GitHub, its registry `ghcr.io` keeps code and images together. It works the same way, with another address:

```bash
echo $GHCR_TOKEN | docker login ghcr.io -u YOUR-NAME --password-stdin
docker tag quotes:1.4.2 ghcr.io/YOUR-NAME/quotes:1.4.2
docker push ghcr.io/YOUR-NAME/quotes:1.4.2
```

Instead of your password, you use a *personal access token (classic)* with the `write:packages` permission. Here it is stored in the environment variable
`GHCR_TOKEN` (`$env:GHCR_TOKEN` in PowerShell). `--password-stdin` keeps it out of your shell history. New packages are private at first, and image names have
to be in lower case.

In practice, you will rarely push by hand. A pipeline builds, tests and pushes, and no personal token is needed.
[Module 08](/modules/08-cicd/02-github-actions) sets that up.

### When a push is refused

| Message | Usual cause |
| --- | --- |
| `denied: requested access to the resource is denied` | Not logged in, or the owner in the image name is not you |
| `unauthorized: authentication required` | The login has expired, or the token lacks a permission |
| `An image does not exist locally with the tag: ...` | A typo, or you forgot `docker tag` |

The first one is a classic. `docker push quotes:1.4.2` means `docker.io/library/quotes:1.4.2`, and `library` belongs to Docker. Without your user name in the image
name, a push to Docker Hub cannot work.

## Digests: when you need certainty

Tags can be moved, even `1.4.2` if somebody pushes it again. A digest cannot. You can use it wherever you would use a tag:

```bash
docker pull localhost:5001/quotes@sha256:<the digest from the push output>
```

| | Tag | Digest |
| --- | --- | --- |
| Example | `quotes:1.4.2` | `quotes@sha256:9f1c...` |
| Readable | Yes | No |
| Can change later | Yes | No |
| Use it for | Everyday work | Production, security-critical base images |

You can combine the two: `node:24-alpine@sha256:...`. Docker then uses the digest, and the tag tells people what it is. The disadvantage is that you no longer get
updates automatically, so someone, or a tool such as Dependabot or Renovate, has to change the digest regularly.

## The right image for the processor

An image contains compiled programs, and these are made for one type of processor. Two are common: `linux/amd64` (Intel and AMD) and `linux/arm64` (Apple silicon,
AWS Graviton, Raspberry Pi).

Official images exist for both under the same tag, and Docker picks the right one. **Your own image, however, is built only for the machine on which you build it**,
unless you say otherwise. If you build on a new Mac and run the image on an Intel server, you get:

```text
exec /usr/local/bin/node: exec format error
```

It means "this program was made for a different processor". Find out what an image was built for:

```bash
docker image inspect --format "{{.Os}}/{{.Architecture}}" quotes:1.4.2
```

To build for a specific target, use `--platform`:

```bash
docker build --platform linux/amd64 -t quotes:1.4.2 .
```

Building for a foreign processor uses emulation for `RUN` steps, so it is slower. [Module 07](/modules/07-buildkit/03-multi-platform) shows how to publish one name for
several platforms.

## ▶ Walkthrough

From your laptop through a registry to a server.

<SequencePlayer
  title="Build, tag, push, pull"
  :actors="[
    { id: 'laptop', label: 'Your laptop', icon: '💻' },
    { id: 'reg', label: 'Registry', icon: '📦' },
    { id: 'server', label: 'Server', icon: '🖥️' },
  ]"
  :steps="[
    { from: 'laptop', to: 'laptop', label: 'build and tag 1.4.2', kind: 'self', say: 'You build the image and give it a full name, including the address of the registry and your user name.' },
    { from: 'laptop', to: 'reg', label: 'docker login', say: 'You identify yourself. Pushing always requires permission, while pulling a public image does not.' },
    { from: 'laptop', to: 'reg', label: 'which layers do you have?', say: 'Before anything is uploaded, Docker asks which layers are already there.' },
    { from: 'reg', to: 'laptop', label: 'base image yes, yours no', kind: 'res', say: 'The layers of the base image may already be known. Then only your own layers have to be uploaded.' },
    { from: 'laptop', to: 'reg', label: 'upload layers and manifest', say: 'The missing layers are uploaded, followed by the manifest, the list of all layers.' },
    { from: 'reg', to: 'laptop', label: '1.4.2 = sha256:9f1c...', kind: 'res', say: 'The registry points the tag to this image and reports its digest. The digest is the unmistakable identity of the image.' },
    { from: 'server', to: 'reg', label: 'pull 1.4.2', say: 'The server asks for the same name.' },
    { from: 'reg', to: 'server', label: 'same digest, same contents', kind: 'res', say: 'It receives exactly the image that you tested. Layers it already has are not transferred.' },
    { from: 'server', to: 'server', label: 'problem? run 1.4.1 again', kind: 'self', say: 'Since every version has its own tag, going back is simple. With latest alone, this would not be possible.' },
  ]"
/>

## Common pitfalls

::: warning Deploying latest
Nobody can tell afterwards what was running, and there is no way back. Deploy a version, a commit tag or a digest.
:::

::: warning Overwriting a released version
If you push `1.4.2` a second time with different contents, some machines have the old one and some the new one, and both are called `1.4.2`. Publish `1.4.3` instead.
:::

::: warning Forgetting that the name contains the destination
`docker push` has no option for the target. It is part of the image name. To push somewhere else, use `docker tag` first.
:::

::: warning Building on a Mac for an Intel server
`exec format error` is almost always this. Build with `--platform`, or let a pipeline build the image.
:::

## Quiz

<Quiz :questions="[
  { q: 'What does <code>docker tag quotes:1.0 quotes:stable</code> do?', options: ['Creates a second copy of the image', 'Uploads the image', 'Adds a second name to the same image', 'Renames the image and removes 1.0'], answer: 2, explain: 'A tag is a label. Both names point to the same image, and no data is copied.' },
  { q: 'How does Docker know where to push an image?', options: ['From the beginning of the image name', 'From the Dockerfile', 'From the current folder', 'It always uses Docker Hub'], answer: 0, explain: 'The registry address is part of the name. If it is missing, Docker Hub is used.' },
  { q: 'You push version 2.0 only with the tag <code>2.0</code>. What does <code>latest</code> point to?', options: ['To 2.0', 'To nothing', 'To the highest version number', 'To the same image as before'], answer: 3, explain: 'Docker does not move latest by itself. It changes only when somebody pushes an image with exactly that tag.' },
  { q: 'A server reports <code>exec format error</code> right after the start. What is the cause?', options: ['The Dockerfile contains a typo', 'The image was built for another processor type', 'The disk is full', 'The registry is not reachable'], answer: 1, explain: 'Programs for ARM do not run on Intel or AMD, and vice versa. Build with <code>--platform</code> for the target.' },
  { q: 'Which reference can never point to different contents later?', options: ['<code>quotes:1.4.2</code>', '<code>quotes:latest</code>', '<code>quotes@sha256:9f1c...</code>', '<code>quotes:sha-3f2a91c</code>'], answer: 2, explain: 'A digest is calculated from the contents. All tags can be moved, even if by convention some never are.' },
]" />

## Key takeaways

- A tag is a movable label. `docker tag` adds a name and copies nothing.
- The image name contains the destination: `registry/owner/name:tag`. For Docker Hub, your user name is part of it.
- Publish complete versions, never overwrite them, and do not deploy `latest`.
- `registry:3` gives you a private registry on your own machine for practice.
- A **digest** identifies exact contents. Use it when certainty matters.
- Images are built for one processor type. `exec format error` means that it does not match.
- Next: [package a complete app in the lab](/modules/02-building-images/lab).
