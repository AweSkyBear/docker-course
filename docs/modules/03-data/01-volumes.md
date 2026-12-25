# The writable layer & named volumes

> After this lesson you can predict which files survive when a container is stopped, removed or
> replaced, and you can keep the important ones in a named volume.

## Why it matters

You start a database in a container for a side project. You create tables, load some data, and work
with it for two weeks. Then you want a different port, and since ports are fixed when a container is
created, you do the natural thing: `docker rm` the old container and `docker run` a new one with the
new flag. The database starts perfectly, and it is empty.

Nothing malfunctioned. The container did what containers do: it took its private files with it. To
avoid this you do not need to be careful, you need to know where the files went, and to put the ones
that matter somewhere else.

## Where a container writes

An image is a stack of read-only layers. When you create a container, Docker puts one thin
**writable layer** on top. The process inside sees a single normal filesystem, but every change it
makes lands in that top layer.

```text
writable layer      <- everything this container creates, changes or deletes
──────────────────
image layer 3          read-only
image layer 2          read-only, shared by every container
image layer 1          of this image
```

You can look at the writable layer directly. `docker diff` lists what a container changed compared
with its image:

```bash
docker run -d --name scratch alpine:3.22 sleep 600
docker exec scratch sh -c "echo hello > /note.txt"
docker diff scratch
```

```text
A /note.txt
```

`A` means added; you will also see `C` for changed and `D` for deleted.

### Copy-on-write

What happens when a process modifies a file that belongs to the *image*? The image layer is
read-only, so the storage driver first copies the file up into the writable layer and changes the
copy. This is **copy-on-write**. The image is untouched, which is why ten containers can share one
image without affecting each other.

It has a cost. The first write to a large image file copies the entire file, even if you change one
byte, and every read and write passes through the layered filesystem. For a config file that is
irrelevant. For database files it is a good second reason, after safety, to keep them out of the
writable layer.

### What survives what

The writable layer belongs to the container, so it lives exactly as long as the container does:

| Action | Writable layer |
| --- | --- |
| `docker stop` then `docker start` | Kept |
| `docker restart`, or the process crashes | Kept |
| `docker rm` | **Deleted** |
| Container started with `--rm` exits | **Deleted** |
| New container from the same image | Starts empty |

That second row causes a false sense of security. Restarting a container a hundred times proves
nothing about persistence. *Replacing* it does, and replacement is the normal way to change a port,
an environment variable or an image version.

## Named volumes

A **volume** is a directory that Docker manages, stored outside any container's layers. You mount it
at a path inside a container; reads and writes to that path go to the volume instead of the writable
layer. When the container is removed, the volume stays.

```bash
docker volume create notes
docker run --rm -v notes:/data alpine:3.22 sh -c "echo hello > /data/note.txt"
docker run --rm -v notes:/data alpine:3.22 cat /data/note.txt
```

```text
hello
```

Two different containers, both already deleted, and the file is still there. The syntax is
`-v volume-name:/path/in/container`. If the volume does not exist, `docker run` creates it, so the
first line is optional. That convenience has a downside: a typo in the name creates a new empty
volume instead of an error.

::: tip 🌉 Bridge
Think of a container as an application you can reinstall at any time, and a volume as the user's
documents folder. You upgrade the application without a second thought because the documents live
elsewhere. If an application saved your documents inside its own install directory, every upgrade
would delete them. That is a container without a volume.
:::

### Which path do I mount?

The path that the software writes its data to. The image's page on Docker Hub documents it, and you
can also ask the image:

```bash
docker image inspect -f "{{json .Config.Volumes}}" postgres:17-alpine
```

```json
{"/var/lib/postgresql/data":{}}
```

Mounting a volume at the wrong path is a silent failure. Everything works until the container is
replaced. Test persistence by replacing the container once, while the data does not matter yet.

## Anonymous volumes

That `Config.Volumes` entry comes from a `VOLUME` instruction in the image's Dockerfile. It means: if
the user does not mount anything here, create a volume anyway. Such a volume gets a random name and
is called an **anonymous volume**.

```bash
docker run -d --name db-anon -e POSTGRES_PASSWORD=demo-only postgres:17-alpine
docker inspect -f "{{range .Mounts}}{{.Type}} {{.Name}} -> {{.Destination}}{{end}}" db-anon
```

```text
volume 1f1dee58db6ea6051aac20bc27d0bdc4992aa7d261285b7f832a2075f67bfb39 -> /var/lib/postgresql/data
```

