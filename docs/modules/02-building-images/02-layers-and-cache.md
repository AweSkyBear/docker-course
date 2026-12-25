# Layers & the build cache

> After this lesson you can order a Dockerfile so that everyday edits rebuild in seconds, predict which
> steps will run again, and explain why deleting a file does not make an image smaller.

## Why it matters

You change one word in a heading and build the image again. Docker downloads four hundred packages. You wait two minutes, notice a typo, and
wait another two minutes. Do that twenty times a day, and most of an hour is gone. The same happens in CI, for every person and every commit.

Two lines in the wrong order are the usual cause. The fix is easy, but it only makes sense once you know how Docker decides what it can reuse.

## What a layer is

Each instruction that changes files creates a **layer**: a record of the files that were added, changed or deleted by this step. An image is
the stack of its layers, plus settings.

```text
COPY . .                   your source code            small, changes often
RUN npm ci                 installed packages          large, changes rarely
COPY package*.json ./      two small files             changes rarely
WORKDIR /app               an empty folder
FROM node:24-alpine        Linux + Node (several layers)
```

`FROM`, `COPY`, `ADD`, `RUN` and `WORKDIR` can change files. `CMD`, `ENV`, `EXPOSE` and similar instructions only change settings, and add no
files.

Two properties explain everything else in this lesson:

1. **Layers are read-only.** Once written, a layer never changes. A later layer can only cover it.
2. **Layers build on each other.** A step starts from the result of all previous steps.

::: tip 🌉 Bridge
Think of Git commits. Each one records a change on top of the previous one, and all of them together produce the current files. As in Git,
something you delete in a new commit still exists in the history.
:::

## How the cache decides

When Docker reaches an instruction, it asks: *have I already executed exactly this step, on top of exactly the same previous result?* If so, it
reuses the stored layer and prints `CACHED`.

What "exactly this step" means depends on the instruction:

| Instruction | It is reused if… |
| --- | --- |
| `COPY`, `ADD` | the **contents** of the copied files are the same. A changed modification date alone does not matter. |
| `RUN` | the **text of the command** is the same. Docker does not check what the command would do today. |
| All | every step before it was reused as well. |

The last row is the crucial one. **As soon as one step is not cached, all the steps after it run again.** It is like a row of dominoes: the first
one to fall takes the rest with it.

## Order: from rarely to often

Look at the simple Dockerfile from the previous lesson again:

```dockerfile
FROM node:24-alpine
WORKDIR /app
COPY . .
RUN npm ci
CMD ["node", "server.mjs"]
```

You change one character in `server.mjs`. `COPY . .` includes that file, so it is not reused. `RUN npm ci` comes after it, so it runs again as well,
although your dependencies are exactly the same as before.

The solution is to copy only what the slow step needs, run it, and copy the rest afterwards:

```dockerfile
FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
CMD ["node", "server.mjs"]
```

| What you change | First version | Second version |
| --- | --- | --- |
| Source code | Copies, **installs again** | Copies only |
| A dependency | Copies, installs again | Copies, installs again (correct!) |
| Nothing | Everything cached | Everything cached |

The general rule: **put what changes rarely at the top, and what changes often at the bottom.** It applies to every language. Only the names of the
files differ:

| Language | Copy first | Then run |
| --- | --- | --- |
| Node | `package.json package-lock.json` | `npm ci` |
| Python | `requirements.txt` | `pip install -r requirements.txt` |
| Go | `go.mod go.sum` | `go mod download` |
| Java (Maven) | `pom.xml` | `mvn dependency:go-offline` |

### See it for yourself

Build the same image twice without changing anything. On the second build, the steps look like this:

```text
 => [1/5] FROM docker.io/library/node:24-alpine@sha256:...
 => CACHED [2/5] WORKDIR /app
 => CACHED [3/5] COPY package.json package-lock.json ./
 => CACHED [4/5] RUN npm ci
 => CACHED [5/5] COPY . .
```

If a step that you expected to be cached runs again, find the **first** step without `CACHED`. That is where the cause lies, not at the slow step
further down.

A common hidden cause is a file you did not think of. With `COPY . .`, a new log file in your project folder counts as a change. This is another reason for
a good `.dockerignore`.

