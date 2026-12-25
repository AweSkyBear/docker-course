# Bind mounts, tmpfs & permissions

> After this lesson you can work on host files from inside a container, avoid the mounts that hide
> your application, and fix a `Permission denied` by looking at user ids instead of guessing.

## Why it matters

You are building a website and serving it from an nginx container. Every time you change a line of
CSS you rebuild the image, remove the container and start a new one: thirty seconds for a one-pixel
fix. What you want is for the container to read the files straight from your project folder.

So you mount your project over `/app`, and now a different application stops with
`Cannot find module 'express'`, although the image was fine a minute ago. You fix that, move to a
Linux server, and get `EACCES: permission denied`. Three problems, one feature. All of them make
sense once you know what a bind mount does.

## A host folder inside the container

A **bind mount** makes a file or folder of the host appear at a path in the container. Nothing is
copied. Both sides look at the same files, so a change on one side is visible on the other.

```bash
docker run -d --name site -p 8083:80 -v "${PWD}/site:/usr/share/nginx/html:ro" nginx:alpine
```

Edit `site/index.html` in your editor, refresh `http://localhost:8083`, and the change is there. No
rebuild and no restart.

Docker decides between a volume and a bind mount by looking at the part before the first colon:

| You write | You get |
| --- | --- |
| `-v site:/data` | A **named volume** called `site` |
| `-v ./site:/data` | A **bind mount** of the folder `site` in the current directory |
| `-v "${PWD}/site:/data"` | The same bind mount, with an absolute path |

One missing `./` turns your project folder into an empty volume. If a mounted folder is unexpectedly
empty, check this first.

::: tip 🌉 Bridge
A bind mount is like a symbolic link or a shared network drive: another door to the same files. A
named volume is more like a private cloud drive that Docker manages for you. Use the shared door for
things *you* edit (source code, configuration) and the managed drive for things *the application*
writes (databases, uploads).
:::

### Paths in different shells

`${PWD}` is the current directory in bash, zsh and PowerShell, so `"${PWD}/site:/x"` works in all
three. Keep the quotes, because folder names may contain spaces.

| Shell | Notes |
| --- | --- |
| PowerShell | `"${PWD}/site:/x"` works, and so does `C:\code\site:/x`. The braces matter: `"$PWD:/x"` is parsed as a scoped variable and breaks |
| `cmd.exe` | Use `"%cd%/site:/x"` |
| Git Bash | It rewrites arguments that look like Unix paths, so `/x` may become `C:/Program Files/Git/x`. Put `MSYS_NO_PATHCONV=1` in front of the command |

### When the host path does not exist

With `-v`, Docker creates a missing host path as an empty **directory**. That is confusing when you
meant to mount a file: a typo in `nginx.conf` gives you a directory called `ngnix.conf` and a
strange error from nginx. On a Linux engine, `--mount type=bind,...` refuses instead:

```text
invalid mount config for type "bind": bind source path does not exist: /home/me/ngnix.conf
```

That makes `--mount` the safer choice in scripts. Do not depend on the error everywhere, though:
Docker Desktop on Windows may create the folder even with `--mount`.

## A mount hides what was there

A bind mount always covers the target directory. Whatever the image had at that path is still in the
image, but this container cannot see it. Unlike an empty volume, a bind mount is never filled from
the image.

Here is the classic trap. Your image installs dependencies into `/app/node_modules`. For
development you mount your source over `/app`:

```bash
docker run --rm -v "${PWD}:/app" my-node-app
```

```text
Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'express' imported from /app/server.mjs
```

Your host folder, which has no `node_modules`, now covers `/app`, and the installed packages are
hidden behind it. If your host folder *does* have `node_modules`, you may get a subtler failure:
packages compiled for Windows or macOS being loaded on Linux.

There are three ways out, best first:

1. **Mount less.** Mount only what you edit: `-v "${PWD}/src:/app/src"`. The dependencies stay
   visible because nothing covers them.
2. **Sync instead of mounting.** Compose can copy changed files into the container.
   You will do this in [module 05](/modules/05-compose/04-dev-loop).
3. **Put a volume on top.** `-v "${PWD}:/app" -v /app/node_modules`. The second flag mounts an
   anonymous volume at the deeper path, which is filled from the image. You will see this trick in
   many projects. Its weakness: the volume keeps the old packages if it is reused after you change
   dependencies.

The same rule applies to every language: Python virtual environments, PHP's `vendor`, compiled Java
classes.

## Read-only mounts

By default a container may modify and delete the files you mount. It is your real folder, so a bug in
a script can delete your source code. Add `:ro` whenever the container only needs to read:

```bash
docker exec site touch /usr/share/nginx/html/x
```