So in the opening story, the two weeks of data were probably still on the disk. The new container
got its own new anonymous volume, and the old one was left behind with no container pointing at it.
If this happens to you, stop deleting things and look through `docker volume ls` before giving up.

Left-behind anonymous volumes also fill disks quietly. Remove them together with their container:

- `docker rm -v db-anon` deletes the container **and its anonymous volumes**. Named volumes are kept.
- A container started with `--rm` does this automatically when it exits.

## `-v` or `--mount`?

There are two ways to write the same mount:

```bash
docker run --rm -v notes:/data:ro alpine:3.22 ls /data
docker run --rm --mount type=volume,src=notes,dst=/data,readonly alpine:3.22 ls /data
```

| | `-v` | `--mount` |
| --- | --- | --- |
| Style | Compact: `source:target:options` | Explicit `key=value` pairs |
| Volume or host folder? | Guessed from the first part: a bare name is a volume, a path is a host folder | Stated with `type=` |
| Extra options | `ro` and a few others | All of them, for example `volume-subpath` |
| Good for | Typing at a prompt | Scripts and documentation |

This course uses `-v` at the prompt because that is what you will meet everywhere. Know how to read
`--mount`; in Compose you will recognise it as the "long syntax".

## An empty volume is filled from the image

Mount a volume over a directory that already contains files in the image, and one of two things
happens:

- The volume is **empty**: Docker copies the image's files at that path into the volume first,
  including their ownership and permissions.
- The volume **has content**: the volume wins and the image's files at that path are hidden.

```bash
docker run --rm -v web:/usr/share/nginx/html nginx:alpine true
docker run --rm -v web:/x alpine:3.22 ls /x
```

```text
50x.html
index.html
```

The nginx container ran `true` and did nothing, yet the volume now holds nginx's default pages. This
is handy for starting from sensible defaults, and it explains a common puzzle: you build a new image
with updated files at that path, run it, and still see the old ones. The volume was filled by the
*first* image and has not been empty since.

Two conclusions follow. Do not mount volumes over directories that contain your application's code.
And remember this copying applies to volumes only: a bind mount, the subject of the
[next lesson](/modules/03-data/02-bind-mounts), always hides the image's files.

## Inspecting, sharing and deleting

```bash
docker volume ls
docker volume inspect notes
```

```json
[
    {
        "CreatedAt": "2026-12-25T19:23:51Z",
        "Driver": "local",
        "Labels": null,
        "Mountpoint": "/var/lib/docker/volumes/notes/_data",
        "Name": "notes",
        "Options": null,
        "Scope": "local"
    }
]
```

`Mountpoint` is a path on the machine where the Docker engine runs. On Linux that is your machine,
though you need root to look. With Docker Desktop it is inside the Linux virtual machine, so do not
search for it on your `C:` drive. The portable way to look inside a volume is a throwaway container:

```bash
docker run --rm -it -v notes:/data alpine:3.22 sh
```

**Sharing.** Several containers can mount the same volume at the same time. This works well when one
writes and others read, for example an app that writes uploads and a web server that serves them with
`:ro`. Docker does not coordinate writers, though. Never point two database servers at one data
directory: they would corrupt it, or the second one would refuse to start.

**Deleting.** A volume is deleted only when you say so:

```bash
docker volume rm notes
```

If any container still references the volume, even a stopped one, Docker refuses:

```text
Error response from daemon: remove notes: volume is in use - [dbe98c29664d...]
```

Remove the container first. There is no undo and no recycle bin, so always delete volumes by name.
Be wary of copy-pasted cleanup commands that include `--volumes`.

Finally, a volume is persistence, not a backup. It protects data from `docker rm`. It does not
protect it from a dead disk, a bad migration or `docker volume rm`.
[Lesson 3](/modules/03-data/03-databases-and-backups) covers that.

## ▶ Walkthrough