## When the cache is too eager

`RUN` is compared by its text, and that has a downside. Take this step:

```dockerfile
RUN apk add --no-cache curl
```

Docker runs it once and then reuses the layer for as long as the line stays the same. A month later you still have last month's `curl`, including its
security holes. To get fresh packages, tell Docker to ignore the cache:

```bash
docker build --no-cache -t web .
docker build --pull -t web .
```

`--no-cache` runs all the steps again. `--pull` checks whether the base image has a newer version, and if it has, all the steps after `FROM` run
again automatically. Neither belongs in your daily work. A regular fresh build, for example once a week in CI, is a good habit.

(The `--no-cache` in `apk add --no-cache` is unrelated. There, it is an option of Alpine's package manager, which tells it not to keep its package index.)

## Deleting does not shrink

Here is an attempt to keep an image small:

```dockerfile
RUN wget https://example.com/big-archive.tar.gz
RUN tar -xzf big-archive.tar.gz
RUN rm big-archive.tar.gz
```

The file is not visible in the container any more. Yet the image is as large as before. The first `RUN` created a layer that contains the archive, and
layers are read-only. The third `RUN` adds a layer that says "this file is hidden".

The download only disappears if it is created and deleted **within the same step**:

```dockerfile
RUN wget https://example.com/big-archive.tar.gz \
  && tar -xzf big-archive.tar.gz \
  && rm big-archive.tar.gz
```

`&&` runs the next command only if the previous one succeeded, and `\` continues the instruction on the next line. Now there is a single layer,
and it is recorded after the file has been deleted.

This has a security side, too. **A secret that you copy in one step and delete in the next is still in the image.** Anyone who has the image can extract it
from the earlier layer. [Module 07](/modules/07-buildkit/02-secrets-and-outputs) shows how to use secrets during a build without leaving traces.

### Installing system packages

The same idea is behind a line that you will see in many Dockerfiles. On Debian and Ubuntu based images, such as `node:24-slim`:

```dockerfile
RUN apt-get update \
  && apt-get install -y --no-install-recommends curl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
```

There are two reasons to keep it in one step. The package lists are deleted in the same layer, so they take no space. And `update` can never be reused from
the cache without `install`. If they were separate, adding a package months later would use the old list, and the build could fail because those versions no
longer exist.

On Alpine it is shorter:

```dockerfile
RUN apk add --no-cache curl
```

Do not turn this into a rule to squeeze everything into one `RUN`. Separate steps are easier to read, and they are cached separately. Combine commands when
one cleans up after another, or when they must not be cached apart.

## Look inside: docker history

`docker history` lists the steps that made an image, with the newest at the top:

```bash
docker history alpine:3.22
```

```text
IMAGE          CREATED       CREATED BY                                      SIZE      COMMENT
49340b346798   7 weeks ago   CMD ["/bin/sh"]                                 0B        buildkit.dockerfile.v0
<missing>      7 weeks ago   ADD alpine-minirootfs-3.22.8-x86_64.tar.gz /…   8.97MB    buildkit.dockerfile.v0
```

The `SIZE` column shows what each step added. When an image is too big, start with the largest number. `<missing>` is not an error. It only means that
this step has no image ID of its own. Add `--no-trunc` to see the full commands.

It also shows how much of an image you did not add yourself. In a small app on `node:24-alpine`, almost everything comes from the base image. Choosing a
different base, or leaving build tools behind, then helps more than anything you do to your own files.
[Module 06](/modules/06-production-dockerfiles/) covers both.

## ▶ Walkthrough

The same edit, with two different Dockerfiles.

<SequencePlayer
  title="One edit, two Dockerfiles"
  :actors="[
    { id: 'you', label: 'You', icon: '🧑‍💻' },
    { id: 'builder', label: 'Builder', icon: '🏗️' },
    { id: 'cache', label: 'Build cache', icon: '🗃️' },
  ]"
  :steps="[
    { label: 'version A: COPY everything, install', over: ['you', 'cache'], say: 'In the first version, all files are copied before the dependencies are installed.' },
    { from: 'you', to: 'builder', label: 'edit server.mjs, build', say: 'You change one line of code and start a build.' },
    { from: 'builder', to: 'cache', label: 'COPY . . with these files?', say: 'The builder looks for a stored layer with exactly these file contents.' },
    { from: 'cache', to: 'builder', label: 'no: server.mjs is different', kind: 'error', say: 'One file has changed, so the stored layer cannot be used.' },
    { from: 'builder', to: 'builder', label: 'RUN npm ci: 60 seconds', kind: 'self', say: 'Everything after the first change runs again, including the slow installation.' },
    { label: 'version B: package files first', over: ['you', 'cache'], say: 'In the second version, only the package files are copied before the installation.' },
    { from: 'you', to: 'builder', label: 'edit server.mjs, build', say: 'You make the same change and build again.' },
    { from: 'builder', to: 'cache', label: 'COPY package files? RUN npm ci?', say: 'The package files are the same as last time, and so is the command.' },
    { from: 'cache', to: 'builder', label: 'both CACHED', kind: 'res', say: 'Both layers are reused. The installation is skipped.' },
    { from: 'builder', to: 'you', label: 'COPY the rest: 1 second', kind: 'res', say: 'Only the last copy step runs. The result is the same image contents in a fraction of the time.' },
  ]"
/>

## Common pitfalls

::: warning Copying everything before installing
It is the most frequent performance problem in Dockerfiles. Check yours now: is there a `COPY . .` above the line that installs dependencies?
:::

::: warning Putting changing values near the top
A build date or a commit ID in an early `ENV` or `ARG` changes with every build and can invalidate the steps after it. Put such values at the end.
:::

::: warning Cleaning up in a separate RUN
`RUN rm -rf /tmp/build` cannot remove anything from earlier layers. Delete in the same step that created the files.
:::

::: warning Building with --no-cache all the time
It hides the real problem and makes every build slow. If a step is wrongly reused, find out why. Often, a file is missing from a `COPY`, or a `RUN` depends
on something that changes on the internet.
:::

## Quiz

<Quiz :questions="[
  { q: 'Step 3 of 6 cannot be reused from the cache. Which steps run?', options: ['Only step 3', 'Steps 1 to 3', 'All six', 'Steps 3 to 6'], answer: 3, explain: 'Each step builds on the previous result. Everything before step 3 is still reused, and everything from step 3 on runs again.' },
  { q: 'Why copy <code>package.json</code> separately, before the source code?', options: ['The installation is only repeated when the dependencies change', 'Node requires this order', 'It makes the image smaller', '<code>COPY . .</code> skips JSON files'], answer: 0, explain: 'The slow step then depends only on the package files. An edit to the source code no longer affects it.' },
  { q: 'A step downloads 200 MB, and the next <code>RUN</code> deletes the file. How does this affect the image?', options: ['It has its original size', 'It still contains the 200 MB', 'The build fails', 'The file is compressed'], answer: 1, explain: 'The first layer contains the file and is read-only. The second layer only hides it. Download and delete in one RUN instead.' },
  { q: 'When does Docker run <code>RUN apk add --no-cache curl</code> again?', options: ['When a new curl is released', 'Every 24 hours', 'When the line or an earlier step changes', 'On every build'], answer: 2, explain: 'RUN is compared by its text and by the steps before it. Docker does not know that a newer package exists.' },
  { q: 'What is the first thing to look for when a cached step runs unexpectedly?', options: ['The largest layer', 'The first step that is not marked CACHED', 'The last line of the Dockerfile', 'The version of Docker'], answer: 1, explain: 'That step triggered all the others. Often a file that you did not think of was part of a COPY.' },
]" />

## Key takeaways

- An image is a stack of read-only **layers**, one for each step that changes files.
- `COPY` is reused if the file contents are the same, `RUN` if the text is the same.
- **After the first changed step, everything runs again.** So: rarely changing things first, your code last.
- Copy the dependency files, install, and then copy the rest.
- Deleting in a later step neither shrinks an image nor removes a secret. Clean up within the same `RUN`.
- `docker history` shows which step made an image big.
- Next: [what starts when the container starts](/modules/02-building-images/03-cmd-entrypoint-env).