```text
touch: /usr/share/nginx/html/x: Read-only file system
```

Configuration files, certificates and static sites should always be mounted this way. Also be
careful with what you mount: a container with your home directory mounted can read your SSH keys.

## tmpfs: files that never touch the disk

A **tmpfs** mount lives in memory and disappears when the container stops. Use it for scratch files
and for short-lived sensitive data that you do not want in the writable layer.

```bash
docker run --rm --tmpfs /scratch:size=16m alpine:3.22 df -h /scratch
```

```text
Filesystem                Size      Used Available Use% Mounted on
tmpfs                    16.0M         0     16.0M   0% /scratch
```

Set a size, because the files use the machine's memory. tmpfs becomes important later, when you run
containers with a read-only root filesystem in [module 10](/modules/10-security/02-least-privilege).

| | Named volume | Bind mount | tmpfs |
| --- | --- | --- | --- |
| Where | Managed by Docker | A host path you choose | Memory |
| Survives `docker rm` | Yes | Yes, it is your folder | No |
| Depends on the host's layout | No | Yes | No |
| Filled from the image | When empty | Never | No |
| Typical use | Databases, uploads | Source code, config files | Caches, temporary secrets |

## Permissions are about numbers

Linux stores the owner of a file as a **number**, the uid (user id), with a second number for the
group, the gid. Names such as `node` or `postgres` are looked up in `/etc/passwd`, and each container
has its own. The kernel compares only the numbers. So uid 1000 in the container and uid 1000 on the
host are the same owner, whatever each side calls them.

That leads to two typical failures.

**Failure 1: a non-root container, a root-owned volume.** Good images do not run as root. The official
Node image offers a user `node` with uid 1000. If you mount a new volume at a path that does not
exist in the image, Docker creates it owned by root, and the process may not write there:

```text
uid 1000 cannot write /data/visits.txt: EACCES
```

Look at the numbers with a helper container:

```bash
docker run --rm -v visits:/data alpine:3.22 ls -ldn /data
```

```text
drwxr-xr-x    2 0        0             4096 Dec 25 19:24 /data
```

Owner 0 is root, and others may only read. The lasting fix is in the image. Create the directory with
the right owner, and an empty volume will inherit it:

```dockerfile
RUN mkdir /data && chown node:node /data
USER node
```

If the volume already contains root-owned data, the image cannot fix it. Repair it once:

```bash
docker run --rm -v visits:/data alpine:3.22 chown -R 1000:1000 /data
```

**Failure 2: bind mounts on a Linux host.** A container that runs as root writes files into your
project that belong to root, and then you cannot delete them without `sudo`. The reverse also
happens: a container user with uid 1000 cannot write to a folder owned by your uid 1001. Run the
container with your own ids:

```bash
docker run --rm --user "$(id -u):$(id -g)" -v "${PWD}:/work" -w /work node:24-alpine node build.mjs
```

This one is for Linux shells; `id` does not exist in PowerShell, and you do not need it there.

::: warning Do not reach for chmod 777
It makes the error go away by letting every user on the machine change the files. It also hides the
actual question, which is always the same: which uid does the process have, and which uid owns the
directory?
:::

## Windows and macOS: the invisible bridge

On Linux a bind mount is direct. On Windows and macOS, containers run inside a virtual machine, so
Docker Desktop has to pass every file operation between your operating system and the VM. Three
things follow:

- **Ownership is emulated.** Files from a Windows drive typically show up as `root` with mode
  `rwxrwxrwx`. Failure 2 therefore does not occur on your Windows laptop, and then appears on the
  Linux server. Volumes are inside the VM and behave the same everywhere.