<SequencePlayer
  title="Two writes, one container replacement"
  :actors="[
    { id: 'app', label: 'process', icon: '⚙️' },
    { id: 'layer', label: 'writable layer', icon: '📝' },
    { id: 'image', label: 'image layers', icon: '📦' },
    { id: 'vol', label: 'volume', icon: '💾' },
  ]"
  :steps="[
    { from: 'app', to: 'image', label: 'read /etc/app.conf', say: 'The process reads a config file. Nothing has changed it yet, so the read is answered from a read-only image layer.' },
    { from: 'app', to: 'layer', label: 'write /etc/app.conf', say: 'Now the process changes that file. The image layer cannot be modified, so the write is aimed at the writable layer.' },
    { from: 'image', to: 'layer', label: 'copy up, then modify', kind: 'event', say: 'Copy-on-write: the whole file is copied up into the writable layer and the copy is changed. The image keeps the original.' },
    { from: 'app', to: 'vol', label: 'write /data/orders.db', say: 'The process also writes below slash data, where a named volume is mounted. This write bypasses the layers and goes straight to the volume.' },
    { label: 'docker rm', over: ['app', 'layer'], say: 'You remove the container, for example to change a port. The process is gone, and its writable layer is deleted with it.' },
    { from: 'app', to: 'layer', label: 'new container, empty layer', say: 'A new container from the same image starts with a fresh, empty writable layer.' },
    { from: 'image', to: 'app', label: 'original /etc/app.conf', kind: 'res', say: 'Reading the config file returns the original from the image. The earlier edit is lost.' },
    { from: 'vol', to: 'app', label: '/data/orders.db intact', kind: 'res', say: 'The same named volume is mounted again, so the database file is exactly as the old container left it.' },
  ]"
/>

## Common pitfalls

::: warning Testing persistence with a restart
`docker restart` keeps the writable layer, so data survives even without a volume. The honest test is
`docker rm -f` followed by the same `docker run`. Do it once, early, for anything stateful.
:::

::: warning A typo creates a new volume
`-v pgdta:/var/lib/postgresql/data` does not fail. It creates an empty volume called `pgdta`, and the
database looks wiped. When data "disappears", compare the name in `docker inspect` with
`docker volume ls` first.
:::

::: warning Expecting a rebuilt image to update a volume
Files are copied from the image only while the volume is empty. After that, the volume hides whatever
the image has at that path. Keep code in the image and only data in the volume.
:::

::: warning Forgetting anonymous volumes
Images such as Postgres and Redis declare a `VOLUME`. Without `-v` on `docker rm`, each discarded
container leaves one behind, and nobody recognises a 64-character name later. Name the volumes you
want to keep and use `docker rm -v` for the rest.
:::

## Quiz

<Quiz :questions="[
  { q: 'Which action deletes files stored in the writable layer?', options: ['Stopping the container with docker stop', 'Removing the container with docker rm', 'Restarting the container with docker restart', 'The main process crashing with an error'], answer: 1, explain: 'The writable layer lives as long as the container object. Stop, restart and crash keep the container; <code>docker rm</code> deletes it together with its layer.' },
  { q: 'A process edits a file that came from the image. What happens to the image?', options: ['The image layer is updated in place', 'A new image is created automatically', 'The edit fails because layers are read-only', 'Nothing: a copy in the writable layer is changed'], answer: 3, explain: 'Copy-on-write copies the file up into the container layer and changes the copy, so other containers of the image are unaffected.' },
  { q: 'You mount an empty named volume over a directory that has files in the image. What does the container see?', options: ['The image files, copied into the volume', 'An empty directory', 'An error about a non-empty target', 'A read-only view of the image files'], answer: 0, explain: 'Docker fills an empty volume from the image, including ownership. If the volume already had content, that content would hide the image files.' },
  { q: 'You ran Postgres without any <code>-v</code> flag, removed the container with plain <code>docker rm</code>, and want the data back. Where might it be?', options: ['In the image, as a new layer', 'In the docker logs output', 'In a left-behind anonymous volume', 'Nowhere, it was in RAM'], answer: 2, explain: 'The Postgres image declares a volume, so the data went into an anonymous volume. Plain <code>docker rm</code> does not delete it, so check <code>docker volume ls</code>.' },
  { q: 'Two containers need the same files: one writes them, one only reads them. What is a sensible setup?', options: ['Give each its own volume and hope they match', 'Mount one volume in both, read-only in the reader', 'Store the files in the writable layer of the writer', 'Put both processes into a single container'], answer: 1, explain: 'Volumes can be mounted by several containers. Adding <code>:ro</code> for the reader documents the intent and enforces it.' },
]" />

## Key takeaways

- Everything a container writes goes to its **writable layer**, which is deleted by `docker rm`.
- **Copy-on-write** protects the image: changed files are copied up first.
- A **named volume** (`-v name:/path`) lives outside the container and survives replacement.
- **Anonymous volumes** appear when an image declares `VOLUME`; `docker rm -v` removes them.
- An **empty** volume is filled from the image once. After that, the volume hides the image's files.
- Test persistence by **replacing** the container, and remember that a volume is not a backup.