- **Many small files are slow.** Mounting a source folder is fine. Mounting a tree with tens of
  thousands of files, such as `node_modules`, can be painfully slow. Keep such trees in the image or
  in a volume. On Windows you can also keep the project in the WSL 2 filesystem (for example
  `~/code` in Ubuntu) rather than under `C:\`, which removes most of the overhead.
- **File change events may be lost.** Tools that reload on save wait for a notification from the
  kernel. For files on a Windows drive (`C:\...`) these notifications often do not arrive in the
  container. The file is updated, but the tool does not notice. Most tools have a polling option as
  a workaround. Compose's `watch` avoids the issue altogether, because it writes the file *inside*
  the container.

## ▶ Walkthrough

<SequencePlayer
  title="EACCES on a volume, diagnosed and fixed"
  :actors="[
    { id: 'you', label: 'you', icon: '🧑‍💻' },
    { id: 'docker', label: 'Docker', icon: '🐳' },
    { id: 'app', label: 'app (uid 1000)', icon: '⚙️' },
    { id: 'vol', label: 'volume', icon: '💾' },
  ]"
  :steps="[
    { from: 'you', to: 'docker', label: 'run -v visits:/data app', say: 'You start an image that runs as the user node, uid 1000, with a new volume mounted at slash data.' },
    { from: 'docker', to: 'vol', label: 'create, owner 0:0', say: 'The image has no slash data directory, so there is no owner to copy. Docker creates the volume root owned by uid zero.' },
    { from: 'app', to: 'vol', label: 'open /data/visits.txt', say: 'The process, running as uid 1000, tries to create a file.' },
    { from: 'vol', to: 'app', label: 'EACCES', kind: 'error', say: 'The kernel compares numbers: the directory belongs to zero and only its owner may write. The answer is permission denied.' },
    { from: 'you', to: 'vol', label: 'ls -ldn /data', say: 'Instead of guessing, you look at the numeric owner using a small helper container.' },
    { from: 'vol', to: 'you', label: 'drwxr-xr-x 0 0', kind: 'res', say: 'Owner zero, process 1000. That is the whole diagnosis.' },
    { from: 'you', to: 'docker', label: 'build: mkdir + chown node', say: 'You fix the image: it now creates slash data and gives it to node, before switching user.' },
    { from: 'docker', to: 'vol', label: 'new volume, owner 1000:1000', say: 'With a fresh volume, Docker copies the directory from the image, including its owner.' },
    { from: 'app', to: 'vol', label: 'write succeeds', kind: 'event', say: 'The numbers match, so the write succeeds, on every operating system and on the server.' },
  ]"
/>

## Common pitfalls

::: warning Mounting the whole project over /app
It hides everything the image installed there. Mount `src` only, or use Compose watch.
:::

::: warning Shipping with bind mounts
A production container that needs a source folder from the host is not a self-contained artifact. Bind
mounts for *code* are a development tool. In production, code is in the image, and only configuration
or data is mounted.
:::

::: warning Replacing a single mounted file
If you mount one file, the container is tied to that exact file. Many editors and tools save by
writing a new file and renaming it, and on Linux the container then keeps seeing the old one. Mount
the parent directory, or restart the container after editing.
:::

::: warning It works on my Windows machine
Docker Desktop hides ownership problems on bind mounts. If the target is a Linux server, test there
or in CI, or use a volume, which behaves the same in both places.
:::

## Quiz

<Quiz :questions="[
  { q: 'What does <code>-v site:/usr/share/nginx/html</code> mount?', options: ['The folder site in the current directory', 'The folder /site at the root of the host', 'A named volume called site', 'Nothing, because the path is not absolute'], answer: 2, explain: 'A bare name is a volume. Write <code>./site</code> or an absolute path to get a bind mount.' },
  { q: 'After mounting your project over <code>/app</code>, Node cannot find its packages. Why?', options: ['The mount hides the node_modules installed in the image', 'Bind mounts are always read-only', 'npm must be run again after each mount', 'The image was built without a cache'], answer: 0, explain: 'A bind mount covers the target directory and is never filled from the image. Mount only the source folder instead.' },
  { q: 'A process with uid 1000 gets EACCES in a mounted volume. What should you check first?', options: ['Whether the disk of the host is full', 'Whether the user names match on both sides', 'Whether the port is published', 'The numeric owner of the directory in the volume'], answer: 3, explain: 'The kernel compares numbers, not names. <code>ls -ldn</code> in a helper container shows the owner immediately.' },
  { q: 'Your dev server in a container does not reload when you save a file on <code>C:</code>, but the file content did change. What is going on?', options: ['The mount is read-only', 'Change notifications did not cross into the VM', 'The image must be rebuilt first', 'The container has too little memory'], answer: 1, explain: 'File events from a Windows drive often do not reach Linux processes. Use polling, keep the project in the WSL 2 filesystem, or use Compose watch.' },
  { q: 'Where would you put temporary files that must not be written to disk?', options: ['In a named volume', 'In a tmpfs mount', 'In the writable layer', 'In a read-only bind mount'], answer: 1, explain: 'tmpfs lives in memory and vanishes when the container stops. Give it a size limit.' },
]" />

## Key takeaways

- A **bind mount** shows a host path inside the container. Nothing is copied, and changes go both ways.
- A bare name before the colon is a **volume**, a path is a **bind mount**. A forgotten `./` matters.
- Mounts **hide** what the image has at that path. Mount the smallest folder that does the job.
- Add **`:ro`** whenever the container only reads.
- `Permission denied` is a comparison of **numeric uids**. Fix the owner in the image, not with `777`.
- On Windows and macOS, mounted files cross a VM boundary: slower for many files, and change events
  can get lost.
